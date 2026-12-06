package com.inclineyou.inclineyou_backend.infrastructure.ops;

import com.inclineyou.inclineyou_backend.infrastructure.config.AppProperties;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * V53's break-glass log is append-only by trigger and invisible to the request role.
 *
 * <p>{@code @Transactional} on purpose: the table refuses DELETE and TRUNCATE, so a committing test could never clean up
 * after itself; rolling back is the only way a test row leaves. Each test therefore ends on at most ONE expected
 * failure — a raised exception aborts the transaction, and nothing after it could run. The request-role check opens
 * its own connection, like {@code TenantIsolationTest}, and writes nothing.
 */
@SpringBootTest
@Transactional
@DisplayName("break-glass log (V53)")
class BreakglassLogTest {

    private static final String SHA = "a".repeat(64);

    @Autowired NamedParameterJdbcTemplate jdbc;
    @Autowired AppProperties props;
    @Value("${spring.datasource.url}") String url;

    private UUID open(String mode) {
        return jdbc.queryForObject("""
                INSERT INTO ops_breakglass_log (operator, reason, mode, client_ip)
                VALUES ('Test operator', 'pause a number: admin page down', :mode, '203.0.113.7')
                RETURNING id""", Map.of("mode", mode), UUID.class);
    }

    private int close(UUID id) {
        return jdbc.update("""
                UPDATE ops_breakglass_log SET closed_at = now(), log_text = 'select 1;', log_sha256 = :sha
                WHERE id = :id""", Map.of("id", id, "sha", SHA));
    }

    @Test
    @DisplayName("a session opens, then closes once with its log and fingerprint")
    void opensAndClosesOnce() {
        UUID id = open("write");
        assertThat(close(id)).isEqualTo(1);

        Map<String, Object> row = jdbc.queryForMap(
                "SELECT mode, log_text, log_sha256, closed_at IS NOT NULL AS closed FROM ops_breakglass_log WHERE id = :id",
                Map.of("id", id));
        assertThat(row).containsEntry("mode", "write").containsEntry("log_text", "select 1;")
                .containsEntry("log_sha256", SHA).containsEntry("closed", true);
    }

    @Test
    @DisplayName("a closed session's record cannot change")
    void closedRowIsFrozen() {
        UUID id = open("read");
        close(id);
        assertThatThrownBy(() -> jdbc.update(
                "UPDATE ops_breakglass_log SET log_text = 'nothing to see' WHERE id = :id", Map.of("id", id)))
                .isInstanceOf(DataAccessException.class)
                .rootCause().hasMessageContaining("is closed");
    }

    @Test
    @DisplayName("closing may not rewrite what the opening recorded")
    void closingCannotRewriteTheReason() {
        UUID id = open("write");
        assertThatThrownBy(() -> jdbc.update("""
                UPDATE ops_breakglass_log
                SET reason = 'routine check', closed_at = now(), log_text = 'x', log_sha256 = :sha
                WHERE id = :id""", Map.of("id", id, "sha", SHA)))
                .isInstanceOf(DataAccessException.class)
                .rootCause().hasMessageContaining("may only set");
    }

    @Test
    @DisplayName("closing is one act: an end time without the log is refused")
    void halfCloseIsRefused() {
        UUID id = open("read");
        assertThatThrownBy(() -> jdbc.update(
                "UPDATE ops_breakglass_log SET closed_at = now() WHERE id = :id", Map.of("id", id)))
                .isInstanceOf(DataAccessException.class)
                .rootCause().hasMessageContaining("ops_breakglass_log_closed_pair");
    }

    @Test
    @DisplayName("rows are never deleted")
    void deleteIsRefused() {
        UUID id = open("read");
        assertThatThrownBy(() -> jdbc.update("DELETE FROM ops_breakglass_log WHERE id = :id", Map.of("id", id)))
                .isInstanceOf(DataAccessException.class)
                .rootCause().hasMessageContaining("never deleted");
    }

    @Test
    @DisplayName("the table cannot be truncated")
    void truncateIsRefused() {
        assertThatThrownBy(() -> jdbc.getJdbcTemplate().execute("TRUNCATE ops_breakglass_log"))
                .isInstanceOf(DataAccessException.class)
                .rootCause().hasMessageContaining("never deleted");
    }

    @Test
    @DisplayName("a reason is required and the mode is read or write")
    void reasonAndModeAreChecked() {
        assertThatThrownBy(() -> jdbc.update("""
                INSERT INTO ops_breakglass_log (operator, reason, mode) VALUES ('Test operator', '   ', 'admin')""",
                Map.of()))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    @DisplayName("the request role can neither read nor write it")
    void requestRoleHasNoAccess() throws SQLException {
        try (Connection c = DriverManager.getConnection(url,
                props.getDatabase().getAppRole(), props.getDatabase().getAppRolePassword());
             Statement s = c.createStatement()) {
            assertThatThrownBy(() -> s.executeQuery("SELECT count(*) FROM ops_breakglass_log"))
                    .isInstanceOf(SQLException.class)
                    .hasMessageContaining("permission denied");
        }
    }
}
