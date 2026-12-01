package com.inclineyou.inclineyou_backend.core.auth.otp;

import com.inclineyou.inclineyou_backend.infrastructure.config.AppProperties;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.Optional;

/**
 * The end-to-end stack's fake sender (launch guide Step 3): sends nothing, and every code it "sends" is the one configured
 * fixed code, so a browser test can type it.
 *
 * <p>It is a provider that generates the code ({@link #generatesCode()}), which is the seam that already exists for Eazy
 * OTP: {@link OtpService} stores the hash of whatever {@link #sendGenerated} answers. Everything after that — hashing, single
 * use, expiry, the wrong-attempt lock, the resend ladder, the allowlist — is the production path, unchanged, which is the
 * point of testing through it.
 *
 * <p>Selected only by {@code OTP_DELIVERY=fixed}. {@code ProductionGuard} refuses to boot with any sender that is not a real
 * provider, and this one also refuses to start without a six-digit code, so a half-configured stack fails loudly instead
 * of signing nobody in.
 */
@Component
@ConditionalOnProperty(name = "app.otp.delivery", havingValue = "fixed")
@Slf4j
class FixedCodeOtpSender implements OtpSender {

    private final String code;

    FixedCodeOtpSender(AppProperties props) {
        String configured = props.getOtp().getFixedCode();
        if (configured == null || !configured.matches("\\d{6}")) {
            throw new IllegalStateException("OTP_DELIVERY is `fixed` but OTP_FIXED_CODE is not six digits.");
        }
        this.code = configured;
        log.warn("OTP_DELIVERY=fixed: no code is sent and every sign-in accepts one known code. Test stacks only.");
    }

    @Override
    public void send(String phone, String ignored) {
        // Not reached: generatesCode() is true, so OtpService calls sendGenerated.
    }

    @Override
    public boolean generatesCode() {
        return true;
    }

    @Override
    public Generated sendGenerated(String phone) {
        return new Generated(code, Optional.empty());
    }
}
