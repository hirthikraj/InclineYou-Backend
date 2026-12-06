package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.core.allowlist.dto.AddAllowlistRequest;
import com.inclineyou.inclineyou_backend.core.allowlist.dto.AllowlistEntry;
import com.inclineyou.inclineyou_backend.core.allowlist.dto.AllowlistPatch;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import com.inclineyou.inclineyou_backend.shared.wire.Items;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/**
 * {@code /v1/admin/allowlist} — the invite-only gate's list (api-contract 1.2, adm-a1…adm-a4). A trainer session on an admin's
 * number ({@link AdminAccess}); anybody else is 404. {@code SecurityConfig}'s catch-all already wants {@code ROLE_TRAINER}.
 */
@RestController
@RequestMapping("/v1/admin/allowlist")
@RequiredArgsConstructor
public class AllowlistAdminController {

    private final AdminAccess admins;
    private final AllowlistService service;

    @GetMapping
    public Items<AllowlistEntry> list(@RequestParam(required = false) String q,
                                      @RequestParam(required = false) String status) {
        admins.requireAdmin();
        return Items.of(service.list(q, status));
    }

    @PostMapping
    public ResponseEntity<AllowlistEntry> add(@Valid @RequestBody AddAllowlistRequest body) {
        String admin = admins.requireAdmin();
        return ResponseEntity.status(HttpStatus.CREATED).body(service.add(body, admin));
    }

    @PatchMapping("/{id}")
    public AllowlistEntry update(@PathVariable String id, @Valid @RequestBody AllowlistPatch body) {
        String admin = admins.requireAdmin();
        return service.update(uuid(id), body, admin);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> remove(@PathVariable String id) {
        String admin = admins.requireAdmin();
        service.remove(uuid(id), admin);
        return ResponseEntity.noContent().build();
    }

    private static UUID uuid(String raw) {
        try {
            return UUID.fromString(raw);
        } catch (IllegalArgumentException e) {
            throw new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "That number is not on the list.");
        }
    }
}
