package com.inclineyou.inclineyou_backend.core.join;

import com.inclineyou.inclineyou_backend.support.TestAccounts;
import com.inclineyou.inclineyou_backend.support.TestAccounts.CapturingSender;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import static com.inclineyou.inclineyou_backend.support.TestAccounts.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The join page's "Send me a code" is public and spends a WhatsApp message, so it must sit behind the same per-number wait as
 * sign-in. Every other join test runs with the wait switched off; this one runs with the real ladder (30 · 60 · 120 s).
 */
@SpringBootTest(properties = {"app.otp.resend-ladder-seconds=30,60,120", "app.rate-limit.enabled=false", "app.join.purge-enabled=false"})
@Import(CapturingSender.class)
@Transactional
class JoinCodeThrottleTest {

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired CapturingSender sender;

    private MockMvc mvc;
    private String slug;

    @BeforeEach
    void setUp() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        var t = new TestAccounts(mvc, jdbc, sender).trainer(null);
        String body = mvc.perform(as(put("/v1/join-link"), t.token()).contentType(MediaType.APPLICATION_JSON).content(
                        "{\"takingJoins\":true,\"welcomeLine\":\"Train with me\",\"questions\":[],\"packIds\":[],\"allowNoPlan\":true,\"welcomeMessage\":null}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        slug = JsonPath.read(body, "$.slug");
    }

    @Test
    @DisplayName("asking for a second code before the wait is OTP_THROTTLED with the seconds left, and sends nothing")
    void secondCodeWaits() throws Exception {
        String phone = TestAccounts.randomPhone();
        code(phone).andExpect(status().isOk());
        String first = sender.codeFor(phone);
        sender.sent.remove(phone);
        code(phone).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("OTP_THROTTLED"))
                .andExpect(jsonPath("$.retryAfterSeconds").isNumber());
        assertThat(sender.sent).doesNotContainKey(phone);
        assertThat(first).hasSize(6);
        // another number is not held up by the first
        String other = TestAccounts.randomPhone();
        code(other).andExpect(status().isOk());
        assertThat(sender.sent).containsKey(other);
    }

    private ResultActions code(String phone) throws Exception {
        return mvc.perform(post("/v1/join/" + slug + "/code").contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"" + phone + "\",\"dateOfBirth\":\"1990-01-01\",\"policyVersion\":\"2026-09\"}"));
    }
}
