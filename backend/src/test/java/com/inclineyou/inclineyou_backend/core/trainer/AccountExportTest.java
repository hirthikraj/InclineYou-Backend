package com.inclineyou.inclineyou_backend.core.trainer;

import com.inclineyou.inclineyou_backend.core.tenant.CurrentScope;
import com.inclineyou.inclineyou_backend.core.tenant.TenantScope;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@code GET /v1/trainers/me/export} ("Download everything", 5 Dec 2026): every sheet's query runs against the real
 * schema, the ZIP holds the README and one CSV per sheet, the trainer's own rows are in it and another trainer's are not.
 */
@SpringBootTest
@Transactional
class AccountExportTest {

    @Autowired WebApplicationContext context;
    @Autowired NamedParameterJdbcTemplate jdbc;

    private MockMvc mvc;
    private UUID me, tenant;

    @BeforeEach
    void setUp() {
        me = trainer("+919100001191", "Coach");
        tenant = home(me);
        var auth = new UsernamePasswordAuthenticationToken(me.toString(), null, AuthorityUtils.createAuthorityList("ROLE_TRAINER"));
        mvc = MockMvcBuilders.webAppContextSetup(context).defaultRequest(get("/").principal(auth)).build();
        jdbc.queryForObject("SELECT set_config('app.trainer_id', :t, true)", Map.of("t", me.toString()), String.class);
        SecurityContextHolder.getContext().setAuthentication(auth);
        CurrentScope.set(new TenantScope.Scope(null, me, tenant, List.of(), false));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        CurrentScope.clear();
    }

    @Test
    @DisplayName("a ZIP of the README and every sheet, each with its header; my client and session in, another trainer's not")
    void everySheet() throws Exception {
        UUID asha = client(me, tenant, "Asha");
        client(me, tenant, "=cmd|' /C calc'!A0");
        UUID other = trainer("+919100001192", "Other coach");
        client(other, home(other), "Somebody else's client");
        jdbc.update("""
                INSERT INTO scheduled_session (id, tenant_id, trainer_id, client_id, scheduled_at, duration_minutes, status)
                VALUES (gen_random_uuid(), :ten::uuid, :t::uuid, :c::uuid, now() - interval '1 day', 60, 'done')
                """, Map.of("ten", tenant.toString(), "t", me.toString(), "c", asha.toString()));
        jdbc.update("INSERT INTO client_note (id, tenant_id, client_id, trainer_id, body) VALUES (gen_random_uuid(), :ten::uuid, :c::uuid, :t::uuid, 'Knee, go easy')",
                Map.of("ten", tenant.toString(), "t", me.toString(), "c", asha.toString()));

        var res = mvc.perform(get("/v1/trainers/me/export"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "application/zip"))
                .andReturn().getResponse();
        assertTrue(res.getHeader("Content-Disposition").matches("attachment; filename=\"inclineyou-export-\\d{4}-\\d{2}-\\d{2}\\.zip\""));

        var files = unzip(res.getContentAsByteArray());
        assertEquals(AccountExportJdbcRepository.SHEETS.size() + 1, files.size());
        assertTrue(files.get("README.txt").contains("sessions.csv - "));
        for (var s : AccountExportJdbcRepository.SHEETS) {
            String csv = files.get(s.file());
            assertTrue(csv != null && csv.startsWith("﻿") && csv.length() > 1, s.file() + " has no header");
        }

        String clients = files.get("clients.csv");
        assertTrue(clients.contains(",Asha,"), clients);
        assertFalse(clients.contains("Somebody else"), clients);
        assertTrue(clients.contains(",'=cmd|' /C calc'!A0,"), "a formula-looking name is written as text: " + clients);
        assertEquals(2, files.get("sessions.csv").split("\r\n").length, files.get("sessions.csv"));
        assertTrue(files.get("sessions.csv").contains(",Asha,"));
        assertTrue(files.get("client_notes.csv").contains("Knee, go easy"));
        assertTrue(files.get("profile.csv").contains("Coach"));
    }

    @Test
    @DisplayName("every sheet is one snapshot: a read-only REPEATABLE READ transaction around the whole ZIP")
    void oneSnapshot() throws Exception {
        var tx = AccountExportService.class.getMethod("export", UUID.class, AccountExportService.Sink.class)
                .getAnnotation(Transactional.class);
        assertTrue(tx != null && tx.readOnly());
        assertEquals(Isolation.REPEATABLE_READ, tx.isolation());
    }

    private UUID trainer(String phone, String name) {
        jdbc.update("INSERT INTO app_user (id, phone, role) VALUES (gen_random_uuid(), :p, 'trainer') ON CONFLICT (phone) DO NOTHING", Map.of("p", phone));
        String au = jdbc.queryForObject("SELECT id::text FROM app_user WHERE phone = :p", Map.of("p", phone), String.class);
        jdbc.update("INSERT INTO trainer (id, app_user_id, name) VALUES (gen_random_uuid(), :a::uuid, :n) ON CONFLICT (app_user_id) DO NOTHING",
                Map.of("a", au, "n", name));
        return UUID.fromString(jdbc.queryForObject("SELECT id::text FROM trainer WHERE app_user_id = :a::uuid", Map.of("a", au), String.class));
    }

    private UUID home(UUID trainer) {
        return UUID.fromString(jdbc.queryForObject("SELECT home_tenant_id::text FROM trainer WHERE id = :id::uuid",
                Map.of("id", trainer.toString()), String.class));
    }

    private UUID client(UUID trainer, UUID ten, String name) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO client (id, trainer_id, tenant_id, name, client_type, status) VALUES (:id::uuid, :t::uuid, :ten::uuid, :n, 'independent', 'active')",
                Map.of("id", id.toString(), "t", trainer.toString(), "ten", ten.toString(), "n", name));
        return id;
    }

    private static Map<String, String> unzip(byte[] bytes) throws Exception {
        var out = new LinkedHashMap<String, String>();
        try (var zin = new ZipInputStream(new ByteArrayInputStream(bytes), StandardCharsets.UTF_8)) {
            for (var e = zin.getNextEntry(); e != null; e = zin.getNextEntry()) {
                out.put(e.getName(), new String(zin.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
        return out;
    }
}
