package com.inclineyou.inclineyou_backend.core.auth.token;

import com.inclineyou.inclineyou_backend.infrastructure.config.AppProperties;
import io.jsonwebtoken.JwtException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/**
 * The mobile credential: a signed, self-contained, unrevokable JWT.
 *
 * <p>This is a thin adapter over {@link JwtService}, which keeps every existing
 * claim exactly as it was. Old tokens issued before tenancy have no {@code tid}
 * claim and must keep working for their full seven days — {@link #resolve}
 * returns a null tenant for those and {@code TenantScope} falls back to the
 * trainer's home workspace. Rejecting them instead would sign out every trainer
 * in the field on the deploy that turned this on.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class JwtTokenIssuer implements AuthTokenIssuer {

    private final JwtService jwtService;
    private final AppProperties props;

    public static final String KIND = "jwt";

    @Override
    public String kind() { return KIND; }

    /**
     * Three dot-separated base64 segments. Structural, so a mobile request never
     * pays a database round trip to establish that its token is a JWT.
     */
    @Override
    public boolean handles(String rawToken) {
        if (rawToken == null || rawToken.startsWith(SessionTokenIssuer.PREFIX)) return false;
        int first = rawToken.indexOf('.');
        return first > 0 && rawToken.indexOf('.', first + 1) > first;
    }

    @Override
    public IssuedToken issue(AuthPrincipal p, TokenContext context) {
        String token = jwtService.build(p.subject(), p.phone(), p.role(), p.tenantId());
        return new IssuedToken(token, KIND, jwtService.parse(token).getExpiration().toInstant(), null);
    }

    @Override
    public Optional<AuthPrincipal> resolve(String rawToken) {
        try {
            var claims = jwtService.parse(rawToken);
            // A step-up ticket is a second factor carried beside the bearer token, never one (20 Nov 2026). It was
            // accepted here like any signed JWT, so on the authenticated() routes — /v1/auth/sessions and POST
            // /v1/trainers — the ticket alone signed the caller in. StepUpService reads tickets itself, not through here.
            if (JwtService.ROLE_STEP_UP.equals(claims.get("role", String.class))) return Optional.empty();
            // With mobile JWTs off (the v1 default) only the 15-minute pending token is a JWT. A trainer or client JWT —
            // minted while the flag was on, or signed by anyone holding the secret — is refused, so pausing, removing,
            // signing out and changing a number reach every credential that can still open data.
            String role = jwtService.extractRole(claims);
            if (!props.getJwt().isMobileEnabled() && !JwtService.ROLE_PENDING.equals(role)) {
                // Validly signed but refused: an old mobile token, or a sign the secret has leaked. Worth a line at INFO.
                log.info("refused a {} JWT: mobile JWTs are off", role);
                return Optional.empty();
            }
            return Optional.of(new AuthPrincipal(
                    claims.getSubject(),
                    claims.get("phone", String.class),
                    role,
                    jwtService.extractTenantId(claims),
                    claims.getExpiration().toInstant()));
        } catch (io.jsonwebtoken.ExpiredJwtException e) {
            // Routine: the 15-minute pending token runs out every day. Not worth a line in production.
            log.debug("JWT expired: {}", e.getMessage());
            return Optional.empty();
        } catch (JwtException | IllegalArgumentException e) {
            // A bad signature or a mangled token is either a bug or somebody forging one; production logs at INFO must see it.
            log.warn("JWT parse failed: {}", e.getMessage());
            return Optional.empty();
        }
    }

    @Override
    public Optional<IssuedToken> describe(String rawToken) {
        return resolve(rawToken).map(p -> new IssuedToken(rawToken, KIND, p.expiresAt(), null));
    }

    @Override
    public String failureCode(String rawToken) {
        try {
            jwtService.parse(rawToken);
            return null;
        } catch (io.jsonwebtoken.ExpiredJwtException e) {
            return "SESSION_EXPIRED";
        } catch (JwtException | IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * A JWT cannot be revoked, and pretending otherwise would be worse than
     * saying so. The phone signs out locally; the token dies on its own clock.
     */
    @Override
    public void revoke(String rawToken) {
        log.debug("JWT revoke is a no-op — the token expires on its own");
    }

    /**
     * The workspace is a signed claim, so moving it means a new signature.
     * Returning false is how the caller is told to expect a fresh token.
     */
    @Override
    public boolean switchTenant(String rawToken, UUID tenantId) {
        return false;
    }
}
