package com.inclineyou.inclineyou_backend.core.webhook;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * api-contract 1.2 sy-a1, the provider's delivery-status webhook. It is the one public POST that writes, and the HMAC over the raw
 * body is its only authentication — so what is pinned here is that nothing unsigned, mis-signed or signed with another secret
 * moves a row, and that the registration handshake answers only the token we configured.
 */
@SpringBootTest(properties = {
        "app.otp.whatsapp.app-secret=test-app-secret",
        "app.otp.whatsapp.verify-token=test-verify-token"})
@Transactional
class WhatsAppWebhookTest {

    private static final String SECRET = "test-app-secret";

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;

    private MockMvc mvc;
    private UUID requestId;
    private String messageId;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        requestId = UUID.randomUUID();
        messageId = "wamid." + UUID.randomUUID();
        jdbc.update("""
                INSERT INTO otp_request (id, phone, purpose, otp_hash, expires_at, provider_message_id, delivery_status)
                VALUES (:id, '+919812300001', 'sign_in', 'x', now() + interval '5 minutes', :m, 'sent')
                """, Map.of("id", requestId, "m", messageId));
    }

    @Test
    @DisplayName("a correctly signed status moves the sign-in code's delivery forward")
    void signedBodyIsApplied() throws Exception {
        byte[] body = statusBody("delivered");
        post(body, sign(body, SECRET)).andExpect(status().isOk());
        assertThat(deliveryStatus()).isEqualTo("delivered");
    }

    @Test
    @DisplayName("no signature, a malformed one, another secret's, or a signature over a different body: 401 and nothing moves")
    void forgedBodiesRefused() throws Exception {
        byte[] body = statusBody("failed");
        String other = sign(statusBody("delivered"), SECRET);   // valid for a different body
        for (String sig : new String[] {null, "", "sha256=", "sha256=zz", "md5=" + sign(body, SECRET).substring(7),
                sign(body, "someone-elses-secret"), other}) {
            post(body, sig).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("WEBHOOK_SIGNATURE"));
        }
        assertThat(deliveryStatus()).isEqualTo("sent");
    }

    @Test
    @DisplayName("a signed body that is not JSON, or names an unknown state, is accepted and changes nothing")
    void signedJunkIsHarmless() throws Exception {
        byte[] junk = "not json".getBytes(StandardCharsets.UTF_8);
        post(junk, sign(junk, SECRET)).andExpect(status().isOk());
        byte[] weird = statusBody("exploded");
        post(weird, sign(weird, SECRET)).andExpect(status().isOk());
        assertThat(deliveryStatus()).isEqualTo("sent");
    }

    @Test
    @DisplayName("the registration handshake echoes the challenge only for subscribe + our token")
    void verifyHandshake() throws Exception {
        mvc.perform(get("/v1/webhooks/whatsapp").param("hub.mode", "subscribe").param("hub.verify_token", "test-verify-token")
                        .param("hub.challenge", "12345"))
                .andExpect(status().isOk()).andExpect(content().string("12345"));
        mvc.perform(get("/v1/webhooks/whatsapp").param("hub.mode", "subscribe").param("hub.verify_token", "wrong")
                        .param("hub.challenge", "12345"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("WEBHOOK_VERIFY_FAILED"));
        mvc.perform(get("/v1/webhooks/whatsapp").param("hub.mode", "unsubscribe").param("hub.verify_token", "test-verify-token")
                        .param("hub.challenge", "12345"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/v1/webhooks/whatsapp").param("hub.mode", "subscribe").param("hub.verify_token", "test-verify-token"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("WhatsAppSignature: a blank secret refuses everything, even a body 'signed' with the blank secret")
    void blankSecretRefusesAll() {
        byte[] body = statusBody("delivered");
        assertThat(WhatsAppSignature.valid("sha256=" + HexFormat.of().formatHex(WhatsAppSignature.hmac(body, " ")), body, " ")).isFalse();
        assertThat(WhatsAppSignature.valid(sign(body, SECRET), body, null)).isFalse();
        assertThat(WhatsAppSignature.same("a", null)).isFalse();
    }

    /* ── helpers ── */

    private ResultActions post(byte[] body, String signature) throws Exception {
        var req = org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/v1/webhooks/whatsapp")
                .contentType(MediaType.APPLICATION_JSON).content(body);
        if (signature != null) req.header("X-Hub-Signature-256", signature);
        return mvc.perform(req);
    }

    private byte[] statusBody(String state) {
        return ("{\"object\":\"whatsapp_business_account\",\"entry\":[{\"changes\":[{\"value\":{\"statuses\":[{\"id\":\"" + messageId
                + "\",\"status\":\"" + state + "\"}]}}]}]}").getBytes(StandardCharsets.UTF_8);
    }

    private static String sign(byte[] body, String secret) {
        return "sha256=" + HexFormat.of().formatHex(WhatsAppSignature.hmac(body, secret));
    }

    private String deliveryStatus() {
        return jdbc.queryForObject("SELECT delivery_status FROM otp_request WHERE id = :id", Map.of("id", requestId), String.class);
    }
}
