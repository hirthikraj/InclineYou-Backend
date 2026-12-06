package com.inclineyou.inclineyou_backend.shared.util;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class WhatsAppLinkTest {

    @Test
    void anEmojiKeepsItsFourBytesAndTheLinkSkipsTheWaMeRedirect() {
        // wa.me's redirect turned this 💪 into U+FFFD (%EF%BF%BD); the direct send URL must carry F0 9F 92 AA.
        assertEquals("https://api.whatsapp.com/send?phone=919884010101&text=See%20you%20there%21%20%F0%9F%92%AA",
                WhatsAppLink.withText("+91 98840 10101", "See you there! 💪"));
    }

    @Test
    void noNumberOpensThePicker() {
        assertEquals("https://api.whatsapp.com/send?text=a%2Bb", WhatsAppLink.withText(null, "a+b"));
        assertEquals("https://api.whatsapp.com/send?text=hi", WhatsAppLink.withText("", "hi"));
    }
}
