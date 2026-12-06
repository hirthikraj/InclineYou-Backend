package com.inclineyou.inclineyou_backend.core.trainer.dto;

import java.util.List;
import java.util.Map;

/** {@code GET} and {@code PATCH /v1/trainers/me} — the trainer's own profile. */
public record TrainerResponse(
        String id,
        String phone,
        String name,
        String upiVpa,
        String experienceBand,
        List<String> specialities,
        List<String> certifications,
        List<String> languages,
        boolean setupComplete,
        /** Epoch ms; null until setup is finished (v1.1 — the ISO strings are gone). */
        Long setupCompletedAt,
        String gymName,
        Map<String, Object> preferences,
        /* ---- identity (V33). Null means never answered. ---- */
        String headline,
        String bio,
        /** Canonical watch URL. */
        String introVideoUrl,
        /**
         * The 11-character id out of {@code introVideoUrl}, derived not
         * stored. It is on the wire so a card that wants a thumbnail or an
         * `<iframe>` does not re-implement the parse in TypeScript — which
         * is the same argument that put `label` and `variables` on the
         * nudge-template wire rather than in a copy on each half.
         */
        String introVideoId,
        /* ---- where and how (V34). Null / empty means never answered. ---- */
        /** Verbatim, as pasted. Not canonicalised — see V34. */
        String mapLink,
        List<String> trainingModes,
        List<String> serviceAreas,
        /* ---- where to look (V35). Null means never answered. ---- */
        /** Canonical profile URL. */
        String instagramUrl,
        /** Canonical CHANNEL URL — not a video. */
        String youtubeUrl,
        /**
         * {@code @handle} out of whichever of the two is set, derived not
         * stored — on the wire for the same reason {@code introVideoId} is,
         * so a card that wants to render the handle rather than the URL does
         * not re-implement the parse. Null for a {@code /channel/UC…} URL,
         * which genuinely has no handle to show.
         */
        String instagramHandle,
        String youtubeHandle,
        /* ---- the account (V36). Null means never answered. ---- */
        /**
         * A contact address, not a login. Appended LAST, like every field
         * before it, because a response field's position is part of the
         * additive contract every older build reads by name.
         */
        String email,
        /* ---- V6. Null means never asked; "undisclosed" is an answer. ---- */
        String gender,
        /* ---- V8. The directory place gymName was picked from; null for free text or no gym. ---- */
        GymPlaceView gymPlace,
        /* ---- v1.1 (3 Oct). The person's consent, and the profile's version. ---- */
        /** The privacy notice this person accepted (app_user — consent is on the person, R59). */
        String privacyPolicyVersion,
        /** Epoch ms of that acceptance — evidence, so it never moves on a retry. */
        Long privacyAcceptedAt,
        /** The later of trainer.updated_at and trainer_business.updated_at as epoch ms; also the ETag. */
        String version,
        /* ---- v1.2 (11 Oct). The portal's two settings; appended last like every field before it. ---- */
        ClientPortalSettings clientPortal,
        /* ---- V55 (4 Dec 2026), appended last like every field before it. ---- */
        /** The city the trainer is based in; null when never answered. */
        String city,
        /** True when the trainer's own number is on their join page. */
        boolean numberOnPage,
        /* ---- V56 (4 Dec 2026), appended last. ---- */
        /** Each certificate's details by id; {@code {}} when none. Only ids still in {@code certifications}. */
        java.util.Map<String, CertificationDetail> certificationDetails,
        /** A certificate being worked towards; null when none. */
        String studyingFor,
        /** {@code YYYY-MM}; null when none. */
        String studyingExpected,
        /* ---- V57 (4 Dec 2026), appended last. ---- */
        /** The year they started coaching; null when not given. */
        Integer coachingSince,
        /** True when clients see "Coaching since {year}" rather than the band. */
        boolean showSinceYear,
        /** About how many clients before InclineYou; null when not given. */
        Integer clientsBefore,
        /** Newest first; {@code []} when none. */
        java.util.List<CoachedPlace> coachedPlaces,
        /** Ids from TrainerService.EXPERIENCE_WITH; {@code []} when none. */
        java.util.List<String> experienceWith,
        /** {@code []} when none. */
        java.util.List<String> highlights,
        /** What InclineYou has counted. */
        CoachedCounts coached,
        /* ---- V58 (4 Dec 2026), appended last. ---- */
        /** One line per speciality on how they coach it; {@code {}} when none. Only ids still in {@code specialities}. */
        java.util.Map<String, String> specialityNotes,
        /* ---- V59 (4 Dec 2026), appended last. ---- */
        /** {language id → fluent | comfortable | basic}, only for ids on the list; an absent one is fluent. */
        java.util.Map<String, String> languageLevels,
        /* ---- V60 (4 Dec 2026), appended last. ---- */
        /** google_meet · zoom · whatsapp_video; null when not said. Kept while online is off. */
        String onlinePlatform,
        /** Takes online clients outside their city. */
        boolean onlineAnywhere,
        /* ---- V61 (5 Dec 2026), appended last. Null when not set. ---- */
        String googleReviewsUrl,
        String websiteUrl,
        String facebookUrl,
        /* ---- V65 (5 Dec 2026), appended last. ---- */
        /** A session's usual length in minutes; 60 unless the trainer said otherwise. */
        int sessionMinutes,
        /* ---- V52 (29 Nov). Appended last. ---- */
        /** True when this number is an InclineYou admin ({@code ADMIN_PHONES}): the web shows the allowlist page. */
        boolean admin
) {}
