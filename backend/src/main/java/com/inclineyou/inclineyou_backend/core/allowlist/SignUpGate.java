package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.infrastructure.config.AppProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * Invite-only sign-up (V52): may this number be a TRAINER?
 *
 * <p>Yes when the gate is off ({@code SIGNUP_GATE_ENABLED=false}), when it is an admin's, or when the allowlist holds it as
 * {@code active}. A {@code paused} row is its own answer so the person is told it is on hold rather than that they were never
 * let in. Clients never come here — a client account only exists because an allowlisted trainer invited or approved it, which
 * is the allowance (see the migration's header). {@code AuthService} calls this at verify and at "I'm a trainer".
 */
@Component
@RequiredArgsConstructor
public class SignUpGate {

    public enum Verdict { ALLOWED, PAUSED, NOT_LISTED }

    private final AppProperties props;
    private final AdminAccess admins;
    private final AllowlistJdbcRepository repo;

    public boolean enabled() {
        return props.getSignupGate().isEnabled();
    }

    public Verdict trainerVerdict(String phone) {
        if (!enabled() || admins.isAdmin(phone)) return Verdict.ALLOWED;
        return repo.statusOf(phone)
                .map(s -> "active".equals(s) ? Verdict.ALLOWED : Verdict.PAUSED)
                .orElse(Verdict.NOT_LISTED);
    }

    /** @throws SignUpRefusedException {@code INVITE_ONLY} or {@code ACCESS_PAUSED} */
    public void requireTrainer(String phone) {
        refuse(trainerVerdict(phone));
    }

    /** Throws for anything but {@link Verdict#ALLOWED}. */
    public static void refuse(Verdict v) {
        switch (v) {
            case ALLOWED -> { }
            case PAUSED -> throw SignUpRefusedException.paused();
            case NOT_LISTED -> throw SignUpRefusedException.inviteOnly();
        }
    }
}
