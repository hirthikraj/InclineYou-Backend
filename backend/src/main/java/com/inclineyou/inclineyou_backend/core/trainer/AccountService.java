package com.inclineyou.inclineyou_backend.core.trainer;

import com.inclineyou.inclineyou_backend.core.auth.AppUser;
import com.inclineyou.inclineyou_backend.core.auth.AppUserRepository;
import com.inclineyou.inclineyou_backend.core.auth.otp.OtpAbuseGuard;
import com.inclineyou.inclineyou_backend.core.auth.otp.OtpRequest;
import com.inclineyou.inclineyou_backend.core.auth.otp.OtpService;
import com.inclineyou.inclineyou_backend.core.auth.session.SessionStore;
import com.inclineyou.inclineyou_backend.core.auth.token.SessionTokenIssuer;
import com.inclineyou.inclineyou_backend.core.auth.dto.SendOtpRequest;
import com.inclineyou.inclineyou_backend.core.trainer.dto.ConfirmNewPhoneRequest;
import com.inclineyou.inclineyou_backend.core.trainer.dto.NewPhoneRequest;
import com.inclineyou.inclineyou_backend.core.trainer.dto.PhoneChangedResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.UUID;

/**
 * THE ACCOUNT — changing the number the trainer signs in with, and closing the
 * account down. Both need a STEP-UP TICKET ({@link StepUpService}): a fresh code to
 * the number the account is signed in with, traded for a ten-minute ticket bound to
 * this session and this purpose.
 *
 * <p>Both are separate from {@link TrainerService} on purpose. That class edits a
 * profile: every field on it is nullable, every write means <i>leave the rest
 * alone</i>, and the worst outcome of getting one wrong is a stale bio. These two
 * rewrite an IDENTITY — the row sign-in resolves, in two tables — and each needs a
 * proof the profile endpoint has no concept of.
 *
 * <h2>Changing a number is a step-up and two requests</h2>
 *
 * <pre>
 *   0. POST /v1/auth/step-up {phone_change}          → a code to the CURRENT number
 *      POST /v1/auth/step-up/verify                   → that code back; a ticket
 *   1. POST /v1/trainers/me/phone/request             → ticket + new number; a code to IT
 *   2. POST /v1/trainers/me/phone/confirm             → ticket + new number + its code
 * </pre>
 *
 * <p><b>Two numbers are proved, not one.</b> The old number stops a stolen session
 * from walking an account away: a bearer token is seven days long and lives in a
 * cookie, so anybody holding one could otherwise re-point the account at a number
 * they control and lock the trainer out of their own book. The new number has to
 * be proved too, for the mirror reason — a typo in the last digit of a number
 * nobody checks is an account that has moved to a stranger's phone and can never
 * be signed into again.
 *
 * <p><b>The confirm ends every OTHER session.</b> The number is the credential, so
 * every browser that was signed in on the old one is signed out
 * ({@code revoked_reason = 'phone_changed'}); the one that made the change
 * survives, so nothing on this screen signs out. That is why no new token comes
 * back (v1.1): the caller keeps the one it has.
 *
 * <h2>And closing an account is a soft delete, honestly described</h2>
 *
 * <p>There is no hard delete and there cannot be a cheap one: {@code
 * client.trainer_id} is NOT NULL and twenty tables hang off {@code client} in turn,
 * so removing the row would take a year of somebody's sessions, packages and
 * payments with it — including the ones a gym or a CA may still need. What {@code
 * DELETE /v1/trainers/me} does is stamp {@code deleted_at} on {@code trainer} and on
 * {@code app_user}, which is exactly what sign-in reads, and end every session. The
 * number stops resolving, every route stops loading, and the data stops being
 * reachable through the product.
 *
 * <p><b>The number is not released, and the screen says so before the button
 * works.</b> Both phone columns are plain UNIQUE indexes rather than partial on
 * {@code deleted_at}, so the deleted row keeps the number and a fresh sign-up on it
 * is refused. That is deliberate — see V36 — and it is the one consequence of
 * deletion a trainer cannot discover by trying it once.
 *
 * <p><b>The confirmation is the ticket now</b> (v1.1). It used to be the number
 * typed back, which anybody at an unlocked desktop could do; a fresh code to the
 * phone cannot be.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class AccountService {

    /** The archive note on every client when the trainer closes their account. */
    static final String CLOSED_NOTE = "Trainer closed their account";

    private final TrainerRepository trainerRepo;
    private final AppUserRepository appUserRepo;
    private final OtpService otpService;
    private final OtpAbuseGuard abuse;
    private final StepUpService stepUp;
    private final SessionStore sessions;
    private final com.inclineyou.inclineyou_backend.core.allowlist.AllowlistService allowlist;
    private final com.inclineyou.inclineyou_backend.core.client.ClientStateService clientStates;
    private final com.inclineyou.inclineyou_backend.core.client.ClientJdbcRepository clients;

    /* ─────────────────────────────────────────────────── changing a number ── */

    /**
     * The new number, and a code to it — whether or not the number is free.
     *
     * <p><b>Prove first, then say "taken"</b> (8 Nov 2026, owner's review). This used to
     * refuse a taken number here with {@code 409 PHONE_TAKEN}, before any code was sent,
     * which told any signed-in trainer whether a number they typed is on InclineYou. Now
     * every valid new number gets the same {@code 204} and a code, and "taken" is only
     * answered at {@link #confirmNewPhone}, after the code is right — that is, only to the
     * person holding that phone, who knows the number is theirs anyway. The cost is a
     * code to the owner of a taken number, the same thing typing their number on the
     * sign-in page already does; it spends no new-number budget (the number is known)
     * and counts toward the trainer's 3 a day. Only the trainer's OWN number is still
     * refused here ({@code PHONE_UNCHANGED}), which says nothing about anybody else.
     */
    public void requestNewPhone(UUID trainerId, NewPhoneRequest req, String rawToken) {
        stepUp.require(req.ticket(), StepUpService.PHONE_CHANGE, trainerId, rawToken);
        String newPhone = requireValidPhone(req.phone());
        if (newPhone.equals(phoneOf(load(trainerId)))) throw AccountRuleException.samePhone();
        abuse.beforeAccountSend("trainer:" + trainerId, newPhone);
        otpService.send(newPhone, OtpRequest.CHANGE_PHONE_NEW);
    }

    /**
     * The code from the new number, and the swap.
     *
     * <p>One transaction over the number and the sessions. {@code app_user} is what
     * sign-in resolves and {@code trainer} is what every authorised request loads
     * (reached through the fixed FK, so there is no second copy of the number to
     * keep in step), and the other sessions are ended in the same commit: a change
     * that landed without them is an old browser still signed in as the old number.
     */
    @Transactional
    public PhoneChangedResponse confirmNewPhone(UUID trainerId, ConfirmNewPhoneRequest req, String rawToken) {
        stepUp.require(req.ticket(), StepUpService.PHONE_CHANGE, trainerId, rawToken);
        String newPhone = requireValidPhone(req.phone());
        Trainer t = load(trainerId);
        AppUser user = appUserRepo.findByIdForUpdate(t.getAppUserId())   // locked: the save writes the whole row (20 Nov 2026)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
        String previous = user.getPhone();

        if (newPhone.equals(previous)) throw AccountRuleException.samePhone();
        // The code FIRST: "taken" is told only to whoever holds the new number. A wrong code is OTP_WRONG
        // whether the number is free or not, so the answer before the proof never depends on who has it.
        otpService.verify(newPhone, req.otp());
        // Checked here and only here — after the proof, and late enough to catch a sign-up on the same
        // number in the minutes since the code was sent.
        requireAvailable(previous, newPhone);

        user.setPhone(newPhone);
        try {
            // Flushed here, not at commit (20 Nov 2026): a sign-up on the same number between requireAvailable and this
            // write meets app_user_phone_key. At commit that was an uncaught 500; here it is the number taken, as above.
            appUserRepo.saveAndFlush(user);
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            throw AccountRuleException.phoneTaken();
        }
        sessions.revokeOthers(trainerId.toString(), currentSessionHash(rawToken), Instant.now(), SessionStore.PHONE_CHANGED);
        // Invite-only (V52): the allowance is the person's, so it moves with them — or the new number's next sign-in is refused.
        allowlist.followPhone(previous, newPhone);

        log.info("trainer {} changed phone {} → {}", trainerId, masked(previous), masked(newPhone));
        return new PhoneChangedResponse(newPhone);
    }

    /* ───────────────────────────────────────────────────── closing it down ── */

    /**
     * Soft delete on both tables and every session ended, behind a step-up ticket
     * (header {@code X-Step-Up-Ticket}, purpose {@code account_deletion}).
     *
     * <p>No ticket is {@code 403 STEP_UP_REQUIRED}.
     *
     * <p>Idempotent by way of {@link #load}: a second call finds no live trainer
     * and 404s, which is the honest answer to deleting something already gone.
     */
    @Transactional
    public void deleteAccount(UUID trainerId, String ticket, String rawToken) {
        // Locked (20 Nov 2026): a profile PATCH in flight saves the whole row, and without the lock wrote deleted_at back.
        Trainer t = trainerRepo.findByIdForUpdate(trainerId)
                .filter(x -> x.getDeletedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
        AppUser user = appUserRepo.findByIdForUpdate(t.getAppUserId())   // locked: the save writes the whole row (20 Nov 2026)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
        String phone = user.getPhone();

        if (ticket != null && !ticket.isBlank()) {
            stepUp.require(ticket, StepUpService.ACCOUNT_DELETION, trainerId, rawToken);
        } else {
            throw AccountRuleException.stepUpRequired();
        }

        // Every client is archived first, in this transaction (20 Nov 2026), as archiving one does: their portal shows the
        // removed wall instead of an active one of a trainer who is gone, the number is free for another trainer's invite
        // (uq_client_one_trainer counts accepted live rows), pending invites are revoked, upcoming sessions are cancelled,
        // and packs with nothing owed close. Before, all of that was left as it was and the clients were stuck.
        var closing = new com.inclineyou.inclineyou_backend.core.client.dto.ArchiveRequest("other", CLOSED_NOTE);
        for (UUID clientId : clients.unarchivedOf(trainerId)) clientStates.archive(trainerId, clientId, closing);

        Instant now = Instant.now();
        t.setDeletedAt(now);
        trainerRepo.save(t);

        user.setDeletedAt(now);
        appUserRepo.save(user);
        // Every credential this account holds, this one included: there is nothing
        // left for it to open. `erased` is kept for the later erasure step.
        sessions.revokeAllForSubject(trainerId.toString(), now, SessionStore.SIGN_OUT_ALL);

        log.info("trainer {} deleted their account ({})", trainerId, masked(phone));
    }

    /* ────────────────────────────────────────────────────────────── helpers ── */

    private Trainer load(UUID trainerId) {
        return trainerRepo.findById(trainerId)
                .filter(t -> t.getDeletedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
    }

    /** The sign-in number behind a trainer row — always exactly one, via the FK. */
    private String phoneOf(Trainer t) {
        return appUserRepo.findById(t.getAppUserId())
                .map(AppUser::getPhone)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
    }

    /** The number must be one sign-in accepts, and a refusal is named so the screen can say it under the field. */
    private static String requireValidPhone(String phone) {
        if (phone == null || !phone.strip().matches(SendOtpRequest.PHONE_PATTERN)) {
            throw AccountRuleException.phoneInvalid();
        }
        return phone.strip();
    }

    /**
     * Is the number free, and is it actually a move?
     *
     * <p>"Free" means no {@code app_user} row on it at all, live or not. Soft-deleted
     * rows still hold their number, which is what makes a deleted account's phone
     * unavailable — the same rule stated from the other side in {@link
     * #deleteAccount}, and why the query does not filter on {@code deleted_at}.
     * The refusal does not say who has it, and it is only ever given after the new
     * number's code was right (see {@link #requestNewPhone}): this endpoint must not
     * become <i>is this number on InclineYou</i> for any number in India.
     */
    private void requireAvailable(String currentPhone, String newPhone) {
        if (newPhone.equals(currentPhone)) throw AccountRuleException.samePhone();
        if (appUserRepo.findByPhone(newPhone).isPresent()) throw AccountRuleException.phoneTaken();
    }

    /** The hash of the session this request came in on — the one to keep. Null for a JWT caller. */
    private static String currentSessionHash(String rawToken) {
        return rawToken != null && rawToken.startsWith(SessionTokenIssuer.PREFIX)
                ? SessionTokenIssuer.hash(rawToken) : null;
    }

    private static String last10(String phone) {
        String digits = phone == null ? "" : phone.replaceAll("\\D", "");
        return digits.length() <= 10 ? digits : digits.substring(digits.length() - 10);
    }

    /** A number in a log line is a number in a log aggregator. */
    private static String masked(String phone) {
        String d = last10(phone);
        return d.length() < 4 ? "****" : "******" + d.substring(d.length() - 4);
    }
}
