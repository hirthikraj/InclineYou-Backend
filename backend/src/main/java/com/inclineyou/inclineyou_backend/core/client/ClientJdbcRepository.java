package com.inclineyou.inclineyou_backend.core.client;

import com.inclineyou.inclineyou_backend.core.client.dto.ClientSummary;
import com.inclineyou.inclineyou_backend.core.client.dto.Portal;
import com.inclineyou.inclineyou_backend.core.client.dto.CreateClientRequest;
import com.inclineyou.inclineyou_backend.core.client.dto.Lead;
import com.inclineyou.inclineyou_backend.core.client.dto.UpdateClientRequest;
import com.inclineyou.inclineyou_backend.shared.wire.Patch;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The SQL on the {@code client} row: create and patch, the state verbs' writes
 * to the client and its packages, and the roster reads (the L3 summary and the
 * pre-v1 legacy row). Sessions and slots are {@link ClientScheduleJdbcRepository}'s;
 * notes are {@link ClientNoteJdbcRepository}'s.
 *
 * <p>No {@code tenant_id} anywhere: RLS scopes the reads and {@code stamp_tenant_id}
 * stamps the writes (TENANCY.md). A {@code DuplicateKeyException} is left to the
 * caller, which knows which constraint means what.
 */
@Repository
@RequiredArgsConstructor
public class ClientJdbcRepository {

    private final NamedParameterJdbcTemplate jdbc;

    /** The trainer's clients that are live and not yet archived — what closing the account archives (20 Nov 2026). */
    public List<UUID> unarchivedOf(UUID trainerId) {
        return jdbc.queryForList("""
                SELECT id::text FROM client
                WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND archived_at IS NULL
                ORDER BY created_at, id""", Map.of("tid", trainerId.toString()), String.class)
                .stream().map(UUID::fromString).toList();
    }

    /** The client row a PATCH decides on, locked. */
    public record PatchTarget(String phone, String version, String membershipStatus, String clientType) {}

    /** A running pack and what is still owed on it. */
    public record OpenPackage(String id, BigDecimal due) {}

    /** The client's own fields the file header draws beside the summary. */
    public record OwnFields(String dateOfBirth, BigDecimal heightCm, String activityLevel, String goal, String gender) {}

    // ── ownership ──────────────────────────────────────────────────────────────

    /** Whose client this id is, in any state, deleted included — what an id replay checks. */
    public Optional<UUID> ownerOf(UUID clientId) {
        return jdbc.queryForList("SELECT trainer_id::text FROM client WHERE id = :id::uuid",
                Map.of("id", clientId.toString()), String.class).stream().findFirst().map(UUID::fromString);
    }

