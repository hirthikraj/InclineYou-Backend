package com.inclineyou.inclineyou_backend.security;

import com.inclineyou.inclineyou_backend.core.auth.token.SessionTokenIssuer;
import com.inclineyou.inclineyou_backend.support.TestAccounts;
import com.inclineyou.inclineyou_backend.support.TestAccounts.CapturingSender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static com.inclineyou.inclineyou_backend.support.TestAccounts.as;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * Insecure direct object references, swept over every route the application serves.
 *
 * <p>The suite connects as the schema owner, so row-level security is OFF here (see {@code application.properties}): what this
 * class proves is the application's own wall — that every route scopes by the caller's {@code trainer_id} (or, on the portal,
 * the client lens) — independently of the database's. {@code TenantIsolationTest} proves the database's wall on its own.
 *
 * <p>The routes are read from Spring at run time, not listed by hand. A route with a path variable this class has no fixture
 * for FAILS {@link #everyRouteIsCovered()}: adding an endpoint means deciding how it is walled, here, in the same change.
 *
 * <p>What passes for "walled": 403 or 404, and nothing in trainer A's workspace changed. 400 does not pass — a body refused
 * before the ownership check proves nothing about the check — so each write route is sent a body that would get past
 * validation (see {@link #bodyFor}).
 */
// The sweeps send several hundred requests from one subject; the ceiling is RateLimitHttpTest's to pin, not this class's.
@SpringBootTest(properties = {"app.otp.resend-ladder-seconds=0", "app.rate-limit.enabled=false"})
@Import(CapturingSender.class)
@Transactional
class IdorSweepTest {

    /** Opened without a session, by design: each is either a bearer secret in the path or a public page. */
    private static final List<String> PUBLIC = List.of("/v1/invites/", "/v1/join/", "/v1/webhooks/", "/v1/auth/otp/", "/health", "/error");

    /**
     * Path variables that are not somebody's row, with the reason. Everything else must resolve to a fixture.
     */
    private static final Map<String, String> NOT_AN_OBJECT = Map.of(
            "/v1/nudge-templates/{name}", "a built-in template's name; the row is always the caller's own override",
            "/v1/programs/certified/{id}", "InclineYou's shelf, the same for every trainer",
            "/v1/portal/exercises/{exerciseId}/alternatives", "a library movement; the answer is about the caller's own plan",
            "/v1/portal/progress/exercises/{exerciseId}", "a library movement; the answer is the caller's own history",
            "/v1/admin/allowlist/{id}", "admin-only, 404 to every non-admin (SignUpGateTest.notAnAdmin)");

    private static final String MARK = "Zq7Secret";   // in every name trainer A owns, so a leak is a substring search

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired CapturingSender sender;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping handlerMapping;

    private MockMvc mvc;
    private TestAccounts accounts;

    private TestAccounts.Trainer a, b;
    private TestAccounts.Client ax, ay, bx;          // A's clients X and Y (both on the portal), and B's client
    private Map<String, UUID> ida, idb, idy, idx;    // fixtures: A's (on client Y), B's, and per-client sets for the portal pass

    @BeforeEach
    void setUp() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        accounts = new TestAccounts(mvc, jdbc, sender);
        a = accounts.trainer(null);
        b = accounts.trainer(null);
        ay = accounts.client(a, "Yamini " + MARK, null);
        ax = accounts.client(a, "Xavier Plain", null);
        bx = accounts.client(b, "Bharat Plain", null);
        ida = seed(a, ay.id(), MARK, true);
        idb = seed(b, bx.id(), "Bee", true);
        idy = ida;
        idx = seed(a, ax.id(), "Ex", false);
    }

    /* ─────────────────────────────────────────────────────────────── the sweeps ── */

    @Test
    @DisplayName("every route with a path variable has an IDOR decision: a fixture, a portal fixture, or a written reason it is not an object")
    void everyRouteIsCovered() {
        List<String> missing = new ArrayList<>();
        for (Route r : routes()) {
            if (r.vars().isEmpty() || isPublic(r.path()) || NOT_AN_OBJECT.containsKey(r.path())) continue;
            for (String v : r.vars()) {
                Map<String, UUID> probe = r.path().startsWith("/v1/portal/") || r.path().startsWith("/v1/me/") ? idy : ida;
                List<String> kinds = kindsFor(r.path(), v);
                if (kinds.isEmpty() || kinds.stream().anyMatch(k -> !k.startsWith("@") && !k.equals("authSession") && !probe.containsKey(k))) {
                    missing.add(r + " {" + v + "}");
                }
            }
        }
        assertThat(missing).as("routes with no IDOR fixture — add one in kindsFor/seed, or a reason in NOT_AN_OBJECT").isEmpty();
    }

    @Test
    @DisplayName("trainer B, with trainer A's ids in the path, gets 403/404 on every trainer route and A's workspace is unchanged")
    void trainerCannotReachAnotherTrainersRows() throws Exception {
        String before = fingerprint(a.tenant());
        Map<String, String> offenders = new TreeMap<>();
        int probed = 0;
        for (Route r : trainerRoutes()) {
            for (Map<String, String> vars : expand(r, ida)) {
                probed++;
                judge(offenders, r, vars, b.token(), bodyFor(r, idb), () -> fingerprint(a.tenant()));
            }
        }
        assertThat(offenders).as("routes that did not refuse another trainer's id").isEmpty();
        assertThat(probed).isGreaterThan(90);
        assertThat(fingerprint(a.tenant())).as("A's workspace after B's sweep").isEqualTo(before);
        mvc.perform(as(MockMvcRequestBuilders.get("/v1/me"), a.token())).andExpect(r -> assertThat(r.getResponse().getStatus()).isEqualTo(200));
    }

    @Test
    @DisplayName("nested ids: B's own parent with A's child (B's session + A's set, B's client + A's note …) is refused too")
    void nestedChildOfAnotherTrainer() throws Exception {
        String before = fingerprint(a.tenant());
        Map<String, String> offenders = new TreeMap<>();
        int probed = 0;
        for (Route r : trainerRoutes()) {
            if (r.vars().size() < 2 || kindsFor(r.path(), r.vars().get(1)).stream().anyMatch(k -> k.startsWith("@"))) continue;
            String parent = r.vars().get(0);
            for (Map<String, String> theirs : expand(r, ida)) {
                for (Map<String, String> mine : expand(r, idb)) {
                    Map<String, String> vars = new LinkedHashMap<>(theirs);
                    vars.put(parent, mine.get(parent));
                    probed++;
                    judge(offenders, r, vars, b.token(), bodyFor(r, idb), () -> fingerprint(a.tenant()));
                }
            }
        }
        assertThat(offenders).isEmpty();
        assertThat(probed).isGreaterThan(10);
        assertThat(fingerprint(a.tenant())).isEqualTo(before);
    }

    @Test
    @DisplayName("lists and reads without an id never carry A's rows to B — not even when B passes A's ids as query parameters")
    void listsDoNotLeak() throws Exception {
        Map<String, String> leaks = new TreeMap<>();
        Map<String, String> params = Map.of("clientId", ay.id().toString(), "sessionId", ida.get("session").toString(),
                "packageId", ida.get("package").toString(), "programId", ida.get("clientProgram").toString(), "q", MARK);
        for (Route r : routes()) {
            if (!r.method().equals("GET") || !r.vars().isEmpty() || isPublic(r.path()) || r.path().startsWith("/v1/portal/")
                    || r.path().startsWith("/v1/me/invites") || r.path().startsWith("/v1/admin/")) continue;
            for (boolean withParams : new boolean[] {false, true}) {
                var req = as(MockMvcRequestBuilders.get(r.path()), b.token());
                if (withParams) params.forEach(req::param);
                MvcResult res = mvc.perform(req).andReturn();
                String body = res.getResponse().getContentAsString();
                if (body.contains(MARK) || body.contains(a.id().toString()) || body.contains(ay.id().toString())
                        || body.contains(ay.phone().substring(3))) {
                    leaks.put(r + (withParams ? " ?" + params.keySet() : ""), res.getResponse().getStatus() + " " + snippet(res));
                }
            }
        }
        assertThat(leaks).as("B's reads that carried A's data").isEmpty();
    }

    @Test
    @DisplayName("A's ids in B's request bodies — booking, selling, applying, assessing, messaging — are refused, and A's rows are unchanged")
    void foreignIdsInBodies() throws Exception {
        String before = fingerprint(a.tenant());
        long at = java.time.Instant.now().plus(3, java.time.temporal.ChronoUnit.DAYS).truncatedTo(java.time.temporal.ChronoUnit.HOURS).toEpochMilli();
        record Case(String method, String path, String body) {}
        List<Case> cases = List.of(
                new Case("POST", "/v1/sessions", "{\"id\":\"" + UUID.randomUUID() + "\",\"clientId\":\"" + ay.id() + "\",\"scheduledAt\":" + at + "}"),
                new Case("POST", "/v1/sessions", "{\"id\":\"" + UUID.randomUUID() + "\",\"clientId\":\"" + bx.id() + "\",\"scheduledAt\":" + at
                        + ",\"workoutId\":\"" + ida.get("workout") + "\"}"),
                new Case("POST", "/v1/assessments", "{\"id\":\"" + UUID.randomUUID() + "\",\"clientId\":\"" + ay.id() + "\",\"templateId\":\"" + idb.get("assessmentTemplate") + "\"}"),
                new Case("POST", "/v1/assessments", "{\"id\":\"" + UUID.randomUUID() + "\",\"clientId\":\"" + bx.id() + "\",\"templateId\":\"" + ida.get("assessmentTemplate") + "\"}"),
                new Case("POST", "/v1/assessment-schedules", "{\"id\":\"" + UUID.randomUUID() + "\",\"clientId\":\"" + bx.id() + "\",\"templateId\":\"" + ida.get("assessmentTemplate") + "\",\"intervalDays\":14}"),
                new Case("POST", "/v1/programs/" + idb.get("program") + "/apply", "{\"clientId\":\"" + ay.id() + "\"}"),
                new Case("POST", "/v1/programs/" + ida.get("program") + "/apply", "{\"clientId\":\"" + bx.id() + "\"}"),
                new Case("POST", "/v1/clients/" + bx.id() + "/packages", "{\"id\":\"" + UUID.randomUUID() + "\",\"packId\":\"" + ida.get("pack") + "\"}"),
                new Case("POST", "/v1/clients/" + bx.id() + "/packages", "{\"id\":\"" + UUID.randomUUID() + "\",\"packId\":\"" + idb.get("pack")
                        + "\",\"chargeSessionIds\":[\"" + ida.get("session") + "\"]}"),
                new Case("POST", "/v1/clients/" + bx.id() + "/messages", "{\"id\":\"" + UUID.randomUUID() + "\",\"body\":\"hi\",\"sessionId\":\"" + ida.get("session") + "\"}"),
                new Case("POST", "/v1/sessions/" + idb.get("session") + "/exercises", "{\"id\":\"" + UUID.randomUUID() + "\",\"exerciseId\":\"" + ida.get("exercise") + "\"}"),
                new Case("POST", "/v1/sessions/done", "{\"sessionIds\":[\"" + ida.get("session") + "\"]}"),
                new Case("POST", "/v1/sessions/cancel", "{\"sessionIds\":[\"" + ida.get("session") + "\"]}"),
                new Case("POST", "/v1/payment-claims/" + ida.get("paymentClaim") + "/confirm", "{}"),
                // Re-using A's row id to create one of B's own must not overwrite or reveal A's.
                new Case("POST", "/v1/clients", "{\"id\":\"" + ay.id() + "\",\"name\":\"Hijack\",\"clientType\":\"independent\"}"),
                new Case("POST", "/v1/clients/" + bx.id() + "/notes", "{\"id\":\"" + ida.get("note") + "\",\"body\":\"Hijack\"}"),
                new Case("POST", "/v1/exercises", "{\"id\":\"" + ida.get("exercise") + "\",\"name\":\"Hijack press\"}"),
                new Case("POST", "/v1/packs", "{\"id\":\"" + ida.get("pack") + "\",\"name\":\"Hijack\",\"service\":\"floor\",\"basis\":\"sessions\",\"sessions\":5,\"amount\":\"100\"}"));
        Map<String, String> offenders = new TreeMap<>();
        for (Case c : cases) {
            String was = fingerprint(a.tenant());
            MvcResult res = mvc.perform(as(MockMvcRequestBuilders.request(HttpMethod.valueOf(c.method()), c.path()), b.token())
                    .contentType(MediaType.APPLICATION_JSON).content(c.body())).andReturn();
            int s = res.getResponse().getStatus();
            String body = res.getResponse().getContentAsString();
            String key = c.method() + " " + c.path() + " " + c.body();
            if (!fingerprint(a.tenant()).equals(was)) {
                offenders.put(key, "CHANGED THE OTHER ACCOUNT'S ROWS, answered " + s);
                continue;
            }
            if (body.contains(MARK) || body.contains("Yamini")) {
                offenders.put(key, "named A's row: " + snippet(res));
                continue;
            }
            // The same request with a made-up id wherever A's stood: B must not be able to tell A's row from no row. (Both are
            // usually a 404 or a 400 naming the field; a create re-using A's id must not 409 where a fresh id would 201.)
            // Every id in the body that is not B's own is made up afresh — the request's own new id too, because inside this
            // test's one transaction a refused call's partial insert is not rolled back and the control would replay it.
            java.util.Set<String> mine = new java.util.HashSet<>();
            idb.values().forEach(u -> mine.add(u.toString()));
            mine.add(bx.id().toString());
            Matcher ids = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").matcher(c.body());
            StringBuilder cb = new StringBuilder();
            while (ids.find()) ids.appendReplacement(cb, mine.contains(ids.group()) ? ids.group() : UUID.randomUUID().toString());
            ids.appendTail(cb);
            String control = cb.toString();
            String controlPath = c.path();
            for (UUID foreign : ida.values()) controlPath = controlPath.replace(foreign.toString(), UUID.randomUUID().toString());
            MvcResult ctl = mvc.perform(as(MockMvcRequestBuilders.request(HttpMethod.valueOf(c.method()), controlPath), b.token())
                    .contentType(MediaType.APPLICATION_JSON).content(control)).andReturn();
            boolean batch = c.path().equals("/v1/sessions/done") || c.path().equals("/v1/sessions/cancel");
            // ID_CONFLICT is the one accepted difference. Ids are client-made UUIDs on a global key (offline-first), so a create
            // that re-uses an id already taken anywhere answers 409 — it confirms an id the caller already holds and v4 cannot be
            // guessed; it changes nothing (checked above) and returns nothing of the row.
            boolean idTaken = s == 409 && body.contains("\"ID_CONFLICT\"");
            if ((ctl.getResponse().getStatus() != s && !idTaken) || (s < 400 && !batch)) {
                offenders.put(key, s + " (a made-up id gets " + ctl.getResponse().getStatus() + ") " + snippet(res));
            }
        }
        assertThat(offenders).isEmpty();
        assertThat(fingerprint(a.tenant())).isEqualTo(before);
    }

    @Test
    @DisplayName("portal: client X, with client Y's ids (same trainer), gets 403/404 on every id route and Y's rows are unchanged")
    void clientCannotReachAnotherClientsRows() throws Exception {
        String before = clientFingerprint(ay.id());
        Map<String, String> offenders = new TreeMap<>();
        int probed = 0;
        for (Route r : routes()) {
            if (!(r.path().startsWith("/v1/portal/") || r.path().startsWith("/v1/me/invites/")) || r.vars().isEmpty()
                    || NOT_AN_OBJECT.containsKey(r.path())) continue;
            for (Map<String, String> vars : expand(r, idy)) {
                probed++;
                judge(offenders, r, vars, ax.token(), portalBodyFor(r), () -> clientFingerprint(ay.id()));
            }
        }
        assertThat(offenders).as("portal routes that let one client reach another's row").isEmpty();
        assertThat(probed).isGreaterThan(12);
        assertThat(clientFingerprint(ay.id())).isEqualTo(before);
    }

    @Test
    @DisplayName("a number with no trainer cannot read, accept or decline somebody else's invite by its id")
    void pendingNumberCannotTakeAnotherInvite() throws Exception {
        // The portal pass reaches /v1/me/invites as client X, who already has a trainer, so accept is refused for that before
        // the invite is looked at. A pending number — proved, no account, no invite of its own — reaches the ownership check.
        String pending = accounts.verify(TestAccounts.randomPhone(), null);
        UUID invite = idy.get("myInvite");
        String before = jdbc.queryForObject("SELECT row_to_json(i)::text FROM client_invite i WHERE id = :id", Map.of("id", invite), String.class)
                + clientFingerprint(ay.id());
        String accept = "{\"dateOfBirth\":\"1990-01-01\",\"policyVersion\":\"2026-09\",\"trainingTerms\":true}";
        // Somebody else's invite must answer exactly as an id that does not exist: a read is the uniform "expired" card
        // (MeInviteController, by design), the two writes are refused — and nothing of Y's is in any of them.
        UUID madeUp = UUID.randomUUID();
        for (String[] c : new String[][] {{"GET", ""}, {"POST", "/accept"}, {"POST", "/decline"}}) {
            MvcResult theirs = mvc.perform(meInvite(c, invite, pending, accept)).andReturn();
            MvcResult none = mvc.perform(meInvite(c, madeUp, pending, accept)).andReturn();
            String what = c[0] + " /v1/me/invites/{id}" + c[1];
            assertThat(theirs.getResponse().getStatus()).as(what).isEqualTo(none.getResponse().getStatus());
            assertThat(theirs.getResponse().getContentAsString().replace(invite.toString(), "<id>"))
                    .as(what).isEqualTo(none.getResponse().getContentAsString().replace(madeUp.toString(), "<id>"));
            // accept is refused with the controller's own "not one of your invites" (422 INVITE_UNAVAILABLE), its answer for
            // any id missing from the caller's list; decline is a silent 204 no-op (it acts only on the caller's own list, and
            // says nothing about whether the id exists) — the row check after the loop proves it did nothing
            int st = theirs.getResponse().getStatus();
            if (c[1].equals("/accept")) {
                assertThat(st).as(what).isEqualTo(422);
                assertThat(theirs.getResponse().getContentAsString()).as(what).contains("INVITE_UNAVAILABLE");
            }
            if (c[1].equals("/decline")) assertThat(st).as(what).isEqualTo(204);
            assertThat(theirs.getResponse().getContentAsString()).doesNotContain(MARK).doesNotContain("Yamini");
        }
        assertThat(jdbc.queryForObject("SELECT row_to_json(i)::text FROM client_invite i WHERE id = :id", Map.of("id", invite), String.class)
                + clientFingerprint(ay.id())).isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM app_user u JOIN client c ON c.phone = u.phone WHERE c.id = :c", Map.of("c", ay.id()), Integer.class))
                .as("still exactly Y's own login").isEqualTo(1);
    }

    @Test
    @DisplayName("role walls over every route: no token is 401; a client or a pending number is refused every trainer route; a trainer every portal route")
    void roleWalls() throws Exception {
        String pending = accounts.verify(TestAccounts.randomPhone(), null);
        Map<String, String> offenders = new TreeMap<>();
        for (Route r : routes()) {
            if (isPublic(r.path())) continue;
            Map<String, String> vars = new HashMap<>();
            r.vars().forEach(v -> vars.put(v, UUID.randomUUID().toString()));
            boolean portal = r.path().startsWith("/v1/portal/");
            boolean anyRole = r.path().startsWith("/v1/auth/sessions") || r.path().startsWith("/v1/auth/step-up");
            boolean invites = r.path().startsWith("/v1/me/invites");
            boolean claim = r.method().equals("POST") && r.path().equals("/v1/trainers");

            expectStatus(offenders, r, vars, null, Set.of(401), "no token");
            if (!portal && !anyRole && !invites && !claim) {
                expectStatus(offenders, r, vars, ax.token(), Set.of(403), "client token");
                expectStatus(offenders, r, vars, pending, Set.of(403), "pending token");
            }
            if (portal || invites) expectStatus(offenders, r, vars, a.token(), Set.of(403), "trainer token");
            if (portal) expectStatus(offenders, r, vars, pending, Set.of(403), "pending token");
        }
        assertThat(offenders).as("routes whose role wall did not hold").isEmpty();
    }

    @Test
    @DisplayName("B cannot sign out A's browser by its session id: the same 204 a made-up id gets, and A stays signed in")
    void foreignBrowserCannotBeRevoked() throws Exception {
        String sessionId = authSessionOf(ida);
        int theirs = mvc.perform(as(MockMvcRequestBuilders.delete("/v1/auth/sessions/" + sessionId), b.token())).andReturn().getResponse().getStatus();
        int madeUp = mvc.perform(as(MockMvcRequestBuilders.delete("/v1/auth/sessions/" + UUID.randomUUID()), b.token())).andReturn().getResponse().getStatus();
        assertThat(theirs).as("a real id of someone else's answers like a made-up one").isEqualTo(madeUp);
        assertThat(jdbc.queryForObject("SELECT revoked_at IS NULL FROM web_session WHERE id = :id::uuid", Map.of("id", sessionId), Boolean.class)).isTrue();
        mvc.perform(as(MockMvcRequestBuilders.get("/v1/me"), a.token())).andExpect(r -> assertThat(r.getResponse().getStatus()).isEqualTo(200));
    }

    /* ──────────────────────────────────────────────────────────────── fixtures ── */

    /**
     * One of everything a trainer route can name, for trainer {@code t} on client {@code c}, through SQL (as most of the suite
     * seeds). Names carry {@code tag}, so A's rows are findable in a leaked body.
     */
    private Map<String, UUID> seed(TestAccounts.Trainer t, UUID c, String tag, boolean trainerWide) throws Exception {
        Map<String, UUID> ids = new HashMap<>();
        UUID tr = t.id(), ten = t.tenant();
        ids.put("client", c);
        Map<String, Object> p = new HashMap<>(Map.of("t", tr, "ten", ten, "c", c, "tag", tag));

        UUID ex = put(ids, "exercise");
        jdbc.update("INSERT INTO exercise (id, name, origin, log_type, trainer_id, tenant_id) VALUES (:id, :n, 'trainer', 'weight_reps', :t, :ten)",
                with(p, "id", ex, "n", tag + " press " + ex.toString().substring(0, 6)));
        UUID libEx = jdbc.queryForObject("SELECT id FROM exercise WHERE origin = 'inclineyou' AND deleted_at IS NULL ORDER BY name LIMIT 1", Map.of(), UUID.class);

        // a template program with a workout, and the client's own program
        UUID prog = put(ids, "program");
        jdbc.update("INSERT INTO program (id, origin, trainer_id, tenant_id, name, weeks) VALUES (:id, 'trainer', :t, :ten, :n, 4)",
                with(p, "id", prog, "n", tag + " template"));
        UUID cprog = put(ids, "clientProgram");
        jdbc.update("INSERT INTO program (id, origin, trainer_id, tenant_id, client_id, status, name, weeks) VALUES (:id, 'trainer', :t, :ten, :c, 'active', :n, 4)",
                with(p, "id", cprog, "n", tag + " plan"));
        UUID w = put(ids, "workout");
        jdbc.update("INSERT INTO workout (id, origin, trainer_id, tenant_id, program_id, week, day, position, name) VALUES (:id, 'trainer', :t, :ten, :pr, 1, 1, 0, :n)",
                with(p, "id", w, "pr", cprog, "n", tag + " day A"));
        UUID we = put(ids, "workoutExercise");
        jdbc.update("INSERT INTO workout_exercise (id, tenant_id, workout_id, exercise_id, position) VALUES (:id, :ten, :w, :e, 0)", with(p, "id", we, "w", w, "e", libEx));
        UUID wt = put(ids, "workoutTemplate");
        jdbc.update("INSERT INTO workout (id, origin, trainer_id, tenant_id, name) VALUES (:id, 'trainer', :t, :ten, :n)",
                with(p, "id", wt, "n", tag + " standalone"));

        // a booked session, logged: one exercise, one set, a checklist line
        UUID s = put(ids, "session");
        jdbc.update("""
                INSERT INTO scheduled_session (id, trainer_id, client_id, scheduled_at, duration_minutes, ends_at, status, workout_id)
                VALUES (:id, :t, :c, now() + interval '1 day', 60, now() + interval '1 day 1 hour', 'scheduled', :w)""", with(p, "id", s, "w", w));
        UUID sx = put(ids, "sessionExercise");
        jdbc.update("INSERT INTO session_exercise (id, session_id, client_id, exercise_id, position) VALUES (:id, :s, :c, :e, 0)", with(p, "id", sx, "s", s, "e", libEx));
        UUID set = put(ids, "set");
        jdbc.update("INSERT INTO set_log (id, session_exercise_id, position, planned, load_kind, effort_kind, load_value, effort_value, done_at) VALUES (:id, :sx, 1, false, 'weight', 'reps', 40, 8, now())",
                with(p, "id", set, "sx", sx));
        UUID item = put(ids, "checklistItem");
        jdbc.update("INSERT INTO session_checklist_item (id, tenant_id, session_id, client_id, body) VALUES (:id, :ten, :s, :c, :b)", with(p, "id", item, "s", s, "b", tag + " line"));

        // money: a pack on the price list, a package sold, a payment on it, a claim against it
        UUID pack = put(ids, "pack");
        jdbc.update("INSERT INTO pack (id, trainer_id, name, service, basis, sessions, amount, currency) VALUES (:id, :t, :n, 'floor', 'sessions', 10, 5000, 'INR')",
                with(p, "id", pack, "n", tag + " ten-pack"));
        UUID pkg = put(ids, "package");
        jdbc.update("""
                INSERT INTO package (id, trainer_id, client_id, name, service, basis, sessions_total, sessions_remaining, amount, currency, start_date, end_date, due_date)
                VALUES (:id, :t, :c, :n, 'floor', 'sessions', 12, 12, 6000, 'INR', current_date - 10, current_date + 60, current_date)""",
                with(p, "id", pkg, "n", tag + " pack"));
        UUID pay = put(ids, "payment");
        jdbc.update("""
                INSERT INTO payment (id, trainer_id, client_id, package_id, amount, currency, collected_by, method, status, paid_at)
                VALUES (:id, :t, :c, :k, 1000, 'INR', 'trainer', 'cash', 'paid', now())""", with(p, "id", pay, "k", pkg));
        UUID claim = put(ids, "paymentClaim");
        jdbc.update("INSERT INTO payment_claim (id, tenant_id, trainer_id, client_id, package_id, amount, currency, paid_on, collector) VALUES (:id, :ten, :t, :c, :k, 500, 'INR', current_date, 'trainer')",
                with(p, "id", claim, "k", pkg));

        // assessments
        UUID tpl = put(ids, "assessmentTemplate");
        jdbc.update("INSERT INTO assessment_template (id, trainer_id, tenant_id, name) VALUES (:id, :t, :ten, :n)", with(p, "id", tpl, "n", tag + " check"));
        UUID asmt = put(ids, "assessment");
        jdbc.update("""
                INSERT INTO assessment (id, client_id, trainer_id, tenant_id, template_id, name, form, due_on, sent_at)
                VALUES (:id, :c, :t, :ten, :tpl, :n, '{"measurements":[],"questions":[]}'::jsonb, current_date, now())""", with(p, "id", asmt, "tpl", tpl, "n", tag + " check"));
        UUID sched = put(ids, "assessmentSchedule");
        jdbc.update("INSERT INTO assessment_schedule (id, trainer_id, tenant_id, client_id, template_id, interval_days, next_due_on) VALUES (:id, :t, :ten, :c, :tpl, 14, current_date + 14)",
                with(p, "id", sched, "tpl", tpl));

        // the client file's own rows
        UUID note = put(ids, "note");
        jdbc.update("INSERT INTO client_note (id, tenant_id, client_id, trainer_id, body, shared_with_client, shared_at) VALUES (:id, :ten, :c, :t, :b, true, now())",
                with(p, "id", note, "b", tag + " note"));
        UUID msg = put(ids, "message");
        jdbc.update("INSERT INTO client_message (id, tenant_id, client_id, trainer_id, body, kind, at) VALUES (:id, :ten, :c, :t, :b, 'note', now())",
                with(p, "id", msg, "b", tag + " message"));
        UUID lead = put(ids, "leadContact");
        jdbc.update("INSERT INTO lead_contact (id, tenant_id, client_id, trainer_id, channel, outcome, note) VALUES (:id, :ten, :c, :t, 'call', 'interested', :b)",
                with(p, "id", lead, "b", tag + " call"));
        UUID inv = put(ids, "invite");
        jdbc.update("INSERT INTO client_invite (id, tenant_id, trainer_id, client_id, phone, token_hash) VALUES (:id, :ten, :t, :c, :ph, md5(random()::text) || md5(random()::text))",
                with(p, "id", inv, "ph", jdbc.queryForObject("SELECT phone FROM client WHERE id = :c", p, String.class)));

        if (!trainerWide) return portalRows(ids, p, w, libEx, inv);

        // the gym side
        UUID gym = put(ids, "gymArrangement");
        jdbc.update("INSERT INTO gym_arrangement (id, trainer_id, gym_name, currency, starts_month) VALUES (:id, :t, :n, 'INR', date_trunc('month', current_date)::date)",
                with(p, "id", gym, "n", tag + " Gym"));
        UUID payout = put(ids, "payout");
        jdbc.update("INSERT INTO trainer_payout (id, trainer_id, gym_name, amount, currency, method, received_at) VALUES (:id, :t, :n, 999, 'INR', 'cash', now())",
                with(p, "id", payout, "n", tag + " Gym"));

        // somebody asking to join from the trainer's page
        UUID link = UUID.randomUUID();
        jdbc.update("INSERT INTO join_link (id, trainer_id, tenant_id, slug) VALUES (:id, :t, :ten, :slug)", with(p, "id", link, "slug", "slug-" + link.toString().substring(0, 8)));
        UUID jr = put(ids, "joinRequest");
        jdbc.update("""
                INSERT INTO join_request (id, tenant_id, trainer_id, join_link_id, name, phone, date_of_birth, policy_version, training_terms_accepted_at, phone_verified_at)
                VALUES (:id, :ten, :t, :l, :n, :ph, DATE '1990-01-01', '2026-09', now(), now())""", with(p, "id", jr, "l", link, "n", tag + " joiner", "ph", TestAccounts.randomPhone()));

        return portalRows(ids, p, w, libEx, inv);
    }

    /** What the portal names for one client: their login's push subscription, a self-run session with a set, their invite. */
    private Map<String, UUID> portalRows(Map<String, UUID> ids, Map<String, Object> p, UUID w, UUID libEx, UUID inv) {
        // the portal's own rows for this client: a push subscription on their login
        UUID push = put(ids, "pushSubscription");
        jdbc.update("""
                INSERT INTO push_subscription (id, app_user_id, endpoint, p256dh, auth)
                SELECT :id, u.id, :e, 'k', 'a' FROM app_user u JOIN client cl ON cl.phone = u.phone WHERE cl.id = :c""",
                with(p, "id", push, "e", "https://push.example/" + push));
        // a self-run session of their own on the portal, with a set
        UUID own = put(ids, "ownSession");
        jdbc.update("""
                INSERT INTO scheduled_session (id, trainer_id, client_id, scheduled_at, duration_minutes, ends_at, status, logged_by, started_at, workout_id)
                VALUES (:id, :t, :c, now() - interval '20 minutes', 60, now() + interval '40 minutes', 'scheduled', 'client', now() - interval '20 minutes', :w)""",
                with(p, "id", own, "w", w));
        UUID osx = put(ids, "ownSessionExercise");
        jdbc.update("INSERT INTO session_exercise (id, session_id, client_id, exercise_id, position) VALUES (:id, :s, :c, :e, 0)", with(p, "id", osx, "s", own, "e", libEx));
        UUID oset = put(ids, "ownSet");
        jdbc.update("INSERT INTO set_log (id, session_exercise_id, position, planned, load_kind, effort_kind, load_value, effort_value, done_at) VALUES (:id, :sx, 1, false, 'weight', 'reps', 20, 10, now())",
                with(p, "id", oset, "sx", osx));
        // a pending invite to this number (what /v1/me/invites/{id} names)
        ids.put("myInvite", inv);
        return ids;
    }

    /**
     * Which fixture(s) a path variable names. Empty = no decision yet, which {@link #everyRouteIsCovered()} reports.
     */
    private static List<String> kindsFor(String path, String var) {
        if (path.startsWith("/v1/portal/")) {
            if (path.startsWith("/v1/portal/sessions/")) {
                return switch (var) {
                    case "id" -> List.of("ownSession", "session");
                    case "sxId" -> List.of("ownSessionExercise");
                    case "setId" -> List.of("ownSet");
                    default -> List.of();
                };
            }
            if (path.startsWith("/v1/portal/assessments/")) return List.of("assessment");
            if (path.startsWith("/v1/portal/payment-claims/")) return List.of("paymentClaim");
            if (path.startsWith("/v1/portal/payments/")) return List.of("payment");
            if (path.startsWith("/v1/portal/programs/")) return List.of("clientProgram");
            if (path.startsWith("/v1/portal/workouts/")) return List.of("workout");
            if (path.startsWith("/v1/portal/push-subscriptions/")) return List.of("pushSubscription");
            if (path.startsWith("/v1/portal/messages/")) return List.of("message");
            return List.of();
        }
        if (path.startsWith("/v1/me/invites/")) return List.of("myInvite");
        if (path.startsWith("/v1/clients/") || path.startsWith("/v1/attention/dismissals/")) {
            return switch (var) {
                case "id", "clientId" -> List.of("client");
                case "noteId" -> List.of("note");
                case "messageId" -> List.of("message");
                case "contactId" -> List.of("leadContact");
                case "kind" -> List.of("@quiet");
                default -> List.of();
            };
        }
        if (path.startsWith("/v1/sessions/")) {
            return switch (var) {
                case "id" -> List.of("session");
                case "sxId" -> List.of("sessionExercise");
                case "setId" -> List.of("set");
                case "itemId" -> List.of("checklistItem");
                case "plannedFrom" -> List.of("workoutExercise");
                default -> List.of();
            };
        }
        if (path.startsWith("/v1/programs/")) return var.equals("templateId") ? List.of("program") : List.of("program", "clientProgram");
        if (path.startsWith("/v1/packages/")) return List.of("package");
        if (path.startsWith("/v1/payments/")) return List.of("payment");
        if (path.startsWith("/v1/packs/")) return List.of("pack");
        if (path.startsWith("/v1/workout-templates/")) return List.of("workoutTemplate");
        if (path.startsWith("/v1/assessments/")) return List.of("assessment");
        if (path.startsWith("/v1/assessment-templates/")) return List.of("assessmentTemplate");
        if (path.startsWith("/v1/assessment-schedules/")) return List.of("assessmentSchedule");
        if (path.startsWith("/v1/exercises/")) return List.of("exercise");
        if (path.startsWith("/v1/gym-arrangements/")) return List.of("gymArrangement");
        if (path.startsWith("/v1/trainer-payouts/")) return List.of("payout");
        if (path.startsWith("/v1/client-invites/")) return List.of("invite");
        if (path.startsWith("/v1/join-requests/")) return List.of("joinRequest");
        if (path.startsWith("/v1/payment-claims/")) return List.of("paymentClaim");
        if (path.startsWith("/v1/auth/sessions/")) return List.of("authSession");
        return List.of();
    }

    /**
     * A body that gets past validation for the route, using B's own ids wherever the body names a row, so the only foreign
     * thing in the request is the id in the path. Anything not listed gets {@code {}} — every such route validates nothing
     * that {@code {}} fails, which the sweep itself checks (a 400 is an offender).
     */
    private static String bodyFor(Route r, Map<String, UUID> mine) {
        String p = r.path(), m = r.method();
        String id = "\"id\":\"" + UUID.randomUUID() + "\"";
        if (m.equals("GET") || m.equals("DELETE")) return null;
        if (p.equals("/v1/clients/{id}") && m.equals("PATCH")) return "{\"name\":\"Hijack\"}";
        if (p.endsWith("/notes") ) return "{" + id + ",\"body\":\"Hijack\"}";
        if (p.endsWith("/notes/{noteId}")) return "{\"body\":\"Hijack\"}";
        if (p.endsWith("/messages")) return "{" + id + ",\"body\":\"Hijack\"}";
        if (p.endsWith("/messages/{messageId}")) return "{\"body\":\"Hijack\"}";
        if (p.endsWith("/lead-contacts")) return "{" + id + ",\"channel\":\"call\",\"outcome\":\"interested\"}";
        if (p.endsWith("/invites")) return "{}";
        if (p.endsWith("/nudges")) return "{\"template\":\"session_reminder\"}";
        if (p.endsWith("/packages") && p.startsWith("/v1/clients/")) return "{" + id + ",\"packId\":\"" + mine.get("pack") + "\"}";
        if (p.endsWith("/archive")) return "{\"reason\":\"other\"}";
        if (p.endsWith("/pause") && p.startsWith("/v1/clients/")) return "{}";
        if (p.endsWith("/delete")) return "{\"confirmName\":\"Hijack\"}";
        if (p.endsWith("/schedule")) return "{\"slots\":[]}";
        if (p.startsWith("/v1/attention/")) return "{\"band\":\"quiet\"}";
        if (p.equals("/v1/sessions/{id}") && m.equals("PATCH")) return "{\"notes\":\"Hijack\"}";
        if (p.endsWith("/billing")) return "{\"billing\":\"complimentary\"}";
        if (p.endsWith("/confirm") && p.startsWith("/v1/sessions/")) return "{\"confirmed\":true}";
        if (p.endsWith("/checklist")) return "{" + id + ",\"body\":\"Hijack\"}";
        if (p.endsWith("/checklist/{itemId}")) return "{\"done\":true}";
        if (p.endsWith("/targets/{plannedFrom}")) return "{\"load\":50}";
        if (p.endsWith("/exercises") && p.startsWith("/v1/sessions/")) return "{" + id + ",\"exerciseId\":\"" + mine.get("exercise") + "\"}";
        if (p.endsWith("/exercises/{sxId}")) return "{\"notes\":\"Hijack\"}";
        if (p.endsWith("/sets")) return "{" + id + ",\"loadKind\":\"weight\",\"effortKind\":\"reps\",\"loadValue\":10,\"effortValue\":5}";
        if (p.endsWith("/sets/{setId}")) return "{\"loadValue\":11}";
        if (p.endsWith("/swap")) return "{\"toExerciseId\":\"" + mine.get("exercise") + "\",\"reason\":\"unavailable\"}";
        if (p.endsWith("/no-show")) return "{\"charge\":false}";
        if (p.endsWith("/payments") && p.startsWith("/v1/packages/")) return "{" + id + ",\"amount\":\"100\",\"method\":\"cash\"}";
        if (p.endsWith("/extend")) return "{\"days\":7}";
        if (p.endsWith("/refund")) return "{\"amount\":\"100\"}";
        if (p.endsWith("/renew")) return "{" + id + "}";
        if (p.equals("/v1/payments/{paymentId}") && m.equals("PATCH")) return "{\"note\":\"Hijack\"}";
        if (p.equals("/v1/packs/{packId}")) return "{\"name\":\"Hijack\"}";
        if (p.equals("/v1/programs/{id}") && m.equals("PUT")) return "{\"name\":\"Hijack\",\"weeks\":4,\"days\":3,\"workouts\":[]}";
        if (p.equals("/v1/programs/{id}") && m.equals("PATCH")) return "{\"name\":\"Hijack\"}";
        if (p.endsWith("/apply")) return "{\"clientId\":\"" + mine.get("client") + "\"}";
        if (p.equals("/v1/workout-templates/{id}")) return "{\"name\":\"Hijack\",\"exercises\":[]}";
        if (p.equals("/v1/assessments/{id}") && m.equals("PATCH")) return "{\"dueOn\":\"" + java.time.LocalDate.now().plusDays(3) + "\"}";
        if (p.endsWith("/entry")) return "{\"readings\":{},\"answers\":{},\"complete\":false}";
        if (p.endsWith("/review") ) return "{}";
        if (p.equals("/v1/assessment-templates/{id}")) return "{\"name\":\"Hijack\"}";
        if (p.equals("/v1/assessment-schedules/{id}")) return "{\"intervalDays\":7}";
        if (p.equals("/v1/exercises/{id}")) return "{\"name\":\"Hijack press\"}";
        if (p.equals("/v1/gym-arrangements/{id}")) return "{\"note\":\"Hijack\"}";
        if (p.equals("/v1/trainer-payouts/{id}")) return "{\"amount\":\"1\"}";
        if (p.endsWith("/approve")) return "{}";
        return "{}";
    }

    private static String portalBodyFor(Route r) {
        String p = r.path(), m = r.method();
        if (m.equals("GET") || m.equals("DELETE")) return null;
        String id = "\"id\":\"" + UUID.randomUUID() + "\"";
        if (p.endsWith("/sets")) return "{" + id + ",\"loadValue\":10,\"effortValue\":5,\"done\":true}";
        if (p.endsWith("/sets/{setId}")) return "{\"loadValue\":11}";
        if (p.endsWith("/swap")) return "{\"toExerciseId\":\"" + UUID.randomUUID() + "\",\"reason\":\"busy\"}";
        if (p.endsWith("/feedback")) return "{\"effort\":\"easy\"}";
        if (p.endsWith("/entry")) return "{\"readings\":{},\"answers\":{},\"complete\":false}";
        if (p.endsWith("/accept")) return "{\"dateOfBirth\":\"1990-01-01\",\"policyVersion\":\"2026-09\",\"trainingTerms\":true}";
        return "{}";
    }

    /* ───────────────────────────────────────────────────────────────── plumbing ── */

    record Route(String method, String path, List<String> vars) {
        @Override public String toString() { return method + " " + path; }
    }

    private static final Pattern VAR = Pattern.compile("\\{([^}/:]+)(?::[^}]*)?}");

    private List<Route> routes() {
        Set<String> seen = new TreeSet<>();
        List<Route> out = new ArrayList<>();
        handlerMapping.getHandlerMethods().forEach((info, method) -> {
            for (String path : info.getPatternValues()) {
                for (var m : info.getMethodsCondition().getMethods()) {
                    if (!seen.add(m.name() + " " + path)) continue;
                    List<String> vars = new ArrayList<>();
                    Matcher mm = VAR.matcher(path);
                    while (mm.find()) vars.add(mm.group(1));
                    out.add(new Route(m.name(), path, vars));
                }
            }
        });
        out.sort(java.util.Comparator.comparing(Route::path).thenComparing(Route::method));
        return out;
    }

    private List<Route> trainerRoutes() {
        return routes().stream().filter(r -> !r.vars().isEmpty() && !isPublic(r.path()) && !r.path().startsWith("/v1/portal/") && !r.path().startsWith("/v1/me/invites")
                && !r.path().startsWith("/v1/admin/") && !NOT_AN_OBJECT.containsKey(r.path())).toList();
    }

    private static boolean isPublic(String path) {
        return PUBLIC.stream().anyMatch(path::startsWith);
    }

    /** Every combination of the fixtures the route's variables name (a variable naming two kinds is tried with each). */
    private List<Map<String, String>> expand(Route r, Map<String, UUID> ids) {
        List<Map<String, String>> out = new ArrayList<>();
        out.add(new LinkedHashMap<>());
        for (String v : r.vars()) {
            List<Map<String, String>> next = new ArrayList<>();
            for (String kind : kindsFor(r.path(), v)) {
                String value = kind.startsWith("@") ? kind.substring(1) : kind.equals("authSession") ? authSessionOf(ids) : String.valueOf(ids.get(kind));
                for (Map<String, String> prev : out) {
                    Map<String, String> copy = new LinkedHashMap<>(prev);
                    copy.put(v, value);
                    next.add(copy);
                }
            }
            out = next;
        }
        return out;
    }

    private String authSessionOf(Map<String, UUID> ids) {
        String token = ids == ida ? a.token() : b.token();
        return jdbc.queryForObject("SELECT id::text FROM web_session WHERE token_hash = :h", Map.of("h", SessionTokenIssuer.hash(token)), String.class);
    }

    private MvcResult call(Route r, Map<String, String> vars, String token, String body) throws Exception {
        String path = r.path();
        for (var e : vars.entrySet()) path = path.replaceFirst("\\{" + Pattern.quote(e.getKey()) + "(?::[^}]*)?}", Matcher.quoteReplacement(e.getValue()));
        MockHttpServletRequestBuilder req = MockMvcRequestBuilders.request(HttpMethod.valueOf(r.method()), path);
        if (token != null) req = as(req, token);
        else req = req.header(TestAccounts.WEB, "web");
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(body);
        // A stale version on every write: a route that checked the version before the owner would answer 412 for a row that
        // exists and 404 for one that does not — an oracle for other people's ids. Only 403/404 pass, so that would show.
        if (!r.method().equals("GET")) req = req.header("If-Match", "\"1\"");
        return mvc.perform(req).andReturn();
    }


    /**
     * Walled means the caller learns nothing and changes nothing. 403 or 404 is the plain case. Anything else passes only if it
     * is exactly what the same call answers with a made-up id in every foreign slot (so it cannot tell the row exists — e.g. an
     * idempotent DELETE's 204, or a refusal about the caller's own state), carries none of A's names, and left A's rows as
     * they were. A change to A's rows fails the call outright, whatever it answered.
     */
    private void judge(Map<String, String> offenders, Route r, Map<String, String> vars, String token, String body,
                       java.util.function.Supplier<String> state) throws Exception {
        String before = state.get();
        MvcResult res = call(r, vars, token, body);
        int s = res.getResponse().getStatus();
        String text = res.getResponse().getContentAsString();
        if (!state.get().equals(before)) {
            offenders.put(r + " " + vars, "CHANGED THE OTHER ACCOUNT'S ROWS, answered " + s + " " + snippet(res));
            return;
        }
        if (s == 403 || s == 404) return;
        if (s == 400) {
            // A body refused before the ownership check proves nothing about the check: fix the body in bodyFor/portalBodyFor.
            offenders.put(r + " " + vars, "400 — the request never reached the ownership check: " + snippet(res));
            return;
        }
        Map<String, String> made = new LinkedHashMap<>(vars);
        made.replaceAll((k, v) -> isForeign(v) ? UUID.randomUUID().toString() : v);
        int control = call(r, made, token, body).getResponse().getStatus();
        if (s != control || text.contains(MARK) || text.contains("Yamini")) {
            offenders.put(r + " " + vars, s + " (a made-up id gets " + control + ") " + snippet(res));
        }
    }

    /** True for an id that belongs to trainer A's workspace (or client Y), the side being reached for. */
    private boolean isForeign(String value) {
        return ida.containsValue(parse(value)) || value.equals(authSessionOf(ida));
    }

    private static UUID parse(String v) {
        try {
            return UUID.fromString(v);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private MockHttpServletRequestBuilder meInvite(String[] c, UUID id, String token, String acceptBody) {
        String path = "/v1/me/invites/" + id + c[1];
        MockHttpServletRequestBuilder req = c[0].equals("GET") ? MockMvcRequestBuilders.get(path)
                : MockMvcRequestBuilders.post(path).contentType(MediaType.APPLICATION_JSON).content(c[1].equals("/accept") ? acceptBody : "{}");
        return as(req, token);
    }

    private void expectStatus(Map<String, String> offenders, Route r, Map<String, String> vars, String token, Set<Integer> ok, String who)
            throws Exception {
        MvcResult res = call(r, vars, token, r.method().equals("GET") || r.method().equals("DELETE") ? null : "{}");
        if (!ok.contains(res.getResponse().getStatus())) offenders.put(r + " as " + who, res.getResponse().getStatus() + " " + snippet(res));
    }

    /** A hash of every row in the workspace, table by table: any write B managed would change it. */
    private String fingerprint(UUID tenant) {
        List<String> tables = jdbc.queryForList("""
                SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t
                  ON t.table_name = c.table_name AND t.table_schema = c.table_schema AND t.table_type = 'BASE TABLE'
                 WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' ORDER BY 1""", Map.of(), String.class);
        StringBuilder all = new StringBuilder();
        for (String t : tables) {
            String h = jdbc.queryForObject("SELECT coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM " + t + " x WHERE tenant_id = :ten",
                    Map.of("ten", tenant), String.class);
            all.append(t).append('=').append(h).append('\n');
        }
        // child rows with no tenant column of their own
        all.append("set_log=").append(jdbc.queryForObject("""
                SELECT coalesce(md5(string_agg(s::text, '|' ORDER BY s::text)), '-') FROM set_log s
                  JOIN session_exercise x ON x.id = s.session_exercise_id WHERE x.tenant_id = :ten""", Map.of("ten", tenant), String.class));
        return all.toString();
    }

    private String clientFingerprint(UUID client) {
        StringBuilder all = new StringBuilder(fingerprintWhere("client_id = :c", client));
        all.append(jdbc.queryForObject("SELECT coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM client x WHERE id = :c", Map.of("c", client), String.class));
        all.append(jdbc.queryForObject("""
                SELECT coalesce(md5(string_agg(p::text, '|' ORDER BY p::text)), '-') FROM push_subscription p
                  JOIN app_user u ON u.id = p.app_user_id JOIN client c ON c.phone = u.phone WHERE c.id = :c""", Map.of("c", client), String.class));
        all.append(jdbc.queryForObject("""
                SELECT coalesce(md5(string_agg(s::text, '|' ORDER BY s::text)), '-') FROM set_log s
                  JOIN session_exercise x ON x.id = s.session_exercise_id WHERE x.client_id = :c""", Map.of("c", client), String.class));
        return all.toString();
    }

    private String fingerprintWhere(String where, UUID client) {
        List<String> tables = jdbc.queryForList("""
                SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t
                  ON t.table_name = c.table_name AND t.table_schema = c.table_schema AND t.table_type = 'BASE TABLE'
                 WHERE c.table_schema = 'public' AND c.column_name = 'client_id' ORDER BY 1""", Map.of(), String.class);
        StringBuilder all = new StringBuilder();
        for (String t : tables) {
            all.append(t).append('=').append(jdbc.queryForObject("SELECT coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM " + t + " x WHERE " + where,
                    Map.of("c", client), String.class)).append('\n');
        }
        return all.toString();
    }

    private static UUID put(Map<String, UUID> ids, String kind) {
        UUID id = UUID.randomUUID();
        ids.put(kind, id);
        return id;
    }

    private static Map<String, Object> with(Map<String, Object> base, Object... kv) {
        Map<String, Object> m = new HashMap<>(base);
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private static String snippet(MvcResult res) {
        try {
            String s = res.getResponse().getContentAsString();
            return s.length() > 160 ? s.substring(0, 160) + "…" : s;
        } catch (Exception e) {
            return "";
        }
    }
}
