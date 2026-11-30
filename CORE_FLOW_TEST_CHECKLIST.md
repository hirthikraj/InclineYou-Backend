# InclineYou — Core Flow Test Checklist (pending only)

As of 30 Nov 2026 · branch `Review-1` (last pushed: `2be0b68`) · tested in Chrome against the local stack.

**Where testing stands:** every flow in all three groups works end to end. That is the 7 core flows (run twice, before and after fixes), the client invite, the 6 week-one flows, and the 7 remaining features. F-2 to F-8 and F-10 to F-13 are fixed, along with 11 smaller issues. This file lists only what is still open. The full record of every flow, finding, fix and how it was verified is in `CORE_FLOW_TEST_LOG.md`.

**Legend:** ✅ pass · ⬜ open · ⏸ deferred by decision · *(restart)* fixed in code; live since the 30 Nov restart and checked in §4

---

## What has been tested — pass status

### Core flows (run twice: before the fixes, and again on 29 Nov after them)

| # | Flow | What was checked | Status | Found and fixed | Still open |
|---|------|------------------|--------|-----------------|------------|
| 1 | Trainer sign-in / sign-out | Number → code → Today; sign-out confirm → `/today` redirects to sign-in; session survives a backend restart | ✅ | Sixth digit now submits on its own; phone shown as "+91 90000 00132", not "+91 91…" | L-1 (real WhatsApp code) |
| 2 | Today | Day card, tomorrow, *Needs you today*, *At a glance*; *Ask to confirm* opens a WhatsApp draft | ✅ | F-2 emoji arrived as �; links now go to `api.whatsapp.com/send` | — |
| 3 | Schedule and booking | Week grid; book → move → save → cancel; no charge on cancel | ✅ | F-3 cancelled session read *Upcoming* with no way back; now *Cancelled* with *Reopen* | — |
| 4 | Session logging | Start log → sets → record detection → finish → mark done → pack charged; *Top sets* page | ✅ | F-3 (reopen then log); F-4 *Top sets* said "Nothing logged"; F-6 cancelled-session cards | — |
| 5 | Clients | Roster, search, client file tabs, add a prospect (under-18 refused), send invite | ✅ | F-2 invite link | — |
| 6 | Money book | Sell a pack → part and full payments → Business totals | ✅ | "Overdue" shown for money due today; "not paid yet" after a part payment | — |
| 7 | Client portal | Client signs in → Home, plan, progress, package, payments, details; *Ask to move it* link | ✅ | F-2 portal link; F-5 "this week" now "in week N" | — |
| 8 | Client invite → consent → first sign-in | Invite page (trainer, privacy, DOB, fit-to-train) → under-18 refused → code → *Let me in* → portal; a used link says "already joined" | ✅ | — | — |

Backend suite **870 / 870** (1 skipped), plus re-runs of the money, assessment, portal and program tests after each backend change. Web `tsc` clean, `eslint` 0 errors.

### Group 2 — week-one flows

| # | Flow | What was checked | Status | Found and fixed | Still open |
|---|------|------------------|--------|-----------------|------------|
| 2.1 | New trainer setup | Invite-only gate refuses an unlisted number even with the right code; allowlisted number → 8-step setup → Today; every answer saved | ✅ | F-7 "trainer or client?" page replaced by "New to InclineYou?" | L-3 (admin allowlist page) |
| 2.2 | Phone width (390 px) | 12 trainer and 8 portal screens with no sideways scroll; bottom tab bars; logging a set from the thumb button | ✅ | F-8 see-through rest-timer bar | L-4 (real phone), L-5 (other browsers) |
| 2.3 | Programs | Ready-made program → copy → assign → client's plan → edit a day → save → notify client | ✅ | F-10 plans started a day early; toast covered the Assign button; clients saw "(copy)" *(restart)* | F-9 reviews ⏸ (wording fixed 30 Nov), P-3 |
| 2.4 | Assessments | Send to client; take in person (MUST-21); review; client fills one in on the portal; next cycle booked | ✅ | Body fat accepted up to 100,000, now at most 100 *(restart)* | V-3 |
| 2.5 | Client actions on the portal | "I've paid" → decline (advance) and → confirm (on a pack); client runs a workout alone (no charge) | ✅ | "₹1,000 stays owed" shown for an advance | — |
| 2.6 | Everyday money cases | No-show charged; trial (not charged); single session sold at booking; pause and resume a pack; renew; refund | ✅ | F-11 no-show couldn't be waived or undone; F-12 feed paired a payment with the wrong sale; F-13 collected figures disagreed and ignored refunds *(restart)* | P-5, V-1, V-2 |

