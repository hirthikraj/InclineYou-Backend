package com.inclineyou.inclineyou_backend.core.payment;

import com.inclineyou.inclineyou_backend.core.payment.dto.ClientEarning;
import com.inclineyou.inclineyou_backend.core.payment.dto.LeadSourceRow;
import com.inclineyou.inclineyou_backend.core.payment.dto.MonthAmounts;
import com.inclineyou.inclineyou_backend.core.payment.dto.PackEndings;
import com.inclineyou.inclineyou_backend.core.payment.dto.PracticeAttendance;
import com.inclineyou.inclineyou_backend.core.payment.dto.PracticeWeek;
import com.inclineyou.inclineyou_backend.core.payment.dto.MonthCount;
import com.inclineyou.inclineyou_backend.core.payment.dto.Retention;
import com.inclineyou.inclineyou_backend.core.payment.dto.SessionMonth;
import com.inclineyou.inclineyou_backend.core.payment.dto.TopClient;
import com.inclineyou.inclineyou_backend.shared.util.Money;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The reads behind {@code GET /v1/reports/practice}: sessions, clients and money grouped by month
 * in the workspace's time zone. The definitions — what "active", "retention" or "billed" mean — are
 * {@link PracticeReportService}'s, written beside the numbers a trainer will quote.
 */
@Repository
@RequiredArgsConstructor
public class PracticeReportJdbcRepository {

    private final NamedParameterJdbcTemplate jdbc;

    /** The span's bounds, in the shapes its queries compare against. */
    public record Span(UUID trainerId, ZoneId zone, Instant from, Instant to, YearMonth first, YearMonth last) {
        Map<String, Object> params() {
            var p = new HashMap<String, Object>();
            p.put("tid", trainerId.toString());
            p.put("tz", zone.getId());
            p.put("fromAt", Timestamp.from(from));
            p.put("toAt", Timestamp.from(to));
            p.put("firstDay", Date.valueOf(first.atDay(1)));
            p.put("endDay", Date.valueOf(last.plusMonths(1).atDay(1)));
            return p;
        }
    }

    public List<SessionMonth> sessionsByMonth(Span s) {
        return jdbc.query("""
                SELECT to_char(scheduled_at AT TIME ZONE :tz, 'YYYY-MM') AS m,
                       count(*) FILTER (WHERE status = 'done') AS delivered,
                       count(*) FILTER (WHERE status = 'no_show') AS no_shows,
                       count(*) FILTER (WHERE status = 'cancelled') AS cancelled,
                       count(DISTINCT client_id) FILTER (WHERE status = 'done') AS active
                FROM scheduled_session
                WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer'   -- R107: delivered trainer sessions only
                  AND scheduled_at >= :fromAt AND scheduled_at < :toAt
                GROUP BY 1
                """, s.params(), (rs, i) -> new SessionMonth(rs.getString("m"), rs.getInt("delivered"),
                rs.getInt("no_shows"), rs.getInt("cancelled"), rs.getInt("active")));
    }

    public List<MonthCount> clientsCreatedByMonth(Span s) {
        return jdbc.query("""
                SELECT to_char(created_at AT TIME ZONE :tz, 'YYYY-MM') AS m, count(*) AS n
                FROM client WHERE trainer_id = :tid::uuid AND deleted_at IS NULL
                  AND status <> 'prospect'   -- 20 Nov 2026: a trial nobody bought after is not a new client, as in retention
                  AND created_at >= :fromAt AND created_at < :toAt GROUP BY 1
                """, s.params(), (rs, i) -> new MonthCount(rs.getString("m"), rs.getInt("n")));
    }

    public List<MonthCount> clientsArchivedByMonth(Span s) {
        return jdbc.query("""
                SELECT to_char(archived_at AT TIME ZONE :tz, 'YYYY-MM') AS m, count(*) AS n
                FROM client WHERE trainer_id = :tid::uuid AND deleted_at IS NULL
                  AND archived_at >= :fromAt AND archived_at < :toAt GROUP BY 1
                """, s.params(), (rs, i) -> new MonthCount(rs.getString("m"), rs.getInt("n")));
    }

