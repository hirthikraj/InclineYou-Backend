package com.inclineyou.inclineyou_backend.core.auth;

import org.junit.jupiter.api.AfterEach;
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
import org.springframework.web.context.WebApplicationContext;

import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.greaterThan;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The launch guide's Step 2 "too many OTP requests" row, over HTTP on the Postgres store: the daily ceiling per number. The
 * ladder is off so the ceiling is the only limit in play, and the ceiling is 3 rather than 10 so the test needs four requests,
 * not eleven. Not transactional, like {@link LoginRulesTest}: every send commits, as in production, and is deleted after.
 */
@SpringBootTest(properties = {"app.otp.resend-ladder-seconds=0", "app.otp.max-sends-per-day=3"})
@Import(LoginRulesTest.CountingSender.class)
class OtpDailyCeilingTest {

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired LoginRulesTest.CountingSender sender;

    private final String phone = "+91" + (6 + ThreadLocalRandom.current().nextInt(4))
            + String.format("%09d", ThreadLocalRandom.current().nextInt(1_000_000_000));

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM otp_request WHERE phone = :p", Map.of("p", phone));
    }

    @Test
    @DisplayName("past the day's ceiling a number is OTP_THROTTLED for hours, and nothing more is sent")
    void ceilingBlocks() throws Exception {
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        for (int i = 0; i < 3; i++) request(mvc).andExpect(status().isOk());

        request(mvc)
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("OTP_THROTTLED"))
                .andExpect(jsonPath("$.retryAfterSeconds").value(greaterThan(3600)));
        assertThat(sender.sendsTo(phone)).hasSize(3);
    }

    private ResultActions request(MockMvc mvc) throws Exception {
        return mvc.perform(post("/v1/auth/otp/request").contentType(MediaType.APPLICATION_JSON)
                .content("{\"phone\":\"" + phone + "\"}"));
    }
}
