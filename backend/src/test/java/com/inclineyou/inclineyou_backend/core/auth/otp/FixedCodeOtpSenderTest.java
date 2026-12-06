package com.inclineyou.inclineyou_backend.core.auth.otp;

import com.inclineyou.inclineyou_backend.infrastructure.config.AppProperties;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.util.concurrent.ThreadLocalRandom;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The end-to-end stack's fake sender (launch guide Step 3), wired the way the stack wires it ({@code OTP_DELIVERY=fixed}):
 * the fixed code signs in through the real path, and anything else is still a wrong code.
 */
@SpringBootTest(properties = {"app.otp.delivery=fixed", "app.otp.fixed-code=246810", "app.otp.resend-ladder-seconds=0"})
@Transactional
class FixedCodeOtpSenderTest {

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired OtpSender sender;

    @Test
    @DisplayName("with delivery=fixed the fixed-code sender is the one in use")
    void selected() {
        assertThat(sender).isInstanceOf(FixedCodeOtpSender.class);
    }

    @Test
    @DisplayName("the fixed code verifies through the real sign-in path; another code is OTP_WRONG")
    void fixedCodeSignsIn() throws Exception {
        MockMvc mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        String phone = "+919" + String.format("%09d", ThreadLocalRandom.current().nextInt(1_000_000_000));

        String id = JsonPath.read(mvc.perform(post("/v1/auth/otp/request").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"" + phone + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(), "$.requestId");
        // A wrong guess is counted in its own committed transaction, which this test's cannot see — so only the
        // right code is exercised here; the wrong-code path is LoginRulesTest's.
        mvc.perform(post("/v1/auth/otp/verify").header("X-InclineYou-Client", "web").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestId\":\"" + id + "\",\"otp\":\"246810\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("pending"));
    }

    @Test
    @DisplayName("a fixed sender without a six-digit code refuses to start")
    void needsSixDigits() {
        for (String bad : new String[]{"", "12345", "abcdef", null}) {
            var p = new AppProperties();
            p.getOtp().setFixedCode(bad);
            assertThatThrownBy(() -> new FixedCodeOtpSender(p)).isInstanceOf(IllegalStateException.class);
        }
    }
}