    /** Packages billed per month by start_date; {@code a} is the billed sum. */
    public List<MonthAmounts> billedByMonth(Span s) {
        return jdbc.query("""
                SELECT to_char(start_date, 'YYYY-MM') AS m, sum(amount) AS billed
                FROM package WHERE trainer_id = :tid::uuid AND deleted_at IS NULL
                  AND NOT (session_id IS NOT NULL AND status = 'cancelled')   -- 20 Nov 2026: L1's billed, a cancelled single is no sale
                  AND start_date >= :firstDay AND start_date < :endDay GROUP BY 1
                """, s.params(), (rs, i) -> new MonthAmounts(rs.getString("m"), rs.getBigDecimal("billed"), null));
    }

    /**
     * Paid payments per month by paid_at; {@code a} is collected (gross), {@code b} the trainer's part of it LESS the
     * month's refunds by refunded_at — what the trainer kept, the same take-home as {@link MoneySummaryService}
     * (29 Nov 2026, F-13: the Reports and Overview charts showed ₹93k beside an Overview take-home net of a ₹4,500 refund).
     */
    public List<MonthAmounts> collectedByMonth(Span s) {
        return jdbc.query("""
                SELECT m, sum(collected) AS collected, sum(take_home) AS take_home FROM (
                    SELECT to_char(y.paid_at AT TIME ZONE :tz, 'YYYY-MM') AS m, y.amount AS collected,
                           coalesce(sh.share, y.amount) AS take_home
                    FROM payment y LEFT JOIN payment_trainer_share sh ON sh.payment_id = y.id
                    WHERE y.trainer_id = :tid::uuid AND y.deleted_at IS NULL AND y.status = 'paid'
                      AND y.paid_at >= :fromAt AND y.paid_at < :toAt
                    UNION ALL
                    SELECT to_char(y.refunded_at AT TIME ZONE :tz, 'YYYY-MM'), 0, -y.amount
                    FROM payment y
                    WHERE y.trainer_id = :tid::uuid AND y.deleted_at IS NULL AND y.status = 'refund'
                      AND y.refunded_at >= :fromAt AND y.refunded_at < :toAt
                ) x GROUP BY m
                """, s.params(), (rs, i) -> new MonthAmounts(rs.getString("m"), rs.getBigDecimal("collected"),
                rs.getBigDecimal("take_home")));
    }

    /** The books when the span began (created before, not archived before) and how many are still on them at its end. */
    public Retention retention(Span s) {
        return jdbc.queryForObject("""
                SELECT count(*) AS base, count(*) FILTER (WHERE archived_at IS NULL OR archived_at >= :toAt) AS kept
                FROM client WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND status <> 'prospect'
                  AND created_at < :fromAt AND (archived_at IS NULL OR archived_at >= :fromAt)
                """, s.params(), (rs, i) -> new Retention(rs.getLong("base"), rs.getLong("kept")));
    }

    public int clientsWithSessions(Span s) {
        Integer n = jdbc.queryForObject("""
                SELECT count(DISTINCT client_id) FROM scheduled_session
                WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer' AND status = 'done'   -- R107
                  AND scheduled_at >= :fromAt AND scheduled_at < :toAt
                """, s.params(), Integer.class);
        return n == null ? 0 : n;
    }

    public List<TopClient> topClients(Span s) {
        return jdbc.query("""
                SELECT c.id::text AS id, c.name, coalesce(s.n, 0) AS sessions,
                       coalesce(y.collected, 0) AS collected, coalesce(y.yours, 0) AS yours
                FROM client c
                LEFT JOIN (SELECT client_id, count(*) AS n FROM scheduled_session
                           WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer' AND status = 'done'   -- R107
                             AND scheduled_at >= :fromAt AND scheduled_at < :toAt GROUP BY client_id) s ON s.client_id = c.id
                LEFT JOIN (SELECT y.client_id, sum(y.amount) AS collected, sum(coalesce(sh.share, y.amount)) AS yours
                           FROM payment y LEFT JOIN payment_trainer_share sh ON sh.payment_id = y.id
                           WHERE y.trainer_id = :tid::uuid AND y.deleted_at IS NULL AND y.status = 'paid'
                             AND y.paid_at >= :fromAt AND y.paid_at < :toAt GROUP BY y.client_id) y ON y.client_id = c.id
                WHERE c.trainer_id = :tid::uuid AND (s.n > 0 OR y.collected > 0)
                ORDER BY coalesce(y.collected, 0) DESC, coalesce(s.n, 0) DESC, c.id
                LIMIT 10
                """, s.params(), (rs, i) -> new TopClient(rs.getString("id"), rs.getString("name"), rs.getInt("sessions"),
                Money.format(rs.getBigDecimal("collected")), Money.format(rs.getBigDecimal("yours"))));
    }

