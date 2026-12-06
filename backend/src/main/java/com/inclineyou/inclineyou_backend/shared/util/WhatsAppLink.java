package com.inclineyou.inclineyou_backend.shared.util;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * A WhatsApp link that opens a chat with a message already typed — the one way this product "sends" anything: the
 * trainer (or client) reads it and presses send from their own phone.
 *
 * <p><b>Never {@code wa.me} when there is text (29 Nov 2026).</b> {@code wa.me/<n>?text=…} answers with a redirect to
 * {@code api.whatsapp.com/send/}, and that redirect re-encodes the text and turns every 4-byte character — every emoji,
 * 💪 at the end of the session reminder — into U+FFFD, so the client received "See you there! �". Going to
 * {@code api.whatsapp.com/send} directly keeps the bytes we encoded (checked in Chrome, both ways). A bare chat link with
 * no text has nothing to mangle and may stay {@code wa.me/<n>}.
 *
 * <p>A space is {@code %20}, not {@code +}: {@code URLEncoder} is form encoding, and a {@code +} is read back as a
 * literal plus by more than one WhatsApp client.
 */
public final class WhatsAppLink {

    private static final String SEND = "https://api.whatsapp.com/send";

    private WhatsAppLink() {}

    /**
     * A chat with {@code phone} — any formatting; only its digits are kept, so pass it already in international form
     * (91…) — with {@code text} typed in. A null or digit-less number opens WhatsApp's own contact picker instead.
     */
    public static String withText(String phone, String text) {
        String digits = phone == null ? "" : phone.replaceAll("\\D", "");
        String encoded = URLEncoder.encode(text, StandardCharsets.UTF_8).replace("+", "%20");
        return digits.isEmpty()
                ? SEND + "?text=" + encoded
                : SEND + "?phone=" + digits + "&text=" + encoded;
    }
}