### Group 3 — remaining features

| # | Flow | What was checked | Status | Found and fixed | Still open |
|---|------|------------------|--------|-----------------|------------|
| 3.1 | Paused and removed clients | Paused screen and redirects; removed screen, *Got it*; trainer pause → resume | ✅ | Removed clients had no data download (added); header said "1 sessions left" (single sales counted as packs) *(committed 30 Nov)* | — |
| 3.2 | Archive → delete a client | Archive first; type the name; personal data erased; money kept as "Deleted client" everywhere | ✅ | — | — |
| 3.3 | Join link | Public `/join/…` → code → request → trainer approves → client gets in with number + code | ✅ | — | — |
| 3.4 | Settings | Account; Business details; Payment setup rule; nudge wording edit and reset; 7 profile tabs; Instagram handle → URL | ✅ | — | P-2 |
| 3.5 | Reports and exports | Client report, Reports, gym statement, payments CSV (erased client has no name or phone), client data export | ✅ | Reports and *Over time* charts didn't subtract refunds *(restart)* | MUST-20; downloads not clicked (§5) |
| 3.6 | Lead follow-up | Log a response; follow-up due today shown on Today; close as "Not interested" and archive | ✅ | — | — (P-1 fixed 30 Nov) |
| 3.7 | Templates, library, schedule views | New assessment template; exercise search by alternate name and misspelling; Day and Month views (clash flagged) | ✅ | — | — |

**Totals:** 21 flows tested, **21 pass**. **13 numbered findings** (F-1 to F-13 in the log): F-1 fixed locally (P-4 tracks it coming back), F-9 wording fixed (the reviews themselves deferred), the other 11 fixed. **11 smaller issues** found and fixed (8 in the fix round, 3 in Group 3). Sections 1–4 below are what remains.

---

## 1. Open issues

