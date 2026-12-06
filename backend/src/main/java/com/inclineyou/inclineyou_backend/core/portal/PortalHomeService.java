package com.inclineyou.inclineyou_backend.core.portal;

import com.inclineyou.inclineyou_backend.shared.util.WhatsAppLink;
import com.inclineyou.inclineyou_backend.core.portal.PortalHomeJdbcRepository.SessionRow;
import com.inclineyou.inclineyou_backend.core.portal.dto.PortalHome;
import com.inclineyou.inclineyou_backend.core.portal.dto.PortalRules;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * {@code GET /v1/portal/home} — one hero, and the rule for which (api-contract 1.2, S-02).
 *
 * <ol>
 *   <li><b>session</b> — the trainer has a session with this client today (their time zone) that has not ended. Never a Start: the
 *       trainer logs a booked session.</li>
 *   <li><b>rest</b> — a session of either kind was finished today, or today's booked session has come and gone unmarked.</li>
 *   <li><b>selfRun</b> — an active program with a next day that is not done and not booked to the trainer this week.</li>
 *   <li><b>rest</b> again — a program with nothing left in it this cycle; or no program but a session ahead.</li>
 *   <li><b>empty</b> — nothing yet: the trainer's greeting and their WhatsApp button.</li>
 * </ol>
 * Everything is a read over the client's own rows, so the cost is a handful of indexed queries and none per card.
 */
@Service
@RequiredArgsConstructor
public class PortalHomeService {

    static final String DEFAULT_ZONE = "Asia/Kolkata";
    private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("EEE d MMM, h:mm a", Locale.ENGLISH);

    private final PortalHomeJdbcRepository repo;
    private final PortalPlanJdbcRepository plans;
    private final PortalJdbcRepository portal;
    private final PortalAccess access;

    public PortalHome home(String phone) {
        UUID client = access.clientId(phone);
        JsonNode wall = portal.wall(phone).orElseThrow();
        JsonNode trainer = wall.path("trainer");
        String trainerName = text(trainer, "name");
        String zoneId = text(wall.path("my_details"), "timezone") == null ? DEFAULT_ZONE : text(wall.path("my_details"), "timezone");
        ZoneId zone = zone(zoneId);

        Instant now = Instant.now();
        LocalDate today = LocalDate.now(zone);
        Instant dayStart = today.atStartOfDay(zone).toInstant();
        Instant dayEnd = today.plusDays(1).atStartOfDay(zone).toInstant();
        String gym = text(trainer, "gym_name");
        var rules = portal.rules(client);
        // the session card drafts "can we move it" to this number; null when the trainer turned WhatsApp off (V63)
        String wa = rules.whatsapp() ? text(trainer, "phone") : null;

        var hero = hero(client, rules, now, dayStart, dayEnd, zone, gym, wa, trainerName);
        var lastDone = repo.lastDone(client);
        PortalHome.LastRecap recap = lastDone.map(d -> {
            var t = repo.totals(client, d.id());
            return new PortalHome.LastRecap(d.id(), d.at().toEpochMilli(), t.setsDone(), t.volumeKg(),
                    repo.newBests(client, d.id(), d.at()), repo.recapMessage(client, d.id()).orElse(null));
        }).orElse(null);

        return new PortalHome("active", new PortalHome.Trainer(trainerName), now.toEpochMilli(), zoneId, hero,
                repo.latestMessage(client, trainerName).orElse(null), repo.activePackage(client).orElse(null), recap,
                repo.recentMilestone(client, now).orElse(null), repo.assessments(client, today).orElse(null),
                portal.unreadNotices(client), recap != null);
    }

    private PortalHome.Hero hero(UUID client, PortalRules rules, Instant now, Instant dayStart, Instant dayEnd, ZoneId zone, String gym, String wa,
                                 String trainerName) {
        // With booked sessions hidden (V63) a session today still makes it a rest day for the client's own workout — the trainer
        // runs that day — but no card and no next session says when.
        var today = repo.todaySession(client, now, dayStart, dayEnd);
        if (today.isPresent()) {
            return rules.sessions() ? new PortalHome.Hero("session", card(today.get(), zone, gym, wa, trainerName), null, null, null)
                    : new PortalHome.Hero("rest", null, null, null, null);
        }

        boolean rested = repo.finishedToday(client, dayStart, dayEnd) || repo.bookedTodayAndPast(client, now, dayStart, dayEnd);
        var next = rules.sessions() ? repo.nextSession(client, now).map(s -> card(s, zone, gym, wa, trainerName)).orElse(null) : null;
        if (rested) return new PortalHome.Hero("rest", null, null, null, next);

        // Logging their own workouts switched off (V63): no self-run day is offered.
        if (rules.selfLog() && repo.hasActiveProgram(client)) {
            // The plan's first open place — the arc's own reading, so Home and the plan screen agree, and a repeat week counts (21 Nov 2026).
            var day = plans.currentProgram(client).filter(pr -> "active".equals(pr.status()))
                    // ...in the current week or later (22 Nov 2026) — `PortalPlanService.firstOpen`, the one copy of the rule.
                    .flatMap(pr -> PortalPlanService.firstOpen(plans.days(client, pr.id(), now), PortalPlanService.weekNow(pr, zone)))
                    .flatMap(d -> repo.programDay(client, d.workoutId(), d.week(), d.day()));
            if (day.isPresent()) {
                var resume = repo.resumable(client, day.get().id(), zone.getId()).map(PortalHome.Resume::new).orElse(null);
                return new PortalHome.Hero("selfRun", null, day.get(), resume, null);
            }
            return new PortalHome.Hero("rest", null, null, null, next);   // nothing left in this cycle
        }
        if (!rules.selfLog() && repo.hasActiveProgram(client)) return new PortalHome.Hero("rest", null, null, null, next);
        return next != null ? new PortalHome.Hero("rest", null, null, null, next) : new PortalHome.Hero("empty", null, null, null, null);
    }

    /** {@code wa} is the trainer's phone (any formatting), or null when there is none and the card gets no link. */
    static PortalHome.SessionCard card(SessionRow s, ZoneId zone, String gym, String wa, String trainerName) {
        boolean inPerson = s.mode() == null || "in_person".equals(s.mode());
        String when = WHEN.format(Instant.ofEpochMilli(s.scheduledAt()).atZone(zone)).replace("AM", "am").replace("PM", "pm");
        String first = trainerName == null ? "" : " " + trainerName.split(" ")[0];
        String draft = "Hi" + first + ", can we move my session on " + when + "?";
        String url = whatsapp(wa) == null ? null : WhatsAppLink.withText(wa, draft);
        return new PortalHome.SessionCard(s.id(), s.scheduledAt(), s.durationMinutes(), s.mode(), inPerson ? gym : null, s.workoutName(), url);
    }

    static ZoneId zone(String id) {
        try {
            return ZoneId.of(id);
        } catch (Exception e) {
            return ZoneId.of(DEFAULT_ZONE);
        }
    }

    static String whatsapp(String phone) {
        if (phone == null) return null;
        String digits = phone.replaceAll("\\D", "");
        return digits.isEmpty() ? null : "https://wa.me/" + digits;
    }

    static String text(JsonNode n, String key) {
        JsonNode v = n.path(key);
        return v.isString() && !v.asString().isBlank() ? v.asString() : null;
    }
}
