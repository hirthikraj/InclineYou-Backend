package com.inclineyou.inclineyou_backend.infrastructure.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.ArrayList;
import java.util.List;

@ConfigurationProperties(prefix = "app")
@Getter
@Setter
public class AppProperties {

    private Jwt jwt = new Jwt();
    private Otp otp = new Otp();
    private Seed seed = new Seed();
    private RateLimit rateLimit = new RateLimit();
    private Redis redis = new Redis();
    private Session session = new Session();
    private Database database = new Database();
    private Security security = new Security();
    private Privacy privacy = new Privacy();
    private Web web = new Web();
    private Push push = new Push();
    private Admin admin = new Admin();
    private SignupGate signupGate = new SignupGate();
    private ProductionGuard productionGuard = new ProductionGuard();

    /**
     * Refuse to boot with development defaults (see {@code infrastructure.config.ProductionGuard}). On by default so a
     * forgotten variable fails closed; the dev profile, the suite and the local compose stack turn it off.
     */
    @Getter
    @Setter
    public static class ProductionGuard {
        private boolean enabled = true;
    }

    /**
     * The InclineYou admins: the numbers that may open {@code /v1/admin/**} (the sign-up allowlist). Config and not a table, so
     * no screen can make an admin — see {@code AdminAccess}. Ten digits or {@code +91…}; blanks are ignored.
     */
    @Getter
    @Setter
    public static class Admin {
        private List<String> phones = new ArrayList<>();
    }

    /**
     * Invite-only sign-up (V52). On by default, everywhere — a forgotten variable must not open the doors. Off only where a
     * test or a local experiment says so; the suite turns it off and {@code SignUpGateTest} turns it back on.
     */
    @Getter
    @Setter
    public static class SignupGate {
        private boolean enabled = true;
    }

    /**
     * Transport security — the parts of it that are ours rather than the
     * proxy's.
     *
     * <p>TLS itself is terminated upstream (Railway, or whatever fronts the
     * container), so nothing here mints a certificate. What is left is the two
     * things a terminating proxy cannot do on our behalf: tell the browser never
     * to try plaintext again, and refuse a plaintext request if one arrives
     * anyway.
     */
    @Getter
    @Setter
    public static class Security {

        /**
         * Refuse any request that did not arrive over HTTPS.
         *
         * <p>Off by default because development is plain HTTP on localhost and
         * a default of {@code true} would make the first {@code
         * ./mvnw spring-boot:run} redirect-loop into nothing.
         *
         * <p><b>Depends on {@code server.forward-headers-strategy}.</b> Behind a
         * proxy that terminates TLS, every request reaches the container as
         * HTTP; only {@code X-Forwarded-Proto} says otherwise. Turn this on
         * without {@code FORWARD_HEADERS=framework} and every request is
         * redirected to a URL that redirects back — so the deployment checklist
         * lists them together.
         */
        private boolean requireHttps = false;

        /**
         * {@code Strict-Transport-Security} max-age, in days. One year is the
         * value preload lists require; a short one is nearly useless, because
         * the header only protects a visitor who has already been here once.
         *
         * <p>Spring Security only emits it on a request it considers secure,
         * which is the correct behaviour and the reason this is safe to leave on
         * in development: localhost never sees it.
         */
        private int hstsMaxAgeDays = 365;
    }

    /**
     * The runtime database login — the one row-level security applies to.
     *
     * <p>Not where the application connects from: that is
     * {@code spring.datasource.username}. This is what the isolation tests use
     * to prove the policies work, and what the deployment runbook points at
     * when the cutover happens. A table OWNER bypasses its own policies, so a
     * test connecting as the owner would pass for the wrong reason.
     */
    @Getter
    @Setter
    public static class Database {
        private String appRole = "inclineyou_app";
        private String appRolePassword = "inclineyou_app_dev";
    }

    /**
     * Server-side sessions — the web half of the credential story.
     *
     * <p>Shorter than the JWT's seven days on purpose. A browser session is
     * revocable, so its lifetime is a convenience setting rather than a security
     * ceiling; the phone's week exists because an offline device cannot renew.
     */
    @Getter
    @Setter
    public static class Session {
        private int expiryHours = 72;

        /** How long a dead session is kept before the sweeper deletes it. */
        private int purgeAfterDays = 30;

        /** Off and the sweeper never runs — for a read-only replica or a test. */
        private boolean sweepEnabled = true;
    }

