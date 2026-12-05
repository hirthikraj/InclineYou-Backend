package com.inclineyou.inclineyou_backend.core.join.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.inclineyou.inclineyou_backend.core.invite.dto.InviteCard;

import java.util.List;

/**
 * {@code GET /v1/join/{slug}}: what the public join page draws. {@code closed} carries nothing else — an unknown slug, a link
 * that is off and a trainer who left are one answer.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record JoinCard(
        String state,
        String welcomeLine,
        List<JoinQuestion> questions,
        List<Plan> plans,
        Boolean allowNoPlan,
        InviteCard.Trainer trainer,
        String policyVersion,
        List<String> privacySummary,
        /* ---- V55 (4 Dec 2026), additive. Absent when not set. ---- */
        /** The city the trainer is based in. */
        String trainerCity,
        /** The trainer's own number, only when they put it on their page ({@code number_on_page}); absent otherwise. */
        String trainerPhone,
        /* ---- V57 (4 Dec 2026), additive. Present on every open card; its own fields are absent when not set. ---- */
        Experience trainerExperience,
        /* ---- V58 (4 Dec 2026), additive: a line per speciality on how they coach it; {} when none. ---- */
        java.util.Map<String, String> trainerSpecialityNotes,
        /* ---- V59 (4 Dec 2026), additive: {language id → fluent | comfortable | basic}; absent is fluent. ---- */
        java.util.Map<String, String> trainerLanguageLevels,
        /* ---- V60 (4 Dec 2026), additive: how and where they coach. Present on every open card. ---- */
        Work trainerWork,
        /* ---- V61 (5 Dec 2026), additive: three more places to check them. Absent when not set. ---- */
        String trainerGoogleReviewsUrl,
        String trainerWebsiteUrl,
        String trainerFacebookUrl,
        /* ---- V62 (5 Dec 2026), additive. Present on every open card. ---- */
        /** False when the trainer hides prices: every plan's {@code amount} is then null. */
        Boolean showPrices,
        /** Of the plans on this page, the one sold most often; absent until one has sold. */
        String mostChosenPlanId,
        /** The trainer's working week, weekday 1 (Monday) to 7; {@code []} when none is set. Working hours, not free slots. */
        List<Hours> trainerHours
) {
    public static JoinCard closed() {
        return new JoinCard("closed", null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null);
    }

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Hours(int weekday, String start, String end) {}

    /**
     * The Work & hours tab, as a stranger reads it. Each mode's part is present only while that mode is on: the gym's
     * name for gym_floor, the areas for home_visit, the platform and {@code onlineAnywhere} for online.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Work(List<String> modes, String gymName, List<String> serviceAreas, String onlinePlatform, boolean onlineAnywhere) {}

    /** A pack as the page shows it. {@code amount} is a decimal string, as everywhere money is on this wire. */
    /**
     * The Experience tab, as a stranger reads it. {@code band} is derived from {@code coachingSince} when there is one,
     * so it is right this year without an edit. {@code clientsCoached} is the trainer's own count before InclineYou plus
     * the clients InclineYou has seen them coach; absent when both are nothing.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Experience(String band, Integer coachingSince, boolean showSinceYear, Integer clientsCoached,
                             List<com.inclineyou.inclineyou_backend.core.trainer.dto.CoachedPlace> places,
                             List<String> experienceWith, List<String> highlights) {}

    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Plan(String id, String name, String service, String basis, Integer sessions, Integer validityDays,
                       String amount, String currency) {}
}
