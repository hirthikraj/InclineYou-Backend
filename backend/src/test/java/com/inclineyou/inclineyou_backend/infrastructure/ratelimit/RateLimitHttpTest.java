package com.inclineyou.inclineyou_backend.infrastructure.ratelimit;

import com.inclineyou.inclineyou_backend.support.TestAccounts;
import com.inclineyou.inclineyou_backend.support.TestAccounts.CapturingSender;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static com.inclineyou.inclineyou_backend.support.TestAccounts.as;
import static com.inclineyou.inclineyou_backend.support.TestAccounts.from;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@link RateLimitFilter} through the real filter chain (RateLimiterTest pins the bucket arithmetic on its own). What is pinned
 * here is the part that lives in the filter: which tier a path lands in, what the caller's key is (the address before sign-in,
 * the token's subject after), that a flood ending in 401 is still counted, the second keys (an invite link, the portal
 * download), the exemptions, and the shape of the refusal. Limits are tiny so a handful of requests reaches them; every test
 * uses addresses and accounts of its own because the in-process buckets outlive each test's rollback.
 */
@SpringBootTest(properties = {
        "app.rate-limit.enabled=true",
        "app.rate-limit.auth.limit=3", "app.rate-limit.auth.window-seconds=600",
        "app.rate-limit.standard.limit=6", "app.rate-limit.standard.window-seconds=600",
        "app.rate-limit.messaging.limit=2", "app.rate-limit.messaging.window-seconds=600",
        "app.rate-limit.webhook.limit=2", "app.rate-limit.webhook.window-seconds=600",
        "app.web.proxy-secret=proxy-key-for-tests",
        "app.otp.resend-ladder-seconds=0"})
@Import(CapturingSender.class)
@Transactional
class RateLimitHttpTest {

    private static final AtomicInteger NEXT_IP = new AtomicInteger(1);

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired CapturingSender sender;