| # | Issue | Area | Severity | Status | What closes it |
|---|-------|------|----------|--------|----------------|
| F-9 | ~~The ready-made programs page said "Written and reviewed by certified trainers" and every card said "Reviewed Jan" (a null date printed as 1970), though none of the 12 has been reviewed.~~ **Wording fixed 30 Nov:** the page says "Ready-made programs from InclineYou", the preview says "By InclineYou", and "Reviewed …" appears only when a real review date exists (none today). | Programs (`CertifiedShelf.tsx`, `Programs.tsx`, `CertifiedCard.tsx`, `CertifiedPreview.tsx`, `lib/programs/api.ts`) | Low now | ✅ wording · ⏸ reviews deferred to the public launch | The claim is gone. Still to do before the public launch: have a qualified trainer review the 12 and set `reviewed_at` (the date then shows by itself). Checked in Chrome: shelf and preview show no "Reviewed", no 1970, no "certified trainers". |
| MUST-20 | A trainer has no single "download all my data". There are three CSVs (roster, payments, reports), while clients get one JSON file. | Settings → Account | Medium | ⬜ | Build a trainer export (the client's `client_export()` is the pattern), or record that the three CSVs are enough for v1. |
| P-1 | ~~Archiving a prospect defaulted the reason to "Reached their goal" even when the last lead contact was "Not interested".~~ | Client file → Manage; roster row menu | Low | ✅ fixed 30 Nov | `defaultArchiveReason` (`lib/clients/lead.ts`): a closing outcome sets the reason (Not interested → *Not interested*, Too expensive → *Cost*, Went elsewhere → *Switched trainer*, Timing or place → *No time*); any other prospect starts at *Not interested*; everyone else keeps the old default (client file *Reached their goal*, roster *Other*). Checked in Chrome on both forms (Ritu → Not interested; Vikram → Other) and all 7 combinations against the table. |
| P-2 | The "Let clients pay part of a pack" switch flips at once but saves only on a *Save* button that appears below after the change, so a trainer who navigates away loses it silently. | Business → Payment setup | Low | ⬜ | Save on toggle, or warn about unsaved changes. |
| P-3 | Clients' plans assigned before 30 Nov keep " (copy)" in their name (e.g. QA Test Prospect 2's "Beginner full body (copy)"). New assigns are fixed. | Data | Low | ⬜ | A one-off rename of existing client plans, if any real ones exist. |
| P-4 | Running the test suite with the CI password (`ci_only_app_role_password`) against the dev Postgres changes the shared `inclineyou_app` password and stops the dev backend (F-1, fixed locally by hand). | Dev environment | Medium (recurs) | ⬜ | Run CI-style suites against a separate Postgres container, or with the dev `APP_DB_PASSWORD`. |
| P-5 | *Undo* on the client file's no-show toast did not take effect once (the toast had probably already closed, about 5 s). Not confirmed as a bug; F-11 now gives a permanent *Reopen*. | Client file → Sessions | Low | ⬜ | Re-test *Undo* within the toast's lifetime; consider a longer lifetime for money-moving toasts. |
| P-6 | Docs are out of date: CLAUDE.md still calls `/sign-in/paused` and `/sign-in/removed` 5-line stubs (both are fully built), and `release/WEB_LAUNCH.md` §3 still lists items as blockers that are done (Dockerfiles, web CI, portal, sign-out). | Docs | Low | ⬜ | Update both before using the launch book as the sign-off list. |
| — | The desktop logger adds an "RPE and a note" row under a ticked set, which pushes the rows below down. | Session log (desktop) | — | ⏸ kept as designed | Revisit only if trainers mis-tap. |

## 2. Code not yet live or not yet shipped

| # | Item | Status | Action |
|---|------|--------|--------|
| D-1 | Group 3 fixes: `RemovedWall.tsx` (data download for removed clients), `lib/clients/roster.ts` (single sales no longer count as packs), `PracticeReportJdbcRepository` (refunds come off take-home), `MoneyReadsTest`. | ✅ | Committed and pushed to `Review-1` with this checklist (30 Nov). |
| D-2 | The backend was restarted on 30 Nov at 08:41, after the last backend change; take-home net of refunds, the report chart, the body-fat limit and the "(copy)" fix are live. | ✅ | Verified by §4 (all four pass). |
| D-3 | **CI has not run** on `Review-1`; it only runs on `master` and pull requests. | ⬜ | Open a PR `Review-1` → `master` and check that both jobs pass. |
| D-4 | `CORE_FLOW_TEST_CHECKLIST.md` and `CORE_FLOW_TEST_LOG.md`. | ✅ | Committed with D-1 (30 Nov). |

## 3. Needs the production setup or a person (could not be tested locally)

| # | Check | Why it matters | Status |
|---|-------|----------------|--------|
| L-1 | **A real WhatsApp OTP.** Sign in on the production setup (`OTP_DELIVERY=eazyotp`) with a real phone and receive the code. Every local sign-in used `log` mode and a code set in Redis. | Sign-in is the only way in; this has never been exercised. | ⬜ |
| L-2 | **Production deploy smoke test.** The backend boots behind `ProductionGuard` with real secrets, over HTTPS, with `WEB_PROXY_SECRET`, `ADMIN_PHONES` and `SIGNUP_GATE_ENABLED=true`. | The guard refuses development defaults; a misconfigured variable stops the boot. | ⬜ |
| L-3 | **`/admin/allowlist`.** Add, pause and remove a number, signed in as an `ADMIN_PHONES` number. The gate itself was tested; the admin page was not, because the seeded trainer isn't an admin. | It is how every trainer gets in during the gated release. | ⬜ |
| L-4 | **A real phone (Android and iPhone).** Logging sets by touch, WhatsApp links opening the app, OTP autofill from the message, the portal by touch. Phone width was checked only in a 390 px frame in desktop Chrome. | Trainers log on the gym floor; clients use the portal on phones. | ⬜ |
| L-5 | **Browsers other than desktop Chrome** (Safari on iOS, Chrome on Android, Firefox). | Only desktop Chrome was used. | ⬜ |