    /* ── 4 Dec 2026: the Reports page from the reference. Each read below is over its own window, named by the
       caller; none of them changes a figure above. ── */

    private Map<String, Object> window(Span s, Instant from, Instant to) {
        var p = s.params();
        p.put("wFrom", Timestamp.from(from));
        p.put("wTo", Timestamp.from(to));
        return p;
    }

    /** The trainer's part of what gym clients paid, by month (the rest of {@code takeHome} is their own clients'). */
    public List<MonthAmounts> gymTakeHomeByMonth(Span s) {
        return jdbc.query("""
                SELECT to_char(y.paid_at AT TIME ZONE :tz, 'YYYY-MM') AS m, sum(coalesce(sh.share, y.amount)) AS take_home
                FROM payment y JOIN client c ON c.id = y.client_id
                LEFT JOIN payment_trainer_share sh ON sh.payment_id = y.id
                WHERE y.trainer_id = :tid::uuid AND y.deleted_at IS NULL AND y.status = 'paid' AND c.client_type = 'gym'
                  AND y.paid_at >= :fromAt AND y.paid_at < :toAt GROUP BY 1
                """, s.params(), (rs, i) -> new MonthAmounts(rs.getString("m"), rs.getBigDecimal("take_home"), null));
    }

    /** Booked (not cancelled) trainer sessions in [from, to), by ISO weekday and starting hour in the workspace's zone. */
    public List<PracticeWeek.Cell> weekCells(Span s, Instant from, Instant to) {
        return jdbc.query("""
                SELECT extract(isodow FROM scheduled_at AT TIME ZONE :tz)::int AS wd,
                       extract(hour FROM scheduled_at AT TIME ZONE :tz)::int AS hr,
                       count(DISTINCT floor(extract(epoch FROM scheduled_at - CAST(:wFrom AS timestamptz)) / 604800)) AS weeks,
                       count(*) AS n
                FROM scheduled_session
                WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer'   -- R107
                  AND status <> 'cancelled' AND scheduled_at >= :wFrom AND scheduled_at < :wTo
                GROUP BY 1, 2 ORDER BY 1, 2
                """, window(s, from, to), (rs, i) -> new PracticeWeek.Cell(rs.getInt("wd"), rs.getInt("hr"),
                rs.getInt("weeks"), rs.getInt("n")));
    }

    /** Kept, no-shows and client cancels in [from, to), by ISO weekday. */
    public List<PracticeAttendance.Day> attendanceByWeekday(Span s, Instant from, Instant to) {
        return jdbc.query("""
                SELECT extract(isodow FROM scheduled_at AT TIME ZONE :tz)::int AS wd,
                       count(*) FILTER (WHERE status = 'done') AS kept,
                       count(*) FILTER (WHERE status = 'no_show') AS no_shows,
                       count(*) FILTER (WHERE status = 'cancelled' AND cancel_reason = 'client') AS client_cancelled
                FROM scheduled_session
                WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer'   -- R107
                  AND scheduled_at >= :wFrom AND scheduled_at < :wTo
                GROUP BY 1 ORDER BY 1
                """, window(s, from, to), (rs, i) -> new PracticeAttendance.Day(rs.getInt("wd"), rs.getInt("kept"),
                rs.getInt("no_shows"), rs.getInt("client_cancelled")));
    }

