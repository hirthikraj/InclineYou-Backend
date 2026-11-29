package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.core.allowlist.dto.AddAllowlistRequest;
import com.inclineyou.inclineyou_backend.core.allowlist.dto.AllowlistEntry;
import com.inclineyou.inclineyou_backend.core.allowlist.dto.AllowlistPatch;
import com.inclineyou.inclineyou_backend.core.auth.session.SessionStore;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * The admin's allowlist: add, pause / resume, re-note, remove.
 *
 * <p>Pausing or removing a number that already has a trainer account also ENDS that trainer's web sessions, through
 * {@link SessionStore} (Redis and the table both — the lesson of {@code erase_account()}): a pause that waited for the session
 * to lapse would be a pause of up to thirty days. A phone's JWT cannot be revoked; the phone build is out of v1, and its next
 * sign-in is refused like any other.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AllowlistService {

    static final String REVOKE_REASON = "support";

    private final AllowlistJdbcRepository repo;
    private final SessionStore sessions;
    private final AdminAccess admins;

    /**
     * A trainer's number changed. Their allowlist row moves with them. An admin usually has no row — the seat is
     * ADMIN_PHONES, which names the OLD number and only a deploy can change — so the new number gets an active row, or the
     * admin's next sign-in would be INVITE_ONLY. They keep trainer access; admin access returns when ADMIN_PHONES is updated.
     */
    @Transactional
    public void followPhone(String previous, String next) {
        if (repo.followPhone(previous, next)) return;
        if (admins.isAdmin(previous)) {
            repo.ensureActive(next, "Admin's new number: update ADMIN_PHONES", previous);
            log.warn("allowlist: admin {} changed number to {}; ADMIN_PHONES still names the old one", masked(previous), masked(next));
        }
    }

    public List<AllowlistEntry> list(String q, String status) {
        if (status != null && !status.isBlank() && !status.equals("active") && !status.equals("paused")) {
            throw ApiException.validation("status: must be active or paused");
        }
        return repo.list(q, status == null || status.isBlank() ? null : status);
    }

    @Transactional
    public AllowlistEntry add(AddAllowlistRequest req, String admin) {
        String phone = AllowlistPhones.normalise(req.phone());
        if (phone == null) throw ApiException.validation("phone: must be an Indian mobile number — 10 digits starting 6, 7, 8 or 9");
        String note = blankToNull(req.note());
        UUID id = repo.insert(phone, note, admin)
                .orElseThrow(() -> ApiException.conflict("ALLOWLIST_DUPLICATE", "That number is already on the list."));
        log.info("allowlist: {} added {}", masked(admin), masked(phone));
        return repo.find(id).orElseThrow();
    }

    @Transactional
    public AllowlistEntry update(UUID id, AllowlistPatch patch, String admin) {
        AllowlistEntry before = load(id);
        if (patch.note() != null) repo.setNote(id, blankToNull(patch.note().value()));
        if (patch.status() != null && !patch.status().equals(before.status())) {
            repo.setStatus(id, patch.status());
            log.info("allowlist: {} set {} to {}", masked(admin), masked(before.phone()), patch.status());
            if ("paused".equals(patch.status())) endSessions(before.phone());
        }
        return load(id);
    }

    @Transactional
    public void remove(UUID id, String admin) {
        AllowlistEntry before = load(id);
        repo.remove(id);
        log.info("allowlist: {} removed {}", masked(admin), masked(before.phone()));
        endSessions(before.phone());
    }

    private void endSessions(String phone) {
        repo.trainerIdFor(phone).ifPresent(trainerId ->
                sessions.revokeAllForSubject(trainerId.toString(), Instant.now(), REVOKE_REASON));
    }

    private AllowlistEntry load(UUID id) {
        return repo.find(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "That number is not on the list."));
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    private static String masked(String phone) {
        if (phone == null || phone.length() < 4) return "…";
        return "…" + phone.substring(phone.length() - 4);
    }
}
