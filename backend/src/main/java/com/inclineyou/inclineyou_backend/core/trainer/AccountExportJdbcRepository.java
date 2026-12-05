package com.inclineyou.inclineyou_backend.core.trainer;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The SQL behind "Download everything" (5 Dec 2026): one query per file of the trainer's export.
 *
 * <p>Every query is filtered by {@code trainer_id} (directly, or through the row that owns it — a set through its
 * session, a workout's movement through its workout). RLS narrows that further to the workspace the request is in,
 * so on a real request the file is the open workspace's book; the test suite runs as the owner and relies on the
 * {@code trainer_id} filters alone, which is why none of them may be left out.
 *
 * <p>The columns are chosen, not {@code *}: a client's name beside each row, so the sheets read on their own; the ids
 * kept so they can be joined; and nothing that is a credential ({@code client_invite.token_hash},
 * {@code trainer.fcm_token}) or plumbing ({@code tenant_id}). A deleted client's money stays as amounts and dates
 * (tax law), so their name is written as "Deleted client", the words the web uses.
 */
@Repository
@RequiredArgsConstructor
public class AccountExportJdbcRepository {

    /** One file of the export: its name, what it holds (for the README), and its query, which takes {@code :tid}. */
    public record Sheet(String file, String about, String sql) {}

    private static final String CLIENT = "COALESCE(c.name, 'Deleted client') AS client";

    public static final List<Sheet> SHEETS = List.of(
            new Sheet("profile.csv", "Your profile: name, number, headline, bio, certifications, experience, specialities, languages, how you work and your links.", """
                    SELECT tr.name, au.phone, tr.email, tr.gender, tr.timezone, tr.setup_completed_at, tr.created_at,
                           tr.session_reminders, tr.reminder_timing, tr.clients_see_money,
                           tb.headline, tb.bio, tb.city, tb.gym_name, tb.training_modes, tb.service_areas, tb.map_link,
                           tb.online_platform, tb.online_anywhere, tb.experience_band, tb.coaching_since, tb.show_since_year,
                           tb.clients_before, tb.coached_places, tb.experience_with, tb.highlights, tb.certifications,
                           tb.certification_details, tb.studying_for, tb.studying_expected_on, tb.specialities,
                           tb.speciality_notes, tb.languages, tb.language_levels, tb.intro_video_url, tb.instagram_url,
                           tb.youtube_url, tb.facebook_url, tb.website_url, tb.google_reviews_url, tb.number_on_page, tb.session_minutes
                    FROM trainer tr
                    JOIN app_user au ON au.id = tr.app_user_id
                    LEFT JOIN trainer_business tb ON tb.trainer_id = tr.id
                    WHERE tr.id = :tid
                    """),
            new Sheet("business.csv", "Your business: its name, contact details, address and UPI ID.", """
                    SELECT t.name AS business_name, t.currency, t.timezone, b.tagline, b.phone, b.email, b.address_line1,
                           b.address_line2, b.city, b.state, b.pincode, b.upi_vpa, b.part_payments
                    FROM trainer tr
                    JOIN tenant_member tm ON tm.app_user_id = tr.app_user_id AND tm.deleted_at IS NULL
                    JOIN tenant t ON t.id = tm.tenant_id
                    LEFT JOIN tenant_business b ON b.tenant_id = t.id
                    WHERE tr.id = :tid
                    ORDER BY tm.is_home DESC, t.name
                    """),
            new Sheet("working_hours.csv", "When you coach, day by day (1 = Monday).", """
                    SELECT weekday, start_time, end_time FROM working_hours
                    WHERE trainer_id = :tid AND deleted_at IS NULL ORDER BY weekday, start_time
                    """),
            new Sheet("clients.csv", "Every client and prospect: details, goal, status, where they came from.", """
                    SELECT c.id, c.name, c.phone, c.date_of_birth, c.gender, c.status, c.client_type, c.goal, c.goal_why,
                           c.goal_target_on, c.goal_targets, c.goal_set_on, c.height_cm, c.activity_level, c.lead_source,
                           c.lead_source_detail, ip.name AS interested_pack, c.next_follow_up_on, c.membership_status,
                           c.invited_at, c.accepted_at, c.training_terms_accepted_at, c.paused_at, c.paused_until,
                           c.archived_at, c.archive_reason, c.archive_note, c.created_at
                    FROM client c
                    LEFT JOIN pack ip ON ip.id = c.interested_pack_id
                    WHERE c.trainer_id = :tid AND c.deleted_at IS NULL
                    ORDER BY c.name, c.created_at
                    """),
            new Sheet("client_weekly_plans.csv", "Each client's sessions a week and their length.", """
                    SELECT c.id AS client_id, c.name AS client, s.sessions_per_week, s.session_duration_minutes, s.delivery_mode
                    FROM client_schedule s JOIN client c ON c.id = s.client_id
                    WHERE c.trainer_id = :tid AND c.deleted_at IS NULL ORDER BY c.name
                    """),
            new Sheet("client_weekly_slots.csv", "Each client's standing weekly times (1 = Monday).", """
                    SELECT c.id AS client_id, c.name AS client, s.weekday, s.start_time, s.duration_minutes, s.delivery_mode,
                           s.program_day
                    FROM client_schedule_slot s JOIN client c ON c.id = s.client_id
                    WHERE c.trainer_id = :tid AND c.deleted_at IS NULL AND s.deleted_at IS NULL
                    ORDER BY c.name, s.weekday, s.start_time
                    """),
            new Sheet("client_notes.csv", "Your notes on clients.", """
                    SELECT n.id, c.id AS client_id, c.name AS client, n.body, n.pinned, n.shared_with_client, n.shared_at,
                           n.created_at, n.updated_at
                    FROM client_note n JOIN client c ON c.id = n.client_id
                    WHERE n.trainer_id = :tid AND n.deleted_at IS NULL AND c.deleted_at IS NULL
                    ORDER BY c.name, n.created_at
                    """),
            new Sheet("lead_contacts.csv", "Each call, chat or visit logged with a prospect.", """
                    SELECT l.id, c.id AS client_id, c.name AS client, l.channel, l.outcome, l.note, l.follow_up_on, l.created_at
                    FROM lead_contact l JOIN client c ON c.id = l.client_id
                    WHERE l.trainer_id = :tid AND l.deleted_at IS NULL AND c.deleted_at IS NULL
                    ORDER BY l.created_at
                    """),
            new Sheet("programs.csv", "Your programs and templates, and whose they are.", """
                    SELECT p.id, p.name, c.name AS client, p.origin, p.goal, p.description, p.weeks, p.days, p.status,
                           p.start_date, p.end_date, p.created_at, p.updated_at
                    FROM program p LEFT JOIN client c ON c.id = p.client_id
                    WHERE p.trainer_id = :tid AND p.deleted_at IS NULL AND (c.id IS NULL OR c.deleted_at IS NULL)
                    ORDER BY p.name
                    """),
            new Sheet("program_workouts.csv", "The workouts in each program, by week and day.", """
                    SELECT w.id, w.program_id, p.name AS program, w.week, w.day, w.position, w.name, w.notes
                    FROM workout w LEFT JOIN program p ON p.id = w.program_id
                    WHERE w.trainer_id = :tid AND w.deleted_at IS NULL
                    ORDER BY p.name, w.week, w.day, w.position
                    """),
            new Sheet("program_exercises.csv", "The movements in each workout.", """
                    SELECT we.id, we.workout_id, w.name AS workout, we.position, e.name AS exercise, we.section, we.group_id,
                           we.alternative_of, we.notes
                    FROM workout_exercise we
                    JOIN workout w ON w.id = we.workout_id
                    LEFT JOIN exercise e ON e.id = we.exercise_id
                    WHERE w.trainer_id = :tid AND w.deleted_at IS NULL
                    ORDER BY w.id, we.position
                    """),
            new Sheet("program_sets.csv", "The planned sets of each movement.", """
                    SELECT ws.workout_exercise_id, ws.position, ws.load_kind, ws.load_value, ws.effort_kind, ws.effort_value,
                           ws.rest_seconds, ws.tempo, ws.notes
                    FROM workout_set ws
                    JOIN workout_exercise we ON we.id = ws.workout_exercise_id
                    JOIN workout w ON w.id = we.workout_id
                    WHERE w.trainer_id = :tid AND w.deleted_at IS NULL
                    ORDER BY ws.workout_exercise_id, ws.position
                    """),
            new Sheet("sessions.csv", "Every session in your diary, done, booked, cancelled or missed, and what it cost.", """
                    SELECT s.id, %s, s.scheduled_at, s.duration_minutes, s.status, s.delivery_mode, s.billing, s.price,
                           w.name AS workout, s.logged_by, s.started_at, s.ended_at, s.cancel_reason, s.notes, s.created_at
                    FROM scheduled_session s
                    LEFT JOIN client c ON c.id = s.client_id
                    LEFT JOIN workout w ON w.id = s.workout_id
                    WHERE s.trainer_id = :tid AND s.deleted_at IS NULL
                    ORDER BY s.scheduled_at
                    """.formatted(CLIENT)),
            new Sheet("session_exercises.csv", "The movements done in each session.", """
                    SELECT se.id, se.session_id, s.scheduled_at, e.name AS exercise, se.position, se.source, se.swap_reason,
                           se.removed_at, se.notes
                    FROM session_exercise se
                    JOIN scheduled_session s ON s.id = se.session_id
                    LEFT JOIN exercise e ON e.id = se.exercise_id
                    WHERE s.trainer_id = :tid AND s.deleted_at IS NULL
                    ORDER BY s.scheduled_at, se.position
                    """),
            new Sheet("session_sets.csv", "Every set logged: target, what was done, effort and notes.", """
                    SELECT sl.session_exercise_id, sl.position, sl.planned, sl.load_kind, sl.target_load_value, sl.load_value,
                           sl.effort_kind, sl.target_effort_value, sl.effort_value, sl.rpe, sl.rest_seconds, sl.tempo,
                           sl.notes, sl.done_at, sl.entered_by
                    FROM set_log sl
                    JOIN session_exercise se ON se.id = sl.session_exercise_id
                    JOIN scheduled_session s ON s.id = se.session_id
                    WHERE s.trainer_id = :tid AND s.deleted_at IS NULL
                    ORDER BY s.scheduled_at, se.position, sl.position
                    """),
            new Sheet("session_feedback.csv", "How each session felt, in the client's words.", """
                    SELECT f.session_id, c.name AS client, f.effort, f.note, f.at
                    FROM workout_feedback f JOIN client c ON c.id = f.client_id
                    WHERE c.trainer_id = :tid AND c.deleted_at IS NULL AND f.deleted_at IS NULL
                    ORDER BY f.at
                    """),
            new Sheet("milestones.csv", "Clients' milestones and bests.", """
                    SELECT c.name AS client, m.kind, m.label, m.value, m.at
                    FROM milestone m JOIN client c ON c.id = m.client_id
                    WHERE c.trainer_id = :tid AND c.deleted_at IS NULL AND m.deleted_at IS NULL
                    ORDER BY m.at
                    """),
            new Sheet("client_messages.csv", "Recaps and notes sent to clients on the portal.", """
                    SELECT m.id, c.name AS client, m.kind, m.body, m.session_id, m.at, m.read_at
                    FROM client_message m JOIN client c ON c.id = m.client_id
                    WHERE m.trainer_id = :tid AND m.deleted_at IS NULL AND c.deleted_at IS NULL
                    ORDER BY m.at
                    """),
            new Sheet("assessment_templates.csv", "Your assessment forms: measurements and questions.", """
                    SELECT id, name, description, measurements, questions, system_key, client_can_start, created_at
                    FROM assessment_template
                    WHERE trainer_id = :tid AND deleted_at IS NULL ORDER BY name
                    """),
            new Sheet("assessments.csv", "Every assessment, with its readings and answers.", """
                    SELECT a.id, c.name AS client, a.name, a.due_on, a.sent_at, a.completed_at, a.read_at, a.entered_by,
                           a.readings, a.answers, a.created_at
                    FROM assessment a JOIN client c ON c.id = a.client_id
                    WHERE a.trainer_id = :tid AND a.deleted_at IS NULL AND c.deleted_at IS NULL
                    ORDER BY a.due_on, a.created_at
                    """),
            new Sheet("assessment_cycles.csv", "How often each client is measured, and when next.", """
                    SELECT c.name AS client, t.name AS template, s.interval_days, s.next_due_on, s.send_to_client, s.ended_at
                    FROM assessment_schedule s
                    JOIN client c ON c.id = s.client_id
                    LEFT JOIN assessment_template t ON t.id = s.template_id
                    WHERE s.trainer_id = :tid AND s.deleted_at IS NULL AND c.deleted_at IS NULL
                    ORDER BY c.name
                    """),
            new Sheet("price_list.csv", "Your packs and prices.", """
                    SELECT id, name, service, basis, sessions, amount, currency, validity_days, status, owner,
                           trainer_share_percent, trainer_share_amount, created_at
                    FROM pack WHERE trainer_id = :tid AND deleted_at IS NULL ORDER BY order_index, name
                    """),
            new Sheet("packages.csv", "Every pack sold to a client: sessions, price, dates and status.", """
                    SELECT p.id, %s, p.name, p.service, p.basis, p.sessions_total, p.sessions_remaining, p.amount,
                           p.discount_amount, p.currency, p.start_date, p.end_date, p.due_date, p.status, p.paused_at,
                           p.paused_days, p.closed_at, p.session_id AS single_session_id, p.trainer_share_percent,
                           p.trainer_share_amount, p.created_at
                    FROM package p LEFT JOIN client c ON c.id = p.client_id
                    WHERE p.trainer_id = :tid AND p.deleted_at IS NULL
                    ORDER BY p.created_at
                    """.formatted(CLIENT)),
            new Sheet("package_changes.csv", "Each charge, pause, extension and correction on a pack.", """
                    SELECT a.package_id, %s, a.kind, a.days, a.sessions, a.session_id, a.reason, a.effective_at, a.due_date,
                           a.previous_due_date, a.reversed_at, a.created_at
                    FROM package_adjustment a LEFT JOIN client c ON c.id = a.client_id
                    WHERE a.trainer_id = :tid
                    ORDER BY a.created_at
                    """.formatted(CLIENT)),
            new Sheet("payments.csv", "Every payment: amount, method, who collected it, and its status.", """
                    SELECT p.id, %s, pk.name AS package, p.amount, p.currency, p.status, p.collected_by, p.method,
                           p.reference, p.book_at, p.paid_at, p.written_off_at, p.refunded_at, p.note, p.created_at
                    FROM payment p
                    LEFT JOIN client c ON c.id = p.client_id
                    LEFT JOIN package pk ON pk.id = p.package_id
                    WHERE p.trainer_id = :tid AND p.deleted_at IS NULL
                    ORDER BY p.book_at
                    """.formatted(CLIENT)),
            new Sheet("payment_claims.csv", "Payments clients reported with \"I've paid\", and what you decided.", """
                    SELECT pc.id, %s, pc.amount, pc.currency, pc.paid_on, pc.reference, pc.note, pc.collector, pc.status,
                           pc.payment_id, pc.decided_at, pc.decline_reason, pc.created_at
                    FROM payment_claim pc LEFT JOIN client c ON c.id = pc.client_id
                    WHERE pc.trainer_id = :tid AND pc.deleted_at IS NULL
                    ORDER BY pc.created_at
                    """.formatted(CLIENT)),
            new Sheet("gym_terms.csv", "Your deals with gyms.", """
                    SELECT gym_name, base_kind, base_amount, currency, starts_month, ends_month, note, created_at
                    FROM gym_arrangement WHERE trainer_id = :tid AND deleted_at IS NULL ORDER BY starts_month
                    """),
            new Sheet("gym_payouts.csv", "Money a gym paid you.", """
                    SELECT gym_name, amount, currency, method, reference, note, received_at
                    FROM trainer_payout WHERE trainer_id = :tid AND deleted_at IS NULL ORDER BY received_at
                    """),
            new Sheet("custom_exercises.csv", "Exercises you added to the library.", """
                    SELECT id, name, muscle_group, body_part, equipment, level, movement_pattern, log_type, description,
                           form_cues, secondary_targets, created_at
                    FROM exercise WHERE trainer_id = :tid AND deleted_at IS NULL ORDER BY name
                    """),
            new Sheet("favourite_exercises.csv", "Exercises you starred.", """
                    SELECT e.name AS exercise, te.created_at
                    FROM trainer_exercise te JOIN exercise e ON e.id = te.exercise_id
                    WHERE te.trainer_id = :tid AND te.deleted_at IS NULL AND te.is_favourite
                    ORDER BY e.name
                    """),
            new Sheet("whatsapp_messages.csv", "Every reminder and nudge you opened in WhatsApp, with its words.", """
                    SELECT n.sent_at, %s, n.reason, n.template, n.channel, n.message
                    FROM nudge_log n LEFT JOIN client c ON c.id = n.client_id
                    WHERE n.trainer_id = :tid
                    ORDER BY n.sent_at
                    """.formatted(CLIENT)),
            new Sheet("message_wording.csv", "Your own wording for the message library.", """
                    SELECT template, body, updated_at FROM nudge_template WHERE trainer_id = :tid ORDER BY template
                    """),
            new Sheet("client_invites.csv", "Portal invites you sent, and what became of them.", """
                    SELECT ci.id, %s, ci.phone, ci.status, ci.expires_at, ci.accepted_at, ci.declined_at, ci.decline_reason,
                           ci.revoked_at, ci.revoked_reason, ci.created_at
                    FROM client_invite ci LEFT JOIN client c ON c.id = ci.client_id
                    WHERE ci.trainer_id = :tid
                    ORDER BY ci.created_at
                    """.formatted(CLIENT)),
            new Sheet("join_link.csv", "Your join page's settings.", """
                    SELECT slug, taking_joins, show_prices, welcome_line, welcome_message, questions, pack_ids, allow_no_plan,
                           created_at
                    FROM join_link WHERE trainer_id = :tid
                    """),
            new Sheet("join_requests.csv", "People who asked to join through your link.", """
                    SELECT jr.id, jr.status, jr.name, jr.phone, jr.email, jr.date_of_birth, jr.gender, pk.name AS pack,
                           jr.answers, jr.whatsapp_reminders, jr.phone_verified_at, jr.decided_at, jr.created_at
                    FROM join_request jr LEFT JOIN pack pk ON pk.id = jr.pack_id
                    WHERE jr.trainer_id = :tid
                    ORDER BY jr.created_at
                    """)
    );

    /** Receives one sheet's column names, then each row, positioned on the result set. */
    public interface Rows {
        void header(List<String> columns) throws IOException;

        void row(ResultSet rs, int columns) throws SQLException, IOException;
    }

    private final NamedParameterJdbcTemplate jdbc;

    /**
     * Streams one sheet to {@code out}; the header is written even when there are no rows, so an empty sheet still
     * says what it would hold. A few thousand rows for a solo trainer's years, so the driver's default fetch is fine.
     */
    public void read(Sheet sheet, UUID trainerId, Rows out) {
        jdbc.query(sheet.sql(), Map.of("tid", trainerId), (ResultSet rs) -> {
            try {
                var md = rs.getMetaData();
                int cols = md.getColumnCount();
                var names = new ArrayList<String>(cols);
                for (int i = 1; i <= cols; i++) names.add(md.getColumnLabel(i));
                out.header(names);
                while (rs.next()) out.row(rs, cols);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            return null;
        });
    }
}
