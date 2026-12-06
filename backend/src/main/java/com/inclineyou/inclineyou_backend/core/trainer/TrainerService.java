package com.inclineyou.inclineyou_backend.core.trainer;

import com.inclineyou.inclineyou_backend.core.auth.AppUser;
import com.inclineyou.inclineyou_backend.core.auth.AppUserRepository;
import com.inclineyou.inclineyou_backend.core.trainer.dto.CertificationDetail;
import com.inclineyou.inclineyou_backend.core.trainer.dto.ClientPortalSettings;
import com.inclineyou.inclineyou_backend.core.trainer.dto.GymPlaceInput;
import com.inclineyou.inclineyou_backend.core.trainer.dto.TrainerResponse;
import com.inclineyou.inclineyou_backend.core.trainer.dto.UpdateTrainerRequest;
import com.inclineyou.inclineyou_backend.infrastructure.config.AppProperties;
import com.inclineyou.inclineyou_backend.shared.exception.ApiException;
import com.inclineyou.inclineyou_backend.shared.wire.IfMatch;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The trainer's own profile — everything the setup flow collects, plus the flag
 * that says whether that flow is still owed.
 *
 * Every field on {@link UpdateTrainerRequest} is nullable and means "leave it alone".
 * The app sends the whole profile in one PATCH at the end of setup, but it may
 * also send a single field later from Settings, and the two must not need
 * different endpoints. Sending an EMPTY list is a real instruction — it clears
 * that list — which is why null and empty are treated differently here.
 *
 * <p>Reads and writes span two tables since the 25 Sep 2026 schema rebuild:
 * {@code trainer} (identity — name, email, gender, setup state) and
 * {@code trainer_business} (everything a client reads — certifications, the
 * gym arrangement, social links…), one-to-one by {@code trainer_id} and kept
 * in existence by a database trigger the moment the trainer row is. This
 * class is the one place that still hides the split: one request, one
 * response, same as before.
 */
@Service
@RequiredArgsConstructor
public class TrainerService {


    /** One line beside an avatar; the bio fits the 200 words it asks for. Refused over, never truncated. */
    private static final int MAX_HEADLINE = 80;
    private static final int MAX_BIO = 1200;

    private static final int MAX_LIST = 25;
    private static final int MAX_ITEM_LENGTH = 80;

    /** RFC 5321's ceiling on an address. V36 — refused over, never truncated. */
    private static final int MAX_EMAIL = 254;

    /**
     * The gender ids — V6. The same four as `GENDERS` in the web's
     * `lib/setup/options.ts`; the ids are what the column holds, so they cannot
     * change without changing every row already written. Refused rather than
     * stored verbatim, because a free-text answer here is a filter that misses
     * the trainer it was written by.
     */
    private static final List<String> GENDERS = List.of("woman", "man", "nonbinary", "undisclosed");

    private static final String PREFS_KEY = "prefs";
    private static final int MAX_PREFS = 60;


    private final TrainerRepository repo;
    private final TrainerBusinessRepository businessRepo;
    private final AppUserRepository appUserRepo;
    private final GymPlaceJdbcRepository gymPlaces;
    private final TrainerJdbcRepository sql;
    private final AppProperties props;
    private final com.inclineyou.inclineyou_backend.core.allowlist.AdminAccess admins;



    /**
     * One snapshot (20 Nov 2026): the profile is about seven statements — the trainer, the business row, the user, the
     * gym place, the version, the portal settings and the reminder reach. Each in its own snapshot, a PATCH committing
     * between them could return old fields under the NEW version, and that body was then cached against an ETag that
     * kept answering 304 until the next change. REPEATABLE READ makes them one moment.
     */
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public TrainerResponse get(UUID trainerId) {
        return toResponse(load(trainerId), loadBusiness(trainerId));
    }

