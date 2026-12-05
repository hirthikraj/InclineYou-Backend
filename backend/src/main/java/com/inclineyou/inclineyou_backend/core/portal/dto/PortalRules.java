package com.inclineyou.inclineyou_backend.core.portal.dto;

/**
 * The trainer's rules over what a client sees and may do on the portal (V63, Settings → Client portal), read through
 * {@code client_portal_rules()} because a client's session cannot read the trainer row. Rides {@code GET /v1/portal/me} as
 * {@code rules}, so the portal shell hides what is off; every route it governs refuses on its own as well.
 *
 * <p>{@link #DEFAULTS} is what the portal did before V63, and what a row the function cannot answer for reads as.
 */
public record PortalRules(
        boolean sessions,
        /** {@code program} (the whole block) or {@code week} (this week's days only). */
        String planScope,
        boolean progress,
        boolean profile,
        boolean sessionNotes,
        boolean selfLog,
        boolean selfAssess,
        boolean paymentClaims,
        boolean whatsapp
) {
    public static final PortalRules DEFAULTS = new PortalRules(true, "program", true, true, false, true, true, true, true);

    public boolean wholeProgram() {
        return !"week".equals(planScope);
    }
}
