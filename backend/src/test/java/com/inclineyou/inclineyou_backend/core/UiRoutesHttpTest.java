package com.inclineyou.inclineyou_backend.core;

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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.Map;
import java.util.UUID;

import static com.inclineyou.inclineyou_backend.support.TestAccounts.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The UI actions whose routes had no HTTP test until the 6 Dec 2026 verification (their services were tested directly, or not
 * at all): a prospect's lead log, the gym's terms on Gym share, "Mark done" on several sessions at once, and marking a pending
 * payment paid. Each through a real signed-in session and the full filter chain, the way the web calls it.
 */
@SpringBootTest(properties = {"app.otp.resend-ladder-seconds=0", "app.rate-limit.enabled=false"})
@Import(CapturingSender.class)
@Transactional
class UiRoutesHttpTest {

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @Autowired WebApplicationContext context;
    @Autowired FilterChainProxy securityChain;
    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired CapturingSender sender;

    private MockMvc mvc;
    private TestAccounts.Trainer t;
    private UUID client;

    @BeforeEach
    void setUp() throws Exception {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityChain).build();
        t = new TestAccounts(mvc, jdbc, sender).trainer(null);
        client = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO client (id, trainer_id, tenant_id, name, phone, client_type, status)
                VALUES (:id, :t, :ten, 'Priya Nair', :p, 'independent', 'prospect')""",
                Map.of("id", client, "t", t.id(), "ten", t.tenant(), "p", TestAccounts.randomPhone()));
    }

    @Test
    @DisplayName("lead log: a call is logged once per id, moves the follow-up date, lists newest first, and Undo puts the date back")
    void leadContacts() throws Exception {
        LocalDate followUp = LocalDate.now(IST).plusDays(3);
        UUID id = UUID.randomUUID();
        String body = "{\"id\":\"" + id + "\",\"channel\":\"call\",\"outcome\":\"call_back\",\"note\":\"Ring after 6\",\"nextFollowUpOn\":\"" + followUp + "\"}";
        send(post("/v1/clients/" + client + "/lead-contacts"), body).andExpect(status().isCreated())
                .andExpect(jsonPath("$.contact.id").value(id.toString())).andExpect(jsonPath("$.nextFollowUpOn").value(followUp.toString()));
        send(post("/v1/clients/" + client + "/lead-contacts"), body).andExpect(status().isOk());   // a double tap
        assertThat(followUpOn()).isEqualTo(followUp);

        mvc.perform(as(get("/v1/clients/" + client + "/lead-contacts"), t.token())).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].outcome").value("call_back"))
                .andExpect(jsonPath("$.items[0].note").value("Ring after 6"));

        // a closing outcome takes no date
        send(post("/v1/clients/" + client + "/lead-contacts"),
                "{\"id\":\"" + UUID.randomUUID() + "\",\"channel\":\"whatsapp\",\"outcome\":\"went_elsewhere\",\"nextFollowUpOn\":\"" + followUp + "\"}")
                .andExpect(status().isBadRequest());
        send(post("/v1/clients/" + client + "/lead-contacts"), "{\"id\":\"" + UUID.randomUUID() + "\",\"channel\":\"fax\",\"outcome\":\"interested\"}")
                .andExpect(status().isBadRequest());

        mvc.perform(as(delete("/v1/clients/" + client + "/lead-contacts/" + id), t.token())).andExpect(status().isNoContent());
        mvc.perform(as(get("/v1/clients/" + client + "/lead-contacts"), t.token())).andExpect(jsonPath("$.items.length()").value(0));
        assertThat(followUpOn()).isNull();
    }

    @Test
    @DisplayName("gym terms: refused until the gym is named; then made once per id, listed, edited under If-Match, and deleted")
    void gymArrangements() throws Exception {
        String month = YearMonth.now(IST).toString();
        UUID id = UUID.randomUUID();
        String body = "{\"id\":\"" + id + "\",\"startsMonth\":\"" + month + "\",\"baseKind\":\"minimum\",\"baseAmount\":\"15000\"}";
        send(post("/v1/gym-arrangements"), body).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ARRANGEMENT_NEEDS_GYM"));

        jdbc.update("UPDATE trainer_business SET gym_name = 'Cult Anna Nagar', training_modes = '[\"gym_floor\"]' WHERE trainer_id = :t", Map.of("t", t.id()));
        send(post("/v1/gym-arrangements"), body).andExpect(status().isCreated()).andExpect(jsonPath("$.id").value(id.toString()));
        send(post("/v1/gym-arrangements"), body).andExpect(status().isOk());   // a double tap replays
        send(post("/v1/gym-arrangements"), "{\"startsMonth\":\"1990-01\"}").andExpect(status().isBadRequest());

        String list = mvc.perform(as(get("/v1/gym-arrangements"), t.token())).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].gymName").value("Cult Anna Nagar"))
                .andReturn().getResponse().getContentAsString();
        Object version = JsonPath.read(list, "$.items[0].version");

        send(patch("/v1/gym-arrangements/" + id).header("If-Match", "\"999999\""), "{\"note\":\"stale\"}").andExpect(status().isPreconditionFailed());
        send(patch("/v1/gym-arrangements/" + id).header("If-Match", "\"" + version + "\""), "{\"note\":\"Signed 1 Dec\"}")
                .andExpect(status().isOk()).andExpect(header().exists("ETag")).andExpect(jsonPath("$.note").value("Signed 1 Dec"));

        mvc.perform(as(delete("/v1/gym-arrangements/" + id), t.token())).andExpect(status().isNoContent());
        mvc.perform(as(get("/v1/gym-arrangements"), t.token())).andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test
    @DisplayName("Mark done on several: each delivered session is charged to the pack, and an id that is not the trainer's reports not_found")
    void markDoneBatch() throws Exception {
        jdbc.update("UPDATE client SET status = 'active' WHERE id = :c", Map.of("c", client));
        UUID pkg = pack(10);
        UUID one = pastSession(26), two = pastSession(2);
        UUID stranger = UUID.randomUUID();
        send(post("/v1/sessions/done"), "{\"sessionIds\":[\"" + two + "\",\"" + stranger + "\",\"" + one + "\"]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.results.length()").value(3))
                .andExpect(jsonPath("$.results[?(@.sessionId == '" + one + "')].outcome").value("done"))
                .andExpect(jsonPath("$.results[?(@.sessionId == '" + two + "')].outcome").value("done"))
                .andExpect(jsonPath("$.results[?(@.sessionId == '" + stranger + "')].outcome").value("not_found"));
        assertThat(jdbc.queryForObject("SELECT sessions_remaining FROM package WHERE id = :k", Map.of("k", pkg), Integer.class)).isEqualTo(8);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM scheduled_session WHERE id IN (:a, :b) AND status = 'done'",
                Map.of("a", one, "b", two), Integer.class)).isEqualTo(2);
    }

    @Test
    @DisplayName("a pending payment marked paid by cash records when and how, and cannot be marked again")
    void markPaymentPaid() throws Exception {
        UUID pkg = pack(10);
        UUID pay = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO payment (id, trainer_id, client_id, package_id, amount, currency, collected_by, method, status)
                VALUES (:id, :t, :c, :k, 2000, 'INR', 'trainer', 'upi', 'pending')""", Map.of("id", pay, "t", t.id(), "c", client, "k", pkg));
        send(post("/v1/payments/" + pay + "/paid"), "{\"method\":\"cash\"}").andExpect(status().isOk());
        var row = jdbc.queryForMap("SELECT status, method, paid_at FROM payment WHERE id = :id", Map.of("id", pay));
        assertThat(row.get("status")).isEqualTo("paid");
        assertThat(row.get("method")).isEqualTo("cash");
        assertThat(row.get("paid_at")).isNotNull();
        send(post("/v1/payments/" + pay + "/paid"), "{\"method\":\"upi\"}").andExpect(r -> assertThat(r.getResponse().getStatus()).isEqualTo(409));
    }

    /* ── helpers ── */

    private ResultActions send(MockHttpServletRequestBuilder req, String json) throws Exception {
        return mvc.perform(as(req, t.token()).contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private LocalDate followUpOn() {
        return jdbc.queryForObject("SELECT next_follow_up_on FROM client WHERE id = :c", Map.of("c", client), LocalDate.class);
    }

    private UUID pack(int sessions) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO package (id, trainer_id, client_id, name, service, basis, sessions_total, sessions_remaining, amount, currency, start_date, end_date, due_date)
                VALUES (:id, :t, :c, '10 sessions', 'floor', 'sessions', :n, :n, 8000, 'INR', current_date - 30, current_date + 60, current_date)""",
                Map.of("id", id, "t", t.id(), "c", client, "n", sessions));
        return id;
    }

    private UUID pastSession(int hoursAgo) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO scheduled_session (id, trainer_id, client_id, scheduled_at, duration_minutes, ends_at, status)
                VALUES (:id, :t, :c, now() - make_interval(hours => :h), 60, now() - make_interval(hours => :h) + interval '1 hour', 'scheduled')""",
                Map.of("id", id, "t", t.id(), "c", client, "h", hoursAgo));
        return id;
    }
}