    public boolean isOwned(UUID trainerId, UUID clientId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM client WHERE id = :cid::uuid AND trainer_id = :tid::uuid AND deleted_at IS NULL)
                """, params(trainerId, clientId), Boolean.class));
    }

    // ── create and patch ───────────────────────────────────────────────────────

    /** tenant_id is stamp_tenant_id's; the client_schedule row is ensure_client_schedule's. */
    /**
     * Inserts the client and answers whether it did. {@code ON CONFLICT DO NOTHING} rather than letting a unique index
     * throw (18 Nov 2026): a violation aborts the transaction in Postgres, so the caller could not then ask what was
     * in the way (a phone check after it failed too, and two adds racing for one number answered 500). Skipped, the
     * caller looks: the same id is a replay, the same number the guard's refusal.
     */
    public boolean insert(UUID id, UUID trainerId, CreateClientRequest req) {
        var p = params(trainerId, id);
        p.put("name", req.name());
        p.put("phone", req.phone());
        p.put("dob", req.dateOfBirth() == null ? null : Date.valueOf(req.dateOfBirth()));
        p.put("type", req.clientType());
        p.put("status", req.status());
        p.put("gender", req.gender());
        p.put("source", req.leadSource());
        p.put("sourceDetail", req.leadSourceDetail());
        p.put("pack", req.interestedPackId() == null ? null : req.interestedPackId().toString());
        p.put("followUp", req.nextFollowUpOn() == null ? null : Date.valueOf(req.nextFollowUpOn()));
        return jdbc.update("""
                INSERT INTO client (id, trainer_id, name, phone, date_of_birth, client_type, status, gender,
                                    lead_source, lead_source_detail, interested_pack_id, next_follow_up_on)
                VALUES (:cid::uuid, :tid::uuid, :name, :phone, :dob, :type, :status, :gender,
                        :source, :sourceDetail, CAST(:pack AS uuid), :followUp)
                ON CONFLICT DO NOTHING
                """, p) == 1;
    }

    public Optional<PatchTarget> lockForPatch(UUID trainerId, UUID clientId) {
        return jdbc.query("""
                SELECT phone, updated_at, membership_status, client_type FROM client
                WHERE id = :cid::uuid AND trainer_id = :tid::uuid AND deleted_at IS NULL FOR UPDATE
                """, params(trainerId, clientId), (rs, i) -> new PatchTarget(rs.getString("phone"),
                String.valueOf(rs.getTimestamp("updated_at").getTime()), rs.getString("membership_status"),
                rs.getString("client_type")))
                .stream().findFirst();
    }

    /**
     * Whether the client holds a package that is running or still owed — the money a change of {@code client_type} would
     * leave under the wrong owner (18 Nov 2026). Owed is the ledger's rule: amount less paid and written off.
     */
    public boolean hasLiveMoney(UUID clientId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM package k
                    WHERE k.client_id = :cid::uuid AND k.deleted_at IS NULL
                      AND (k.status = 'active'
                           OR (k.status NOT IN ('cancelled', 'refunded')
                               AND k.amount > coalesce((SELECT sum(y.amount) FROM payment y
                                                        WHERE y.package_id = k.id AND y.deleted_at IS NULL
                                                          AND y.status IN ('paid', 'write_off')), 0))))
                """, Map.of("cid", clientId.toString()), Boolean.class));
    }

    /**
     * {@link #update}, inside a savepoint (18 Nov 2026), answering false when the new number is taken — the database's
     * {@code uq_client_phone_live} refused it, which another write racing this one can still cause after the checks.
     * Rolled back to the savepoint, the transaction is still usable, so the caller can ask the guard what is in the way;
     * a refusal without the savepoint aborted the whole transaction and the follow-up query answered 500.
     */
    public boolean updateUnlessNumberTaken(UUID clientId, UpdateClientRequest req) {
        var raw = jdbc.getJdbcTemplate();
        raw.execute("SAVEPOINT client_update");
        try {
            update(clientId, req);
            raw.execute("RELEASE SAVEPOINT client_update");
            return true;
        } catch (org.springframework.dao.DuplicateKeyException e) {
            raw.execute("ROLLBACK TO SAVEPOINT client_update");
            if (String.valueOf(e.getMostSpecificCause().getMessage()).contains("uq_client_phone_live")) return false;
            throw e;
        }
    }

    /** Only the fields that were sent; the caller has refused an empty patch. */
    public void update(UUID clientId, UpdateClientRequest req) {
        var p = new HashMap<String, Object>();
        p.put("cid", clientId.toString());
        var sets = new StringBuilder();
        set(sets, p, "name", "name", req.name());
        set(sets, p, "phone", "phone", req.phone());
        if (req.dateOfBirth() != null) {
            LocalDate dob = req.dateOfBirth().value();
            p.put("dob", dob == null ? null : Date.valueOf(dob));
            sets.append(", date_of_birth = :dob");
        }
        set(sets, p, "client_type", "type", req.clientType());
        set(sets, p, "goal", "goal", req.goal());
        set(sets, p, "height_cm", "height", req.heightCm());
        set(sets, p, "activity_level", "activity", req.activityLevel());
        set(sets, p, "gender", "gender", req.gender());
        if (req.remindersExcluded() != null) {
            p.put("excluded", req.remindersExcluded());
            sets.append(", reminders_excluded = :excluded");
        }
        set(sets, p, "portal_show_money", "showMoney", req.portalShowMoney());
        set(sets, p, "lead_source", "source", req.leadSource());
        set(sets, p, "lead_source_detail", "sourceDetail", req.leadSourceDetail());
        if (req.interestedPackId() != null) {
            var pack = req.interestedPackId().value();
            p.put("pack", pack == null ? null : pack.toString());
            sets.append(", interested_pack_id = CAST(:pack AS uuid)");
        }
        if (req.nextFollowUpOn() != null) {
            LocalDate on = req.nextFollowUpOn().value();
            p.put("followUp", on == null ? null : Date.valueOf(on));
            sets.append(", next_follow_up_on = :followUp");
        }
        set(sets, p, "goal_why", "goalWhy", req.goalWhy());
        if (req.goalTargetOn() != null) {
            LocalDate on = req.goalTargetOn().value();
            p.put("goalOn", on == null ? null : Date.valueOf(on));
            sets.append(", goal_target_on = :goalOn");
        }
        if (req.goalTargets() != null) {
            var targets = req.goalTargets().value();
            if (targets == null) {
                sets.append(", goal_targets = NULL");
            } else {
                // Catalogue keys only (the service checked), so a comma is never inside one.
                p.put("gtKeys", String.join(",", targets.stream().map(UpdateClientRequest.GoalTarget::key).toList()));
                p.put("gtVals", String.join(",", targets.stream().map(t -> t.target().toPlainString()).toList()));
                sets.append(", goal_targets = (SELECT jsonb_agg(jsonb_build_object('key', k, 'target', v) ORDER BY o)"
                        + " FROM unnest(string_to_array(:gtKeys, ','), string_to_array(:gtVals, ',')::numeric[])"
                        + " WITH ORDINALITY AS x(k, v, o))");
            }
        }
        jdbc.update("UPDATE client SET " + sets.substring(2) + " WHERE id = :cid::uuid", p);
    }

    private static void set(StringBuilder sets, Map<String, Object> p, String column, String param, Patch<?> field) {
        if (field == null) return;
        p.put(param, field.value());
        sets.append(", ").append(column).append(" = :").append(param);
    }

    // ── the state verbs ────────────────────────────────────────────────────────

    public void pause(UUID clientId, LocalDate until) {
        jdbc.update("""
                UPDATE client SET status = 'paused', paused_at = now(), paused_until = :until
                WHERE id = :cid::uuid
                """, until(clientId, until));
    }

    public void setPausedUntil(UUID clientId, LocalDate until) {
        jdbc.update("UPDATE client SET paused_until = :until WHERE id = :cid::uuid", until(clientId, until));
    }

    /**
     * Every running pack stops its clock with the client (R19). The adjustment's
     * trigger sets package.paused_at; resume measures the days.
     */
    /**
     * Pause the client's running packs. Never a single session's own sale (17 Nov 2026, {@code session_id} set): it
     * belongs to its session, which the pause cancels (closing the sale) or leaves booked, and a resume restores. Paused
     * here, a cancelled sale was skipped by the resume (which resumes only running packs), came back with its session
     * still paused, and its session was delivered with nothing charged.
     */
    public int pausePackages(UUID clientId, String reason) {
        return jdbc.update("""
                INSERT INTO package_adjustment (trainer_id, package_id, client_id, kind, reason)
                SELECT trainer_id, id, client_id, 'pause', :reason FROM package
                WHERE client_id = :cid::uuid AND status = 'active' AND paused_at IS NULL AND deleted_at IS NULL
                  AND session_id IS NULL
                """, Map.of("cid", clientId.toString(), "reason", reason));
    }

    public void resume(UUID clientId) {
        jdbc.update("""
                UPDATE client SET status = 'active', paused_at = NULL, paused_until = NULL WHERE id = :cid::uuid
                """, Map.of("cid", clientId.toString()));
    }

    /** Only the packs this client's pause stopped: one paused on its own stays paused. */
    public int resumePackages(UUID clientId, String reason) {
        return jdbc.update("""
                INSERT INTO package_adjustment (trainer_id, package_id, client_id, kind)
                SELECT k.trainer_id, k.id, k.client_id, 'resume' FROM package k
                WHERE k.client_id = :cid::uuid AND k.status = 'active' AND k.paused_at IS NOT NULL AND k.deleted_at IS NULL
                  AND EXISTS (SELECT 1 FROM package_adjustment a
                              WHERE a.package_id = k.id AND a.kind = 'pause' AND a.reason = :reason
                                AND a.effective_at >= k.paused_at)
                """, Map.of("cid", clientId.toString(), "reason", reason));
    }

    public void archive(UUID clientId, String reason, String note) {
        var p = new HashMap<String, Object>();
        p.put("cid", clientId.toString());
        p.put("reason", reason);
        p.put("note", note);
        jdbc.update("""
                UPDATE client SET status = 'archived', archived_at = now(), archive_reason = :reason, archive_note = :note,
                       paused_at = NULL, paused_until = NULL, membership_status = 'removed',
                       -- Who ended portal access, and when, is kept for a client already removed (20 Nov 2026): archiving
                       -- someone who left the portal themselves used to rewrite it as the trainer's doing, today, and the
                       -- trainer's bell ("left", from removed_by = 'client') lost the notice.
                       removed_at = CASE WHEN membership_status = 'removed' THEN removed_at ELSE now() END,
                       removed_by = CASE WHEN membership_status = 'removed' THEN removed_by ELSE 'trainer' END
                WHERE id = :cid::uuid
                """, p);
    }

    public List<OpenPackage> activePackages(UUID clientId) {
        return jdbc.query("""
                SELECT k.id::text AS id,
                       k.amount - coalesce((SELECT sum(y.amount) FROM payment y WHERE y.package_id = k.id
                                            AND y.deleted_at IS NULL AND y.status IN ('paid', 'write_off')), 0) AS due
                FROM package k WHERE k.client_id = :cid::uuid AND k.status = 'active' AND k.deleted_at IS NULL
                """, Map.of("cid", clientId.toString()),
                (rs, i) -> new OpenPackage(rs.getString("id"), rs.getBigDecimal("due")));
    }

    public void closePackages(List<String> packageIds) {
        if (packageIds.isEmpty()) return;
        jdbc.update("""
                UPDATE package SET status = 'cancelled', closed_at = now() WHERE id = ANY(CAST(:close AS uuid[]))
                """, Map.of("close", packageIds.toArray(String[]::new)));
    }

    /**
     * The irreversible verb, and not the hard delete its own copy warns the
     * trainer about: {@code deleted_at} is the same tombstone every soft
     * delete in this schema uses, so this row — and the payments and packages
     * that point at it — survive for the money book and for GST records.
     * {@code uq_client_phone_live} already excludes {@code deleted_at IS NOT
     * NULL}, so the number needs no separate release. What IS cleared is the
     * contact surface nothing reads historically. {@code name} stays HERE
     * because {@link #erase}, which the delete runs straight after in the same
     * transaction, is what blanks it (since 9 Nov 2026): past payments then
     * read a null {@code clientName}, which the web draws as "Deleted client".
     * {@code status} and its pause/archive columns
     * are left exactly as they were — {@code client_status_dates} ties them
     * together, and touching one without the other would fail that check.
     */
    public void delete(UUID clientId) {
        jdbc.update("""
                UPDATE client SET deleted_at = now(), phone = NULL, date_of_birth = NULL, goal = NULL, goal_why = NULL,
                       goal_target_on = NULL, goal_targets = NULL, goal_set_on = NULL, goal_set_by = NULL,
                       height_cm = NULL, activity_level = NULL, gender = NULL, metadata = NULL,
                       lead_source_detail = NULL, interested_pack_id = NULL, next_follow_up_on = NULL,
                       membership_status = 'removed', removed_at = now(), removed_by = 'trainer'
                WHERE id = :cid::uuid
                """, Map.of("cid", clientId.toString()));
    }

    /**
     * {@code erase_client()} (V1): the trainer's door into {@code erase_clients()}, which checks the client is one the
     * caller coaches in a workspace they are in, then hard-deletes everything personal and wipes the free text on what
     * the money book keeps. {@code SECURITY DEFINER}, so it reaches rows the trainer's policies could not.
     */
    public void erase(UUID clientId) {
        jdbc.queryForObject("SELECT erase_client(:cid::uuid)::text", Map.of("cid", clientId.toString()), String.class);
    }

    /** Throws DuplicateKeyException when uq_client_phone_live says the number was taken meanwhile. */
    /** This trainer's client, erased already — a repeat of the delete that did it (18 Nov 2026). */
    public boolean erasedClientOf(UUID trainerId, UUID clientId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM client
                               WHERE id = :cid::uuid AND trainer_id = :tid::uuid AND erased_at IS NOT NULL)
                """, Map.of("cid", clientId.toString(), "tid", trainerId.toString()), Boolean.class));
    }

    public void unarchive(UUID clientId) {
        jdbc.update("""
                UPDATE client SET status = 'active', archived_at = NULL, archive_reason = NULL, archive_note = NULL,
                       membership_status = 'not_invited', removed_at = NULL, removed_by = NULL,
                       -- The "I have seen it" of the removal being undone goes with it (21 Nov 2026): kept, a client who came
                       -- back and was removed again met the wall already marked seen, without what happened, by whom, when.
                       removed_ack_at = NULL
                WHERE id = :cid::uuid
                """, Map.of("cid", clientId.toString()));
    }

    // ── the lead (V48) ─────────────────────────────────────────────────────────

    /**
     * Whether a pack may be named as what this trainer's lead is interested in: one of their own price-list packs, not
     * removed. A retired pack is allowed — they may have asked about it before it was retired.
     */
    public boolean ownsPack(UUID trainerId, UUID packId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM pack WHERE id = :pid::uuid AND trainer_id = :tid::uuid AND deleted_at IS NULL)
                """, Map.of("pid", packId.toString(), "tid", trainerId.toString()), Boolean.class));
    }

    /** The client's follow-up date, read under the lock a contact write holds. */
    public LocalDate nextFollowUpOn(UUID clientId) {
        return jdbc.queryForObject("SELECT next_follow_up_on FROM client WHERE id = :cid::uuid",
                Map.of("cid", clientId.toString()), LocalDate.class);
    }

    public void setNextFollowUpOn(UUID clientId, LocalDate on) {
        var p = new HashMap<String, Object>();
        p.put("cid", clientId.toString());
        p.put("on", on == null ? null : Date.valueOf(on));
        jdbc.update("UPDATE client SET next_follow_up_on = :on WHERE id = :cid::uuid", p);
    }

    /**
     * A client made by approving a join request came through the join link, and asked about the pack they picked on the
     * page. Only what is still empty: an approval replayed later must not undo a trainer's correction.
     */
    public void stampJoinLead(UUID clientId, UUID packId) {
        var p = new HashMap<String, Object>();
        p.put("cid", clientId.toString());
        p.put("pack", packId == null ? null : packId.toString());
        jdbc.update("""
                UPDATE client SET lead_source = coalesce(lead_source, 'join_link'),
                                  interested_pack_id = coalesce(interested_pack_id, CAST(:pack AS uuid))
                WHERE id = :cid::uuid AND (lead_source IS NULL OR interested_pack_id IS NULL)
                """, p);
    }

    // ── the client file ────────────────────────────────────────────────────────

    /** The goal's line (V54): everything but its wording, which {@link #ownFields} reads. */
    public record GoalLine(String why, String targetOn, String setOn, String setBy, List<UpdateClientRequest.GoalTarget> targets) {}

    public GoalLine goalLine(UUID clientId) {
        var p = Map.of("cid", clientId.toString());
        var targets = jdbc.query("""
                SELECT t->>'key' AS key, (t->>'target')::numeric AS target
                  FROM client, jsonb_array_elements(COALESCE(goal_targets, '[]'::jsonb)) WITH ORDINALITY AS x(t, o)
                 WHERE id = :cid::uuid ORDER BY o""", p,
                (rs, i) -> new UpdateClientRequest.GoalTarget(rs.getString("key"), rs.getBigDecimal("target")));
        return jdbc.queryForObject("""
                SELECT goal_why, goal_target_on::text AS target_on, goal_set_on::text AS set_on, goal_set_by
                  FROM client WHERE id = :cid::uuid""", p,
                (rs, i) -> new GoalLine(rs.getString("goal_why"), rs.getString("target_on"), rs.getString("set_on"),
                        rs.getString("goal_set_by"), targets));
    }

    public OwnFields ownFields(UUID clientId) {
        return jdbc.queryForObject("""
                SELECT date_of_birth::text AS dob, height_cm, activity_level, goal, gender FROM client WHERE id = :cid::uuid
                """, Map.of("cid", clientId.toString()), (rs, i) -> new OwnFields(rs.getString("dob"),
                rs.getBigDecimal("height_cm"), rs.getString("activity_level"), rs.getString("goal"), rs.getString("gender")));
    }

    // ── the L3 summary ─────────────────────────────────────────────────────────

    private static final ClientSummary.Stats NO_SESSIONS = new ClientSummary.Stats(0, null, null, 0);
    private static final ClientSummary.Schedule NO_SCHEDULE = new ClientSummary.Schedule(null, null, null, null);

    /**
     * Every client with their schedule, recurring slots, the one active program and
     * four session aggregates, in four queries whatever the roster size (slots, stats,
     * self-runs, then the rows). The caller holds them in one transaction.
     *
     * @param clientId null for the roster; one id folds into every predicate, so one
     *                 client costs one client's rows
     */
    public List<ClientSummary> summaries(UUID trainerId, List<String> statuses, UUID clientId) {
        var p = new HashMap<String, Object>();
        p.put("tid", trainerId.toString());
        p.put("statuses", statuses);
        p.put("cid", clientId == null ? null : clientId.toString());

        var slots = slotsByClient(p);
        var stats = statsByClient(p);
        var selfRuns = selfRunsByClient(p);

        return jdbc.query("""
                SELECT c.id::text AS id, c.name, c.phone, c.status, c.paused_at, c.paused_until::text AS paused_until,
                       c.archived_at, c.archive_reason, c.archive_note, c.created_at, c.updated_at,
                       c.membership_status, c.client_type, c.gender, c.goal, c.invited_at, c.accepted_at, c.last_portal_seen_at,
                       -- true: a pending invitation past its date; false: a live one; null: none. uq_client_invite_pending
                       -- allows one pending row per client, so this is a single-row lookup on that index.
                       (SELECT i.expires_at <= now() FROM client_invite i
                        WHERE i.client_id = c.id AND i.status = 'pending') AS invite_lapsed,
                       EXISTS (SELECT 1 FROM client_note n
                               WHERE n.client_id = c.id AND n.pinned AND n.deleted_at IS NULL) AS has_pinned_note,
                       cs.client_id IS NOT NULL AS has_schedule,
                       cs.sessions_per_week, cs.session_duration_minutes, cs.delivery_mode,
                       cs.updated_at AS schedule_updated_at,
                       p.id::text AS program_id, p.name AS program_name, p.weeks, p.days,
                       p.start_date::text AS start_date, p.end_date::text AS end_date,
                       c.lead_source, c.lead_source_detail, c.interested_pack_id::text AS interested_pack_id,
                       ip.name AS interested_pack_name, c.next_follow_up_on::text AS next_follow_up_on,
                       lc.created_at AS last_contact_at, lc.outcome AS last_outcome
                FROM client c
                LEFT JOIN client_schedule cs ON cs.client_id = c.id
                -- uq_program_client_active guarantees at most one row here.
                LEFT JOIN program p ON p.client_id = c.id AND p.status = 'active' AND p.deleted_at IS NULL
                LEFT JOIN pack ip ON ip.id = c.interested_pack_id AND ip.deleted_at IS NULL
                -- the newest contact, on idx_lead_contact_client: one index probe per client
                LEFT JOIN LATERAL (SELECT x.created_at, x.outcome FROM lead_contact x
                                   WHERE x.client_id = c.id AND x.deleted_at IS NULL
                                   ORDER BY x.created_at DESC, x.id DESC LIMIT 1) lc ON true
                WHERE c.trainer_id = :tid::uuid AND c.deleted_at IS NULL AND c.status IN (:statuses)
                  AND (CAST(:cid AS uuid) IS NULL OR c.id = CAST(:cid AS uuid))
                ORDER BY lower(c.name), c.id
                """, p, (rs, i) -> {
            String id = rs.getString("id");
            return new ClientSummary(
                    id,
                    rs.getString("name"),
                    rs.getString("phone"),
                    rs.getString("status"),
                    epochOrNull(rs.getTimestamp("paused_at")),
                    rs.getString("paused_until"),
                    epochOrNull(rs.getTimestamp("archived_at")),
                    rs.getString("archive_reason"),
                    rs.getString("archive_note"),
                    rs.getString("membership_status"),
                    rs.getString("client_type"),
                    rs.getBoolean("has_pinned_note"),
                    // Never null on the wire: ensure_client_schedule gives every
                    // client a row, and a missing one (it cannot happen, but a
                    // hand-edited database can) draws as a schedule never set.
                    rs.getBoolean("has_schedule")
                            ? new ClientSummary.Schedule(intOrNull(rs, "sessions_per_week"),
                                                         intOrNull(rs, "session_duration_minutes"),
                                                         rs.getString("delivery_mode"),
                                                         String.valueOf(rs.getTimestamp("schedule_updated_at").getTime()))
                            : NO_SCHEDULE,
                    slots.getOrDefault(id, List.of()),
                    rs.getString("program_id") == null ? null
                            : new ClientSummary.Program(rs.getString("program_id"), rs.getString("program_name"),
                                                        rs.getInt("weeks"), rs.getInt("days"),
                                                        rs.getString("start_date"), rs.getString("end_date")),
                    stats.getOrDefault(id, NO_SESSIONS),
                    rs.getTimestamp("created_at").getTime(),
                    String.valueOf(rs.getTimestamp("updated_at").getTime()),
                    portal(rs, selfRuns.get(id)),
                    rs.getString("gender"),
                    new Lead(rs.getString("lead_source"), rs.getString("lead_source_detail"),
                             rs.getString("interested_pack_name") == null ? null : rs.getString("interested_pack_id"),
                             rs.getString("interested_pack_name"), rs.getString("next_follow_up_on"),
                             epochOrNull(rs.getTimestamp("last_contact_at")), rs.getString("last_outcome")),
                    rs.getString("goal"));
        });
    }

    /**
     * {@code expired} is the one state that is derived: a pending invitation whose date has passed. A client who is
     * {@code not_invited} has no invited or accepted date, whatever the columns still hold from an earlier arrangement.
     */
    private static Portal portal(ResultSet rs, Long lastSelfRunAt) throws SQLException {
        String membership = rs.getString("membership_status");
        Boolean lapsed = (Boolean) rs.getObject("invite_lapsed");
        String state = "invited".equals(membership) && Boolean.TRUE.equals(lapsed) ? "expired" : membership;
        boolean fresh = "not_invited".equals(membership);
        return new Portal(state,
                fresh ? null : epochOrNull(rs.getTimestamp("invited_at")),
                fresh ? null : epochOrNull(rs.getTimestamp("accepted_at")),
                epochOrNull(rs.getTimestamp("last_portal_seen_at")),
                lastSelfRunAt, null);
    }

    /** The end of each client's latest finished self-run workout (R107's other half: the time the trainer does not own). */
    private Map<String, Long> selfRunsByClient(Map<String, Object> p) {
        var out = new HashMap<String, Long>();
        jdbc.query("""
                SELECT s.client_id::text AS client_id, max(coalesce(s.ended_at, s.scheduled_at)) AS at
                FROM scheduled_session s
                JOIN client c ON c.id = s.client_id
                WHERE c.trainer_id = :tid::uuid AND c.deleted_at IS NULL AND c.status IN (:statuses)
                  AND (CAST(:cid AS uuid) IS NULL OR c.id = CAST(:cid AS uuid))
                  AND s.logged_by = 'client' AND s.status = 'done' AND s.deleted_at IS NULL
                GROUP BY s.client_id
                """, p, rs -> {
            out.put(rs.getString("client_id"), rs.getTimestamp("at").getTime());
        });
        return out;
    }

    /**
     * What the file's Access panel adds to the roster's portal block: the live invitation, who removed them, the two
     * per-client overrides with the answer they add up to, and the last three reminders. One client, so a few small
     * lookups rather than a join that would multiply rows.
     */
    public Portal.Extras portalExtras(UUID clientId) {
        var p = Map.of("cid", clientId.toString());
        var row = jdbc.queryForObject("""
                SELECT c.removed_by, c.reminders_excluded, c.portal_show_money, t.clients_see_money,
                       i.id::text AS invite_id, i.expires_at AS invite_expires_at
                FROM client c
                JOIN trainer t ON t.id = c.trainer_id
                LEFT JOIN client_invite i ON i.client_id = c.id AND i.status = 'pending'
                WHERE c.id = :cid::uuid
                """, p, (rs, n) -> {
            Boolean override = (Boolean) rs.getObject("portal_show_money");
            return new Portal.Extras(rs.getString("invite_id"), epochOrNull(rs.getTimestamp("invite_expires_at")),
                    rs.getString("removed_by"), rs.getBoolean("reminders_excluded"),
                    override != null ? override : rs.getBoolean("clients_see_money"), override, List.of());
        });
        var reminders = jdbc.query("""
                SELECT session_id::text AS session_id, whatsapp_status, whatsapp_skip_reason, whatsapp_error, whatsapp_sent_at
                FROM client_notification
                WHERE client_id = :cid::uuid AND kind = 'reminder' AND deleted_at IS NULL
                ORDER BY at DESC, id DESC LIMIT 3
                """, p, (rs, n) -> new Portal.Reminder(rs.getString("session_id"), rs.getString("whatsapp_status"),
                rs.getString("whatsapp_skip_reason"), rs.getString("whatsapp_error"),
                epochOrNull(rs.getTimestamp("whatsapp_sent_at"))));
        return new Portal.Extras(row.inviteId(), row.inviteExpiresAt(), row.removedBy(), row.remindersExcluded(),
                row.showMoney(), row.showMoneyOverride(), reminders);
    }

    private Map<String, List<ClientSummary.Slot>> slotsByClient(Map<String, Object> p) {
        var out = new HashMap<String, List<ClientSummary.Slot>>();
        jdbc.query("""
                SELECT s.client_id::text AS client_id, s.id::text AS id, s.weekday,
                       to_char(s.start_time, 'HH24:MI') AS start_hm, s.program_day, s.duration_minutes, s.delivery_mode
                FROM client_schedule_slot s
                JOIN client c ON c.id = s.client_id
                WHERE c.trainer_id = :tid::uuid AND c.deleted_at IS NULL AND c.status IN (:statuses)
                  AND (CAST(:cid AS uuid) IS NULL OR c.id = CAST(:cid AS uuid))
                  AND s.deleted_at IS NULL
                ORDER BY s.weekday, s.start_time, s.id
                """, p, rs -> {
            out.computeIfAbsent(rs.getString("client_id"), k -> new ArrayList<>()).add(new ClientSummary.Slot(
                    rs.getString("id"), rs.getInt("weekday"), rs.getString("start_hm"),
                    intOrNull(rs, "program_day"), intOrNull(rs, "duration_minutes"), rs.getString("delivery_mode")));
        });
        return out;
    }

    /**
     * One grouped pass over the roster's sessions, on idx_scheduled_session_client.
     *
     * <p>Filtered by the CLIENT being this trainer's, not by the session's
     * {@code trainer_id}: a reassigned client's logged sessions keep their original
     * coach, and "sessions done" is about the client's history, not about who ran
     * each one.
     *
     * <p>The streak counts no-shows from the newest settled session backwards and
     * stops at the first delivered one. Cancelled sessions and past sessions nobody
     * marked are not settled and say nothing either way, so they are left out.
     */
    private Map<String, ClientSummary.Stats> statsByClient(Map<String, Object> p) {
        var out = new HashMap<String, ClientSummary.Stats>();
        jdbc.query("""
                WITH roster AS (
                    SELECT id FROM client
                    WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND status IN (:statuses)
                      AND (CAST(:cid AS uuid) IS NULL OR id = CAST(:cid AS uuid))
                ),
                agg AS (
                    SELECT s.client_id,
                           count(*) FILTER (WHERE s.status = 'done') AS done,
                           max(s.scheduled_at) FILTER (WHERE s.status = 'done') AS last_done,
                           min(s.scheduled_at) FILTER (WHERE s.status = 'scheduled' AND s.scheduled_at >= now()) AS next_at
                    FROM scheduled_session s
                    WHERE s.client_id IN (SELECT id FROM roster) AND s.deleted_at IS NULL
                      AND s.logged_by = 'trainer'   -- R107: a self-run is not a delivered session and must not hide a quiet client
                    GROUP BY s.client_id
                ),
                settled AS (
                    SELECT s.client_id, s.status,
                           count(*) FILTER (WHERE s.status = 'done')
                               OVER (PARTITION BY s.client_id ORDER BY s.scheduled_at DESC, s.id DESC) AS done_since
                    FROM scheduled_session s
                    WHERE s.client_id IN (SELECT id FROM roster) AND s.deleted_at IS NULL AND s.logged_by = 'trainer'   -- R107
                      AND s.status IN ('done', 'no_show') AND s.scheduled_at < now()
                ),
                streak AS (
                    SELECT client_id, count(*) AS missed FROM settled WHERE done_since = 0 GROUP BY client_id
                )
                SELECT a.client_id::text AS client_id, a.done, a.last_done, a.next_at,
                       coalesce(st.missed, 0) AS missed
                FROM agg a LEFT JOIN streak st ON st.client_id = a.client_id
                """, p, rs -> {
            out.put(rs.getString("client_id"), new ClientSummary.Stats(
                    rs.getInt("done"),
                    epochOrNull(rs.getTimestamp("last_done")),
                    epochOrNull(rs.getTimestamp("next_at")),
                    rs.getInt("missed")));
        });
        return out;
    }


    // ── helpers ────────────────────────────────────────────────────────────────

    static Map<String, Object> params(UUID trainerId, UUID clientId) {
        var p = new HashMap<String, Object>();
        p.put("tid", trainerId.toString());
        p.put("cid", clientId.toString());
        return p;
    }

    /** {@code Map.of} refuses nulls, and an open-ended pause is one. */
    private static Map<String, Object> until(UUID clientId, LocalDate until) {
        var p = new HashMap<String, Object>();
        p.put("cid", clientId.toString());
        p.put("until", until == null ? null : Date.valueOf(until));
        return p;
    }

    static Integer intOrNull(ResultSet rs, String column) throws SQLException {
        int v = rs.getInt(column);
        return rs.wasNull() ? null : v;
    }

    private static Long epochOrNull(Timestamp ts) {
        return ts == null ? null : ts.getTime();
    }
}
