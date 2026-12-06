package com.inclineyou.inclineyou_backend.support;

import com.inclineyou.inclineyou_backend.core.auth.otp.OtpSender;
import com.jayway.jsonpath.JsonPath;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Real accounts for HTTP tests: a trainer signed up and a client signed in through the actual OTP routes and filter chain, so
 * the token a test then uses is the one a browser would hold — its subject comes from the session store, not from a
 * SecurityContext the test planted. Each sign-in can come from its own address, so a test of the per-address AUTH bucket
 * is not spent by its own fixtures.
 */
public final class TestAccounts {

    public static final String WEB = "X-InclineYou-Client";
    private static final String CONSENT = "{\"privacyPolicyVersion\":\"2026-09\"}";

    public record Trainer(UUID id, UUID tenant, String phone, String token) {}
    public record Client(UUID id, String phone, String token) {}

    private final MockMvc mvc;
    private final NamedParameterJdbcTemplate jdbc;
    private final CapturingSender sender;

    public TestAccounts(MockMvc mvc, NamedParameterJdbcTemplate jdbc, CapturingSender sender) {
        this.mvc = mvc;
        this.jdbc = jdbc;
        this.sender = sender;
    }

    /** A new number, verified and claimed as a trainer (the signup gate is off in the suite). */
    public Trainer trainer(String ip) throws Exception {
        String phone = randomPhone();
        String pending = verify(phone, ip);
        String body = mvc.perform(post("/v1/trainers").header("Authorization", "Bearer " + pending).header(WEB, "web")
                        .with(from(ip)).contentType(MediaType.APPLICATION_JSON).content(CONSENT))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(body, "$.token");
        var row = jdbc.queryForMap("SELECT t.id, t.home_tenant_id FROM trainer t JOIN app_user u ON u.id = t.app_user_id WHERE u.phone = :p",
                Map.of("p", phone));
        return new Trainer((UUID) row.get("id"), (UUID) row.get("home_tenant_id"), phone, token);
    }

    /** A client of {@code t} who accepted their invite, signed in on the portal. */
    public Client client(Trainer t, String name, String ip) throws Exception {
        String phone = randomPhone();
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO client (id, trainer_id, tenant_id, name, phone, client_type, membership_status, invited_at, accepted_at,
                                    training_terms_accepted_at)
                VALUES (:id, :t, :ten, :n, :p, 'independent', 'accepted', now(), now(), now())
                """, Map.of("id", id, "t", t.id(), "ten", t.tenant(), "n", name, "p", phone));
        jdbc.update("INSERT INTO app_user (id, phone, role, privacy_accepted_at, privacy_policy_version) VALUES (gen_random_uuid(), :p, 'client', now(), '2026-09')",
                Map.of("p", phone));
        return new Client(id, phone, verify(phone, ip));
    }

    /** request + verify; answers the token (pending, trainer or client, by what the number is). */
    public String verify(String phone, String ip) throws Exception {
        String req = JsonPath.read(mvc.perform(post("/v1/auth/otp/request").with(from(ip)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"" + phone + "\"}")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString(), "$.requestId");
        return JsonPath.read(mvc.perform(post("/v1/auth/otp/verify").with(from(ip)).header(WEB, "web").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + req + "\",\"otp\":\"" + sender.codeFor(phone) + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(), "$.token");
    }

    public static MockHttpServletRequestBuilder as(MockHttpServletRequestBuilder req, String token) {
        return req.header("Authorization", "Bearer " + token).header(WEB, "web");
    }

    /** The connecting address, as the rate limiter and the abuse guard read it. */
    public static RequestPostProcessor from(String ip) {
        return r -> {
            r.setRemoteAddr(ip == null ? "127.0.0.1" : ip);
            return r;
        };
    }

    public static String randomPhone() {
        return "+91" + (7 + ThreadLocalRandom.current().nextInt(3))
                + String.format("%09d", ThreadLocalRandom.current().nextInt(1_000_000_000));
    }

    /** Sends nothing; remembers the last code per number. {@code @Import} it to replace the configured sender. */
    @TestConfiguration
    public static class CapturingSender implements OtpSender {

        public final Map<String, String> sent = new ConcurrentHashMap<>();

        @Bean
        @Primary
        CapturingSender capturingOtpSender() {
            return this;
        }

        @Override
        public void send(String phone, String code) {
            sent.put(phone, code);
        }

        public String codeFor(String phone) {
            String code = sent.get(phone);
            if (code == null) throw new AssertionError("no code was sent to " + phone);
            return code;
        }
    }
}
