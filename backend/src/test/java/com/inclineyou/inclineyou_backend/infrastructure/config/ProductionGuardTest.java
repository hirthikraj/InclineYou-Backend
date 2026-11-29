package com.inclineyou.inclineyou_backend.infrastructure.config;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The boot guard against development defaults (pre-launch review, 29 Nov 2026). Built directly: the suite runs with it off. */
class ProductionGuardTest {

    private static AppProperties safe() {
        var p = new AppProperties();
        p.getJwt().setSecret("x".repeat(48));
        p.getJwt().setMobileEnabled(false);
        p.getOtp().setDelivery("eazyotp");
        p.getOtp().setDevCodesInLog(false);
        p.getWeb().setProxySecret("a-shared-secret");
        p.getWeb().setBaseUrl("https://app.inclineyou.com");
        p.getDatabase().setAppRolePassword("a-strong-password");
        p.getRateLimit().setEnabled(true);
        return p;
    }

    private static NamedParameterJdbcTemplate rls(Boolean active) {
        var jdbc = mock(NamedParameterJdbcTemplate.class);
        var row = new java.util.HashMap<String, Object>();
        row.put("active", active);
        when(jdbc.queryForMap(anyString(), anyMap())).thenReturn(row);
        return jdbc;
    }

    @Test
    void aSafeConfigurationBoots() {
        new ProductionGuard(safe(), rls(true)).check();
    }

    @Test
    void developmentDefaultsAreAllNamedAtOnce() {
        var p = new AppProperties();
        p.getJwt().setSecret(ProductionGuard.DEFAULT_JWT_SECRET);
        p.getJwt().setMobileEnabled(true);
        p.getRateLimit().setEnabled(false);
        // AppProperties' own defaults: log sender, codes in log, no proxy secret, localhost base URL, dev app password.
        var problems = new ProductionGuard(p, rls(false)).problems();
        assertThat(problems).hasSize(9);
        assertThatThrownBy(() -> new ProductionGuard(p, rls(false)).check())
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("JWT_SECRET")
                .hasMessageContaining("OTP_DELIVERY")
                .hasMessageContaining("Row-level security");
    }

    @Test
    void aShortSecretIsRefused() {
        var p = safe();
        p.getJwt().setSecret("short");
        assertThat(new ProductionGuard(p, rls(true)).problems()).singleElement().asString().contains("shorter than 32");
    }

    @Test
    void anOwnerConnectionIsRefused() {
        assertThat(new ProductionGuard(safe(), rls(false)).problems()).singleElement().asString().contains("inclineyou_app");
    }

    @Test
    void offMeansNoCheck() {
        var p = new AppProperties();
        p.getProductionGuard().setEnabled(false);
        new ProductionGuard(p, rls(false)).check();
    }
}
