package com.inclineyou.inclineyou_backend.core.nudge;

import com.inclineyou.inclineyou_backend.core.nudge.dto.DraftClient;
import com.inclineyou.inclineyou_backend.core.nudge.dto.LoggedDraft;
import com.inclineyou.inclineyou_backend.core.nudge.dto.NewNudgeLog;
import com.inclineyou.inclineyou_backend.core.nudge.dto.NudgeSummary;
import com.inclineyou.inclineyou_backend.shared.wire.Cursor;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * All SQL on {@code nudge_log} and the reads a drafted message is built from. {@code nudge_log} is append-only
 * (a trigger refuses any UPDATE) and a row is never deleted by this API: it is the record that a message was
 * handed to WhatsApp, and the cooldown the queue reads is computed from it. What a message SAYS, and which
 * template needs which figure, is {@link NudgeDraftService}'s.
 */
@Repository
@RequiredArgsConstructor
public class NudgeLogJdbcRepository {

    private final NamedParameterJdbcTemplate jdbc;

    /* ─────────────────────────────────────────────────────────── the history ── */

    /**
     * Messages drafted on or after {@code since}, newest first, on idx_nudge_log_trainer_sent
     * (idx_nudge_log_client_sent with a client). Keyset on (sent_at, id) descending; {@code fetch} is one more than
     * the page so the caller can tell whether there is a next one.
     */
    public List<NudgeSummary> page(UUID trainerId, Instant since, UUID clientId, Cursor after,
                                   boolean withMessage, int fetch) {
        var p = new HashMap<String, Object>();
        p.put("tid", trainerId.toString());
        p.put("from", Timestamp.from(since));
        p.put("limit", fetch);
        var where = new StringBuilder();
        if (clientId != null) {
            p.put("cid", clientId.toString());
            where.append(" AND client_id = :cid::uuid");
        }
        if (after != null) {
            p.put("afterAt", after.keyAsTimestamp());
            p.put("afterId", after.id().toString());
            where.append(" AND (sent_at, id) < (:afterAt, :afterId::uuid)");
        }
        return jdbc.query("""
                SELECT id::text AS id, client_id::text AS client_id, template, reason, sent_at, message, session_id::text AS session_id
                FROM nudge_log
                WHERE trainer_id = :tid::uuid AND sent_at >= :from""" + where + """

                ORDER BY sent_at DESC, id DESC
                LIMIT :limit
                """, p,
                (rs, i) -> new NudgeSummary(
                        rs.getString("id"),
                        rs.getString("client_id"),
                        rs.getString("template"),
                        rs.getString("reason"),
                        rs.getTimestamp("sent_at").getTime(),
                        withMessage ? rs.getString("message") : null,
                        rs.getString("session_id"),
                        Cursor.key(rs.getTimestamp("sent_at"))));
    }