    /**
     * Whether Redis is used at all.
     *
     * A kill switch rather than a hard dependency: every Redis-backed thing in
     * this application has a working fallback, because a cache being down must
     * not be the reason nobody can sign in.
     */
    @Getter
    @Setter
    public static class Redis {
        private boolean enabled = true;
    }

    @Getter
    @Setter
    public static class Jwt {
        private String secret;
        private int expiryMinutes;
        /**
         * Whether trainers and clients may hold the phone app's self-contained JWT ({@code MOBILE_JWT_ENABLED}). Off by
         * default since the pre-launch review (29 Nov 2026): a JWT cannot be revoked, so pausing a number on the
         * allowlist, removing it, signing out everywhere and changing a number all left a JWT holder in for seven days,
         * and any caller could choose one by leaving out {@code X-InclineYou-Client: web}. The phone app is not in v1.
         * Off: every sign-in gets a revocable session, and a trainer or client JWT is refused. The 15-minute
         * {@code pending} token is unaffected (it opens only POST /v1/trainers).
         */
        private boolean mobileEnabled = false;
    }

    /**
     * The privacy notice in force. {@code POST /v1/trainers/me/consent} accepts
     * exactly this version and refuses any other with {@code CONSENT_REQUIRED}: a
     * screen showing an older notice is stale, and recording consent to words the
     * person was not shown is not consent. A new notice is a config change, and
     * every trainer is then asked once more.
     */
    /**
     * Where the web app lives, for the one thing the backend must write into a message: the invite link a trainer
     * sends from their own WhatsApp. The browser never talks to this API, so nothing else needs it (no CORS here).
     */
    @Getter
    @Setter
    public static class Web {
        /** No trailing slash. {@code WEB_BASE_URL}; production must set it or invite links point at localhost. */
        private String baseUrl = "http://localhost:3000";
        /** {@code WEB_PROXY_SECRET}: what lets the web vouch for a browser's address. See {@link ClientAddress}. */
        private String proxySecret = "";
    }

    /** Browser push for the client portal (api-contract 1.2). Nothing is sent until a key pair exists; the portal hides the switch until then. */
    @Getter
    @Setter
    public static class Push {
        /** {@code VAPID_PUBLIC_KEY}: what the browser subscribes with. Empty means push is not set up. */
        private String vapidPublicKey = "";
    }

    @Getter
    @Setter
    public static class Privacy {
        private String policyVersion = "2026-09";

        /**
         * The plain lines the invite page shows under <em>what your trainer can see</em> (api-contract 1.2). Data and not copy
         * in the web app, so the wording can follow the lawyer (PRD D-04) with a config change and no deploy of the page.
         */
        private java.util.List<String> inviteSummary = new java.util.ArrayList<>(java.util.List.of(
                "Your trainer sees your name, your phone number and your date of birth.",
                "They see the workouts you log, set by set, and how each one felt.",
                "They see the assessments you take and the measurements in them.",
                "They see your package and your payments — they are the ones who keep that record.",
                "Nobody else can see any of it, and you can leave this trainer or delete your account at any time."));
    }

    @Getter
    @Setter
    public static class Otp {
        private int expiryMinutes;

        /**
         * How a code reaches a phone: {@code log} (development — see
         * {@link #devCodesInLog}) or {@code whatsapp} (Meta's Cloud API,
         * authentication template). A mode rather than a boolean because a third
         * answer — reverse OTP, where the user messages us — is the planned
         * escape hatch if the unverified account's 250-recipient daily ceiling
         * is ever exhausted, and it must be a config change, not a rewrite.
         */
        private String delivery = "log";

        private WhatsApp whatsapp = new WhatsApp();

        private PingToChat pingtochat = new PingToChat();

        private Abuse abuse = new Abuse();

        private EazyOtp eazyotp = new EazyOtp();

        /**
         * PingToChat's Eazy OTP ({@code delivery: eazyotp}): WhatsApp codes from PingToChat's own approved template
         * and sender, so no WhatsApp Business number of ours is needed. It generates the code itself and answers it.
         */
        @Getter
        @Setter
        public static class EazyOtp {
            private String baseUrl = "https://app.pingtochat.com";
            /** API credentials → key. A URL segment, so it is a secret even though it is not a header. */
            private String apiKey;
            /** API credentials → auth token. Sent as {@code Authorization: Bearer}. */
            private String token;
            /** An approved Eazy OTP template's platform id; blank uses the account's default template. */
            private Integer templateId;
            private int timeoutSeconds = 5;
        }

