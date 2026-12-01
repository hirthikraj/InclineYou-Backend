package com.inclineyou.inclineyou_backend.core.auth;

import com.inclineyou.inclineyou_backend.core.auth.otp.OtpSender;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The launch guide's Step 2 table (login rules), through the real filter chain on the real Postgres OTP store and with the
 * production OTP settings (resend ladder 30/60/120 s, 3 attempts, 10-minute lock, 10 a day) rather than the zeroed ladder the
 * other sign-in tests use.
 *
 * <p>NOT {@code @Transactional}, on purpose. The Postgres store counts a wrong guess and writes a lock in REQUIRES_NEW
 * transactions (so a guess is spent even though the response is an error), and those cannot see a row a test transaction has
 * not committed — which is why {@code SignInFlowTest.wrongCodeThenLock} only runs with Redis, and so never runs in CI. Here
 * every request commits, exactly as in production without Redis (the launch configuration), and {@link #cleanUp()} deletes
 * the numbers' {@code otp_request} rows afterwards. Every number is fresh and none ever verifies, so nothing else is written.
 */
@SpringBootTest(properties = "app.otp.dev-codes-in-log=false")
@Import(LoginRulesTest.CountingSender.class)
@ExtendWith(OutputCaptureExtension.class)
class LoginRulesTest {

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired CountingSender sender;

    private MockMvc mvc;
    private final List<String> used = new ArrayList<>();

    @BeforeEach
    void setUp() {
        sender.sends.clear();
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
    }

    @AfterEach
    void cleanUp() {
        if (!used.isEmpty()) jdbc.update("DELETE FROM otp_request WHERE phone IN (:p)", Map.of("p", used));
    }

    @Test
    @DisplayName("one request sends exactly one WhatsApp code")
    void exactlyOneSend() throws Exception {
        String phone = freshPhone();
        request(phone).andExpect(status().isOk());
        assertThat(sender.sendsTo(phone)).hasSize(1);
    }

    @Test
    @DisplayName("asking again before the 30-second wait is OTP_THROTTLED, says how long, and sends nothing")
    void resendWaitRefuses() throws Exception {
        String phone = freshPhone();
        request(phone).andExpect(status().isOk()).andExpect(jsonPath("$.resendAfterSeconds").value(30));

        request(phone)
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("OTP_THROTTLED"))
                .andExpect(jsonPath("$.retryAfterSeconds").value(org.hamcrest.Matchers.allOf(
                        org.hamcrest.Matchers.greaterThan(0), org.hamcrest.Matchers.lessThanOrEqualTo(30))))
                .andExpect(header().exists("Retry-After"));
        assertThat(sender.sendsTo(phone)).hasSize(1);
    }

    @Test
    @DisplayName("once the wait has passed, a second code goes out")
    void resendAfterWait() throws Exception {
        String phone = freshPhone();
        request(phone).andExpect(status().isOk());
        // Age the first send past its 30-second rung instead of sleeping: the ladder reads created_at.
        jdbc.update("UPDATE otp_request SET created_at = created_at - interval '31 seconds' WHERE phone = :p", Map.of("p", phone));
        request(phone).andExpect(status().isOk());
        assertThat(sender.sendsTo(phone)).hasSize(2);
    }

    @Test
    @DisplayName("a wrong code is 401 OTP_WRONG with attempts left; the third locks the number for 10 minutes, a new request included")
    void wrongCodesLockTheNumber() throws Exception {
        String phone = freshPhone();
        String id = requestId(request(phone));
        String wrong = sender.lastCodeTo(phone).equals("000000") ? "111111" : "000000";

        verify(id, wrong).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("OTP_WRONG"))
                .andExpect(jsonPath("$.attemptsLeft").value(2));
        verify(id, wrong).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.attemptsLeft").value(1));
        verify(id, wrong).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("OTP_LOCKED"))
                .andExpect(jsonPath("$.retryAfterSeconds").value(org.hamcrest.Matchers.allOf(
                        org.hamcrest.Matchers.greaterThan(590), org.hamcrest.Matchers.lessThanOrEqualTo(600))));

        // Even the right code is refused while locked.
        verify(id, sender.lastCodeTo(phone)).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("OTP_LOCKED"));
        // The lock is the number's: asking for a new code neither resets it nor sends anything.
        request(phone).andExpect(status().isTooManyRequests()).andExpect(jsonPath("$.code").value("OTP_LOCKED"));
        assertThat(sender.sendsTo(phone)).hasSize(1);
    }

    @Test
    @DisplayName("the code is stored as a bcrypt hash, never in plain")
    void storedHashed() throws Exception {
        String phone = freshPhone();
        String id = requestId(request(phone));
        String code = sender.lastCodeTo(phone);

        String hash = jdbc.queryForObject("SELECT otp_hash FROM otp_request WHERE id = :id::uuid", Map.of("id", id), String.class);
        assertThat(hash).startsWith("$2").doesNotContain(code);
    }

    @Test
    @DisplayName("with dev-codes-in-log off, neither sending nor checking a code writes it to the log")
    void codeNeverLogged(CapturedOutput output) throws Exception {
        String phone = freshPhone();
        int from = output.getAll().length();
        String id = requestId(request(phone));
        String code = sender.lastCodeTo(phone);
        verify(id, code.equals("000000") ? "111111" : "000000");

        String logged = output.getAll().substring(from);
        // Bounded by non-hex characters, so six digits inside a UUID or a hash are not mistaken for the code.
        assertThat(Pattern.compile("(?<![0-9a-fA-F])" + code + "(?![0-9a-fA-F])").matcher(logged).find())
                .as("the code %s appeared in the log", code).isFalse();
    }

    @Test
    @DisplayName("a request with no token is 401 on a trainer route")
    void noTokenRefused() throws Exception {
        mvc.perform(get("/v1/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/v1/clients")).andExpect(status().isUnauthorized());
        mvc.perform(get("/v1/me").header("Authorization", "Bearer xs_not-a-session")).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("GET /health is open, and says the database is up")
    void health() throws Exception {
        mvc.perform(get("/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.db").value("UP"));
    }

    /* --------------------------------------------------------------- helpers */

    private String freshPhone() {
        String phone = "+91" + (6 + ThreadLocalRandom.current().nextInt(4))
                + String.format("%09d", ThreadLocalRandom.current().nextInt(1_000_000_000));
        used.add(phone);
        return phone;
    }

    private ResultActions request(String phone) throws Exception {
        return request(mvc, phone);
    }

    private static ResultActions request(MockMvc m, String phone) throws Exception {
        return m.perform(post("/v1/auth/otp/request").contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"" + phone + "\"}"));
    }

    private static String requestId(ResultActions r) throws Exception {
        return JsonPath.read(r.andExpect(status().isOk()).andReturn().getResponse().getContentAsString(), "$.requestId");
    }

    private ResultActions verify(String requestId, String otp) throws Exception {
        return mvc.perform(post("/v1/auth/otp/verify").header("X-InclineYou-Client", "web").contentType(MediaType.APPLICATION_JSON)
                .content("{\"requestId\":\"" + requestId + "\",\"otp\":\"" + otp + "\"}"));
    }

    /** The fake sender: sends nothing, and keeps every send — not only the last — so "exactly one" can be asserted. */
    @TestConfiguration
    static class CountingSender implements OtpSender {

        record Send(String phone, String code) {}

        final List<Send> sends = Collections.synchronizedList(new ArrayList<>());

        @Bean
        @Primary
        CountingSender countingOtpSender() {
            return this;
        }

        @Override
        public void send(String phone, String code) {
            sends.add(new Send(phone, code));
        }

        List<Send> sendsTo(String phone) {
            synchronized (sends) {
                return sends.stream().filter(s -> s.phone().equals(phone)).toList();
            }
        }

        String lastCodeTo(String phone) {
            List<Send> mine = sendsTo(phone);
            assertThat(mine).as("no code was sent to %s", phone).isNotEmpty();
            return mine.get(mine.size() - 1).code();
        }
    }
}
