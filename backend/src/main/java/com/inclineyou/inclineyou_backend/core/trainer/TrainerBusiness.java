package com.inclineyou.inclineyou_backend.core.trainer;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Everything about a trainer's coaching business that a CLIENT — or a client
 * deciding whether to become one — reads. Split off {@code trainer} in the
 * 25 Sep 2026 schema rebuild so that table stays the thin identity row sign-in
 * loads on every request.
 *
 * <p>One row per trainer, keyed by {@code trainer_id} rather than its own
 * generated id, and kept alive by the {@code trg_trainer_business} trigger:
 * it is inserted the instant a {@code trainer} row is, so a lookup here is
 * always a fetch of an existing row, never a create.
 */
@Entity
@Table(name = "trainer_business")
@Getter
@Setter
public class TrainerBusiness {

    @Id
    @Column(name = "trainer_id", nullable = false)
    private java.util.UUID trainerId;

    /**
     * {@code gym_floor} | {@code home_visit} | {@code online} | {@code hybrid},
     * plus anything {@code custom:}-prefixed — what a client is choosing
     * between. See V34; not the same question as the money book's defaults.
     */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "training_modes", columnDefinition = "jsonb")
    private List<String> trainingModes = new ArrayList<>();

    /** The localities a trainer travels to. Free text — see V34. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "service_areas", columnDefinition = "jsonb")
    private List<String> serviceAreas = new ArrayList<>();

    /** The gym or studio on a map, stored exactly as pasted — see V34. */
    @Column(name = "map_link", columnDefinition = "text")
    private String mapLink;

    /** NULL means no gym: an independent trainer keeps all of it. */
    @Column(name = "gym_name", length = 120)
    private String gymName;

    /** The directory row {@code gym_name} was picked from (V8). Null: free text, or no gym. Never an authority. */
    @Column(name = "gym_place_id")
    private java.util.UUID gymPlaceId;

    @Column(name = "upi_vpa", length = 100)
    private String upiVpa;

    /** A band id, never a number of years. */
    @Column(name = "experience_band", length = 20)
    private String experienceBand;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<String> certifications = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<String> specialities = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<String> languages = new ArrayList<>();

    /** One line under the name. Capped in the service, not the column. */
    @Column(columnDefinition = "text")
    private String headline;

    /** 100–200 words. Capped in the service, not the column. */
    @Column(columnDefinition = "text")
    private String bio;

    /** Canonical {@code https://www.youtube.com/watch?v=<id>}, or NULL — see V33. */
    @Column(name = "intro_video_url", columnDefinition = "text")
    private String introVideoUrl;

    /** Canonical profile URL, or NULL — see V35. */
    @Column(name = "instagram_url", columnDefinition = "text")
    private String instagramUrl;

    /** Canonical CHANNEL URL (not a video), or NULL — see V35. */
    @Column(name = "youtube_url", columnDefinition = "text")
    private String youtubeUrl;

    /** The city the trainer is based in, free text (V55). */
    @Column(length = 80)
    private String city;

    /** Whether the trainer's own number is on their join page (V55). Off unless they say so. */
    @Column(name = "number_on_page", nullable = false)
    private boolean numberOnPage;

    /** V56: {id → {year, validUntil, number, hidden}} — see {@code CertificationDetail}. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "certification_details", columnDefinition = "jsonb", nullable = false)
    private Map<String, Map<String, Object>> certificationDetails = new LinkedHashMap<>();

    /** V56: a certificate being worked towards. */
    @Column(name = "studying_for", length = 120)
    private String studyingFor;

    /** V56: the month it is expected, as that month's first day. */
    @Column(name = "studying_expected_on")
    private java.time.LocalDate studyingExpectedOn;

    /** V57: the year coaching started; the years are derived, never stored. */
    @Column(name = "coaching_since")
    private Short coachingSince;

    /** V57: clients see the year rather than the band. */
    @Column(name = "show_since_year", nullable = false)
    private boolean showSinceYear;

    /** V57: about how many clients before InclineYou. */
    @Column(name = "clients_before")
    private Integer clientsBefore;

    /** V57: [{place, role, from, to, current}], newest first. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "coached_places", columnDefinition = "jsonb", nullable = false)
    private List<Map<String, Object>> coachedPlaces = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "experience_with", columnDefinition = "jsonb", nullable = false)
    private List<String> experienceWith = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private List<String> highlights = new ArrayList<>();

    /** V58: {speciality id → one line on how they coach it}. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "speciality_notes", columnDefinition = "jsonb", nullable = false)
    private Map<String, String> specialityNotes = new LinkedHashMap<>();

    /** V59: {language id → fluent | comfortable | basic}; absent reads as fluent. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "language_levels", columnDefinition = "jsonb", nullable = false)
    private Map<String, String> languageLevels = new LinkedHashMap<>();

    /** V60: what live online sessions run on — google_meet · zoom · whatsapp_video; null when not said. */
    @Column(name = "online_platform", length = 20)
    private String onlinePlatform;

    /** V61: the Google Maps / business listing, as pasted. */
    @Column(name = "google_reviews_url", length = 500)
    private String googleReviewsUrl;

    /** V61: their own site. */
    @Column(name = "website_url", length = 500)
    private String websiteUrl;

    /** V61: canonical https://www.facebook.com/<page>. */
    @Column(name = "facebook_url", length = 500)
    private String facebookUrl;

    /** V65: a session's length when nothing more particular says so. 15–240, steps of 5; default 60. */
    @Column(name = "session_minutes", nullable = false)
    private short sessionMinutes = 60;

    /** V60: takes online clients outside their city. */
    @Column(name = "online_anywhere", nullable = false)
    private boolean onlineAnywhere;

    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at")
    private Instant updatedAt;
}