    /**
     * {@code ifMatch} is honoured when sent — a PATCH sends only what changed, so a write
     * without the header simply goes through — and a stale one is 412 before anything is touched.
     */
    @Transactional
    public TrainerResponse update(UUID trainerId, UpdateTrainerRequest req, String ifMatch) {
        Trainer t = loadForUpdate(trainerId);
        TrainerBusiness b = loadBusiness(trainerId);
        IfMatch.check(versionOfTag(ifMatch), String.valueOf(sql.profileVersion(trainerId)),
                "Your profile changed since you opened it. Reload and try again.");

        if (req.name() != null && !req.name().isBlank()) t.setName(trim(req.name(), 100));
        if (req.email() != null) {
            t.setEmail(req.email().isBlank() ? null : email(req.email()));
        }
        if (req.gender() != null) {
            t.setGender(req.gender().isBlank() ? null : gender(req.gender()));
        }

        // V46: the UPI ID is the home workspace's business's, written through; trainer_business.upi_vpa is no longer read.
        if (req.upiVpa() != null) sql.setHomeUpi(trainerId, req.upiVpa().isBlank() ? null : com.inclineyou.inclineyou_backend.core.business.Upi.check("upiVpa", req.upiVpa()));
        if (req.experienceBand() != null) {
            b.setExperienceBand(req.experienceBand().isBlank() ? null : trim(req.experienceBand(), 20));
        }
        if (req.specialities() != null) b.setSpecialities(clean(req.specialities(), "specialities"));
        if (req.certifications() != null) b.setCertifications(clean(req.certifications(), "certifications"));
        if (req.languages() != null) b.setLanguages(clean(req.languages(), "languages"));
        if (req.trainingModes() != null) b.setTrainingModes(clean(req.trainingModes(), "trainingModes"));
        if (req.serviceAreas() != null) b.setServiceAreas(clean(req.serviceAreas(), "serviceAreas"));
        if (req.gymName() != null && req.gymPlace() != null) {
            throw ApiException.validation("gymName and gymPlace: send one — a picked gym names itself");
        }
        if (req.gymName() != null) {
            // Free text is an unlinked gym: the name no longer says which place it was.
            b.setGymName(req.gymName().isBlank() ? null : trim(req.gymName(), 120));
            b.setGymPlaceId(null);
        }
        if (req.gymPlace() != null) {
            GymPlaceInput place = req.gymPlace().value();
            if (place == null) {
                b.setGymPlaceId(null);
                b.setGymName(null);
            } else {
                place = cleanPlace(place);
                String before = b.getGymName();
                UUID id = gymPlaces.upsert(place);
                b.setGymPlaceId(id);
                b.setGymName(place.name());
                gymPlaces.adoptUnlinked(trainerId, id, before, place.name());
            }
        }
        // `trainer_business_gym_needs_floor` refuses a gym name whose training modes don't include
        // `gym_floor`. Naming a gym without the floor is the trainer's mistake (400, a sentence);
        // DROPPING the floor from a profile that has a gym is a decision, and it takes the gym with
        // it in the same write — the save confirmation says so (v1.1).
        if (b.getGymName() != null
                && (b.getTrainingModes() == null || !b.getTrainingModes().contains("gym_floor"))) {
            boolean namesAGym = (req.gymName() != null && !req.gymName().isBlank())
                    || (req.gymPlace() != null && req.gymPlace().value() != null);
            if (req.trainingModes() != null && !namesAGym) {
                b.setGymName(null);
                b.setGymPlaceId(null);
            } else {
                throw new ApiException(HttpStatus.BAD_REQUEST, "GYM_NEEDS_FLOOR", "gymName: trainingModes must include gym_floor");
            }
        }
        if (req.headline() != null && req.headline().length() > MAX_HEADLINE) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "PROFILE_TOO_LONG",
                    "headline: at most " + MAX_HEADLINE + " characters — shorten it, it is not cut for you");
        }
        if (req.bio() != null && req.bio().length() > MAX_BIO) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "PROFILE_TOO_LONG",
                    "bio: at most " + MAX_BIO + " characters — shorten it, it is not cut for you");
        }
        if (req.headline() != null) {
            b.setHeadline(req.headline().isBlank() ? null : req.headline());
        }
        if (req.bio() != null) {
            b.setBio(req.bio().isBlank() ? null : req.bio());
        }
        if (req.city() != null) {
            b.setCity(req.city().isBlank() ? null : req.city().trim());
        }
        if (req.numberOnPage() != null) b.setNumberOnPage(req.numberOnPage());
        if (req.certificationDetails() != null) b.setCertificationDetails(certDetails(req.certificationDetails(), b.getCertifications()));
        // A certificate taken off the list takes its details with it.
        if (b.getCertificationDetails() != null && b.getCertifications() != null) {
            b.getCertificationDetails().keySet().retainAll(b.getCertifications());
        }
        if (req.studyingFor() != null) b.setStudyingFor(req.studyingFor().isBlank() ? null : req.studyingFor().trim());
        if (req.studyingExpected() != null) b.setStudyingExpectedOn(req.studyingExpected().isBlank() ? null : month("studyingExpected", req.studyingExpected()));
        // V58: a line per speciality. Checked against the list as this PATCH leaves it.
        if (req.specialityNotes() != null) {
            var out = new java.util.LinkedHashMap<String, String>();
            for (var e : req.specialityNotes().entrySet()) {
                if (b.getSpecialities() == null || !b.getSpecialities().contains(e.getKey())) {
                    throw ApiException.validation("specialityNotes: " + e.getKey() + " is not one of your specialities");
                }
                if (e.getValue() == null || e.getValue().isBlank()) continue;
                String v = e.getValue().strip();
                if (v.length() > 100) throw ApiException.validation("specialityNotes: each at most 100 characters");
                out.put(e.getKey(), v);
            }
            b.setSpecialityNotes(out);
        }
        // A speciality taken off the list takes its line with it.
        if (b.getSpecialityNotes() != null && b.getSpecialities() != null) b.getSpecialityNotes().keySet().retainAll(b.getSpecialities());
        // V59: a level per language, checked against the list as this PATCH leaves it.
        if (req.languageLevels() != null) {
            var out = new java.util.LinkedHashMap<String, String>();
            for (var e : req.languageLevels().entrySet()) {
                if (b.getLanguages() == null || !b.getLanguages().contains(e.getKey())) {
                    throw ApiException.validation("languageLevels: " + e.getKey() + " is not one of your languages");
                }
                if (e.getValue() == null || e.getValue().isBlank()) continue;
                if (!LANGUAGE_LEVELS.contains(e.getValue())) throw ApiException.validation("languageLevels: one of " + LANGUAGE_LEVELS);
                out.put(e.getKey(), e.getValue());
            }
            b.setLanguageLevels(out);
        }
        if (b.getLanguageLevels() != null && b.getLanguages() != null) b.getLanguageLevels().keySet().retainAll(b.getLanguages());
        // V60: kept when online is switched off, so switching it back on restores them.
        if (req.onlinePlatform() != null) b.setOnlinePlatform(req.onlinePlatform().isBlank() ? null : req.onlinePlatform());
        if (req.onlineAnywhere() != null) b.setOnlineAnywhere(req.onlineAnywhere());
        // V61: refused with a sentence naming what the field wants, like instagramUrl.
        if (req.googleReviewsUrl() != null) b.setGoogleReviewsUrl(req.googleReviewsUrl().isBlank() ? null
                : link(() -> SocialLink.googleReviews(req.googleReviewsUrl()), "googleReviewsUrl: must be your Google Maps or Google business link"));
        if (req.websiteUrl() != null) b.setWebsiteUrl(req.websiteUrl().isBlank() ? null
                : link(() -> SocialLink.website(req.websiteUrl()), "websiteUrl: must be a web address — yourname.in"));
        if (req.facebookUrl() != null) b.setFacebookUrl(req.facebookUrl().isBlank() ? null
                : link(() -> SocialLink.facebook(req.facebookUrl()), "facebookUrl: must be a Facebook page — facebook.com/yourpage"));
        // V65: refused off the 5-minute grid rather than rounded, like every capped field here.
        if (req.sessionMinutes() != null) {
            if (req.sessionMinutes() % 5 != 0) throw ApiException.validation("sessionMinutes: in steps of 5 minutes");
            b.setSessionMinutes(req.sessionMinutes().shortValue());
        }
        // V57, the Experience tab.
        if (req.coachingSince() != null) {
            Integer y = req.coachingSince().value();
            if (y == null) {
                b.setCoachingSince(null);
            } else {
                int thisYear = java.time.LocalDate.now(INDIA).getYear();
                if (y < 1950 || y > thisYear) throw ApiException.validation("coachingSince: a year between 1950 and " + thisYear);
                b.setCoachingSince(y.shortValue());
                // The phone reads the band (V8); keep it what the year implies today.
                b.setExperienceBand(bandOf(thisYear - y));
            }
        }
        if (req.showSinceYear() != null) b.setShowSinceYear(req.showSinceYear());
        if (req.clientsBefore() != null) {
            Integer n = req.clientsBefore().value();
            if (n != null && (n < 0 || n > 100_000)) throw ApiException.validation("clientsBefore: between 0 and 100000");
            b.setClientsBefore(n);
        }
        if (req.coachedPlaces() != null) b.setCoachedPlaces(places(req.coachedPlaces()));
        if (req.experienceWith() != null) {
            var out = new ArrayList<String>();
            for (String id : req.experienceWith()) {
                if (id == null || id.isBlank() || out.contains(id)) continue;
                if (!EXPERIENCE_WITH.contains(id)) throw ApiException.validation("experienceWith: " + id + " is not one of " + EXPERIENCE_WITH);
                out.add(id);
            }
            if (out.size() > 4) throw ApiException.validation("experienceWith: at most 4");
            b.setExperienceWith(out);
        }
        if (req.highlights() != null) {
            var out = new ArrayList<String>();
            for (String h : req.highlights()) {
                if (h == null || h.isBlank()) continue;
                String v = h.strip();
                if (v.length() > 120) throw ApiException.validation("highlights: each at most 120 characters");
                out.add(v);
            }
            if (out.size() > 3) throw ApiException.validation("highlights: at most 3");
            b.setHighlights(out);
        }
        if (req.introVideoUrl() != null) {
            b.setIntroVideoUrl(req.introVideoUrl().isBlank() ? null : canonicalVideo(req.introVideoUrl()));
        }
        if (req.mapLink() != null) {
            b.setMapLink(req.mapLink().isBlank() ? null : req.mapLink());
        }
        if (req.instagramUrl() != null) {
            b.setInstagramUrl(req.instagramUrl().isBlank() ? null : instagram(req.instagramUrl()));
        }
        if (req.youtubeUrl() != null) {
            b.setYoutubeUrl(req.youtubeUrl().isBlank() ? null : youtubeChannel(req.youtubeUrl()));
        }
        if (req.preferences() != null) mergePrefs(t, req.preferences());

        Trainer saved = repo.save(t);
        // Flushed, not merely saved: the place read-back below is policied by the row this writes,
        // and the version is read from the database's own updated_at after it.
        TrainerBusiness savedBusiness = businessRepo.saveAndFlush(b);
        // The portal's columns are not on the entity, so they are written by hand, after the flush and before the version is read.
        sql.updatePortal(trainerId, req.sessionReminders(), req.reminderTiming(), req.clientsSeeMoney(), req.portalRules());
        return toResponse(saved, savedBusiness);
    }

    /**
     * {@code POST /v1/trainers/me/setup/complete} — stamps {@code setup_completed_at} once. It is
     * never un-stamped, and a second call answers 200 with the ORIGINAL instant: finishing setup is
     * a fact about the trainer, not a toggle (v1.1 — it used to ride on PATCH as {@code completeSetup}).
     */
    @Transactional
    public TrainerResponse completeSetup(UUID trainerId) {
        Trainer t = loadForUpdate(trainerId);
        if (t.getSetupCompletedAt() == null) repo.saveAndFlush(stampSetup(t));
        return toResponse(load(trainerId), loadBusiness(trainerId));
    }

    private Trainer stampSetup(Trainer t) {
        t.setSetupCompletedAt(Instant.now());
        return t;
    }

    /**
     * {@code POST /v1/trainers/me/consent} — accept the privacy notice in force. The pair
     * ({@code privacy_policy_version}, {@code privacy_accepted_at}) lives on {@code app_user}: consent
     * belongs to the person, not to the trainer row (R59), and the schema's
     * {@code app_user_privacy_pair} check makes it one write. Accepting the version already accepted
     * is 200 and keeps the original date — the date is evidence and must not move on a retry. Any
     * version other than the one in force is {@code CONSENT_REQUIRED}: the screen was stale.
     */
    @Transactional
    public TrainerResponse acceptPrivacy(UUID trainerId, String policyVersion) {
        String inForce = props.getPrivacy().getPolicyVersion();
        if (policyVersion == null || !policyVersion.strip().equals(inForce)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "CONSENT_REQUIRED",
                    "policyVersion: the privacy notice in force is " + inForce + ". Reload the notice and accept that one.");
        }
        Trainer t = load(trainerId);
        // Locked (20 Nov 2026): the save writes the whole app_user row, phone and deleted_at included.
        AppUser user = appUserRepo.findByIdForUpdate(t.getAppUserId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
        if (!inForce.equals(user.getPrivacyPolicyVersion()) || user.getPrivacyAcceptedAt() == null) {
            user.setPrivacyPolicyVersion(inForce);
            user.setPrivacyAcceptedAt(Instant.now());
            appUserRepo.saveAndFlush(user);
        }
        return toResponse(t, loadBusiness(trainerId));
    }

    /** Trims, and refuses what the directory could not hold — checked here so the trainer meets a sentence. */
    private GymPlaceInput cleanPlace(GymPlaceInput in) {
        String placeId = in.placeId() == null ? "" : in.placeId().trim();
        String name = in.name() == null ? "" : in.name().trim();
        // A Google place id is URL-safe base64-ish ("ChIJ…"); the web supplies it, so refuse what could not be one.
        if (!placeId.matches("[A-Za-z0-9_-]{10,300}")) throw ApiException.validation("gymPlace.placeId: not a place id");
        if (name.isEmpty() || name.length() > 120) throw ApiException.validation("gymPlace.name: required, at most 120 characters");
        String address = blankToNull(in.address(), 400, "gymPlace.address");
        String city = blankToNull(in.city(), 80, "gymPlace.city");
        String link = blankToNull(in.mapLink(), 500, "gymPlace.mapLink");
        if (link != null && !link.matches("(?i)https?://.*")) throw ApiException.validation("gymPlace.mapLink: must be a link starting http:// or https://");
        if ((in.lat() == null) != (in.lng() == null)) throw ApiException.validation("gymPlace.lat and lng: send both or neither");
        if (in.lat() != null && (in.lat().abs().compareTo(java.math.BigDecimal.valueOf(90)) > 0
                || in.lng().abs().compareTo(java.math.BigDecimal.valueOf(180)) > 0)) {
            throw ApiException.validation("gymPlace.lat and lng: latitude within ±90 and longitude within ±180");
        }
        var lat = in.lat() == null ? null : in.lat().setScale(6, java.math.RoundingMode.HALF_UP);
        var lng = in.lng() == null ? null : in.lng().setScale(6, java.math.RoundingMode.HALF_UP);
        return new GymPlaceInput(placeId, name, address, city, lat, lng, link);
    }

    private static String blankToNull(String v, int max, String field) {
        if (v == null || v.isBlank()) return null;
        String t = v.trim();
        if (t.length() > max) throw ApiException.validation(field + ": at most " + max + " characters");
        return t;
    }

    /**
     * The version inside an If-Match (20 Nov 2026). GET and PATCH send the ETag as the version plus the reminder reach
     * ({@code "<version>-<onPortal>-<optedIn>-<excluded>"}, TrainerController.tag), so a client echoing the ETag — the
     * HTTP convention — always met a 412. The version is epoch milliseconds, so the reach is the "-n-n-n" at the end.
     */
    static String versionOfTag(String ifMatch) {
        return ifMatch == null ? null : ifMatch.replaceFirst("-\\d+-\\d+-\\d+(\"?)\\s*$", "$1");
    }

    /** The live trainer, locked for a write that saves the row; 404 when it is gone or deleted. */
    private Trainer loadForUpdate(UUID trainerId) {
        return repo.findByIdForUpdate(trainerId)
                .filter(t -> t.getDeletedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
    }

    private Trainer load(UUID trainerId) {
        return repo.findById(trainerId)
                .filter(t -> t.getDeletedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
    }

    /** Always present — a database trigger inserts it the instant the trainer row is. */
    private TrainerBusiness loadBusiness(UUID trainerId) {
        return businessRepo.findById(trainerId)
                .orElseThrow(() -> new IllegalStateException(
                        "trainer_business missing for trainer " + trainerId));
    }

    private AppUser appUserOf(Trainer t) {
        return appUserRepo.findById(t.getAppUserId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trainer not found"));
    }

    /** Trims, drops blanks, de-duplicates in place, and refuses an absurd list. */
    private static final java.util.regex.Pattern MONTH = java.util.regex.Pattern.compile("^(\\d{4})-(0[1-9]|1[0-2])$");

    /** {@code YYYY-MM} → that month's first day; anything else is a 400 naming the field. */
    private java.time.LocalDate month(String field, String raw) {
        var m = MONTH.matcher(raw.trim());
        if (!m.matches()) throw ApiException.validation(field + ": a month, as YYYY-MM");
        return java.time.LocalDate.of(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), 1);
    }

    /**
     * V56: each certificate's details, checked for shape. Keys must be on the list being saved; a year is 1950 to this year;
     * {@code validUntil} is a month; the number is at most 40 characters. Empty entries are dropped, and {@code hidden} is kept
     * only when true, so the column holds what was said and nothing else.
     */
    private static final java.time.ZoneId INDIA = java.time.ZoneId.of("Asia/Kolkata");

    /** V59: how well a trainer coaches in a language. */
    static final List<String> LANGUAGE_LEVELS = List.of("fluent", "comfortable", "basic");

    /** V57: who a trainer has coached most. Adults only (25 Sep 2026), so there is no teenagers entry. */
    static final List<String> EXPERIENCE_WITH = List.of("beginners", "busy_professionals", "women", "over_50s", "athletes",
            "injury_return", "natal");

    /** The V8 band a number of years falls in: the same five ids as the web's EXPERIENCE_BANDS. */
    public static String bandOf(int years) {
        if (years < 1) return "lt1";
        if (years <= 2) return "1_2";
        if (years <= 5) return "3_5";
        if (years <= 10) return "6_10";
        return "10_plus";
    }

    private List<Map<String, Object>> places(List<com.inclineyou.inclineyou_backend.core.trainer.dto.CoachedPlace> raw) {
        var out = new ArrayList<Map<String, Object>>();
        int thisYear = java.time.LocalDate.now(INDIA).getYear();
        for (var p : raw) {
            if (p == null || p.place() == null || p.place().isBlank()) continue;
            if (p.place().strip().length() > 80) throw ApiException.validation("coachedPlaces: a place at most 80 characters");
            if (p.role() != null && p.role().strip().length() > 80) throw ApiException.validation("coachedPlaces: what you did at most 80 characters");
            boolean current = Boolean.TRUE.equals(p.current());
            Integer from = p.from(), to = current ? null : p.to();
            for (Integer y : new Integer[] {from, to}) {
                if (y != null && (y < 1950 || y > thisYear)) throw ApiException.validation("coachedPlaces: years between 1950 and " + thisYear);
            }
            if (from != null && to != null && to < from) throw ApiException.validation("coachedPlaces: a place ends after it starts");
            var row = new java.util.LinkedHashMap<String, Object>();
            row.put("place", p.place().strip());
            if (p.role() != null && !p.role().isBlank()) row.put("role", p.role().strip());
            if (from != null) row.put("from", from);
            if (to != null) row.put("to", to);
            if (current) row.put("current", true);
            out.add(row);
        }
        if (out.size() > 10) throw ApiException.validation("coachedPlaces: at most 10");
        return out;
    }

    private List<com.inclineyou.inclineyou_backend.core.trainer.dto.CoachedPlace> placesOut(List<Map<String, Object>> stored) {
        var out = new ArrayList<com.inclineyou.inclineyou_backend.core.trainer.dto.CoachedPlace>();
        if (stored == null) return out;
        for (var m : stored) {
            out.add(new com.inclineyou.inclineyou_backend.core.trainer.dto.CoachedPlace(
                    (String) m.get("place"), (String) m.get("role"), num(m.get("from")), num(m.get("to")),
                    Boolean.TRUE.equals(m.get("current")) ? Boolean.TRUE : null));
        }
        return out;
    }

    private static Integer num(Object o) {
        return o instanceof Number n ? n.intValue() : null;
    }

    private Map<String, Map<String, Object>> certDetails(Map<String, CertificationDetail> raw, List<String> list) {
        var out = new java.util.LinkedHashMap<String, Map<String, Object>>();
        int thisYear = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).getYear();
        for (var e : raw.entrySet()) {
            String id = e.getKey();
            CertificationDetail d = e.getValue();
            if (list == null || !list.contains(id)) {
                throw ApiException.validation("certificationDetails: " + id + " is not one of your certifications");
            }
            if (d == null) continue;
            var row = new java.util.LinkedHashMap<String, Object>();
            if (d.year() != null) {
                if (d.year() < 1950 || d.year() > thisYear) throw ApiException.validation("certificationDetails: year earned must be between 1950 and " + thisYear);
                row.put("year", d.year());
            }
            if (d.validUntil() != null && !d.validUntil().isBlank()) {
                month("certificationDetails: valid until", d.validUntil());
                row.put("validUntil", d.validUntil().trim());
            }
            if (d.number() != null && !d.number().isBlank()) {
                if (d.number().trim().length() > 40) throw ApiException.validation("certificationDetails: certificate number at most 40 characters");
                row.put("number", d.number().trim());
            }
            if (Boolean.TRUE.equals(d.hidden())) row.put("hidden", true);
            if (!row.isEmpty()) out.put(id, row);
        }
        return out;
    }

    private Map<String, CertificationDetail> certDetailsOut(Map<String, Map<String, Object>> stored, List<String> list) {
        var out = new java.util.LinkedHashMap<String, CertificationDetail>();
        if (stored == null) return out;
        for (var e : stored.entrySet()) {
            if (list == null || !list.contains(e.getKey())) continue;
            var v = e.getValue();
            Object year = v.get("year");
            out.put(e.getKey(), new CertificationDetail(
                    year instanceof Number n ? n.intValue() : null,
                    v.get("validUntil") instanceof String s ? s : null,
                    v.get("number") instanceof String s ? s : null,
                    Boolean.TRUE.equals(v.get("hidden")) ? Boolean.TRUE : null));
        }
        return out;
    }

    private List<String> clean(List<String> raw, String field) {
        List<String> out = new ArrayList<>();
        for (String item : raw) {
            if (item == null || item.isBlank()) continue;
            String value = trim(item, MAX_ITEM_LENGTH);
            if (!out.contains(value)) out.add(value);
        }
        if (out.size() > MAX_LIST) {
            throw ApiException.validation(field + ": at most " + MAX_LIST + " entries");
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private void mergePrefs(Trainer t, Map<String, Object> patch) {
        var metadata = t.getMetadata();
        if (metadata == null) {
            metadata = new HashMap<>();
            t.setMetadata(metadata);
        }

        var existing = metadata.get(PREFS_KEY);
        var prefs = (existing instanceof Map<?, ?> m)
                ? new HashMap<String, Object>((Map<String, Object>) m)
                : new HashMap<String, Object>();

        patch.forEach((key, value) -> {
            if (key == null || key.isBlank()) return;
            if (value == null) prefs.remove(key);
            else prefs.put(trim(key, 60), prefValue(key, value));
        });

        if (prefs.size() > MAX_PREFS) {
            throw ApiException.validation("preferences: at most " + MAX_PREFS + " keys");
        }

        metadata.put(PREFS_KEY, prefs);
        t.setMetadata(new HashMap<>(metadata));
    }

    /** The longest text a preference may hold (20 Nov 2026). */
    static final int MAX_PREF_TEXT = 200;

    /**
     * One preference value: a text of at most MAX_PREF_TEXT characters, a number or true/false (20 Nov 2026). It was any
     * JSON — 60 keys of any depth and size stored in trainer.metadata and sent back on every profile read.
     */
    private static Object prefValue(String key, Object value) {
        if (value instanceof Boolean || value instanceof Number) return value;
        if (value instanceof String text) {
            if (text.length() > MAX_PREF_TEXT) {
                throw ApiException.validation("preferences." + key + ": at most " + MAX_PREF_TEXT + " characters");
            }
            return text;
        }
        throw ApiException.validation("preferences." + key + ": a text, a number or true/false");
    }

    private String trim(String value, int max) {
        String trimmed = value.trim();
        return trimmed.length() > max ? trimmed.substring(0, max) : trimmed;
    }

    private String canonicalVideo(String raw) {
        try {
            return YouTubeLink.canonicalise(raw);
        } catch (IllegalArgumentException e) {
            throw ApiException.validation("introVideoUrl: must be a YouTube link");
        }
    }

    private static String link(java.util.function.Supplier<String> parse, String refusal) {
        try {
            String v = parse.get();
            if (v.length() > 500) throw ApiException.validation(refusal.substring(0, refusal.indexOf(':')) + ": at most 500 characters");
            return v;
        } catch (IllegalArgumentException e) {
            throw ApiException.validation(refusal);
        }
    }

    private String instagram(String raw) {
        try {
            return SocialLink.instagram(raw);
        } catch (IllegalArgumentException e) {
            throw ApiException.validation("instagramUrl: must be an Instagram profile — instagram.com/yourname, or @yourname");
        }
    }

    /**
     * A channel, and the refusal names the likely mistake.
     *
     * A trainer who pastes a watch URL here has pasted it one field too far
     * down — {@code introVideoUrl} wants exactly that string — and a generic
     * "not a YouTube channel" would leave them re-pasting the same link. This
     * is the same argument as reading the server's {@code detail} on the web:
     * the refusal a person can act on is the one that says what they did.
     */
    private String youtubeChannel(String raw) {
        try {
            return SocialLink.youtube(raw);
        } catch (IllegalArgumentException e) {
            throw ApiException.validation(SocialLink.isVideo(raw)
                            ? "youtubeUrl: that is a video, not a channel — the intro video field takes it"
                            : "youtubeUrl: must be a YouTube channel — youtube.com/@yourname");
        }
    }

    private TrainerResponse toResponse(Trainer t, TrainerBusiness b) {
        AppUser user = appUserOf(t);
        return new TrainerResponse(
                t.getId().toString(),
                user.getPhone(),
                t.getName(),
                sql.homeUpi(t.getId()),
                b.getExperienceBand(),
                orEmpty(b.getSpecialities()),
                orEmpty(b.getCertifications()),
                orEmpty(b.getLanguages()),
                t.getSetupCompletedAt() != null,
                t.getSetupCompletedAt() == null ? null : t.getSetupCompletedAt().toEpochMilli(),
                b.getGymName(),
                prefsOf(t),
                b.getHeadline(),
                b.getBio(),
                b.getIntroVideoUrl(),
                YouTubeLink.idOf(b.getIntroVideoUrl()),
                b.getMapLink(),
                orEmpty(b.getTrainingModes()),
                orEmpty(b.getServiceAreas()),
                b.getInstagramUrl(),
                b.getYoutubeUrl(),
                SocialLink.handleOf(b.getInstagramUrl()),
                SocialLink.handleOf(b.getYoutubeUrl()),
                t.getEmail(),
                t.getGender(),
                gymPlaces.find(b.getGymPlaceId()).orElse(null),
                user.getPrivacyPolicyVersion(),
                user.getPrivacyAcceptedAt() == null ? null : user.getPrivacyAcceptedAt().toEpochMilli(),
                String.valueOf(sql.profileVersion(t.getId())),
                clientPortal(t.getId()),
                b.getCity(),
                b.isNumberOnPage(),
                certDetailsOut(b.getCertificationDetails(), b.getCertifications()),
                b.getStudyingFor(),
                b.getStudyingExpectedOn() == null ? null : b.getStudyingExpectedOn().toString().substring(0, 7),
                b.getCoachingSince() == null ? null : b.getCoachingSince().intValue(),
                b.isShowSinceYear(),
                b.getClientsBefore(),
                placesOut(b.getCoachedPlaces()),
                orEmpty(b.getExperienceWith()),
                orEmpty(b.getHighlights()),
                sql.coached(t.getId()),
                b.getSpecialityNotes() == null ? Map.of() : b.getSpecialityNotes(),
                b.getLanguageLevels() == null ? Map.of() : b.getLanguageLevels(),
                b.getOnlinePlatform(),
                b.isOnlineAnywhere(),
                b.getGoogleReviewsUrl(),
                b.getWebsiteUrl(),
                b.getFacebookUrl(),
                b.getSessionMinutes(),
                admins.isAdmin(user.getPhone())
        );
    }

    private ClientPortalSettings clientPortal(UUID trainerId) {
        var row = sql.portal(trainerId);
        return new ClientPortalSettings(row.sessionReminders(), row.reminderTiming(), row.clientsSeeMoney(),
                ClientPortalSettings.REMINDER_TEXT, sql.reminderReach(trainerId), row.rules());
    }

    /** One of {@link #GENDERS}, compared case-insensitively and stored lower-case. */
    private String gender(String raw) {
        String value = raw.trim().toLowerCase();
        if (!GENDERS.contains(value)) throw AccountRuleException.genderUnknown();
        return value;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> prefsOf(Trainer t) {
        var metadata = t.getMetadata();
        if (metadata == null) return Map.of();
        var prefs = metadata.get(PREFS_KEY);
        return (prefs instanceof Map<?, ?> m) ? (Map<String, Object>) m : Map.of();
    }

    /**
     * An address, checked for shape and nothing else.
     *
     * <p>Three rules, and the restraint is the point: one {@code @}, something
     * on each side of it, and a dot in the domain. There is no attempt at RFC
     * 5322 — a regex that tries costs several hundred characters, still gets
     * quoted local parts wrong, and rejects addresses that work. **The only
     * check that ever settles an address is sending to it**, and this backend
     * cannot send, so the honest ceiling on what we may claim is "that is not
     * an address at all".
     *
     * <p>Refused over the cap rather than truncated, like {@code headline} and
     * {@code bio} and unlike every other string on this endpoint: half an
     * address is not a shorter address, it is a wrong one, and a silent
     * truncation would store a plausible-looking string that reaches nobody.
     *
     * <p>Both refusals are {@link AccountRuleException} rather than {@code
     * ResponseStatusException}, and that is not a style choice — this service
     * sets no {@code spring.mvc.problemdetails.enabled}, so a {@code
     * ResponseStatusException} serialises through the servlet error page as
     * {@code {timestamp, status, error, path}} and the sentence reaches the log
     * and never the trainer.
     */
    private String email(String raw) {
        String value = raw.trim();
        if (value.length() > MAX_EMAIL) throw AccountRuleException.emailTooLong(MAX_EMAIL);
        int at = value.indexOf('@');
        if (at <= 0
                || at != value.lastIndexOf('@')
                || at == value.length() - 1
                || value.indexOf('.', at) < 0
                || value.endsWith(".")
                || value.chars().anyMatch(Character::isWhitespace)) {
            throw AccountRuleException.emailNotAnAddress();
        }
        return value;
    }

    private List<String> orEmpty(List<String> value) {
        return value == null ? List.of() : value;
    }
}
