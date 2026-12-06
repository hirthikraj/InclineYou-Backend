package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.core.allowlist.dto.AllowlistEntry;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * All the SQL for {@code signup_allowlist} (V52). No RLS on it and none on {@code app_user} / {@code trainer}, so these reads
 * work on the bootstrap context sign-in runs under, before anybody has a workspace.
 */
@Repository
@RequiredArgsConstructor
public class AllowlistJdbcRepository {

    private final NamedParameterJdbcTemplate jdbc;

    /** The live row's status for a number — {@code active} or {@code paused} — or empty when the list does not hold it. */
    public Optional<String> statusOf(String phone) {
        return jdbc.queryForList("""
                SELECT status FROM signup_allowlist WHERE phone = :p AND removed_at IS NULL
                """, Map.of("p", phone), String.class).stream().findFirst();
    }

    private static final String SELECT = """
            SELECT a.id, a.phone, a.note, a.status, a.added_by, a.created_at, a.paused_at,
                   acct.role AS account, acct.name AS account_name
            FROM signup_allowlist a
            LEFT JOIN LATERAL (
                SELECT u.role, CASE WHEN t.name IS NULL OR t.name = u.phone THEN NULL ELSE t.name END AS name
                FROM app_user u
                LEFT JOIN trainer t ON t.app_user_id = u.id AND t.deleted_at IS NULL
                WHERE u.phone = a.phone AND u.deleted_at IS NULL
                LIMIT 1
            ) acct ON true
            """;

    private static final RowMapper<AllowlistEntry> ROW = (rs, i) -> new AllowlistEntry(
            rs.getString("id"),
            rs.getString("phone"),
            rs.getString("note"),
            rs.getString("status"),
            rs.getString("added_by"),
            rs.getTimestamp("created_at").toInstant().toEpochMilli(),
            millis(rs.getTimestamp("paused_at")),
            rs.getString("account"),
            rs.getString("account_name"));

    /** Every live row, newest first, optionally narrowed by a fragment of the number or the note, and by status. */
    public List<AllowlistEntry> list(String q, String status) {
        var p = new MapSqlParameterSource()
                .addValue("q", q == null || q.isBlank() ? null : "%" + likeEscaped(q.strip().toLowerCase()) + "%")
                .addValue("pq", phoneFragment(q))
                .addValue("status", status);
        return jdbc.query(SELECT + """
                WHERE a.removed_at IS NULL
                  AND (CAST(:status AS text) IS NULL OR a.status = :status)
                  AND (CAST(:q AS text) IS NULL OR a.phone LIKE :q ESCAPE '\\'
                       OR (CAST(:pq AS text) IS NOT NULL AND a.phone LIKE :pq) OR lower(coalesce(a.note, '')) LIKE :q ESCAPE '\\'
                       OR lower(coalesce(acct.name, '')) LIKE :q ESCAPE '\\')
                ORDER BY a.created_at DESC, a.id
                """, p, ROW);
    }

    /**
     * A number typed the way the add form accepts it — "98401 23456", "98401-23456", "(0)98401" — as the digits the stored
     * {@code +91…} holds, so the search finds what the admin can see. Null when the text is not a number (a note or a name).
     */
    static String phoneFragment(String q) {
        if (q == null || !q.strip().matches("[\\d\\s()+.-]+")) return null;
        String digits = q.replaceAll("\\D", "");
        if (digits.startsWith("0")) digits = digits.substring(1);
        return digits.length() < 3 ? null : "%" + digits + "%";
    }

    /** A typed {@code %} or {@code _} is a character to find, not a wildcard. */
    private static String likeEscaped(String s) {
        return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    public Optional<AllowlistEntry> find(UUID id) {
        return jdbc.query(SELECT + " WHERE a.id = :id AND a.removed_at IS NULL", Map.of("id", id), ROW).stream().findFirst();
    }

    /** Insert a live row; empty when the number already has one (the partial unique index decides, so a race cannot add two). */
    public Optional<UUID> insert(String phone, String note, String addedBy) {
        return jdbc.queryForList("""
                INSERT INTO signup_allowlist (phone, note, added_by) VALUES (:p, :n, :by)
                ON CONFLICT (phone) WHERE removed_at IS NULL DO NOTHING
                RETURNING id
                """, new MapSqlParameterSource().addValue("p", phone).addValue("n", note).addValue("by", addedBy), UUID.class)
                .stream().findFirst();
    }

    public void setStatus(UUID id, String status) {
        jdbc.update("""
                UPDATE signup_allowlist
                SET status = :s, paused_at = CASE WHEN CAST(:s AS text) = 'paused' THEN coalesce(paused_at, now()) END, updated_at = now()
                WHERE id = :id AND removed_at IS NULL
                """, Map.of("id", id, "s", status));
    }

    public void setNote(UUID id, String note) {
        jdbc.update("UPDATE signup_allowlist SET note = :n, updated_at = now() WHERE id = :id AND removed_at IS NULL",
                new MapSqlParameterSource().addValue("id", id).addValue("n", note));
    }

    public void remove(UUID id) {
        jdbc.update("UPDATE signup_allowlist SET removed_at = now(), updated_at = now() WHERE id = :id AND removed_at IS NULL",
                Map.of("id", id));
    }

    /**
     * A trainer changed their number (AccountService): the allowance goes with the person, or their next sign-in on the new
     * number would be refused. The old number's row moves, status and note with it. A live row already on the new number
     * (added ahead, maybe paused) is retired first — otherwise the move was skipped and the trainer's active row stayed on a
     * number nobody uses while the paused one answered ACCESS_PAUSED (code review, 29 Nov 2026).
     *
     * @return whether the old number had a live row to move
     */
    public boolean followPhone(String previous, String next) {
        if (statusOf(previous).isEmpty()) return false;
        jdbc.update("UPDATE signup_allowlist SET removed_at = now(), updated_at = now() WHERE phone = :next AND removed_at IS NULL",
                Map.of("next", next));
        jdbc.update("UPDATE signup_allowlist SET phone = :next, updated_at = now() WHERE phone = :prev AND removed_at IS NULL",
                Map.of("prev", previous, "next", next));
        return true;
    }

    /** Make the number's live row {@code active}, adding one when there is none. */
    public void ensureActive(String phone, String note, String addedBy) {
        if (insert(phone, note, addedBy).isPresent()) return;
        jdbc.update("""
                UPDATE signup_allowlist SET status = 'active', paused_at = NULL, updated_at = now()
                WHERE phone = :p AND removed_at IS NULL
                """, Map.of("p", phone));
    }

    /** The live trainer account on a number, for ending its web sessions when the number is paused or removed. */
    public Optional<UUID> trainerIdFor(String phone) {
        return jdbc.queryForList("""
                SELECT t.id FROM app_user u JOIN trainer t ON t.app_user_id = u.id AND t.deleted_at IS NULL
                WHERE u.phone = :p AND u.deleted_at IS NULL
                """, Map.of("p", phone), UUID.class).stream().findFirst();
    }

    private static Long millis(Timestamp t) {
        return t == null ? null : t.toInstant().toEpochMilli();
    }
}
