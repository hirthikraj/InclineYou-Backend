# InclineYou — Releases

Every version that goes to production is listed here, newest first. The rules below decide what number a release gets.

---

## How versions are numbered

InclineYou uses **MAJOR.MINOR.PATCH** (semantic versioning). The version lives in two places, which must always match:

- `backend/pom.xml` → `<version>`
- `web app/web/package.json` and `package-lock.json` → `"version"`

The web shows it to trainers on **Settings → Account → App version**, so a report from a trainer can name it.

| Bump | When | Example |
|------|------|---------|
| **PATCH** `1.0.x` | Bug fixes and wording only. No new screen, no new database column. | 1.0.0 → 1.0.1 |
| **MINOR** `1.x.0` | New features or improvements that keep everything working: new columns or tables added by a new migration, new screens, new fields in an API response. | 1.0.1 → 1.1.0 |
| **MAJOR** `x.0.0` | A big step, or a change that is not backward compatible: removing or renaming a column or API field (an exception to the additive-only rule in CLAUDE.md), a new product area such as the phone app, team coaching or the gym platform. | 1.4.2 → 2.0.0 |

**Four "v" numbers in this repo are separate. Don't confuse them:**

| Thing | Example | Changes when |
|-------|---------|--------------|
| **App release** (this file) | `v1.0.0` | Every release to production. |
| **API path** | `/v1/clients` | Only on a breaking API redesign; app releases don't change it. |
| **API contract document** | `release/api-contract-v1.2.html` | When routes are added to the contract. |
| **Database migration** | `V52__signup_allowlist.sql` | Every schema change; the next free number is in CLAUDE.md. |

The old branch named **`v1.0`** (local and on GitHub) is an earlier working branch, **not** this release. The release is the **tag** `v1.0.0`.

## How to cut a release

1. **Branch** from the tested branch: `git switch -c release/vX.Y.Z`.
2. **Bump** the version in `backend/pom.xml`, `web app/web/package.json` and `package-lock.json` (both `"version"` lines).
3. **Write the entry** in this file: date, what's new, fixes, schema migrations included, known issues.
4. **CI green:** open a PR to `master`; both jobs must pass.
5. **Tag** the release commit: `git tag -a vX.Y.Z -m "InclineYou vX.Y.Z"` and `git push origin vX.Y.Z`.
6. **Back up the production database** before deploying any release that contains a migration.
7. **Deploy**, then check Settings → Account shows the new version and run a quick smoke test (sign in, Today, book, log a set, record a payment).

---

## v1.0.0 — 30 Nov 2026 · first production release (gated)

**Release branch:** `release/v1.0.0`, cut from `Review-1` at `217ce3d`. **Tag:** `v1.0.0`.
**Database:** migrations `V1`–`V52` (latest `V52__signup_allowlist.sql`).
**Audience:** a gated, free release. Only numbers on the admin allowlist can sign up; clients join through their trainer's invite or join link.

### What's in it

- **Getting in:** one login page for everyone; phone number plus WhatsApp code; invite-only gate with an admin allowlist; new trainer setup (8 steps).
- **Today:** the day, tomorrow, *Needs you today* (renewals, money, setup, attendance, assessments, lead follow-ups), nudges as WhatsApp drafts from the trainer's own number.
- **Schedule:** week, day and month views; book, move, cancel, reopen; standing weekly slots; paid by pack, trial, free or single session; clashes flagged.
- **Session logging:** set-by-set logging with last time's numbers and history, rest timer, record detection, finish and mark done, the pack charged at done; no-show charged or free.
- **Clients:** roster with search, filters and sorting; client file (overview, progress, assessments, sessions, plan, payments, profile); add a client (18+ only); prospects with lead tracking and follow-ups; pause, resume, archive, and delete with data erasure (money kept as "Deleted client").
- **Inviting clients:** a personal invite link (consent, date of birth, fit-to-train) and a public join link with requests the trainer approves.
- **Programs:** 12 ready-made programs from InclineYou, template builder, assign to a client, edit a client's plan, exercise library (657 exercises).
- **Assessments:** templates, send to a client, take in person, review, measurement history, recurring cycles.
- **Money:** price list, sell and renew packs, part and full payments, "I've paid" from the client with trainer confirm or decline, pause and resume a pack, refunds, Business overview, transactions, reports, gym share statement, payments CSV.
- **Client portal:** Home, plan, run a workout alone, progress, assessments, package, payments (Pay with UPI, "I've paid", receipts), messages, account settings, data download; paused and removed screens.
- **Settings:** account, business details, payment setup, nudge wording, client portal, a 7-tab public profile.

### Tested

All 21 flows pass end to end across three test groups; the full record is `CORE_FLOW_TEST_CHECKLIST.md` (status and open items) and `CORE_FLOW_TEST_LOG.md`. Backend suite 870/870 (1 skipped); web type check and lint clean.

### Known issues and deferrals (open at release)

- **F-9:** the 12 ready-made programs have not been reviewed by a qualified trainer. The claim has been removed from the app; the reviews are due before the public launch.
- **MUST-20:** a trainer can export three CSVs (roster, payments, reports) but has no single "download all my data".
- **P-2:** Payment setup's part-payments switch saves only on its *Save* button.
- **P-3:** client plans assigned before 30 Nov may keep " (copy)" in their name.
- **P-5:** *Undo* on the no-show toast is unconfirmed; *Reopen* on the session page always works.
- **Not in v1.0.0:** the phone app, team coaching, workspace switcher, gym platform, AI chat, Google sign-in, automatic WhatsApp session reminders, Razorpay Autopay, billing and trials.

### Before going live (outside the code)

- Sign in once on production with a real WhatsApp code (`OTP_DELIVERY=eazyotp`).
- Production deploy check: `ProductionGuard` boots with real secrets, HTTPS, `WEB_PROXY_SECRET`, `ADMIN_PHONES`, `SIGNUP_GATE_ENABLED=true`.
- Add the first trainers on `/admin/allowlist`.
- Start trainers on a **clean production database**, not the dev database, which holds test data.
