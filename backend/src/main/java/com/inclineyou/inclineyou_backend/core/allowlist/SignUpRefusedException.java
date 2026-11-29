package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import org.springframework.http.HttpStatus;

/**
 * The gate said no. Its own type so sign-in's transaction can be told not to roll back for it ({@code noRollbackFor}): the code
 * was right and has been spent, and a refusal must not quietly un-spend it.
 */
public class SignUpRefusedException extends ApiException {

    public static final String INVITE_ONLY = "INVITE_ONLY";
    public static final String ACCESS_PAUSED = "ACCESS_PAUSED";

    private SignUpRefusedException(String code, String message) {
        super(HttpStatus.FORBIDDEN, code, message);
    }

    static SignUpRefusedException inviteOnly() {
        return new SignUpRefusedException(INVITE_ONLY,
                "InclineYou is invite-only for now, and this number isn't on the list yet.");
    }

    static SignUpRefusedException paused() {
        return new SignUpRefusedException(ACCESS_PAUSED,
                "Access for this number is paused. Contact InclineYou to turn it back on.");
    }
}
