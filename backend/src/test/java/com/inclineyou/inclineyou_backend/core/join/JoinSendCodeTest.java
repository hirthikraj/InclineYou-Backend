package com.inclineyou.inclineyou_backend.core.join;

import com.inclineyou.inclineyou_backend.core.auth.otp.OtpSender;
import com.inclineyou.inclineyou_backend.core.tenant.CurrentScope;
import com.inclineyou.inclineyou_backend.core.tenant.TenantScope;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.AfterEach;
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
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The public join page's "Send me a code" (jn-a2), on its own.
 *
 * <p>The link is set up the way a trainer's first one usually is — the way {@code /join/hirthikraj-r} is: no plans on it, "no
 * plan yet" allowed, no questions. Every request is the exact body {@code lib/join/actions.ts} sends, through the real
 * security chain with no session. And the sign-up gate is ON, as in production: the gate refuses strangers at sign-in, and the
 * join link is precisely how a stranger reaches a trainer, so it must keep sending them a code (29 Nov 2026, when the button
 * was reported broken — the cause was {@code OTP_DELIVERY=log} printing the code to the backend's log, not this path).
 *
 * <p>Each refusal the page turns into its own sentence ({@code AGE_REQUIREMENT}, {@code JOIN_CLOSED}, {@code PHONE_INVALID},
 * {@code CONSENT_REQUIRED}) is pinned by code, because the page branches on the code, not the prose — and none of them may
 * spend a WhatsApp message.
 */
@SpringBootTest(properties = {
        "app.otp.resend-ladder-seconds=0",
        "app.join.purge-enabled=false",
        "app.signup-gate.enabled=true"})
@Import(JoinSendCodeTest.CapturingSender.class)
@Transactional
class JoinSendCodeTest {

    private static final String POLICY = "2026-09";

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired CapturingSender sender;

    private MockMvc trainerMvc;
    private MockMvc publicMvc;
    private UsernamePasswordAuthenticationToken auth;
    private UUID me, tenant;
    private String slug;
    private final LocalDate today = LocalDate.now(ZoneId.of("Asia/Kolkata"));

    @BeforeEach
    void setUp() throws Exception {
        me = trainer("+919100007701", "Hirthikraj R");
        tenant = UUID.fromString(jdbc.queryForObject("SELECT home_tenant_id::text FROM trainer WHERE id = :id::uuid",
                Map.of("id", me.toString()), String.class));
        sender.sent.clear();
        auth = new UsernamePasswordAuthenticationToken(me.toString(), null, AuthorityUtils.createAuthorityList("ROLE_TRAINER"));
        trainerMvc = MockMvcBuilders.webAppContextSetup(context).defaultRequest(get("/").principal(auth)).build();
        publicMvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        jdbc.queryForObject("SELECT set_config('app.trainer_id', :t, true)", Map.of("t", me.toString()), String.class);
        slug = openLink(true);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        CurrentScope.clear();
    }

    @Test
    @DisplayName("a stranger on a link with no plans and no questions gets a code on WhatsApp, and can send the request with it")
    void sendsTheCodeAndTheRequestGoesThrough() throws Exception {
        String phone = "+919876507701";
        assertEquals(0, count("SELECT count(*) FROM signup_allowlist WHERE phone = :p", phone), "a stranger: not on the allowlist");

        publicMvc.perform(get("/v1/join/" + slug)).andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("open")).andExpect(jsonPath("$.plans.length()").value(0))
                .andExpect(jsonPath("$.questions.length()").value(0)).andExpect(jsonPath("$.allowNoPlan").value(true))
                .andExpect(jsonPath("$.policyVersion").value(POLICY));

        String body = sendCode(phone, dob(30), POLICY).andExpect(status().isOk())
                .andExpect(jsonPath("$.requestId").isString())
                .andExpect(jsonPath("$.resendAfterSeconds").isNumber())
                .andReturn().getResponse().getContentAsString();
        String requestId = JsonPath.read(body, "$.requestId");
        String code = sender.codeFor(phone);
        assertTrue(code.matches("\\d{6}"), "six digits went to the sender");
        assertEquals(1, count("SELECT count(*) FROM otp_request WHERE phone = :p AND consumed_at IS NULL", phone));

        // What the form sends on "Send my request" for this link: no plan, no answers.
        submit(requestId, code, phone).andExpect(status().isCreated())
                .andExpect(jsonPath("$.result").value("received"))
                .andExpect(jsonPath("$.trainerName").value("Hirthikraj R"));
        assertEquals(1, count("SELECT count(*) FROM join_request WHERE phone = :p AND status = 'pending'", phone));
        assertEquals(0, count("SELECT count(*) FROM app_user WHERE phone = :p", phone), "a request, never an account");
    }

    @Test
    @DisplayName("\"Send it again\" sends a fresh code, and only the newest one proves the number")
    void resendReplacesTheCode() throws Exception {
        String phone = "+919876507702";
        String first = JsonPath.read(sendCode(phone, dob(25), POLICY).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.requestId");
        String firstCode = sender.codeFor(phone);
        String second = JsonPath.read(sendCode(phone, dob(25), POLICY).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.requestId");
        assertNotEquals(first, second);

        submit(first, firstCode, phone).andExpect(status().is4xxClientError());
        submit(second, sender.codeFor(phone), phone).andExpect(status().isCreated());
    }

    @Test
    @DisplayName("each refusal the page names has its code, and none of them spends a message")
    void refusalsSendNothing() throws Exception {
        String phone = "+919876507703";
        sendCode(phone, dob(16), POLICY).andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("AGE_REQUIREMENT"));
        sendCode(phone, dob(30), "2020-01").andExpect(jsonPath("$.code").value("CONSENT_REQUIRED"));
        sendCode("+91123", dob(30), POLICY).andExpect(jsonPath("$.code").value("PHONE_INVALID"));
        openLink(false);
        sendCode(phone, dob(30), POLICY).andExpect(jsonPath("$.code").value("JOIN_CLOSED"));
        assertTrue(sender.sent.isEmpty(), "no code is spent on a refusal");
    }

    /* ---------------------------------------------------------------- helpers */

    /** The first link a trainer saves: no packs, "no plan yet" allowed, no questions. Answers the slug the server picked. */
    private String openLink(boolean on) throws Exception {
        SecurityContextHolder.getContext().setAuthentication(auth);
        CurrentScope.set(new TenantScope.Scope(null, me, tenant, List.of(), false));
        String body = trainerMvc.perform(put("/v1/join-link").contentType(MediaType.APPLICATION_JSON).content(
                        "{\"takingJoins\":" + on + ",\"welcomeLine\":\"Train with me\",\"questions\":[],\"packIds\":[],"
                                + "\"allowNoPlan\":true,\"welcomeMessage\":null}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        SecurityContextHolder.clearContext();
        CurrentScope.clear();
        return JsonPath.read(body, "$.slug");
    }

    /** {@code sendJoinCode} in lib/join/actions.ts: phone in +91 form, the date of birth, the notice's version. */
    private ResultActions sendCode(String phone, String dob, String policy) throws Exception {
        return publicMvc.perform(post("/v1/join/" + slug + "/code").contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"" + phone + "\",\"dateOfBirth\":\"" + dob + "\",\"policyVersion\":\"" + policy + "\"}"));
    }

    /** {@code submitJoinRequest} for this link: no plan, no answers, the two required ticks. */
    private ResultActions submit(String requestId, String code, String phone) throws Exception {
        return publicMvc.perform(post("/v1/join/" + slug + "/requests").contentType(MediaType.APPLICATION_JSON).content(
                "{\"requestId\":\"" + requestId + "\",\"otp\":\"" + code + "\",\"phone\":\"" + phone + "\",\"name\":\"Test Joiner\","
                        + "\"email\":null,\"dateOfBirth\":\"" + dob(30) + "\",\"gender\":null,\"packId\":null,\"answers\":[],"
                        + "\"policyVersion\":\"" + POLICY + "\",\"whatsappReminders\":false,\"trainingTerms\":true}"));
    }

    private int count(String sql, String phone) {
        return jdbc.queryForObject(sql, Map.of("p", phone), Integer.class);
    }

    private String dob(int years) {
        return today.minusYears(years).minusDays(40).toString();
    }

    private UUID trainer(String phone, String name) {
        jdbc.update("INSERT INTO app_user (id, phone, role) VALUES (gen_random_uuid(), :p, 'trainer') ON CONFLICT (phone) DO NOTHING", Map.of("p", phone));
        String appUserId = jdbc.queryForObject("SELECT id::text FROM app_user WHERE phone = :p", Map.of("p", phone), String.class);
        jdbc.update("INSERT INTO trainer (id, app_user_id, name) VALUES (gen_random_uuid(), :a::uuid, :n) ON CONFLICT (app_user_id) DO NOTHING", Map.of("a", appUserId, "n", name));
        return UUID.fromString(jdbc.queryForObject("SELECT id::text FROM trainer WHERE app_user_id = :a::uuid", Map.of("a", appUserId), String.class));
    }

    /** The WhatsApp seam, captured: the last code sent to each number. */
    @TestConfiguration
    static class CapturingSender implements OtpSender {
        final Map<String, String> sent = new ConcurrentHashMap<>();

        @Bean
        @Primary
        CapturingSender joinSendCodeCapturingOtpSender() {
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
