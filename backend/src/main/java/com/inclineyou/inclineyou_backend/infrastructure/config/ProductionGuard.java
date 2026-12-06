package com.inclineyou.inclineyou_backend.infrastructure.config;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Refuses to start a deployed API whose configuration still carries a development default that is unsafe in front of
 * real people (pre-launch review, 29 Nov 2026).
 *
 * <p>Every item below used to be a default that a forgotten environment variable would silently ship, and most of them
 * were "protected" by a log line. A warning is one more line in a log nobody reads on launch day; a refusal to boot is
 * read by whoever is deploying, before the first trainer signs in. So: one check, every problem listed at once (a
 * deployment that forgot one variable usually forgot three), and the fix named for each.
 *
 * <p>On by default — the property is {@code app.production-guard.enabled} ({@code PRODUCTION_GUARD_ENABLED}). The
 * {@code dev} profile ({@code ./mvnw spring-boot:run}), the test suite and the local docker compose stack switch it off,
 * because each of them is exactly the configuration it refuses. Anything with no profile — a packaged jar on a server —
 * keeps it.
 *
 * <p>Deliberately separate from {@link TransportSecurityCheck}: that one infers "a real deployment" from an encrypted
 * database connection, which a plaintext private network never shows. This one does not guess.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ProductionGuard {

    /** The OTP senders that deliver to a real phone. Anything else is a development or test sender. */
    static final java.util.Set<String> REAL_SENDERS = java.util.Set.of("eazyotp", "pingtochat", "whatsapp");


    /** The yml fallback for JWT_SECRET. It is in the repository, so a token signed with it is a token anyone can sign. */
    static final String DEFAULT_JWT_SECRET = "dev-only-secret-change-before-production-32chars";
    /** The yml fallback for APP_DB_PASSWORD, likewise public. */
    static final String DEFAULT_APP_DB_PASSWORD = "inclineyou_app_dev";

    private final AppProperties props;
    private final NamedParameterJdbcTemplate jdbc;

    @PostConstruct
    public void check() {
        if (!props.getProductionGuard().isEnabled()) {
            log.warn("Production guard is OFF (app.production-guard.enabled=false). Correct for development, the test "
                    + "suite and the local compose stack; never for a deployment real people use.");
            return;
        }
        List<String> problems = problems();
        if (problems.isEmpty()) {
            log.info("Production guard: configuration passed.");
            return;
        }
        StringBuilder msg = new StringBuilder("Refusing to start: this configuration is not safe for real users.\n");
        for (String p : problems) msg.append("\n  - ").append(p);
        msg.append("\n\nFix each item, or — only for a local or CI stack — set PRODUCTION_GUARD_ENABLED=false.");
        throw new IllegalStateException(msg.toString());
    }

    List<String> problems() {
        List<String> out = new ArrayList<>();

        String secret = props.getJwt().getSecret();
        if (secret == null || secret.isBlank() || DEFAULT_JWT_SECRET.equals(secret)) {
            out.add("JWT_SECRET is unset or the public development default. Anyone could sign tokens. "
                    + "Set it to at least 32 random bytes (e.g. `openssl rand -base64 48`).");
        } else if (secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            out.add("JWT_SECRET is shorter than 32 bytes. Use `openssl rand -base64 48`.");
        }

        // A real provider, or refuse: `log` reaches nobody, and `fixed` (the end-to-end stack's sender) lets ANYONE in
        // with one known code. Named by what is allowed rather than what is not, so a future test sender is refused too.
        String delivery = props.getOtp().getDelivery();
        if (delivery == null || !REAL_SENDERS.contains(delivery.toLowerCase(java.util.Locale.ROOT))) {
            out.add("OTP_DELIVERY is `" + delivery + "`: that is not a real sender, so codes would reach nobody or one "
                    + "known code would let anyone in. Set it to eazyotp (or pingtochat / whatsapp) with that sender's "
                    + "credentials.");
        }
        if (props.getOtp().isDevCodesInLog()) {
            out.add("OTP_DEV_CODES_IN_LOG is true: every sign-in code would be written to the log. Set it to false.");
        }

        if (props.getWeb().getProxySecret() == null || props.getWeb().getProxySecret().isBlank()) {
            out.add("WEB_PROXY_SECRET is unset: every web user would share the Next server's address, and six sign-ins "
                    + "would block web sign-in for everyone. Set it here and as INCLINEYOU_PROXY_SECRET on the web.");
        }
        String base = props.getWeb().getBaseUrl();
        if (base == null || !base.startsWith("https://")) {
            out.add("WEB_BASE_URL is not an https:// origin (it is `" + base + "`): invite links would point there.");
        }

        if (DEFAULT_APP_DB_PASSWORD.equals(props.getDatabase().getAppRolePassword())) {
            out.add("APP_DB_PASSWORD is unset or the public development default. Set a strong password.");
        }

        if (!props.getRateLimit().isEnabled()) {
            out.add("RATE_LIMIT_ENABLED is false. The request limiter must be on in front of real users.");
        }

        if (props.getJwt().isMobileEnabled()) {
            out.add("MOBILE_JWT_ENABLED is true: trainers and clients would get 7-day tokens that pausing, removing "
                    + "or signing out cannot end. The phone app is not in v1; set it to false.");
        }

        Boolean rls = rowSecurityActive();
        if (!Boolean.TRUE.equals(rls)) {
            out.add("Row-level security is not active for the request connection (row_security_active = " + rls + "). "
                    + "APP_DB_USERNAME must be the non-owning inclineyou_app role, not the schema owner.");
        }
        return out;
    }

    private Boolean rowSecurityActive() {
        try {
            Map<String, Object> row = jdbc.queryForMap("SELECT row_security_active('client') AS active", Map.of());
            return (Boolean) row.get("active");
        } catch (RuntimeException e) {
            return null;
        }
    }
}