        /**
         * PingToChat, an Indian WhatsApp Business Solution Provider ({@code delivery: pingtochat}). It fronts Meta's
         * Cloud API with the same message body, but the sender's ids ride in the URL and the host is the panel domain
         * the account signs in on — the docs give no fixed one. Every field but the language is per-account.
         */
        @Getter
        @Setter
        public static class PingToChat {
            /** The panel domain, with scheme and no trailing slash, e.g. {@code https://app.pingtochat.com}. */
            private String baseUrl;
            /** Settings → API → the sender's Phone Number Id. A URL segment. */
            private String phoneNumberId;
            /** Settings → API → Key. A URL segment, so it is a secret even though it is not a header. */
            private String apiKey;
            /** Settings → API → Generate Token. Sent as {@code Authorization: Bearer}. */
            private String token;
            /** An approved Authentication-category template. */
            private String templateName;
            private String templateLanguage = "en";
            /**
             * Send the code a second time as the copy-code button's parameter. Meta refuses a copy-code template
             * without it; turn it off only for a template that has no button.
             */
            private boolean copyCodeButton = true;
            private int timeoutSeconds = 5;
        }

        /**
         * Guards on {@code POST /v1/auth/otp/request} that sit above the per-number
         * ladder. That ladder cannot see an attacker who asks for a DIFFERENT number
         * each time, and on an unverified Meta account that is the attack that
         * matters: the account may message ~250 unique recipients a day, so
         * somebody scripting 250 random numbers shuts sign-in for everyone.
         */
        @Getter
        @Setter
        public static class Abuse {
            /** Different numbers one IP may ask codes for inside {@link #windowMinutes}; the next one blocks it. */
            private int maxNumbersPerIp = 5;
            /** Codes refused by the per-number limits that one IP may collect inside the window before it is blocked. */
            private int maxStrikesPerIp = 5;
            private int windowMinutes = 60;
            /** How long a blocked IP is refused. Clears itself — a shared carrier IP must not be punished for ever. */
            private int blockHours = 24;
            /**
             * Numbers with no account that may be sent a first code per rolling day,
             * system-wide. Known numbers are never counted, so the rest of Meta's
             * ceiling stays free for trainers who already exist.
             */
            private int newNumbersPerDay = 100;
            /**
             * Different numbers one signed-in account may have codes sent to per rolling day, beyond its own
             * ({@link com.inclineyou.inclineyou_backend.core.auth.otp.OtpAbuseGuard#beforeAccountSend}): a trainer changing
             * number needs one, three covers a typo or two.
             */
            private int maxNumbersPerAccount = 3;
        }

        /** Meta WhatsApp Cloud API. Every field is a deployment secret or an id; none has a usable default. */
        @Getter
        @Setter
        public static class WhatsApp {
            /** The Graph API version in the URL, e.g. {@code v21.0}. */
            private String apiVersion = "v21.0";
            /** The sending number's id (not the number itself) from the WhatsApp Manager. */
            private String phoneNumberId;
            /** A System User token — the 24-hour temporary one in the console dashboard dies mid-demo. */
            private String accessToken;
            /** An approved Authentication-category template with a copy-code button. */
            private String templateName;
            private String templateLanguage = "en";
            private String baseUrl = "https://graph.facebook.com";
            private int timeoutSeconds = 5;
            /** The Meta app's secret: the key of the HMAC on every status webhook. Blank refuses them all. */
            private String appSecret;
            /** The string typed into Meta's console when the webhook is registered; echoed back once, on the GET. */
            private String verifyToken;
        }

        /**
         * Write the generated code to the application log.
         *
         * <p>Split out of {@link #smsEnabled} deliberately. They used to be one
         * fact — no SMS provider meant print the code — and that made the log
         * sink an undeclared consequence of a delivery setting. It is its own
         * decision now, because it has its own blast radius: logs are shipped to
         * an aggregator, retained for weeks, and readable by more people than
         * the database is. A code in a log is a credential at rest in the one
         * place nobody thinks of as storage.
         *
         * <p>Left {@code true} by default so a fresh clone can sign in. It is not
         * defended by that default, though — {@link
         * com.inclineyou.inclineyou_backend.infrastructure.config.TransportSecurityCheck} refuses to start
         * when this is on and the database connection is encrypted, because
         * those two facts together describe a real deployment printing OTPs to
         * a log.
         */
        private boolean devCodesInLog = true;