## 4. Verify after the backend restart — ✅ all four pass (30 Nov)

| # | Check | Expected | Status |
|---|-------|----------|--------|
| V-1 | Business → Overview, *Your take-home · Nov* | Net of the ₹4,500 refund; the card reads "less the gym's ₹8,000 and ₹4,500 refunded". **Seen:** ₹88,100, "less the gym's ₹8,000 and ₹4,500 refunded" (₹3,500 before the restart). | ✅ 30 Nov |
| V-2 | Business → Reports and the Overview's *Over time* chart | November's bar matches the take-home figure. **Seen:** Over time and Reports both show Nov ₹88k; "You earned · 3 months" ₹2,16,200 → ₹2,10,200 (Nov ₹4,500 + Oct ₹1,500 refunds). Oct moved ₹59k → ₹57k for the same reason, as intended. | ✅ 30 Nov |
| V-3 | Take an assessment and enter body fat 150 | Refused: "must be above 0 and at most 100". **Seen** via *Correct readings*: "Body fat: enter a number above 0 and at most 100." (served `max`); the stored reading stayed 18. | ✅ 30 Nov |
| V-4 | Assign a copied template to a client and open their portal | The plan name has no " (copy)". **Seen:** "Beginner full body (copy)" assigned to QA Test Prospect → plan named "Beginner full body", starts 2026-11-30; the previous plan `completed`. | ✅ 30 Nov |

## 5. Features not yet exercised

None of these were found broken; they simply haven't been clicked through.

| Area | Not yet tested |
|------|----------------|
| Account | *Change my number* (two codes), *Delete your account*, signing out another device. |
| Client portal | Client leaving a trainer, client deleting their account, client privacy settings, the *Download my data* button itself (only the route was fetched), the inbox and messages from the trainer, shared notes. |
| Trainer → client | *Messages to [client]* on the Profile tab, *Send a message* follow-ups, the invite's *Show a QR code to scan*. |
| Invites and joining | A client choosing *This isn't for me* on an invite; *Decline* on a join request; join-page plans (packs offered on the page); the onboarding welcome message and first assessment sent on approval. |
| Files and PDFs | Clicking *Save PDF* (client report), *Download PDF* (gym statement), the roster *Export* and Reports *Export CSV*. These download files, so they were not clicked; the payments CSV route was fetched and checked. |
| Money | Gym payout (*Record a payout*, *Set new terms*), *Write off what's owed*, *Give more time*, *End this pack* without a refund. |
| Out of v1 scope | Team, workspace switcher, session reminders ("Coming soon"), Razorpay Autopay ("Coming soon"). |

## 6. Test data to clean up before real use

All in the dev database, all created during testing:

- **Clients:**
  - **QA Test Prospect** (+91 90000 00123): pack, part payment; "Strength base" plan (completed), then "Beginner full body" (active, from V-4).
  - **QA Test Prospect 2** (+91 90000 00124): accepted portal client; plan, assessments, sessions, a refunded pack, a confirmed claim.
  - **QA Joiner** (+91 90000 00151): joined by link, archived as not interested.
  - **Deleted client:** the erased "QA Delete Me", ₹6,000 kept in the books.
- **Accounts:** trainer **QA Test Trainer** (+91 90000 00131) plus its allowlist row; a removed allowlist row for +91 90000 00132.
- **Seeded clients changed:**
  - **Vikram Singh:** sessions on 29 Nov (done, cancelled, logged) and a bench record of 47.5 kg; pack at 17/24.
  - **Meera Iyer:** two `session_reminder` nudges and a declined ₹1,000 claim.
  - **Divya Menon:** a handed-in check-in.
  - **Ritu Sharma:** a lead contact, follow-up 30 Nov.
  - **Farhan Ali:** the removed notice acknowledged.
- **Trainer settings and library:** business tagline "Strength first, Chennai" and city/state; the "QA Template" assessment template; a "Beginner full body (copy)" template.
