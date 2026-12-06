package com.inclineyou.inclineyou_backend.core.allowlist;

import com.inclineyou.inclineyou_backend.core.auth.dto.SendOtpRequest;

/** A number as an admin types it — "98401 23456", "+91 98401-23456", "919840123456" — to the one shape app_user stores. */
final class AllowlistPhones {

    private AllowlistPhones() {}

    /** The {@code +91…} form, or null when it is not an Indian mobile number (the only kind sign-in can send a code to). */
    static String normalise(String raw) {
        if (raw == null) return null;
        String digits = raw.replaceAll("\\D", "");
        if (digits.length() == 12 && digits.startsWith("91")) digits = digits.substring(2);
        else if (digits.length() == 11 && digits.startsWith("0")) digits = digits.substring(1);
        String phone = "+91" + digits;
        return phone.matches(SendOtpRequest.PHONE_PATTERN) ? phone : null;
    }
}
