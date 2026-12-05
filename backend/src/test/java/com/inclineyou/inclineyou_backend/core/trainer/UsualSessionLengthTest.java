package com.inclineyou.inclineyou_backend.core.trainer;

import com.inclineyou.inclineyou_backend.core.tenant.CurrentScope;
import com.inclineyou.inclineyou_backend.core.tenant.TenantScope;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * V65 · the trainer's usual session length, over HTTP: 60 until said, the round trip, the refusals (off the 5-minute
 * grid, under 15, over 240), and that a booking with no length and no client length now takes it — where it was a 60
 * written in the service. A client's own length still wins over it.
 */
@SpringBootTest
@Transactional
class UsualSessionLengthTest {

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @Autowired WebApplicationContext context;
    @Autowired NamedParameterJdbcTemplate jdbc;

    private MockMvc mvc;
    private UUID me, tenant, client;

    @BeforeEach
    void setUp() {
        String phone = "+919100006501";
        jdbc.update("INSERT INTO app_user (id, phone, role) VALUES (gen_random_uuid(), :p, 'trainer') ON CONFLICT (phone) DO NOTHING", Map.of("p", phone));
        String appUserId = jdbc.queryForObject("SELECT id::text FROM app_user WHERE phone = :p", Map.of("p", phone), String.class);
        jdbc.update("INSERT INTO trainer (id, app_user_id, name) VALUES (gen_random_uuid(), :a::uuid, 'Coach') ON CONFLICT (app_user_id) DO NOTHING", Map.of("a", appUserId));
        me = UUID.fromString(jdbc.queryForObject("SELECT id::text FROM trainer WHERE app_user_id = :a::uuid", Map.of("a", appUserId), String.class));
        tenant = UUID.fromString(jdbc.queryForObject("SELECT home_tenant_id::text FROM trainer WHERE id = :id::uuid",
                Map.of("id", me.toString()), String.class));
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .defaultRequest(get("/").principal(new UsernamePasswordAuthenticationToken(
                        me.toString(), null, AuthorityUtils.createAuthorityList("ROLE_TRAINER"))))
                .build();
        jdbc.queryForObject("SELECT set_config('app.trainer_id', :t, true)", Map.of("t", me.toString()), String.class);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(me.toString(), null, AuthorityUtils.createAuthorityList("ROLE_TRAINER")));
        CurrentScope.set(new TenantScope.Scope(null, me, tenant, List.of(), false));
        client = UUID.randomUUID();
        jdbc.update("INSERT INTO client (id, trainer_id, tenant_id, name, client_type, status) VALUES (:id::uuid, :t::uuid, :ten::uuid, 'Ravi', 'independent', 'active')",
                Map.of("id", client.toString(), "t", me.toString(), "ten", tenant.toString()));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        CurrentScope.clear();
    }

    @Test
    @DisplayName("60 until said; a 5-minute step round-trips; off the grid, under 15 and over 240 are refused")
    void roundTrip() throws Exception {
        mvc.perform(get("/v1/trainers/me")).andExpect(status().isOk()).andExpect(jsonPath("$.sessionMinutes").value(60));
        patchMinutes("45").andExpect(status().isOk()).andExpect(jsonPath("$.sessionMinutes").value(45));
        for (String bad : new String[]{"47", "10", "300", "\"45\""}) patchMinutes(bad).andExpect(status().isBadRequest());
        mvc.perform(get("/v1/trainers/me")).andExpect(jsonPath("$.sessionMinutes").value(45));
        // The shell's read carries it too, for the booking panel.
        mvc.perform(get("/v1/me")).andExpect(status().isOk()).andExpect(jsonPath("$.sessionMinutes").value(45));
        // A PATCH about something else leaves it.
        mvc.perform(patch("/v1/trainers/me").contentType(MediaType.APPLICATION_JSON).content("{\"headline\":\"Strength coach\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sessionMinutes").value(45));
    }

    @Test
    @DisplayName("a booking with no length takes the usual one; the client's own length still wins")
    void bookingFallsToIt() throws Exception {
        patchMinutes("90").andExpect(status().isOk());
        book(1).andExpect(status().isCreated()).andExpect(jsonPath("$.durationMinutes").value(90));

        jdbc.update("UPDATE client_schedule SET session_duration_minutes = 45 WHERE client_id = :c::uuid", Map.of("c", client.toString()));
        book(2).andExpect(status().isCreated()).andExpect(jsonPath("$.durationMinutes").value(45));
    }

    private org.springframework.test.web.servlet.ResultActions patchMinutes(String value) throws Exception {
        return mvc.perform(patch("/v1/trainers/me").contentType(MediaType.APPLICATION_JSON).content("{\"sessionMinutes\":" + value + "}"));
    }

    private org.springframework.test.web.servlet.ResultActions book(int days) throws Exception {
        long at = LocalDate.now(IST).plusDays(10 + days).atTime(8, 0).atZone(IST).toInstant().toEpochMilli();
        return mvc.perform(post("/v1/sessions").contentType(MediaType.APPLICATION_JSON)
                .content("{\"id\":\"" + UUID.randomUUID() + "\",\"clientId\":\"" + client + "\",\"scheduledAt\":" + at + "}"));
    }
}