    /** Packs that completed or expired in [from, to), and what their clients did next. */
    public PackEndings packEndings(Span s, Instant from, Instant to, int days) {
        return jdbc.queryForObject("""
                SELECT count(*) AS ended,
                       count(*) FILTER (WHERE r.renewed) AS renewed,
                       count(*) FILTER (WHERE NOT r.renewed AND (c.archived_at IS NOT NULL OR c.deleted_at IS NOT NULL)) AS gone
                FROM package p JOIN client c ON c.id = p.client_id
                CROSS JOIN LATERAL (SELECT EXISTS (
                    SELECT 1 FROM package q
                    WHERE q.trainer_id = p.trainer_id AND q.client_id = p.client_id AND q.id <> p.id
                      AND q.deleted_at IS NULL AND q.session_id IS NULL AND q.status NOT IN ('cancelled', 'refunded')
                      AND q.created_at > p.created_at) AS renewed) r
                WHERE p.trainer_id = :tid::uuid AND p.deleted_at IS NULL AND p.session_id IS NULL
                  AND p.status IN ('completed', 'expired') AND p.closed_at >= :wFrom AND p.closed_at < :wTo
                """, window(s, from, to), (rs, i) -> new PackEndings(days, rs.getInt("ended"), rs.getInt("renewed"),
                rs.getInt("gone")));
    }

    /** Clients added in the span (prospects too), by lead source. */
    public List<LeadSourceRow> leadSources(Span s) {
        return jdbc.query("""
                SELECT c.lead_source AS src, count(*) AS clients,
                       count(*) FILTER (WHERE coalesce(x.n, 0) > 0) AS trained,
                       count(*) FILTER (WHERE coalesce(y.collected, 0) > 0) AS paying,
                       coalesce(sum(y.yours), 0) AS earned
                FROM client c
                LEFT JOIN (SELECT client_id, count(*) AS n FROM scheduled_session
                           WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer' AND status = 'done'   -- R107
                             AND scheduled_at >= :fromAt AND scheduled_at < :toAt GROUP BY client_id) x ON x.client_id = c.id
                LEFT JOIN (SELECT y.client_id, sum(y.amount) AS collected, sum(coalesce(sh.share, y.amount)) AS yours
                           FROM payment y LEFT JOIN payment_trainer_share sh ON sh.payment_id = y.id
                           WHERE y.trainer_id = :tid::uuid AND y.deleted_at IS NULL AND y.status = 'paid'
                             AND y.paid_at >= :fromAt AND y.paid_at < :toAt GROUP BY y.client_id) y ON y.client_id = c.id
                WHERE c.trainer_id = :tid::uuid AND c.deleted_at IS NULL
                  AND c.created_at >= :fromAt AND c.created_at < :toAt
                GROUP BY 1 ORDER BY count(*) DESC, 1
                """, s.params(), (rs, i) -> new LeadSourceRow(rs.getString("src"), rs.getInt("clients"),
                rs.getInt("trained"), rs.getInt("paying"), Money.format(rs.getBigDecimal("earned"))));
    }

    /** {@link #topClients} without the cap, with whether each is a gym client. */
    public List<ClientEarning> clientEarnings(Span s) {
        return jdbc.query("""
                SELECT c.id::text AS id, c.name, c.client_type = 'gym' AS gym, coalesce(x.n, 0) AS sessions,
                       coalesce(y.collected, 0) AS collected, coalesce(y.yours, 0) AS yours
                FROM client c
                LEFT JOIN (SELECT client_id, count(*) AS n FROM scheduled_session
                           WHERE trainer_id = :tid::uuid AND deleted_at IS NULL AND logged_by = 'trainer' AND status = 'done'   -- R107
                             AND scheduled_at >= :fromAt AND scheduled_at < :toAt GROUP BY client_id) x ON x.client_id = c.id
                LEFT JOIN (SELECT y.client_id, sum(y.amount) AS collected, sum(coalesce(sh.share, y.amount)) AS yours
                           FROM payment y LEFT JOIN payment_trainer_share sh ON sh.payment_id = y.id
                           WHERE y.trainer_id = :tid::uuid AND y.deleted_at IS NULL AND y.status = 'paid'
                             AND y.paid_at >= :fromAt AND y.paid_at < :toAt GROUP BY y.client_id) y ON y.client_id = c.id
                WHERE c.trainer_id = :tid::uuid AND (x.n > 0 OR y.collected > 0)
                ORDER BY coalesce(y.yours, 0) DESC, coalesce(x.n, 0) DESC, c.id
                """, s.params(), (rs, i) -> new ClientEarning(rs.getString("id"), rs.getString("name"), rs.getBoolean("gym"),
                rs.getInt("sessions"), Money.format(rs.getBigDecimal("collected")), Money.format(rs.getBigDecimal("yours"))));
    }
}