    /** Is this client on this trainer's roster (not deleted)? {@code GET /v1/nudges?clientId=} answers 404 otherwise. */
    public boolean clientIsMine(UUID trainerId, UUID clientId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM client WHERE id = :cid::uuid AND trainer_id = :tid::uuid AND deleted_at IS NULL)
                """, Map.of("cid", clientId.toString(), "tid", trainerId.toString()), Boolean.class));
    }

    /* ──────────────────────────────────────────────────────────── the draft ── */

    /** The client's name and number and the trainer's name; empty when the client is not this trainer's or is deleted. */
    public Optional<DraftClient> draftClient(UUID trainerId, UUID clientId) {
        return jdbc.query("""
                SELECT c.name, c.phone, t.name AS trainer_name, b.upi_vpa
                FROM client c JOIN trainer t ON t.id = :tid::uuid
                LEFT JOIN tenant_business b ON b.tenant_id = c.tenant_id   -- V46: the client pays their workspace's business
                WHERE c.id = :cid::uuid AND c.trainer_id = :tid::uuid AND c.deleted_at IS NULL
                """, Map.of("tid", trainerId.toString(), "cid", clientId.toString()),
                (rs, i) -> new DraftClient(rs.getString("name"), rs.getString("phone"), rs.getString("trainer_name"),
                        rs.getString("upi_vpa")))
                .stream().findFirst();
    }

    /** A row already written under this id — by anyone — so a replay can be answered or refused. */
    public Optional<LoggedDraft> byId(UUID id) {
        return jdbc.query("""
                SELECT trainer_id::text AS tid, client_id::text AS cid, message, sent_at
                FROM nudge_log WHERE id = :id::uuid
                """, Map.of("id", id.toString()),
                (rs, i) -> new LoggedDraft(rs.getString("tid"), rs.getString("cid"), rs.getString("message"),
                        rs.getTimestamp("sent_at").getTime())).stream().findFirst();
    }

    public boolean packageOfClient(UUID trainerId, UUID clientId, UUID packageId) {
        return !jdbc.queryForList("SELECT 1 FROM package WHERE id = :pid::uuid AND client_id = :cid::uuid "
                        + "AND trainer_id = :tid::uuid AND deleted_at IS NULL",
                Map.of("pid", packageId.toString(), "cid", clientId.toString(), "tid", trainerId.toString())).isEmpty();
    }

    /**
     * The status of this client's session, or empty when it is not theirs, is deleted, or is a workout the client
     * ran alone ({@code logged_by = 'client'}, R107: not the trainer's time, so no trainer message is about it).
     */
    public Optional<String> sessionStatus(UUID trainerId, UUID clientId, UUID sessionId) {
        return jdbc.queryForList("SELECT status FROM scheduled_session WHERE id = :sid::uuid AND client_id = :cid::uuid "
                        + "AND trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer'",
                Map.of("sid", sessionId.toString(), "cid", clientId.toString(), "tid", trainerId.toString()),
                String.class).stream().findFirst();
    }

    /**
     * Appends the row and answers the {@code sent_at} the database gave it, as epoch ms; empty when a row with this
     * id already exists. tenant_id is stamped by the trigger. {@code ON CONFLICT DO NOTHING} rather than letting the
     * primary key throw: a second request with the same id (a double tap) waits here for the first to commit, and
     * must then answer that row as a replay, which a failed INSERT could not, because it aborts the transaction.
     */
    public Optional<Long> append(NewNudgeLog log) {
        var p = new HashMap<String, Object>();
        p.put("id", log.id().toString());
        p.put("tid", log.trainerId().toString());
        p.put("cid", log.clientId().toString());
        p.put("reason", log.reason());
        p.put("template", log.template());
        p.put("pid", log.packageId() == null ? null : log.packageId().toString());
        p.put("sid", log.sessionId() == null ? null : log.sessionId().toString());
        p.put("message", log.message());
        return jdbc.query("""
                INSERT INTO nudge_log (id, trainer_id, client_id, reason, template, channel,
                                       package_id, session_id, message)
                VALUES (:id::uuid, :tid::uuid, :cid::uuid, :reason, :template, 'whatsapp_manual',
                        :pid::uuid, :sid::uuid, :message)
                ON CONFLICT (id) DO NOTHING
                RETURNING (extract(epoch FROM sent_at) * 1000)::bigint
                """, p, (rs, i) -> rs.getLong(1)).stream().findFirst();
    }

    /* ─────────────────────────────────────────── the figures a message quotes ── */

    /** No-shows in the last thirty days — the roster's reading of "missed 2+", a count and not a streak. */
    public int noShowsInLast30Days(UUID clientId) {
        Integer n = jdbc.queryForObject("""
                SELECT count(*)::int FROM scheduled_session
                WHERE client_id = :cid::uuid AND status = 'no_show' AND deleted_at IS NULL AND logged_by = 'trainer'   -- R107
                  AND scheduled_at >= now() - interval '30 days'
                """, Map.of("cid", clientId.toString()), Integer.class);
        return n == null ? 0 : n;
    }

    private static final String E1 = "(sl.load_value * (1 + sl.effort_value / 30.0))";

    /**
     * The bests one session set, for {@code {wins}}: a movement whose top set by estimated one-rep max (Epley, the
     * portal's ranking in {@code PortalWorkoutJdbcRepository.newBests}) beats every EARLIER done session's. A first
     * time has nothing to beat, so it is not a best. At most three, the biggest jump first.
     */
    public List<NudgeText.Best> sessionBests(UUID clientId, UUID sessionId) {
        return jdbc.query("""
                WITH me AS (
                    SELECT scheduled_at FROM scheduled_session
                     WHERE id = :s::uuid AND client_id = :c::uuid AND deleted_at IS NULL),
                cur AS (
                    SELECT DISTINCT ON (se.exercise_id) se.exercise_id, sl.load_value, sl.effort_value, %1$s AS e1
                      FROM session_exercise se JOIN set_log sl ON sl.session_exercise_id = se.id
                     WHERE se.session_id = :s::uuid AND se.client_id = :c::uuid AND se.removed_at IS NULL AND sl.done_at IS NOT NULL
                       AND sl.load_kind = 'weight' AND sl.effort_kind = 'reps' AND sl.load_value IS NOT NULL AND sl.effort_value IS NOT NULL
                     ORDER BY se.exercise_id, %1$s DESC),
                prior AS (
                    SELECT se.exercise_id, max(%1$s) AS p1
                      FROM session_exercise se JOIN set_log sl ON sl.session_exercise_id = se.id
                      JOIN scheduled_session s ON s.id = se.session_id, me
                     WHERE se.client_id = :c::uuid AND se.session_id <> :s::uuid AND se.removed_at IS NULL AND s.status = 'done'
                       AND s.deleted_at IS NULL AND s.scheduled_at < me.scheduled_at AND sl.done_at IS NOT NULL
                       AND sl.load_kind = 'weight' AND sl.effort_kind = 'reps' AND sl.load_value IS NOT NULL AND sl.effort_value IS NOT NULL
                       AND se.exercise_id IN (SELECT exercise_id FROM cur)
                     GROUP BY se.exercise_id)
                SELECT e.name, cur.load_value, cur.effort_value
                  FROM cur JOIN prior ON prior.exercise_id = cur.exercise_id JOIN exercise e ON e.id = cur.exercise_id
                 WHERE cur.e1 > prior.p1
                 ORDER BY (cur.e1 - prior.p1) DESC, e.name LIMIT 3""".formatted(E1),
                Map.of("c", clientId.toString(), "s", sessionId.toString()),
                (rs, i) -> new NudgeText.Best(rs.getString("name"), rs.getBigDecimal("load_value"), rs.getBigDecimal("effort_value")));
    }

    /** Sessions delivered, all time — the count the client file's {@code stats.sessionsDone} reports. */
    public int doneSessions(UUID clientId) {
        Integer n = jdbc.queryForObject("""
                SELECT count(*)::int FROM scheduled_session
                WHERE client_id = :cid::uuid AND status = 'done' AND deleted_at IS NULL AND logged_by = 'trainer'   -- R107
                """, Map.of("cid", clientId.toString()), Integer.class);
        return n == null ? 0 : n;
    }

    /**
     * Whole days from the last delivered session to {@code today}, both on the workspace's calendar; null when
     * nothing has ever been delivered ("0 days" would be a lie about somebody who has never had one).
     */
    public Integer daysSinceLastDone(UUID clientId, String zoneId, LocalDate today) {
        return jdbc.queryForObject("""
                SELECT (:today - max((scheduled_at AT TIME ZONE :tz)::date))::int FROM scheduled_session
                WHERE client_id = :cid::uuid AND status = 'done' AND deleted_at IS NULL AND logged_by = 'trainer'   -- R107
                """, Map.of("cid", clientId.toString(), "tz", zoneId, "today", java.sql.Date.valueOf(today)),
                Integer.class);
    }
}
