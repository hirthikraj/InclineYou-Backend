package com.inclineyou.inclineyou_backend.core.client;

import com.inclineyou.inclineyou_backend.core.client.dto.UpdateClientRequest;
import com.inclineyou.inclineyou_backend.core.client.dto.UpdateClientRequest.GoalTarget;
import com.inclineyou.inclineyou_backend.core.tenant.CurrentScope;
import com.inclineyou.inclineyou_backend.core.tenant.TenantScope;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import com.inclineyou.inclineyou_backend.shared.wire.Patch;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * V54: the goal's why, date and measures. Written with the goal, consent-locked like it, cleared with it, and each
 * measure's start and now read from the assessments rather than stored.
 */
@SpringBootTest
@Transactional
class ClientGoalTest {

    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired ClientWriteService writes;
    @Autowired ClientFileService files;

    private UUID trainer;
    private UUID tenant;
    private UUID client;

    @BeforeEach
    void setUp() {
        String e164 = "+919100000092";
        jdbc.update("INSERT INTO app_user (id, phone, role) VALUES (gen_random_uuid(), :phone, 'trainer') ON CONFLICT (phone) DO NOTHING",
                Map.of("phone", e164));
        String appUser = jdbc.queryForObject("SELECT id::text FROM app_user WHERE phone = :phone", Map.of("phone", e164), String.class);
        jdbc.update("INSERT INTO trainer (id, app_user_id, name) VALUES (gen_random_uuid(), :a::uuid, 'Goal coach') ON CONFLICT (app_user_id) DO NOTHING",
                Map.of("a", appUser));
        trainer = UUID.fromString(jdbc.queryForObject("SELECT id::text FROM trainer WHERE app_user_id = :a::uuid", Map.of("a", appUser), String.class));
        tenant = UUID.fromString(jdbc.queryForObject("SELECT home_tenant_id::text FROM trainer WHERE id = :id::uuid",
                Map.of("id", trainer.toString()), String.class));
        client = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO client (id, trainer_id, name, client_type, membership_status, invited_at, accepted_at)
                VALUES (:id::uuid, :tid::uuid, 'Divya', 'independent', 'accepted', now(), now())""",
                Map.of("id", client.toString(), "tid", trainer.toString()));
        CurrentScope.set(new TenantScope.Scope(null, trainer, tenant, List.of(), false));
    }

    @AfterEach
    void tearDown() {
        CurrentScope.clear();
    }

    @Test
    @DisplayName("the goal is written with its why, date and measures; start and now come from the assessments")
    void writesAndReads() {
        reading("waist", 86, 20);
        writes.patch(trainer, client, req(Patch.of("Fit into my wedding lehenga"), Patch.of("The wedding is in March"),
                Patch.of(LocalDate.now().plusMonths(3)), Patch.of(List.of(new GoalTarget("waist", BigDecimal.valueOf(78))))), null);
        assertEquals(LocalDate.now().toString(), files.get(trainer, client).goalDetail().setOn(), "stamped by the trigger");
        // Ten days on: the goal was set then, and a newer tape reading has come in since.
        jdbc.update("UPDATE client SET goal_set_on = current_date - 10 WHERE id = :c::uuid", Map.of("c", client.toString()));
        reading("waist", 83, 0);

        var goal = files.get(trainer, client).goalDetail();
        assertNotNull(goal);
        assertEquals("The wedding is in March", goal.why());
        assertEquals("trainer", goal.setBy());
        var waist = goal.measures().get(0);
        assertEquals("cm", waist.unit());
        assertEquals(0, waist.target().compareTo(BigDecimal.valueOf(78)));
        assertEquals(0, waist.start().value().compareTo(BigDecimal.valueOf(86)), "the reading the goal was set against");
        assertEquals(0, waist.now().value().compareTo(BigDecimal.valueOf(83)), "the newest reading");
    }

    @Test
    @DisplayName("a why with no goal, a health target, a key twice or a past date is refused; clearing the goal clears the rest")
    void refusalsAndClearing() {
        assertThrows(ApiException.class, () -> writes.patch(trainer, client, req(null, Patch.of("Because"), null, null), null));
        writes.patch(trainer, client, req(Patch.of("Run 10k"), null, null, null), null);
        assertThrows(ApiException.class, () -> writes.patch(trainer, client,
                req(null, null, null, Patch.of(List.of(new GoalTarget("bp", BigDecimal.TEN)))), null));
        assertThrows(ApiException.class, () -> writes.patch(trainer, client, req(null, null, null,
                Patch.of(List.of(new GoalTarget("weight", BigDecimal.TEN), new GoalTarget("weight", BigDecimal.ONE)))), null));
        assertThrows(ApiException.class, () -> writes.patch(trainer, client,
                req(null, null, Patch.of(LocalDate.now().minusDays(1)), null), null));

        writes.patch(trainer, client, req(null, Patch.of("A first race"), null,
                Patch.of(List.of(new GoalTarget("plank", BigDecimal.valueOf(120))))), null);
        writes.patch(trainer, client, req(Patch.of(null), null, null, null), null);
        var row = jdbc.queryForMap("SELECT goal_why, goal_targets::text AS t, goal_set_on FROM client WHERE id = :c::uuid",
                Map.of("c", client.toString()));
        assertNull(row.get("goal_why"));
        assertNull(row.get("t"));
        assertNull(row.get("goal_set_on"));
        assertNull(files.get(trainer, client).goalDetail());
    }

    @Test
    @DisplayName("before consent the why is 409 CONSENT_REQUIRED, like the goal")
    void consentLocked() {
        var waiting = UUID.randomUUID();
        jdbc.update("INSERT INTO client (id, trainer_id, name, client_type, goal) VALUES (:id::uuid, :tid::uuid, 'Kavya', 'independent', 'Run 10k')",
                Map.of("id", waiting.toString(), "tid", trainer.toString()));
        var e = assertThrows(ApiException.class, () -> writes.patch(trainer, waiting, req(null, Patch.of("Because"), null, null), null));
        assertEquals(ConsentGate.CODE, e.getCode());
    }

    private static UpdateClientRequest req(Patch<String> goal, Patch<String> why, Patch<LocalDate> on, Patch<List<GoalTarget>> targets) {
        return new UpdateClientRequest(null, null, null, null, goal, null, null, null, null, null, null, null, null, null, null,
                why, on, targets);
    }

    private void reading(String key, int value, int daysAgo) {
        var tpl = UUID.randomUUID();
        jdbc.update("INSERT INTO assessment_template (id, trainer_id, tenant_id, name) VALUES (:id::uuid, :t::uuid, :ten::uuid, 'T ' || :id)",
                Map.of("id", tpl.toString(), "t", trainer.toString(), "ten", tenant.toString()));
        var p = new HashMap<String, Object>();
        p.put("tpl", tpl.toString());
        p.put("id", UUID.randomUUID().toString()); p.put("c", client.toString()); p.put("t", trainer.toString());
        p.put("ten", tenant.toString()); p.put("form", "{\"measurements\":[{\"key\":\"" + key + "\"}],\"questions\":[]}");
        p.put("r", "{\"" + key + "\":" + value + "}"); p.put("d", daysAgo + " days");
        jdbc.update("""
                INSERT INTO assessment (id, client_id, trainer_id, tenant_id, template_id, name, form, readings, due_on, completed_at, entered_by)
                VALUES (:id::uuid, :c::uuid, :t::uuid, :ten::uuid, :tpl::uuid, 'Check', CAST(:form AS jsonb), CAST(:r AS jsonb), CURRENT_DATE,
                        now() - CAST(:d AS interval), 'trainer')""", p);
    }
}
