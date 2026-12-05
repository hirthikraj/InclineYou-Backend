package com.inclineyou.inclineyou_backend.core.session;

import com.inclineyou.inclineyou_backend.core.session.dto.SessionPrep;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/** All SQL behind an upcoming session's preparation (V64): confirmation, session-only targets and the checklist. */
@Repository
@RequiredArgsConstructor
public class SessionPrepJdbcRepository {

    private final NamedParameterJdbcTemplate jdbc;

    /** The session, if it is this trainer's, locked for the write that follows. */
    public record Head(UUID id, UUID clientId, String status, Timestamp startedAt, UUID workoutId, String loggedBy) {}

    public Optional<Head> lock(UUID trainerId, UUID sessionId) {
        return jdbc.query("""
                SELECT id, client_id, status, started_at, workout_id, logged_by
                FROM scheduled_session
                WHERE id = :sid::uuid AND trainer_id = :tid::uuid AND deleted_at IS NULL
                FOR UPDATE
                """, Map.of("sid", sessionId.toString(), "tid", trainerId.toString()),
                (rs, i) -> new Head(rs.getObject("id", UUID.class), rs.getObject("client_id", UUID.class),
                        rs.getString("status"), rs.getTimestamp("started_at"), rs.getObject("workout_id", UUID.class),
                        rs.getString("logged_by"))).stream().findFirst();
    }

    public SessionPrep read(UUID sessionId) {
        var p = Map.of("sid", sessionId.toString());
        var head = jdbc.queryForMap("SELECT created_at, confirmed_at FROM scheduled_session WHERE id = :sid::uuid", p);
        List<SessionPrep.Target> targets = jdbc.query("""
                SELECT workout_exercise_id::text AS we, load_value FROM session_target
                WHERE session_id = :sid::uuid ORDER BY created_at, workout_exercise_id
                """, p, (rs, i) -> new SessionPrep.Target(rs.getString("we"), rs.getBigDecimal("load_value").stripTrailingZeros().toPlainString()));
        List<SessionPrep.Item> items = jdbc.query("""
                SELECT id::text AS id, body, done_at, created_at FROM session_checklist_item
                WHERE session_id = :sid::uuid ORDER BY created_at, id
                """, p, (rs, i) -> new SessionPrep.Item(rs.getString("id"), rs.getString("body"),
                        ms(rs.getTimestamp("done_at")), rs.getTimestamp("created_at").getTime()));
        return new SessionPrep(((Timestamp) head.get("created_at")).getTime(), ms((Timestamp) head.get("confirmed_at")), targets, items);
    }

    public void confirm(UUID sessionId, boolean confirmed) {
        jdbc.update(confirmed
                        ? "UPDATE scheduled_session SET confirmed_at = coalesce(confirmed_at, now()) WHERE id = :sid::uuid"
                        : "UPDATE scheduled_session SET confirmed_at = NULL WHERE id = :sid::uuid",
                Map.of("sid", sessionId.toString()));
    }

    /** 0 when the movement is not a main kilogram row of this session's workout. */
    public int setTarget(Head s, UUID plannedFrom, BigDecimal load) {
        return jdbc.update("""
                INSERT INTO session_target (session_id, client_id, workout_exercise_id, load_value)
                SELECT :sid::uuid, :cid::uuid, we.id, :load
                FROM workout_exercise we
                WHERE we.id = :we::uuid AND we.workout_id = :wid::uuid AND we.alternative_of IS NULL
                  -- only a kilogram movement has a load to change; a bodyweight or %-of-1RM row is not this route's
                  AND EXISTS (SELECT 1 FROM workout_set ws WHERE ws.workout_exercise_id = we.id AND ws.load_kind = 'weight')
                ON CONFLICT (session_id, workout_exercise_id) DO UPDATE SET load_value = EXCLUDED.load_value
                """, Map.of("sid", s.id().toString(), "cid", s.clientId().toString(), "we", plannedFrom.toString(),
                "wid", s.workoutId().toString(), "load", load));
    }

    public void clearTarget(UUID sessionId, UUID plannedFrom) {
        jdbc.update("DELETE FROM session_target WHERE session_id = :sid::uuid AND workout_exercise_id = :we::uuid",
                Map.of("sid", sessionId.toString(), "we", plannedFrom.toString()));
    }

    public int itemCount(UUID sessionId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM session_checklist_item WHERE session_id = :sid::uuid",
                Map.of("sid", sessionId.toString()), Integer.class);
        return n == null ? 0 : n;
    }

    /** The session an item id already belongs to, if it exists anywhere this connection can see. */
    public Optional<UUID> itemSession(UUID itemId) {
        return jdbc.query("SELECT session_id FROM session_checklist_item WHERE id = :id::uuid",
                Map.of("id", itemId.toString()), (rs, i) -> rs.getObject("session_id", UUID.class)).stream().findFirst();
    }

    public void addItem(Head s, UUID id, String body) {
        jdbc.update("""
                INSERT INTO session_checklist_item (id, session_id, client_id, body)
                VALUES (:id::uuid, :sid::uuid, :cid::uuid, :body)
                ON CONFLICT (id) DO NOTHING
                """, Map.of("id", id.toString(), "sid", s.id().toString(), "cid", s.clientId().toString(), "body", body));
    }

    public int editItem(UUID sessionId, UUID itemId, String body, Boolean done) {
        var sets = new StringBuilder();
        var p = new java.util.HashMap<String, Object>(Map.of("sid", sessionId.toString(), "id", itemId.toString()));
        if (body != null) { sets.append(", body = :body"); p.put("body", body); }
        if (done != null) sets.append(done ? ", done_at = coalesce(done_at, now())" : ", done_at = NULL");
        if (sets.isEmpty()) sets.append(", body = body");
        return jdbc.update("UPDATE session_checklist_item SET " + sets.substring(2)
                + " WHERE id = :id::uuid AND session_id = :sid::uuid", p);
    }

    public int deleteItem(UUID sessionId, UUID itemId) {
        return jdbc.update("DELETE FROM session_checklist_item WHERE id = :id::uuid AND session_id = :sid::uuid",
                Map.of("sid", sessionId.toString(), "id", itemId.toString()));
    }

    private static Long ms(Timestamp t) {
        return t == null ? null : t.getTime();
    }
}
