package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.core.auth.token.SessionTokenIssuer;

import com.inclineyou.inclineyou_backend.core.auth.otp.OtpSender;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Invite-only sign-up (V52), through the real filter chain: the allowlist gates trainers at verify and at "I'm a trainer",
 * an invite lets a client's number through to its invite and no further, and the admin routes add, pause, resume and remove.
 */
@SpringBootTest(properties = {
        "app.otp.resend-ladder-seconds=0",
        "app.signup-gate.enabled=true",
        // The admin signs in in nearly every test, and the day's per-number ceiling is counted in-process, outside each test's
        // rollback: past ten it would be 429 here. The ceiling is pinned on its own in OtpDailyCeilingTest.
        "app.otp.max-sends-per-day=1000",
        "app.admin.phones=60000 00777, 12345"})
@Import(SignUpGateTest.CapturingSender.class)
@Transactional
class SignUpGateTest {

    private static final String WEB = "X-InclineYou-Client";
    private static final String ADMIN = "+916000000777";
    private static final String CONSENT = "{\"privacyPolicyVersion\":\"2026-09\"}";

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired CapturingSender sender;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        sender.sent.clear();
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        // The dev database may hold an earlier run's admin; the test's own transaction rolls all of this back.
        jdbc.update("DELETE FROM signup_allowlist WHERE phone = :p", Map.of("p", ADMIN));
    }

    @Test
    @DisplayName("a number nobody listed is answered like any other but sent no code, so it can never get in")
    void strangerRefused() throws Exception {
        // Pre-launch review (29 Nov 2026): with the gate on, a number with no account, no allowlist row, no admin seat and no
        // invite waiting could only ever be told INVITE_ONLY, so it no longer costs a WhatsApp message or a slot of the shared
        // new-number budget. The answer is the ordinary 200 with a request id, so nobody learns which numbers are listed.
        String phone = randomPhone();
        String req = requestCode(phone);
        assertThat(sender.sent).doesNotContainKey(phone);
        verify(req, "123456").andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("OTP_WRONG"));
        assertThat(count("SELECT count(*) FROM app_user WHERE phone = :p", phone)).isZero();
    }

    @Test
    @DisplayName("a sign-in without the web header still gets a revocable session, and pausing the number ends it")
    void noHeaderIsStillRevocable() throws Exception {
        // Leaving out X-InclineYou-Client: web used to buy a 7-day JWT that no pause could end (pre-launch review).
        String admin = signUpAdmin();
        String phone = randomPhone();
        String id = JsonPath.read(add(admin, phone, null).andReturn().getResponse().getContentAsString(), "$.id");
        String body = mvc.perform(post("/v1/auth/otp/verify").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + requestCode(phone) + "\",\"otp\":\"" + sender.codeFor(phone) + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String claimed = mvc.perform(post("/v1/trainers").header("Authorization", "Bearer " + JsonPath.read(body, "$.token"))
                        .contentType(MediaType.APPLICATION_JSON).content(CONSENT))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(claimed, "$.token");
        assertThat(token).startsWith(SessionTokenIssuer.PREFIX);

        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + token)).andExpect(status().isOk());
        patchEntry(admin, id, "{\"status\":\"paused\"}").andExpect(status().isOk());
        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + token)).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("an admin passes the gate, sees the flag on /v1/trainers/me, and adds a number that can then sign up")
    void adminAddsNumber() throws Exception {
        String admin = signUpAdmin();
        mvc.perform(get("/v1/trainers/me").header("Authorization", "Bearer " + admin).header(WEB, "web"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.admin").value(true));

        String phone = randomPhone();
        add(admin, phone.substring(3), "Arun — Anna Nagar")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.phone").value(phone))
                .andExpect(jsonPath("$.status").value("active"))
                .andExpect(jsonPath("$.note").value("Arun — Anna Nagar"))
                .andExpect(jsonPath("$.addedBy").value(ADMIN))
                .andExpect(jsonPath("$.account").doesNotExist());
        add(admin, "+91 " + phone.substring(3), null)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ALLOWLIST_DUPLICATE"));
        add(admin, "12345", null).andExpect(status().isBadRequest());

        String trainer = signUp(phone);
        mvc.perform(get("/v1/trainers/me").header("Authorization", "Bearer " + trainer).header(WEB, "web"))
                .andExpect(jsonPath("$.admin").value(false));
        mvc.perform(get("/v1/admin/allowlist").header("Authorization", "Bearer " + admin).header(WEB, "web")
                        .param("q", phone.substring(5)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].account").value("trainer"));
    }

    @Test
    @DisplayName("pausing ends the trainer's sessions and refuses sign-in with ACCESS_PAUSED; resume lets them back; remove is INVITE_ONLY")
    void pauseResumeRemove() throws Exception {
        String admin = signUpAdmin();
        String phone = randomPhone();
        String id = JsonPath.read(add(admin, phone, null).andReturn().getResponse().getContentAsString(), "$.id");
        String trainer = signUp(phone);

        patchEntry(admin, id, "{\"status\":\"paused\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("paused"))
                .andExpect(jsonPath("$.pausedAt").isNumber());
        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + trainer).header(WEB, "web"))
                .andExpect(status().isUnauthorized());
        verify(requestCode(phone), sender.codeFor(phone))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_PAUSED"));

        patchEntry(admin, id, "{\"status\":\"active\",\"note\":\"back\"}")
                .andExpect(jsonPath("$.status").value("active"))
                .andExpect(jsonPath("$.pausedAt").doesNotExist())
                .andExpect(jsonPath("$.note").value("back"));
        verify(requestCode(phone), sender.codeFor(phone))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("trainer"));

        mvc.perform(delete("/v1/admin/allowlist/" + id).header("Authorization", "Bearer " + admin).header(WEB, "web"))
                .andExpect(status().isNoContent());
        verify(requestCode(phone), sender.codeFor(phone))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("INVITE_ONLY"));
        // Removed is gone, and the number can be listed afresh.
        add(admin, phone, null).andExpect(status().isCreated());
    }

    @Test
    @DisplayName("removing a signed-in trainer from the allowlist refuses their very next request, session and all")
    void removeEndsALiveSession() throws Exception {
        String admin = signUpAdmin();
        String phone = randomPhone();
        String id = JsonPath.read(add(admin, phone, null).andReturn().getResponse().getContentAsString(), "$.id");
        String trainer = signUp(phone);
        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + trainer).header(WEB, "web")).andExpect(status().isOk());

        mvc.perform(delete("/v1/admin/allowlist/" + id).header("Authorization", "Bearer " + admin).header(WEB, "web"))
                .andExpect(status().isNoContent());
        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + trainer).header(WEB, "web"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/v1/clients").header("Authorization", "Bearer " + trainer).header(WEB, "web"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("an invited number gets through verify to its invite, but cannot open a trainer account on it")
    void invitedClientIsNotATrainer() throws Exception {
        String admin = signUpAdmin();
        String trainerPhone = randomPhone();
        add(admin, trainerPhone, null);
        signUp(trainerPhone);
        UUID trainerId = jdbc.queryForObject("SELECT t.id FROM trainer t JOIN app_user u ON u.id = t.app_user_id WHERE u.phone = :p",
                Map.of("p", trainerPhone), UUID.class);

        String clientPhone = randomPhone();
        UUID clientId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO client (id, trainer_id, tenant_id, name, phone, client_type, membership_status, invited_at)
                SELECT :c, id, home_tenant_id, 'Priya Nair', :p, 'independent', 'invited', now() FROM trainer WHERE id = :t
                """, Map.of("c", clientId, "p", clientPhone, "t", trainerId));
        jdbc.update("""
                INSERT INTO client_invite (id, tenant_id, trainer_id, client_id, phone, token_hash)
                SELECT gen_random_uuid(), tenant_id, trainer_id, id, :p, md5(random()::text) || md5(random()::text) FROM client WHERE id = :c
                """, Map.of("c", clientId, "p", clientPhone));

        String body = verify(requestCode(clientPhone), sender.codeFor(clientPhone))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("pending"))
                .andExpect(jsonPath("$.pendingInvites.length()").value(1))
                .andReturn().getResponse().getContentAsString();
        mvc.perform(post("/v1/trainers").header("Authorization", "Bearer " + JsonPath.read(body, "$.token")).header(WEB, "web")
                        .contentType(MediaType.APPLICATION_JSON).content(CONSENT))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("INVITE_ONLY"));
    }

    @Test
    @DisplayName("a trainer who is not an admin gets 404 from every admin route")
    void notAnAdmin() throws Exception {
        String admin = signUpAdmin();
        String phone = randomPhone();
        String id = JsonPath.read(add(admin, phone, null).andReturn().getResponse().getContentAsString(), "$.id");
        String trainer = signUp(phone);

        mvc.perform(get("/v1/admin/allowlist").header("Authorization", "Bearer " + trainer).header(WEB, "web"))
                .andExpect(status().isNotFound());
        add(trainer, randomPhone(), null).andExpect(status().isNotFound());
        patchEntry(trainer, id, "{\"status\":\"paused\"}").andExpect(status().isNotFound());
        mvc.perform(delete("/v1/admin/allowlist/" + id).header("Authorization", "Bearer " + trainer).header(WEB, "web"))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("a trainer who changes number takes their allowance with them")
    void allowanceFollowsPhoneChange() {
        String before = randomPhone();
        String after = randomPhone();
        jdbc.update("INSERT INTO signup_allowlist (phone) VALUES (:p)", Map.of("p", before));
        context.getBean(AllowlistService.class).followPhone(before, after);
        assertThat(count("SELECT count(*) FROM signup_allowlist WHERE phone = :p AND removed_at IS NULL", after)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM signup_allowlist WHERE phone = :p", before)).isZero();
    }

    @Test
    @DisplayName("a number change onto a number already listed as paused carries the active allowance over it")
    void allowanceFollowsOntoPausedRow() {
        String before = randomPhone();
        String after = randomPhone();
        jdbc.update("INSERT INTO signup_allowlist (phone) VALUES (:p)", Map.of("p", before));
        jdbc.update("INSERT INTO signup_allowlist (phone, status, paused_at) VALUES (:p, 'paused', now())", Map.of("p", after));
        context.getBean(AllowlistService.class).followPhone(before, after);
        assertThat(context.getBean(SignUpGate.class).trainerVerdict(after)).isEqualTo(SignUpGate.Verdict.ALLOWED);
        assertThat(count("SELECT count(*) FROM signup_allowlist WHERE phone = :p AND removed_at IS NULL", after)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM signup_allowlist WHERE phone = :p AND removed_at IS NULL", before)).isZero();
    }

    @Test
    @DisplayName("an admin with no allowlist row who changes number gets an active row on the new one")
    void adminNumberChangeKeepsTrainerAccess() {
        String after = randomPhone();
        context.getBean(AllowlistService.class).followPhone(ADMIN, after);
        assertThat(context.getBean(SignUpGate.class).trainerVerdict(after)).isEqualTo(SignUpGate.Verdict.ALLOWED);
    }

    @Test
    @DisplayName("a trainer with no row who is not an admin gains nothing from a number change")
    void unlistedNumberChangeAddsNothing() {
        String after = randomPhone();
        context.getBean(AllowlistService.class).followPhone(randomPhone(), after);
        assertThat(count("SELECT count(*) FROM signup_allowlist WHERE phone = :p", after)).isZero();
    }

    @Test
    @DisplayName("the admin list finds a number typed with spaces, dashes or a leading 0")
    void searchFindsFormattedNumber() {
        String phone = randomPhone();
        jdbc.update("INSERT INTO signup_allowlist (phone) VALUES (:p)", Map.of("p", phone));
        String local = phone.substring(3);
        var repo = context.getBean(AllowlistJdbcRepository.class);
        for (String q : new String[] {local.substring(0, 5) + " " + local.substring(5), local.substring(0, 5) + "-" + local.substring(5),
                "0" + local, "+91 " + local}) {
            assertThat(repo.list(q, null)).as(q).extracting(e -> e.phone()).contains(phone);
        }
    }

    /* ------------------------------------------------- allowlist edges (6 Dec 2026) */

    @Test
    @DisplayName("a number removed or paused between proving it and claiming the account is refused at the claim, and nothing is made")
    void revokedBetweenVerifyAndClaim() throws Exception {
        String admin = signUpAdmin();
        for (String change : new String[] {"remove", "pause"}) {
            String phone = randomPhone();
            String id = JsonPath.read(add(admin, phone, null).andReturn().getResponse().getContentAsString(), "$.id");
            String pending = JsonPath.read(verify(requestCode(phone), sender.codeFor(phone)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.role").value("pending")).andReturn().getResponse().getContentAsString(), "$.token");

            if (change.equals("remove")) {
                mvc.perform(delete("/v1/admin/allowlist/" + id).header("Authorization", "Bearer " + admin).header(WEB, "web"))
                        .andExpect(status().isNoContent());
            } else {
                patchEntry(admin, id, "{\"status\":\"paused\"}").andExpect(status().isOk());
            }
            mvc.perform(post("/v1/trainers").header("Authorization", "Bearer " + pending).header(WEB, "web")
                            .contentType(MediaType.APPLICATION_JSON).content(CONSENT))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value(change.equals("remove") ? "INVITE_ONLY" : "ACCESS_PAUSED"));
            assertThat(count("SELECT count(*) FROM trainer t JOIN app_user u ON u.id = t.app_user_id WHERE u.phone = :p", phone))
                    .as(change).isZero();
        }
    }

    @Test
    @DisplayName("pausing ends every browser the trainer is signed in on, and nobody else's")
    void pauseEndsEveryBrowserOnlyTheirs() throws Exception {
        String admin = signUpAdmin();
        String phone = randomPhone();
        String id = JsonPath.read(add(admin, phone, null).andReturn().getResponse().getContentAsString(), "$.id");
        String laptop = signUp(phone);
        String phoneBrowser = JsonPath.read(verify(requestCode(phone), sender.codeFor(phone)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.token");
        String bystanderPhone = randomPhone();
        add(admin, bystanderPhone, null);
        String bystander = signUp(bystanderPhone);

        patchEntry(admin, id, "{\"status\":\"paused\"}").andExpect(status().isOk());

        for (String t : new String[] {laptop, phoneBrowser}) {
            mvc.perform(get("/v1/me").header("Authorization", "Bearer " + t).header(WEB, "web")).andExpect(status().isUnauthorized());
        }
        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + bystander).header(WEB, "web")).andExpect(status().isOk());
        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + admin).header(WEB, "web")).andExpect(status().isOk());
    }

    @Test
    @DisplayName("editing only the note, or setting the status it already has, signs nobody out")
    void noteEditKeepsSessions() throws Exception {
        String admin = signUpAdmin();
        String phone = randomPhone();
        String id = JsonPath.read(add(admin, phone, "old").andReturn().getResponse().getContentAsString(), "$.id");
        String trainer = signUp(phone);

        patchEntry(admin, id, "{\"note\":\"new\"}").andExpect(status().isOk()).andExpect(jsonPath("$.note").value("new"));
        patchEntry(admin, id, "{\"status\":\"active\"}").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("active"));
        patchEntry(admin, id, "{\"note\":null}").andExpect(status().isOk()).andExpect(jsonPath("$.note").doesNotExist());
        mvc.perform(get("/v1/me").header("Authorization", "Bearer " + trainer).header(WEB, "web")).andExpect(status().isOk());
    }

    @Test
    @DisplayName("admin routes: an unknown, malformed or already-removed id is 404; a status filter off the list is 400; removed rows leave the list")
    void adminRouteEdges() throws Exception {
        String admin = signUpAdmin();
        String phone = randomPhone();
        String id = JsonPath.read(add(admin, phone, null).andReturn().getResponse().getContentAsString(), "$.id");
        String other = randomPhone();
        String otherId = JsonPath.read(add(admin, other, null).andReturn().getResponse().getContentAsString(), "$.id");
        patchEntry(admin, otherId, "{\"status\":\"paused\"}").andExpect(status().isOk());

        patchEntry(admin, UUID.randomUUID().toString(), "{\"status\":\"paused\"}").andExpect(status().isNotFound());
        patchEntry(admin, "not-a-uuid", "{\"status\":\"paused\"}").andExpect(status().isNotFound());
        patchEntry(admin, id, "{\"status\":\"gone\"}").andExpect(status().isBadRequest());
        patchEntry(admin, id, "{\"phone\":\"+919999999999\"}").andExpect(status().isBadRequest());   // strict binding: the number is not editable
        mvc.perform(get("/v1/admin/allowlist").header("Authorization", "Bearer " + admin).header(WEB, "web").param("status", "removed"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/v1/admin/allowlist").header("Authorization", "Bearer " + admin).header(WEB, "web").param("status", "paused")
                        .param("q", other.substring(3)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].phone").value(other));
        mvc.perform(get("/v1/admin/allowlist").header("Authorization", "Bearer " + admin).header(WEB, "web").param("status", "paused")
                        .param("q", phone.substring(3)))
                .andExpect(jsonPath("$.items.length()").value(0));

        mvc.perform(delete("/v1/admin/allowlist/" + id).header("Authorization", "Bearer " + admin).header(WEB, "web"))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/v1/admin/allowlist/" + id).header("Authorization", "Bearer " + admin).header(WEB, "web"))
                .andExpect(status().isNotFound());
        patchEntry(admin, id, "{\"status\":\"active\"}").andExpect(status().isNotFound());
        mvc.perform(get("/v1/admin/allowlist").header("Authorization", "Bearer " + admin).header(WEB, "web").param("q", phone.substring(3)))
                .andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test
    @DisplayName("an ADMIN_PHONES number passes the gate even when a row lists it as paused")
    void adminSeatOutranksRow() throws Exception {
        signUpAdmin();
        jdbc.update("INSERT INTO signup_allowlist (phone, status, paused_at) VALUES (:p, 'paused', now())", Map.of("p", ADMIN));
        assertThat(context.getBean(SignUpGate.class).trainerVerdict(ADMIN)).isEqualTo(SignUpGate.Verdict.ALLOWED);
        verify(requestCode(ADMIN), sender.codeFor(ADMIN)).andExpect(status().isOk()).andExpect(jsonPath("$.role").value("trainer"));
    }

    @Test
    @DisplayName("an unlisted number's request is the same shape as a listed one's, so the answer never says who is on the list")
    void noEnumeration() throws Exception {
        String admin = signUpAdmin();
        String listed = randomPhone();
        add(admin, listed, null);
        String stranger = randomPhone();
        String a = mvc.perform(post("/v1/auth/otp/request").contentType(MediaType.APPLICATION_JSON).content("{\"phone\":\"" + listed + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String b = mvc.perform(post("/v1/auth/otp/request").contentType(MediaType.APPLICATION_JSON).content("{\"phone\":\"" + stranger + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        java.util.Map<String, Object> ja = JsonPath.read(a, "$");
        java.util.Map<String, Object> jb = JsonPath.read(b, "$");
        assertThat(jb.keySet()).isEqualTo(ja.keySet());
        assertThat(sender.sent).containsKey(listed).doesNotContainKey(stranger);
    }

    /* ---------------------------------------------------------------- helpers */

    private String signUpAdmin() throws Exception {
        if (count("SELECT count(*) FROM app_user WHERE phone = :p AND deleted_at IS NULL", ADMIN) > 0) {
            return JsonPath.read(verify(requestCode(ADMIN), sender.codeFor(ADMIN)).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString(), "$.token");
        }
        return signUp(ADMIN);
    }

    /** Verify a number, then claim a trainer account on it. */
    private String signUp(String phone) throws Exception {
        String body = verify(requestCode(phone), sender.codeFor(phone)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String claimed = mvc.perform(post("/v1/trainers").header("Authorization", "Bearer " + JsonPath.read(body, "$.token"))
                        .header(WEB, "web").contentType(MediaType.APPLICATION_JSON).content(CONSENT))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(claimed, "$.token");
    }

    private ResultActions add(String token, String phone, String note) throws Exception {
        String json = note == null ? "{\"phone\":\"" + phone + "\"}" : "{\"phone\":\"" + phone + "\",\"note\":\"" + note + "\"}";
        return mvc.perform(post("/v1/admin/allowlist").header("Authorization", "Bearer " + token).header(WEB, "web")
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions patchEntry(String token, String id, String json) throws Exception {
        return mvc.perform(patch("/v1/admin/allowlist/" + id).header("Authorization", "Bearer " + token).header(WEB, "web")
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private String requestCode(String phone) throws Exception {
        String body = mvc.perform(post("/v1/auth/otp/request").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"" + phone + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.requestId");
    }

    private ResultActions verify(String requestId, String otp) throws Exception {
        return mvc.perform(post("/v1/auth/otp/verify").header(WEB, "web").contentType(MediaType.APPLICATION_JSON)
                .content("{\"requestId\":\"" + requestId + "\",\"otp\":\"" + otp + "\"}"));
    }

    private int count(String sql, String phone) {
        return jdbc.queryForObject(sql, Map.of("p", phone), Integer.class);
    }

    private static String randomPhone() {
        return "+91" + (7 + ThreadLocalRandom.current().nextInt(3))
                + String.format("%09d", ThreadLocalRandom.current().nextInt(1_000_000_000));
    }

    @TestConfiguration
    static class CapturingSender implements OtpSender {

        final Map<String, String> sent = new ConcurrentHashMap<>();

        @Bean
        @Primary
        CapturingSender capturingOtpSender() {
            return this;
        }

        @Override
        public void send(String phone, String code) {
            sent.put(phone, code);
        }

        String codeFor(String phone) {
            String code = sent.get(phone);
            if (code == null) throw new AssertionError("no code was sent to " + phone);
            return code;
        }
    }
}