        /**
         * The one code every sign-in accepts when {@code delivery} is {@code fixed} — the end-to-end stack's fake sender
         * (launch guide Step 3), which sends nothing so a browser test can sign in. Six digits, and blank otherwise.
         * {@code ProductionGuard} refuses to boot with any sender but a real provider, so this can never reach a trainer.
         */
        private String fixedCode = "";

        /** Maximum wrong attempts before the phone is locked. */
        private int maxAttempts = 3;

        private int lockMinutes = 10;

        /**
         * How long an {@code otp_request} row is kept (V21). The send ceiling
         * reads a day and the lock ten minutes, so a month is evidence rather
         * than state — and the row is a phone number, which the DPDP Act says
         * we keep no longer than its purpose needs.
         */
        private int purgeAfterDays = 30;

        /* ── send rate, per number ──────────────────────────────────────────
         * Wrong codes are capped by maxAttempts above. This is the other
         * direction: how many codes a number may ASK for. Without it, one
         * number can be sent an unlimited number of texts — free while SMS is
         * stubbed, and a bill the day it isn't.
         */

        /**
         * Cooldown before the next code, in seconds, indexed by how many have
         * already gone out inside {@link #sendWindowMinutes}: the second code of
         * a window waits the first value, the third the second, and everything
         * after that the last. The first code in a window never waits.
         *
         * Mirrors `RESEND_LADDER` in `app/src/api/auth.ts` — the app draws the
         * countdown, this enforces it, and they have to agree.
         */
        private List<Integer> resendLadderSeconds = new ArrayList<>(List.of(30, 60, 120));

        /** How far back a send still counts toward the ladder. */
        private int sendWindowMinutes = 60;

        /** Hard ceiling per number per rolling 24 hours, whatever the spacing. */
        private int maxSendsPerDay = 10;
    }

    @Getter
    @Setter
    public static class Seed {
        private Exercises exercises = new Exercises();
        private Certified certified = new Certified();

        /** The InclineYou starter programs on the shelf; runs after the exercise library, which it names. */
        @Getter
        @Setter
        public static class Certified {
            private boolean enabled = true;
            private String resource = "seed/certified-programs.json";
        }

        @Getter
        @Setter
        public static class Exercises {
            private boolean enabled = true;
            private String resource = "seed/exercises.json";
            // No media base URL: the seeded library is text only. Upstream's images
            // and GIFs are © Gym visual and need a licence we do not hold, so there
            // is nothing to point a base URL at. See ExerciseSeeder.
        }
    }

    /**
     * How many requests an identity may make, per class of endpoint.
     *
     * A capacity guard, not a security lock — which is why it lives in memory
     * while {@code otp.lock-minutes} lives in a column. Losing these counters on
     * restart allows one extra window of traffic; persisting them would mean a
     * database write on every request to every endpoint, which is a worse trade.
     * Per-instance buckets do mean the effective ceiling is this times the number
     * of instances: a shared store is what a multi-instance deployment needs, and
     * one instance is what we have.
     *
     * Four tiers rather than a rule list in YAML, because which endpoints cost
     * money is a fact about the endpoints, not a deployment choice — the mapping
     * lives in {@code RateLimitFilter}.
     */
    @Getter
    @Setter
    public static class RateLimit {
        private boolean enabled = true;

        /** Everything not named below. */
        private Tier standard = new Tier(120, 60);

        /**
         * `/v1/auth/**`. Deliberately loose: it is keyed by IP, and behind a proxy
         * without `server.forward-headers-strategy` that IP is the proxy's — so a
         * tight limit here would throttle every trainer at once. The real guard on
         * this path is the per-number OTP throttle in {@link Otp}.
         */
        private Tier auth = new Tier(300, 60);

        /** Anything that spends money per call: a WhatsApp nudge, a weekly report. */
        private Tier messaging = new Tier(10, 60);

        /** The provider's status webhook: public, so by IP; generous, because Meta sends in bursts and retries. */
        private Tier webhook = new Tier(600, 60);
    }

    /** `limit` requests per `windowSeconds`, refilled smoothly rather than in steps. */
    @Getter
    @Setter
    public static class Tier {
        private int limit;
        private int windowSeconds;

        public Tier() {}

        public Tier(int limit, int windowSeconds) {
            this.limit = limit;
            this.windowSeconds = windowSeconds;
        }

        /** Tokens per second — the refill rate a bucket of `limit` drains at. */
        public double ratePerSecond() {
            return windowSeconds <= 0 ? limit : (double) limit / windowSeconds;
        }
    }
}