    private MockMvc mvc;
    private TestAccounts accounts;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        accounts = new TestAccounts(mvc, jdbc, sender);
    }

    @Test
    @DisplayName("sign-in is counted per address: the fourth request is 429 RATE_LIMITED with Retry-After, and another address is untouched")
    void authTierByAddress() throws Exception {
        String ip = ip(), other = ip();
        for (int i = 0; i < 3; i++) otpRequest(ip).andExpect(status().isOk());
        otpRequest(ip).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"))
                .andExpect(jsonPath("$.retryAfterSeconds").isNumber())
                .andExpect(header().exists("Retry-After"));
        otpRequest(other).andExpect(status().isOk());
    }

    @Test
    @DisplayName("guessing is counted even though every guess is refused: the fourth wrong verify is 429, not another 401")
    void failedVerifiesAreCounted() throws Exception {
        String ip = ip();
        for (int i = 0; i < 3; i++) {
            mvc.perform(post("/v1/auth/otp/verify").with(from(ip)).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"requestId\":\"" + UUID.randomUUID() + "\",\"otp\":\"000000\"}"))
                    .andExpect(r -> assertThat(r.getResponse().getStatus()).isBetween(400, 499).isNotEqualTo(429));
        }
        mvc.perform(post("/v1/auth/otp/verify").with(from(ip)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"requestId\":\"" + UUID.randomUUID() + "\",\"otp\":\"000000\"}")).andExpect(status().isTooManyRequests());
    }

    @Test
    @DisplayName("a forwarded address counts only when the web vouches for it with the proxy key; a forged header joins the connecting address's bucket")
    void forwardedAddressNeedsTheKey() throws Exception {
        String proxy = ip();
        // Without the key the header is ignored: three requests "from three browsers" are one caller.
        for (int i = 0; i < 3; i++) {
            mvc.perform(otp().with(from(proxy)).header("X-InclineYou-Forwarded-For", ip()).header("X-InclineYou-Proxy-Key", "wrong"))
                    .andExpect(status().isOk());
        }
        mvc.perform(otp().with(from(proxy)).header("X-InclineYou-Forwarded-For", ip())).andExpect(status().isTooManyRequests());
        // With it, each browser is its own caller even though they all connect from the web server.
        mvc.perform(otp().with(from(proxy)).header("X-InclineYou-Forwarded-For", ip()).header("X-InclineYou-Proxy-Key", "proxy-key-for-tests"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("an invite link has a ceiling of its own: asked from four addresses, the fourth is refused by the link")
    void inviteLinkKey() throws Exception {
        String link = "/v1/invites/" + UUID.randomUUID().toString().replace("-", "");
        for (int i = 0; i < 3; i++) {
            mvc.perform(get(link).with(from(ip()))).andExpect(r -> assertThat(r.getResponse().getStatus()).isNotEqualTo(429));
        }
        mvc.perform(get(link).with(from(ip()))).andExpect(status().isTooManyRequests());
        // another link from a fresh address is fine
        mvc.perform(get("/v1/invites/" + UUID.randomUUID()).with(from(ip()))).andExpect(r -> assertThat(r.getResponse().getStatus()).isNotEqualTo(429));
    }

    @Test
    @DisplayName("the public join page is counted like sign-in")
    void joinPageIsAuthTier() throws Exception {
        String ip = ip();
        for (int i = 0; i < 3; i++) mvc.perform(get("/v1/join/somebody").with(from(ip))).andExpect(r -> assertThat(r.getResponse().getStatus()).isNotEqualTo(429));
        mvc.perform(get("/v1/join/somebody").with(from(ip))).andExpect(status().isTooManyRequests());
    }

    @Test
    @DisplayName("/health is never limited")
    void healthExempt() throws Exception {
        String ip = ip();
        for (int i = 0; i < 20; i++) mvc.perform(get("/health").with(from(ip))).andExpect(r -> assertThat(r.getResponse().getStatus()).isNotEqualTo(429));
    }

    @Test
    @DisplayName("a signed-in trainer is counted as themselves: their seventh call is 429, another trainer on the same address is not")
    void standardTierBySubject() throws Exception {
        var a = accounts.trainer(ip());
        var b = accounts.trainer(ip());
        String shared = ip();
        // The claim was counted against the pending token's subject (the number), not the trainer id.
        for (int i = 0; i < 6; i++) mvc.perform(as(get("/v1/clients"), a.token()).with(from(shared))).andExpect(status().isOk());
        mvc.perform(as(get("/v1/clients"), a.token()).with(from(shared))).andExpect(status().isTooManyRequests());
        mvc.perform(as(get("/v1/clients"), b.token()).with(from(shared))).andExpect(status().isOk());
    }

    @Test
    @DisplayName("managing signed-in browsers is STANDARD by subject, so a spent sign-in bucket on the address does not lock it")
    void sessionsRouteIsNotAuthTier() throws Exception {
        var a = accounts.trainer(ip());
        String ip = ip();
        for (int i = 0; i < 3; i++) otpRequest(ip).andExpect(status().isOk());
        otpRequest(ip).andExpect(status().isTooManyRequests());
        mvc.perform(as(get("/v1/auth/sessions"), a.token()).with(from(ip))).andExpect(status().isOk());
    }

    @Test
    @DisplayName("sending a nudge is the MESSAGING tier: the third POST in the window is 429 whatever it would have answered")
    void messagingTier() throws Exception {
        var a = accounts.trainer(ip());
        String path = "/v1/clients/" + UUID.randomUUID() + "/nudges";
        for (int i = 0; i < 2; i++) {
            mvc.perform(as(post(path), a.token()).contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(r -> assertThat(r.getResponse().getStatus()).isNotEqualTo(429));
        }
        mvc.perform(as(post(path), a.token()).contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isTooManyRequests());
        // and it did not spend the standard bucket
        mvc.perform(as(get("/v1/clients"), a.token())).andExpect(status().isOk());
    }

    @Test
    @DisplayName("the webhook has its own bucket by address: a flood of forged posts is cut off at 429 before the signature check")
    void webhookTier() throws Exception {
        String ip = ip();
        for (int i = 0; i < 2; i++) {
            mvc.perform(post("/v1/webhooks/whatsapp").with(from(ip)).contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isUnauthorized());
        }
        mvc.perform(post("/v1/webhooks/whatsapp").with(from(ip)).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    @DisplayName("a client may download their data five times an hour, whatever the standard bucket says")
    void portalExportCeiling() throws Exception {
        var t = accounts.trainer(ip());
        var c = accounts.client(t, "Priya Nair", ip());
        for (int i = 0; i < 5; i++) mvc.perform(as(get("/v1/portal/export"), c.token())).andExpect(status().isOk());
        mvc.perform(as(get("/v1/portal/export"), c.token())).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
    }

    /* ── helpers ── */

    private static String ip() {
        int n = NEXT_IP.getAndIncrement();
        return "10.77." + (n / 250) + "." + (n % 250 + 1);
    }

    private MockHttpServletRequestBuilder otp() {
        return post("/v1/auth/otp/request").contentType(MediaType.APPLICATION_JSON).content("{\"phone\":\"" + TestAccounts.randomPhone() + "\"}");
    }

    private ResultActions otpRequest(String ip) throws Exception {
        return mvc.perform(otp().with(from(ip)));
    }
}
