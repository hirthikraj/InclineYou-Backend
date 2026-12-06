package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.core.tenant.TenantContext;
import com.inclineyou.inclineyou_backend.infrastructure.config.AppProperties;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.stream.Collectors;

/**
 * Who is an InclineYou admin: the numbers in {@code app.admin.phones} ({@code ADMIN_PHONES}, comma-separated).
 *
 * <p>Config and not a table, deliberately. The allowlist page can add and pause numbers; if it could also make an admin, one
 * stolen admin session would be enough to mint a second admin that outlives the first being revoked. A deploy is the only way
 * to change who administers the gate, and there is no screen for it.
 *
 * <p>An admin signs in like anybody else — a trainer session on that number — and the admin routes check the number the
 * session proved. A non-admin gets 404, not 403: the routes are not something a trainer needs to learn exist.
 */
@Component
@RequiredArgsConstructor
public class AdminAccess {

    private final AppProperties props;

    public boolean isAdmin(String phone) {
        if (phone == null) return false;
        return phones().contains(phone);
    }

    /** The signed-in caller, or 404. */
    public String requireAdmin() {
        String phone = TenantContext.current().phone();
        if (!isAdmin(phone)) throw ApiException.notFound("Not found");
        return phone;
    }

    private Set<String> phones() {
        return props.getAdmin().getPhones().stream()
                .map(AllowlistPhones::normalise)
                .filter(p -> p != null)
                .collect(Collectors.toUnmodifiableSet());
    }
}
