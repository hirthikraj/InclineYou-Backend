# InclineYou — monorepo notes

InclineYou is a trainer-first coaching app for independent personal trainers in India:
a roster, workout programs, a session diary, and a cash/UPI money book that works
with no signal on a gym floor.

Three parts, each with its own agent notes — **read the one for the part you're
working in**; this file only covers what spans them.

**What is current (8 Nov 2026 clean-up).** Product: `release/prd-trainer-client-product.html`. Wire:
`release/api-contract-v1.2.html` (the only contract; it keeps every 1.1 anchor). Progress and review:
`release/api-tracker-v1.2.html`. Launch: `release/WEB_LAUNCH.md`. Database: `backend/schema.html`, generated
from the live database (`backend/scripts/refresh-schema-xml.py`). Everything superseded was moved — not deleted —
to `/home/incline-you/InclineYou/_archive/` in the same folder layout: the 1.0/1.1 contracts and trackers, `PRD_trainer_web_v1.md`,
`v1-scope.html`, `proposed-schema.html`, `backend/SCHEMA.md`, `backend/agent/`, `backend/db-archive/`,
`backend/api-review/`, and the web's `AGENTS-ARCHIVE.md`, `BACKEND_GAPS.md`, `backendGaps-latest.md`. Where these
notes still name one of them, read it as history and look in the archive. The "three copies" of the product docs
below no longer exist in this tree (`notes/` and `app/agent/` were never in this checkout, and `backend/agent/` is
archived).

| Path | What it is | Its notes |
| --- | --- | --- |
| `backend/` | Spring Boot 4.1 · Java 21 · Postgres 16 · Redis 7 | `backend/CLAUDE.md` |
| `app/` | Expo SDK 54 · React Native 0.81.5 · WatermelonDB | `app/CLAUDE.md` |
| `web app/web/` | Next.js 16 App Router · React 19 · TypeScript | `web app/web/AGENTS.md` |

The web half started 23 Aug 2026 and is the desktop sibling, not a port: its
design set is `web app/Design/webapp/webapp/`. The gym admin console and the
client portal are slated to live in that same project, which is why it is Next
rather than a static bundle.

## Releases and versions

**`RELEASES.md` is the list of production releases and the numbering rules: read it before cutting one.**
- **Current release:** `v1.0.0` (30 Nov 2026), tag `v1.0.0` on branch `release/v1.0.0`.
- **Numbering:** MAJOR.MINOR.PATCH. The version in `backend/pom.xml` and `web app/web/package.json` must match. The web shows it on Settings → Account.
- **Not related:** the app release, the API path `/v1`, the contract document `v1.2` and migration numbers `V{n}` are independent of each other.
- **The old branch `v1.0` is not a release.**

## Shipping the web first

`WEB_LAUNCH.md` at this level is the launch book for the web half — the
must-do items standing between the current tree and a production
deployment, an
India-first hosting analysis for all three layers with alternates, and the
security checklist to sign off before release. **Read it before any deployment
or infrastructure work.** One of its blockers was worth knowing even if you
never deploy: no OTP delivery was wired. **Since 22 Nov 2026 it is** — `OTP_DELIVERY=eazyotp`
sends the code on WhatsApp through PingToChat's Eazy OTP, from PingToChat's shared sender
(no WhatsApp Business number of ours); Eazy OTP generates the code and `OtpService` stores
the hash of what it answers. `pingtochat` (our own number via PingToChat) and `whatsapp`
(Meta direct) are the other senders; `log` stays the development default. What is left is
in `WEB_LAUNCH.md` MUST-1. (The other — the web never sending `X-InclineYou-Client: web`, and so
holding an unrevocable JWT — was fixed on 27 Sep 2026: `lib/auth/api.ts` sends it,
and a not-yet-claimed number gets a 15-minute JWT that can only claim, because
`web_session` needs an `app_user` row.) **OTP goes over
WhatsApp only, no SMS** (decided 24 Sep 2026).

**The scope is the full trainer–client product, built before anything else**
(decided 10 Oct 2026; `release/prd-trainer-client-product.html` is the PRD, one
row per use case). This **reverses the 24 Sep decision** that v1 would be the
trainer web app alone and that the client portal, shared notes, send-to-client
assessments, the GST summary and the assessment catalogue's blood pressure and
resting heart rate would wait; MUST-19 (*hide what v1 does not ship*) is
withdrawn for those, so none of them gets a flag and the ones already hidden are
turned back on. **Still out, and the next PRDs:** the phone app, team coaching,
the workspace switcher, the gym platform, AI chat and Google sign-in (that last
one is a W3 extension in the PRD, pending the fallback decision). **The client
portal has no backend today:** `portal/` was deleted in `41710f0` against the
pre-v1 schema, so the web's `/me` screens call `/v1/me/*` routes that do not
exist; it is rebuilt on the V1 tables from git history, and the routes go into
`api-contract` first. `/invite`, `/sign-in/paused` and `/sign-in/removed` are
still 5-line stubs and the invite is where a client first consents
(`WEB_LAUNCH.md` §5.13). **The v1 engineering priority is still making session
logging extremely fast.** Assessments are still taken by the trainer in the
session (MUST-21) and may now also be sent to the client. **Clients are adults
only** (decided 25 Sep 2026): no client under 18 is accepted, so there is no
guardian-consent flow — the Terms and the *Add client* notice say 18+, and a
date of birth under 18 is refused (`WEB_LAUNCH.md` MUST-22); the portal must not
become a way round it, because only a number a trainer added can ever sign in.
**Entry rule (10 Oct 2026): one login page for everyone, routed by the number.**
It never asks *trainer or client?*: a trainer goes to Today or setup, an accepted
client is redirected straight to the client portal, and a number the product has
not seen opens a trainer account (Terms notice, then setup). **One number, one
role, for now** — both roles on one number can be added on demand. A client only
ever arrives through a trainer's personal invite link, sent over WhatsApp from the
trainer's own number (the pattern Trainerize and Gymkee use, by email). The link
opens an **invite page, once**: the trainer's details, the privacy policy and the
client's own date of birth (18 or over), then a code to the number on record and
*Let me in*, which sets the portal up. After that the client signs in on the
regular login page and the link is never needed again. The web's two-exit
`/sign-in/new` and `/sign-in/client` go. The invite's schema is designed after
the PRD is agreed (PRD D-06, D-13, D-14, D-15, D-16). The portal
design spec's collisions with standing rules (no images, weight only through
assessments, online-only web) are decisions D-02…D-08 in the PRD, not settled in
its favour.

**The first release is gated and free (decided 6 Nov 2026).** Only phone numbers an
InclineYou admin has added can use the app — a phone-number allowlist checked at
sign-in and at *I'm a trainer*, plus an admin page to manage it. **Built 29 Nov 2026**
(V52, `core/allowlist/`, web `/admin/allowlist`): admins are `ADMIN_PHONES`, the gate is
`SIGNUP_GATE_ENABLED` (on by default), and a client needs no row — their trainer's invite
lets them in. There
is **no pricing at launch**: billing, the trial clock and UPI Autopay move to
post-launch, so `WEB_LAUNCH.md` MUST-16…18 and the trial-clock blocker below no
longer block the gated release. The pricing design that follows still stands for
when billing starts.

`PRICING.md` beside it is the pricing proposal built on that running cost:
**flat on clients, per seat on trainers** — Free (3 clients) · **Pro ₹499/mo,
unlimited clients** · **Team ₹499 per trainer** — anchored on *one PT session a
month*. The two axes get opposite answers from one test: *does charging for this
give somebody a reason not to record what the product depends on?* **Clients:
yes** — in-person coaching caps a roster at 16–24 (the 48-session week the seed
scripts derive), so the axis has no range anyway, and a band boundary is a reason
to keep client eleven in a notebook. **Trainers: no** — V26's *a team widens
reads, never moves ownership* means a coach left off a team corrupts nothing;
the owner simply forgoes the visibility they were buying. `team.seat_limit`
already exists in `TeamService` (`defaultSeatLimit = 5`), so the meter is built
and merely unconnected to money. Four rules bind product decisions and not
merely commercial ones: **never price per client**, **never price on
collections** (both make an incomplete money book rational), **never sell
unlimited trainers** (it prices a studio below a solo trainer for the same
software), and **never gate the money book**, the wedge and the retention hook.
Settled 30 Aug 2026 on top of that: **one free non-coaching admin seat per
team** (the test is coaching, not role — a `team_member` with no clients is
free), **no volume discount to ten seats and a support conversation above ten**,
a **30-day free trial**, and **GST registration with compliant invoices from the
first paying customer** — which makes the **₹499 tag inclusive of GST** (decided; nets
₹422.88) and makes the OIDAR GST on hosting reclaimable. ₹599 inclusive is held
as headroom for a later cohort — price rises apply to new signups only. AI chat pricing is deliberately
deferred; gym pricing is out of scope until Ring 2 exists. Nothing is wired —
there is no billing in the product, and as of 30 Aug 2026 that is tracked as a
blocker rather than as a later phase: `WEB_LAUNCH.md` §5.16 (MUST-16…18) and the
runbook's §4b. The split to keep in mind is that **the 30-day trial clock blocks
the launch and the payment rail does not** — the rail is due on day 31, but a
trainer signed up against a schema with no trial start has no honest expiry ever,
and billing tables must carry **no `tenant_id`**, because a seat is a coaching
trainer and V37 lets one coach in two workspaces. The gateway is **Razorpay**
(Cashfree as the alternate), picked on UPI-Autopay maturity rather than price —
**UPI and RuPay debit are 0% MDR by regulation** and cards are ~2%, so
collection costs ₹0–10 per seat per month and the real number is mandate
success, not MDR. Integrate behind a `BillingProvider` interface (the
`AuthTokenIssuer` pattern) and through a **hosted redirect, not the gateway's
JS SDK** — an embedded `checkout.js` would put a third-party script and frame
into the CSP on the money screen and break the web's *no browser talks to
anything but Next* property.

## The contract between them

`backend/API.md` is the source of truth for the wire format — endpoints, the
authorization table, rate-limit tiers, and the error `code` catalogue the app
branches on. Change an endpoint, change that file in the same commit.

**Both sides were flattened to a baseline on 11 Sep 2026, and the law resumes
from there.** The rename to InclineYou changed the database name, the two
database roles and the phone's WatermelonDB name, so no database and no device
anywhere had a schema to carry forward — which made it the one safe moment to
collapse the history. The backend's forty-two Flyway migrations are now a single
`V1__init_schema.sql`, verified to produce a schema byte-identical to what the
forty-two produced; the app's eighteen WatermelonDB steps are now schema v1 with
an empty migrations list. Both sets of old files are in git history, and the
V-numbers quoted throughout these notes (V26, V30, V33 …) are **historical
labels for decisions, not files on disk** — they still name the argument, they
no longer name a migration you can open. **Rebuilt again on 25 Sep 2026 as a fresh v1.** The schema was redesigned table by table and approved in `release/proposed-schema.html` (41 tables); `backend/src/main/resources/db/migration/V1__init_schema.sql` now builds exactly those, and the previous baseline plus `V2`–`V22` are archived, never run, in `backend/db-archive/pre-v1-2026-09-25/`. Tables held for a later release are in `release/later-schema.html`. The local database was dropped and rebuilt from the new V1. **`V2` (28 Sep 2026) added `client_schedule_slot.program_day` and `scheduled_session.cancel_reason`; `V3`–`V6` followed (V5, 30 Sep, adds `certified_program_count_use()`; V6 the exercise trigram index and custom-name uniqueness); `V11__client_portal.sql` is applied (immutable); `V12__client_assessments.sql` is written and tested but **not yet applied to the dev database**, so V12 (client assessments) is applied to the dev database; `V13__trainer_reminder_reach.sql` (11 Oct 2026) adds `trainer_reminder_reach()`, three counts of the caller's own clients, because the trainer's connection cannot read `client_prefs`, and is not yet applied to it; `V14__invite_card_expiry.sql` (12 Oct 2026) replaces `invite_card()` in place so the public invite card can say when the link lapses, and `V15__invite_send_target.sql` adds `invite_send_target()`, the one door by which a live link's code finds the number it goes to, and `V16__invite_for_accept.sql` adds `invite_for_accept()`, what "Let me in" needs to know about a link in any state, and `V17__decline_client_invite.sql` adds `decline_client_invite()`, the one thing a public link may do to an invite (end a live one as not-for-me), and `V18__client_sign_in_state.sql` adds `client_sign_in_state()` (which wall a client is on) and replaces `pending_invites_for_phone()` in place so each invite says when it lapses, and `V19__decline_client_invite_by_id.sql` adds `decline_client_invite_by_id()` (the same not-for-me for a number that has already signed in, refusing any other number's id), and `V20__client_lens.sql` adds `client_ids_for_phone()`, `portal_wall()` and `client_best_row()` and replaces `client_sign_in_state()` — the client lens is now built (`ClientLensResolver` in `AuthTokenFilter`) and `/v1/portal/**` is open to a client session; `V21__portal_wall_gym.sql` replaces `portal_wall()` in place to carry the trainer's gym name, and `V22__client_portal_doors.sql` adds `client_ack_removed()` and `client_accept_policy()` (the two writes a client's session cannot make itself), and `V23__client_workout.sql` adds `client_finish_extras()` (the milestones and best notice a finished self-run records, which no client policy can write) and widens the swap reasons to busy / pain / other, and `V24__client_assessment_cycle.sql` adds `client_cycle_template()` and `client_book_next_assessment()` (what a client's submit needs to move its cycle on), and `V25__client_settings.sql` adds `client_reminder_offered()` and `client_export()` (the one fact about the trainer's settings the reminder opt-in needs, and the whole of a person's data for the download, which the removed wall must still be able to take), and `V26__whatsapp_delivery_status.sql` adds `record_whatsapp_status()` (the one door the WhatsApp status webhook writes a reminder's delivery through), and `V27__workout_exercise_by_workout.sql` (19 Oct 2026) adds `idx_workout_exercise_workout` — V1 had no index for `workout_id = ANY(...)` over mains and alternatives, so every workout-tree read seq-scanned `workout_exercise` and `workout_set`; `V28__assessment_reading_bounds.sql` (4 Nov 2026) replaces `assessment_readings_valid()` in place so a reading's floor is the measurement's — 0 or more for push-ups, plank and overhead squat, negative allowed for sit-and-reach, above 0 for the rest, the same three rules as `AssessmentCatalogue.boundOf` — and is tested on a scratch database but **not yet applied to the dev database** (the next `spring-boot:run` applies it); `V29__close_lapsed_packages.sql` (6 Nov 2026) adds `close_lapsed_packages(grace)`, the SYSTEM-only door the hourly `PackageExpirySweeper` closes packs more than 7 days past their `end_date` through — the "nightly job" `PackageReadService` had always named and nothing implemented. `V30__slot_topup_targets.sql` (6 Nov 2026) adds `slot_topup_targets(refill_days)`, the SYSTEM-only list the twice-daily `SlotTopUpSweeper` reads to keep every bookable client's standing weekly slots booked 28 days ahead — slots were booked only when a week was saved, resumed or unarchived, so a client nobody touched for four weeks fell off the calendar; the booking itself runs as STAFF in the client's own workspace through `ClientScheduleService.book`. `V31__client_pay_to.sql` (6 Nov 2026) adds `client_pay_to(client)`, the one door a client session reads its own trainer's UPI ID through, for the portal's *Pay with UPI* (`payTo` on `GET /v1/portal/money`); the Payment reminder gained `{pay_by_upi}` / `{upi}` and the UPI ID became editable in Settings → Account. Test runs on 6 Nov applied V28–V31 to the dev database. `V32__session_billing.sql` (9 Nov 2026) adds `scheduled_session.billing` (pack · trial · complimentary · single) and `.price`, and `package.session_id` for the one-session sale a single session makes at Mark done; booking still never charges, and a sale or renew can take delivered, uncharged sessions the trainer names (`chargeSessionIds`). A test run on 9 Nov applied it to the dev database. `V33__single_sale_at_booking.sql` (10 Nov 2026) goes with selling a single session when it is booked rather than at Mark done: it narrows `uq_package_single_session` so a refunded sale gives up the session's place. `V34__package_activated_client.sql` (11 Nov 2026) adds `package.activated_client`, so an Undo of the sale that turned a prospect into a client puts them back. `V35__single_sale_pays_its_own_session.sql` (13 Nov 2026) replaces `check_session_billing_charge()` so a single session's sale is charged only for its own session. `V36__attention_dismissal_subject.sql` (16 Nov 2026) adds `attention_dismissal.subject_at`, so "Not again" on Today's queue covers one situation, not a client forever. `V37__accept_invite_reminder_choice.sql` (21 Nov 2026) adds a four-argument `accept_client_invite(…, p_whatsapp_reminders)` and replaces V11's three-argument one to pass false: accepting an invite records a WhatsApp-reminder opt-in only when the client ticked it on the invite page, never because the trainer's switch is on (D-17). A test run on 21 Nov applied it to the dev database. `V38__export_without_trainer_set_notes.sql` (21 Nov 2026) replaces `client_export()` in place so the client's download leaves out the notes a trainer typed on sets of a session the trainer ran (the portal's session log does the same); a test run on 21 Nov applied it to the dev database. `V39__client_assessment_system_key.sql` (21 Nov 2026) adds `client_assessment_system_key()`, the door a client reads the product key of their own sent assessment through (the client's template policy opens only templates they may start, so `GET /v1/portal/assessments` answered `systemKey` null); applied to the dev database by the 21 Nov test run. `V40__client_assessment_start_any_live_client.sql` (21 Nov 2026) replaces `start_client_assessment()` in place to accept every client the lens lets in (not paused or archived), so a prospect or inactive client on the portal no longer gets 500 on Start; applied to the dev database by the same day's test run. `V41__client_package_balance_without_singles.sql` (21 Nov 2026) replaces `client_package_balance()` in place to leave out single-session sales (`package.session_id` set), which the portal's Package screen and Home's card had been showing as the client's package; applied to the dev database by the same day's test run. `V42__client_training_terms.sql` (22 Nov 2026) adds `client.training_terms_accepted_at` and a five-argument `accept_client_invite(…, p_training_terms)` that stamps it: the invite page's required "fit to train" tick, which with the privacy notice is the client's consent — before it a trainer may deliver two sessions and record no health data, profile or notes (`ConsentGate`, `409 CONSENT_REQUIRED`); applied to the dev database by the 22 Nov test run. `V43__client_gender.sql` (22 Nov 2026) adds `client.gender` (female · male · other · prefer_not_to_say, NULL = not given), asked on the add flow's first step and editable on the Profile tab without consent (it is the business record, like the date of birth); a trigger clears it whenever `erased_at` is set and `client_erased_gender` holds it there, the trainer's soft delete clears it, and `client_export()` is V38's replaced in place to carry it; applied to the dev database by the same day's test run. `V44__client_portal_gender.sql` (22 Nov 2026) lets the client see and correct their own gender: `portal_wall()` is V21's replaced in place with `gender` in `my_details`, and `trg_client_client_guard` is dropped and re-created with `gender` added to the columns a client's own session may change; `PATCH /v1/portal/me` takes `gender`; applied to the dev database by the same day's test run. `V45__join_link.sql` (22 Nov 2026) adds `join_link` (a trainer's public `/join/{slug}` page, one per trainer per workspace) and `join_request`, with `join_card()`, `submit_join_request()`, `approve_join_request()` and `purge_join_requests()`: somebody proves their number by code and ASKS; approving makes a prospect whose portal is open (it runs `accept_client_invite()` itself with the joiner's number), so *only a number a trainer added can sign in* still holds — requests only, no auto-accept, plans paid later, no online payment; applied to the dev database on 22 Nov. `V46__tenant_business.sql` (22 Nov 2026) adds `tenant_business`, one row per workspace (a trigger makes it with the tenant): tagline, business phone and email, an Indian postal address and the UPI ID, which MOVED here from `trainer_business.upi_vpa` (backfilled from each workspace's owner; that column is kept and no longer read). The business's name IS `tenant.name`. Only the workspace's owner may update it (RLS via `app_owns_tenant`). `client_pay_to()` is replaced in place to read the client's workspace's business, nudge drafts' `{upi}` read it too, and `PATCH /v1/trainers/me` `upiVpa` writes through to the home workspace's business. Settings → Business on the web (`/settings/business`, `lib/practice/` — **not** `lib/business/`, which is the money section's). No billing/tax fields and no logo yet (owner's call). Applied to the dev database by the 23 Nov test run. `V47__assessment_work_order.sql` (23 Nov 2026) adds `idx_assessment_trainer_work`, the index behind `GET /v1/assessments?order=work` — To take (oldest due first) · To review · Reviewed (newest first) across every page, which the Assessments screen reads instead of splitting each page of twenty by date; `order=due` stays the default for Today and the client file; applied to the dev database by the same run. `V48__lead_tracking.sql` (23 Nov 2026) follows up a prospect: `client.lead_source` (walk_in · referral · instagram · whatsapp · phone_call · google · join_link · gym_desk · other), `.lead_source_detail`, `.interested_pack_id` (a pack on the trainer's price list) and `.next_follow_up_on` (a column, so Today and the roster read it in the one roster query), and `lead_contact` — each call, chat or visit: channel, outcome (five that keep following up, four that close the lead and are its lost reason), a ≤280 note, and the follow-up it set; `POST /v1/clients/{id}/lead-contacts` moves the client's date in the same transaction and its Undo puts it back. **Not consent-gated, by the owner's call**: the enquiry's business record, like the number; notes, health and profile still wait. Nothing sends and it is not a nudge (no `nudge_log`, no 7-day quiet). Archive reasons gained `not_interested` and `no_response`; a join-link approval stamps `join_link` and the picked pack; erasure deletes the log by a trigger on `erased_at` (V43's pattern) and the purge cascades; `client_export()` is V43's replaced in place to carry the source and each contact's channel, outcome and dates, never the note. The web: a Lead card on a prospect's Overview (Call · WhatsApp · Log a response · history), the add flow's prospect path asks source, interest and a follow-up day, Today's `follow-up` band (inserted under `quiet`, not snoozable), and the roster's line and *Follow-up date* sort. `V49__join_request_when_invited.sql` (23 Nov 2026) replaces `submit_join_request()` in place so somebody the trainer already added is told `invite_waiting` (a live invite: open it) or `ask_for_invite` (never sent or lapsed), not "sign in"; and the phone check now names a waiting join request (`joinRequestId`), and adding that number by hand closes it; applied to the dev database by the 23 Nov test run. `V50__payment_claim.sql` (23 Nov 2026) is "I've paid" (`release/business-module-plan.html`): `payment_claim` — a client reports a payment (amount, day, optional UTR, note; optionally no pack, when they paid before one was sold) through the SECURITY DEFINER door `client_claim_payment()` (no client INSERT grant), takes back an open one through `client_withdraw_payment_claim()`, and the trainer confirms it into an ordinary payment through `PackageLedgerService.record` (`POST /v1/payment-claims/{id}/confirm`) or declines it; deleting the payment re-opens the claim. `tenant_business.part_payments` (Business → Payment setup, `PUT /v1/business/payments`, owner-only) may forbid part payments. A gym client's claim is "paid at the gym" (`collector = gym`) and `client_pay_to()` is replaced in place to answer nothing for a gym client; `client_pay_terms()` and `client_receipt()` are the portal's reads; erase deletes the claims; `client_export()` is V48's replaced in place to carry them. `PUT /v1/business`' `upiVpa` is now absent = leave it. Tested on a scratch database (811/811); applied to the dev database by the 25 Nov test run. `V51__slot_topup_stops_at_lapse.sql` (25 Nov 2026, review §5 P0) adds a two-argument `slot_topup_targets(refill, lapse_grace)` and replaces V30's one-argument one in place to delegate with 7: `SlotTopUpSweeper` no longer tops up a client who has bought a pack before, holds no live one (a paused pack is live) and whose last pack closed more than `PackageExpirySweeper.GRACE_DAYS` ago — a client who never bought one keeps their slots. Already-booked sessions stay, and the web marks each booked pack session no live pack's term covers **No pack** on the grid, the session panel and the booking panel (`lib/schedule/billing.ts` `noPackCovers`, the server's `payingPack` rule), with *Renew* (`/clients/{id}/payments?renew=1`) and *Make it single*; applied to the dev database by the same run. 2__signup_allowlist.sql` (29 Nov 2026) is the invite-only gate: `signup_allowlist` (phone, note, `active`/`paused`, soft `removed_at`; no tenant, no RLS, like `app_user`), backfilled with every live trainer; `SignUpGate` refuses a trainer's number or a new number at `otp/verify` and `POST /v1/trainers` with `403 INVITE_ONLY` / `ACCESS_PAUSED` unless it is listed `active` or in `ADMIN_PHONES` — a new number with an invite waiting goes through to it, and a client's number is never gated (the invite is the allowance); pause and remove end that trainer's web sessions; `/v1/admin/**` (404 to non-admins) and the web's `/admin/allowlist` manage it; applied to the dev database by the 29 Nov test run. `V53__breakglass_log.sql` (30 Nov 2026) adds `ops_breakglass_log`, one row per break-glass session (`deploy/breakglass.sh`, launch guide Step 15: a temporary DigitalOcean user and trusted source, a Sentry alert): opened before the psql prompt, closed once with the whole session text and its SHA-256; append-only by trigger (no delete, no truncate, no edit after closing); no tenant_id, no RLS and no grant to `inclineyou_app` (`BreakglassLogTest`); tested on a scratch database and applied to the dev database by the 30 Nov test run, so it is now immutable there. `V54__client_goal_detail.sql` (3 Dec 2026, branch `UI-revamp`) gives the goal its line: `client.goal_why` (≤ 280), `.goal_target_on`, `.goal_targets` (≤ 3 `{key, target}` off the assessment catalogue, never a health item) and `.goal_set_on` / `.goal_set_by`, stamped by `trg_client_goal_stamp` when the goal's wording changes and cleared with the goal; consent-locked like the goal, scrubbed on erasure by a trigger (V43's pattern), and `client_export()` is V50's replaced in place to carry them. A measure's start and now are never stored — `GET /v1/clients/{id}`'s `goalDetail` reads them from completed assessments. **It is V54 and not V52 because `release/v1.0.0` already holds `V52__signup_allowlist.sql` and `V53__breakglass_log.sql`, and the dev database has run both**; tested on a scratch database (`ClientGoalTest`, full suite 851/851), not yet applied to the dev database. `V55__trainer_city_and_number_on_page.sql` (4 Dec 2026, branch `UI-revamp`) adds `trainer_business.city` (≤ 80, free text) and `.number_on_page` (default false) for the profile's redesigned Identity tab, and replaces V45's `join_card()` in place to carry the city and — only when `number_on_page` is on — the trainer's own number (`trainerCity` / `trainerPhone` on `GET /v1/join/{slug}`); on `trainer_business`, so `erase_account()`'s delete of that row takes both; tested on a scratch database (full suite 855/855), applied to the dev database on 4 Dec 2026. `V56__certification_details.sql` (4 Dec 2026, branch `UI-revamp`) adds `trainer_business.certification_details` (jsonb, keyed by certificate id: year earned, valid until, number, hidden), `.studying_for` and `.studying_expected_on` for the redesigned Certifications tab, and `shown_certifications()` — the list without the hidden ones — which `invite_card()`, `portal_wall()` and `join_card()` are replaced in place to read; no client receives the details; the web catalogue gained seven certificate ids (speciality, nutrition) ahead of the phone's; tested on a scratch database (full suite 857/857), applied to the dev database on 4 Dec 2026. `V57__experience_detail.sql` (4 Dec 2026, branch `UI-revamp`) is the redesigned Experience tab: `trainer_business.coaching_since` (a year; the years are derived, and setting it writes the band it implies so the phone stays right), `.show_since_year`, `.clients_before`, `.coached_places` (≤ 10, newest first), `.experience_with` (≤ 4 ids, adults only so no teenagers) and `.highlights` (≤ 3), plus `trainer_coached_counts()` (clients with a delivered trainer-run session, those sessions, the first day), and `join_card()` replaced in place to carry it all as `trainerExperience`; the invite card and portal are unchanged; tested on a scratch database (full suite 859/859), applied to the dev database on 4 Dec 2026. `V58__speciality_notes.sql` (4 Dec 2026, branch `UI-revamp`) adds `trainer_business.speciality_notes` (one line per speciality on how they coach it, keyed by id, ≤ 100) for the redesigned Specialities tab and replaces V57's `join_card()` in place to carry it (`trainerSpecialityNotes`); the roster (L3) gained `goal` the same day, which the tab reads for *What your clients came for* (a keyword reading of the goals, labelled as such); the web catalogue gained six speciality ids ahead of the phone's; tested on a scratch database (full suite 860/860), not yet applied to the dev database. `V59__language_levels.sql` (4 Dec 2026, branch `UI-revamp`) adds `trainer_business.language_levels` (fluent · comfortable · basic per language id; absent reads as fluent) for the redesigned Languages tab and replaces V58's `join_card()` in place to carry it (`trainerLanguageLevels`); the web catalogue gained Urdu and Odia ahead of the phone's, and native-script names live in `lib/profile/languages.ts`; the reference's language-search card and message-language card were left out (no client search exists; messages are English until translated wording is checked, owner's call); tested on a scratch database (full suite 861/861), not yet applied to the dev database. `V60__online_coaching.sql` (4 Dec 2026, branch `UI-revamp`) adds `trainer_business.online_platform` (google_meet · zoom · whatsapp_video, NULL = not said; a label only, no link is made or sent) and `.online_anywhere` (takes online clients outside the city) for the redesigned Work & hours tab, and replaces V59's `join_card()` in place to carry `work` (`trainerWork` on `GET /v1/join/{slug}`: the modes, and each mode's part only while it is on — the gym's name, the home-visit areas, the platform and *anywhere*); the tab's old *Hybrid* card is now the switch *A client can mix in-person and online sessions* (same `hybrid` id), and its home-visit prices are read off the price list (`service = 'home_visit'`), set on Packages; travel time and per-block Gym / Home / Online tags wait until booking uses them; tested on a scratch database (full suite 862/862), not yet applied to the dev database. `V61__more_social_links.sql` (5 Dec 2026, branch `UI-revamp`) adds `trainer_business.google_reviews_url` (a Google Maps / business listing, kept as pasted, Google hosts only), `.website_url` (any http(s) address) and `.facebook_url` (canonical `https://www.facebook.com/<page>`, `SocialLink.facebook`) for the redesigned Social links tab, and replaces V60's `join_card()` in place to carry them (`trainerGoogleReviewsUrl` / `trainerWebsiteUrl` / `trainerFacebookUrl` on `GET /v1/join/{slug}`); the tab also shows the join link to copy for an Instagram bio, and the Social section counts as done with any of the five; nothing reads, counts or posts to them; tested on a scratch database (full suite 863/863), not yet applied to the dev database. `V62__join_page.sql` (5 Dec 2026, branch `UI-revamp`) is the redesigned join page and "Open my page" (`/my-page`, the trainer's own page with an owner bar and dashed tips only they see): `join_link.show_prices` (default true; `showPrices` on `GET`/`PUT /v1/join-link`, absent on the PUT keeps it), and `join_card()` replaced in place from V61 so a plan's `amount` is null while prices are off (never sent, not hidden), with `mostChosenPlanId` (the page's pack sold most — non-refunded, non-single — absent until one has sold) and `trainerHours` (the working week, drawn as *When I coach*, not as free time); "Best value" is the web's reading (lowest price per session); applied to the dev database by the running backend on 5 Dec 2026. `V63__portal_rules.sql` (5 Dec 2026, branch `UI-revamp`) is the redesigned Settings → Client portal: nine `trainer` columns over what a client sees and may do — `portal_show_sessions`, `portal_plan_scope` (program · week), `portal_show_progress`, `portal_show_profile`, `portal_show_session_notes` (default false), `portal_self_log`, `portal_self_assess`, `portal_payment_claims`, `portal_whatsapp` — every default being what the portal already did, and `client_portal_rules(client)`, the door a client session reads them through; `clientPortal.rules` on `GET /v1/trainers/me`, `portalRules` on its `PATCH`, `rules` on `GET /v1/portal/me`, and each governed portal route refuses on its own (`403 PORTAL_HIDDEN`, new); booking and moving a session are drawn as Coming soon (nothing on the portal does either), and the reference's *Hide body weight* was left out (the portal's Progress has no body weight); tested on a scratch database (full suite green), not yet applied to the dev database. `V64__upcoming_session.sql` (5 Dec 2026, branch `UI-revamp`) is the redesigned upcoming session page: `scheduled_session.confirmed_at` (the trainer's *Mark confirmed* — nothing reads a reply; a move to another time clears it), `session_target` (a planned kilogram movement's load for this session only, laid down onto its planned sets when the log opens, the program untouched; a row equal to the plan records *it's a deload, keep it*) and `session_checklist_item` (the trainer's own lines, *only you see this*: staff tier, no client policy, not exported, deleted on erasure by a trigger on `erased_at`); `prep` on `GET /v1/sessions/{id}/log`, `POST …/confirm`, `PUT`/`DELETE …/targets/{plannedFrom}`, `POST`/`PATCH`/`DELETE …/checklist`, and `sessionId` on `GET /v1/nudges` items; tested on a scratch database (full suite 873/873), applied to the dev database by the 5 Dec restart. `V65__usual_session_length.sql` (5 Dec 2026, branch `UI-revamp`) adds `trainer_business.session_minutes` (15–240 in steps of 5, default 60), asked on setup's redesigned *When you work* step: it replaced a literal 60 as the last fallback for a booking's length (`SessionBookingService`), a standing slot booked ahead (`ClientScheduleJdbcRepository.book`) and the week's overlap check; `sessionMinutes` on `GET`/`PATCH /v1/trainers/me` and on `GET /v1/me`, which the web's booking panel reads for a client with no length of their own; tested on a scratch database (`UsualSessionLengthTest`, full suite 875/875), not yet applied to the dev database. The next free number is `V66`.** The application code is being adapted to the new schema module by module, so until that is done `SCHEMA.md`, `API.md`, the seed scripts and much of the service code describe the OLD schema, `spring.jpa.hibernate.ddl-auto` is temporarily `none`, and the backend CI job is expected to fail.

**From the baseline, schema evolution is additive-only, on both sides, in
lockstep.** The backend's Flyway migrations
(`backend/src/main/resources/db/migration`) and the app's WatermelonDB
migrations (`app/src/db/migrations.ts`) follow the same law: append a new
version, never edit one that has run, never drop or repurpose a column, never
remove a response field. Trainers' phones carry data we cannot refetch, and old
builds must keep working.

**One recorded exception: `V22__drop_body_metric.sql` (24 Sep 2026).** Body
measurements are taken **only through assessments** — no loose weigh-in, no
standalone tape reading — so `body_metric` had no writer left and was dropped,
along with `body_metrics` in both sync directions,
`POST /v1/clients/{id}/body-metrics`, its `PUT` / `DELETE` correction routes and
the portal's `POST /v1/me/metrics`. It was allowed because the phone build and
sync are out of v1 scope and nothing was in production; it is **not** a
precedent. **The two history reads that followed it were then removed too (10 Oct
2026):** there is no measurement history endpoint of any kind — not
`/body-metrics`, not `GET /v1/clients/{id}/readings`, not a portal
`/progress/measurements`. A body is measured in an assessment and nowhere else, so
a client's measurements are an assessment's own readings, and `MetricReadings` (the
reader that served the history) is deleted.

**Offline-first is the architecture, not a feature — on the phone.** `app/`
writes to local SQLite and reconciles through `/v1/sync/pull` + `/v1/sync/push`.
Treat REST as the online complement. Ids are client-generated UUID v4 so an
offline write has a key the server accepts as-is.

**`web app/` is the exception: it is online-only and writes straight to the
server.** Decided 23 Aug 2026. Its own design set disagrees — it was authored
offline-first and says so in `webapp-dashboard.html`, `webapp-rail.html` and
`webapp-settings.html`, which gives the sync queue a whole screen — so on the
web none of that chrome gets built: no offline banner, no sync pill, no sync
queue. `web app/web/AGENTS.md` carries the list.

Rules that touch both halves:

- The OTP resend ladder now has **three** copies — `app.otp.resend-ladder-seconds`
  in `application.yml` (the only one enforced), `RESEND_LADDER` in
  `app/src/api/auth.ts`, and `RESEND_LADDER` in
  `web app/web/lib/auth/policy.ts`. Change all three or a countdown lies. The
  same goes for the rest of `app.otp`: the server says **3 attempts, 10-minute
  lock**, and the mobile design document's "5 and 5" is wrong.
- The exercise library is **text-only**. The upstream artwork is © Gym visual and
  unlicensed for us; V22 dropped the media columns on 17 Aug 2026. Every "free"
  GIF dataset is the same artwork re-uploaded.
- **A team widens reads; it never moves ownership.** V26 added team coaching
  (`backend/agent/InclineYou_team_coaching_prd.md`). No table gained a `team_id`, no
  existing endpoint changed what it returns, and only `team` + `team_member` enter
  sync — teammates' clients are online-only REST, and no role ever sees a
  teammate's money book — except an owner-only, totals-only revenue roll-up, whose
  arrival changed the app's copy in the same commit. All three phases are built on
  both halves (drawer 6a–6l).
  The team screens are the one place in the app that writes online instead of to
  SQLite, because a permission change must never be queued — and reassignment is
  the one place a client row is *projected* per caller rather than mirrored.
- **A package has a life, and `paused` is not a status.** V30 gave the sold
  package pause / resume / extend and a `package_adjustment` log, plus a
  lifecycle sweep that runs on every read — nothing had ever moved a package off
  `active`, so a twelve-session block finished in March was still `active` in
  August. `paused_at` is a **column** so every `WHERE status = 'active'` read
  keeps counting a client who is on holiday; the one thing it gates is the
  charge, in `markDone`. Two consequences for anything touching money: read
  `amountDue > 0`, not `status = 'active'`, when you want packs with money on
  them — a client can finish twelve sessions and still owe for four — and a
  collected payment is `paid` **or** `confirmed`, because REST writes the first
  and sync has carried the second since V1. **V30 is backend + web only.** The
  three new columns are absent from `pushPackages`' upsert and nothing enters
  sync, so no phone build notices; the phone therefore does not know about pause
  and will still decrement a paused pack from its own SQLite until it adopts the
  REST routes.
- **A nudge belongs next to the thing that triggered it, and nothing sends.**
  V32 gave the message library a table (`nudge_template`, one row per trainer per
  template name, an *override* of the built-in wording) and made `nudge_log`
  readable over REST for the first time. There is no Nudges destination on either
  half: the buttons are on the rows — Today's cards, the attention queue, the
  roster, the dues list, the packs that are ending, a no-show — and the wording is
  a settings screen. Delivery is a `wa.me` deep link the trainer reviews and sends
  from their own number; the WhatsApp Business API is v2, and a platform number
  would be a worse product, not merely a later one — **for nudges and invites,
  which stay that way.** One narrow exception was decided on 10 Oct 2026 (PRD
  D-17): a trainer who switches it on has the platform send one WhatsApp utility
  message per session they booked, from the platform number. It is transactional
  (it restates the booking), opt-in on both sides, and logged apart from
  `nudge_log` so it never starts the 7-day quiet period. **The
  once-per-client-per-7-days cap is now readable by both halves and enforced by
  neither** — the queue goes quiet about somebody already contacted rather than a
  server refusing a button, because a refusal teaches the trainer to open WhatsApp
  directly and that loses the log for everybody. `COOLDOWN_DAYS` has **four**
  copies (`app/src/nudges/rules.ts`, `NudgeReadService`, `lib/nudges/cooldown.ts`,
  imported by `lib/today/deck.ts`). **V32 is backend + web only**, like V30:
  nothing enters sync, and `nudge_rule` — the phone's five *when to raise it*
  rules, which carry a message of their own — is deliberately untouched, so a
  trainer editing both has two strings until the phone adopts `nudge_template`.
- **A profile has an audience, and it is not the trainer.** V33 added
  `trainer.headline`, `trainer.bio` and `trainer.intro_video_url` — the first
  columns on that table since V8 that **nothing in the product branches on**.
  They exist for the person deciding whether to accept an invite. Three
  consequences: `intro_video_url` is stored **canonical**
  (`https://www.youtube.com/watch?v=<id>` — every share-sheet shape is reduced on
  write, and `introVideoId` rides the wire so no consumer re-implements the
  parse); `headline` (80) and `bio` (1200) are **refused over the cap, not
  truncated**, unlike every other string on `/v1/trainers/me`, because dropping
  the last sentence of somebody's prose while answering 200 is worse than saying
  no; and **there is no profile photo** — the backend has no image store of any
  kind, so it is a pass of its own and the initials avatar stands in, which the
  setup step says out loud. **V33 is backend + web only**, like V30 and V32:
  nothing enters sync, the web asks for the headline on setup step 1 and the
  other two on `/settings/profile`, and the phone's flow is untouched. The setup
  flow stayed **eight steps** deliberately — a 200-word bio inside a flow that
  promises about a minute is the surprise its pre-flight screen exists to prevent.
  **`/settings/profile` became a tab strip on 29 Aug 2026** — `lib/profile/
  tabs.ts`, one real route per section, because the brief for that screen is
  seven sections and seven headings in a scrolling column is a page whose
  seventh nobody sees. Each tab saves only its own fields, which the backend's
  *null means leave it alone* contract is exactly shaped for: a tab that PATCHes
  four keys cannot clobber a fifth it never drew. **Only its first tab is V33.**
  Tabs 2–5 — certifications, experience, specialities, languages — are the V8
  columns the setup flow already collects, so they are **not web-only**: the
  phone edits the same four over the same endpoint at drawer 2a and
  `mergeProfileIntoDraft` folds the server's copy back into the local setup
  draft, which makes them the only things on that screen a web edit puts on the
  trainer's phone. Each was **extracted from its setup step** into
  `components/profile/` (`CertificationPicker`, `ExperiencePicker`,
  `SpecialityPicker`, `LanguagePicker`) and is now rendered by both halves,
  because two copies of a picker is how one answer set ends up with two
  spellings. Both sections that were missing got their columns within the day —
  training modes and locations as V34 and social links as V35, the two bullets
  below — so the strip is **seven tabs and complete**. **The setup flow
  is unchanged in shape and still eight steps**; what changed is that Settings
  can now clear a list, which steps 3 and 5 deliberately cannot.
  Two catalogue bugs came out of it, and they are fixed on opposite sides.
  `acsm_cpt` is written by both seed scripts and was in neither catalogue, so a
  seeded profile rendered the raw id where a label belongs — **the web's
  certification catalogue is now one entry ahead of the phone's**; the id is
  unchanged and shared, so nothing diverges in the column, but the phone shows
  the raw id until the same one-line entry lands in `app/src/setup/options.ts`,
  which nobody has done. `fat_loss` and `post_natal` are the mirror image: both
  seed scripts write them and **both** catalogues correctly say `weight_loss` and
  `natal`, so there the **seeds** were fixed — adding the invented ids would have
  created a second spelling of an existing answer, which is the thing the
  catalogue mirroring exists to prevent. A database seeded before 29 Aug 2026
  still holds the old pair, and the pickers now draw any stored id they do not
  recognise rather than hiding it, so it is visible and removable instead of
  invisible and silently re-saved.
- **Where you work is not how you are paid.** V34 added `trainer.map_link`,
  `.training_modes` and `.service_areas` and made *Work & hours* the profile's
  **sixth tab** — the section `lib/profile/tabs.ts` had been saying needed a
  migration first. It deliberately does not reuse `work_mode` (V23) or
  `gym_name` (V11): those two are the money book's defaults hint — which price
  lists exist, who collects — and V23 says in bold that they must never gate a
  feature. A trainer whose `work_mode` is `gym` may still take home visits on
  Sundays, so neither answer is derivable from the other and the tab asks both.
  Modes are `gym_floor` · `home_visit` · `online` · `hybrid`, ids in JSONB with
  `custom:` like every V8 list, GIN-indexed like `languages`; `map_link` is
  stored **verbatim** — there is no `MapLink.java` beside `YouTubeLink`, because
  a maps URL has no single canonical shape and a normaliser would eventually
  break a working link, so the only check is that it is an http(s) URL at all;
  `service_areas` is free text, since no locality list would be right in two
  Indian cities. **V34 is backend + web only**, like V30, V32 and V33 — nothing
  enters sync — which is why `TRAINING_MODES` lives in `lib/profile/work.ts` and
  **not** in `lib/setup/options.ts`, the file that is a character-for-character
  copy of the phone's.
  The tab is also the one place in the profile that is not only `trainer`
  columns: **the working week came into it**, so `/settings/hours` is now a
  redirect rather than a *Soon* row. That week is rows in `working_hours`, read
  from `GET /v1/working-hours` and, since v1.1, written by **`PATCH
  /v1/working-hours`** (`WorkingHoursService.replace`: only the weekdays it lists
  are replaced, `[]` is a rest day). Before v1.1 it went through
  **`/v1/sync/push`** and `WorkingHoursService` was read-only, because a table the
  phone also writes offline was not one to give a second write path to; the
  phone's sync is out of v1, so that reason no longer holds. It is still **one form with one Save**, which calls
  only the endpoints whose answers changed — two primaries on one screen make the
  worse failure, because pressing the wrong one leaves half the edits silently
  behind — and hence `lib/profile/actions.ts` now reads two error classes and
  reports a half-landed save by naming both halves. Two rules for
  anything touching that week: the editor keeps **one set of windows for every
  day picked**, which is lossy in the reading, so it says so when the stored week
  is one it cannot spell and **the push is only reached when that half is
  actually dirty** — a Save pressed to change the gym name must not be able to
  flatten a differing Saturday on the way past; and moving a trainer to *on my own* clears `gym_name`
  **and `gym_share_percent` with it**, which is correct and is therefore named in
  the save confirmation rather than discovered on the Money screen — *after*, not
  before, because warning about it in `.fld__e` painted the app's validation red
  over a perfectly valid answer and left a red block where a whole section had
  just correctly disappeared.
- **A client is measured on a cycle; an assessment is a questionnaire.** V5
  gave the measuring cycle three columns on `client` (`assessment_interval_days`,
  `next_assessment_on`, `assessment_metrics`) and two defaults on `trainer`.
  **As first written it also created an `assessment` table for a trainer-taken
  tape "sitting" and a `body_metric.assessment_id`; both were removed from V5
  before it ever shipped (23 Sep 2026)**, the sitting routes with them, and the
  one local database it had run on was reset. The name went to **V14**: an
  `assessment_template` a trainer builds (catalogue measurements + questions) and
  an `assessment` sent to one client, who answers it in the portal — called
  *assessment* everywhere, never *check-in*. Rules that survive: **the cadence is
  a COLUMN and not a derivation** — `/today` reads `GET /v1/clients`
  trainer-wide, so a due-check from last-reading-per-client would be one request
  per client on the screen a trainer opens every morning; **the prompt fires on
  the SESSION, not on the date**, and Today's `assessment-due` band gets **no
  nudge template**; **the six metric ids are fixed** — `weight` · `body_fat` ·
  `chest` · `waist` · `hip` · `arm` — and V14's catalogue uses the same six ids
  for the measurements it shares, because free text is how one measurement gets
  two spellings (`acsm_cpt`, `fat_loss`); and **a body is measured in an
  assessment and nowhere else** — `body_metric` was dropped in V22 (file), so a
  correction is an edit to the assessment's readings. **Nothing
  advances `next_assessment_on` automatically any more** — the removed sitting
  route did; wiring a returned V14 assessment to it is an open product call.
  V14's rules: status (`booked` · `waiting` · `missed` · `done`) is **derived,
  never stored**; readings live on the assessment row and **nowhere else** — the
  assessment's own detail (its `history`) is the only series; there is no
  measurement history read, and `MetricReadings` is gone (10 Oct 2026); a sent assessment **outlives its template**
  (`template_id` nulled on delete); and its timestamps are **ISO strings**, the one
  deliberate exception to epoch ms. **Its catalogue includes health items** —
  Vitals (`resting_hr`, `bp`), visceral fat, a *did anything hurt* question —
  **by the product owner's recorded decision (23 Sep 2026)**, an exception to the
  no-health-data rule kept isolable in `AssessmentCatalogue` so it can be
  withdrawn in one change. V5 and V14 are backend + web only: nothing enters sync.
  There are **no progress photos** and there will not be: this backend has no
  image store of any kind (V33 said so about the profile photo) and photographs of
  a client's body are a different consent problem under the DPDP Act.
- **Where a client goes to check — and it points off this product.** V35 added
  `trainer.instagram_url` and `trainer.youtube_url` and made *Social links* the
  profile's **seventh and last tab**. Six tabs are the trainer's own account of
  themselves and none of it is checkable; this is the evidence, and a client
  looks for it on Instagram whether or not we link it — so we link it, and the
  trainer's audience stays the trainer's. **Two named columns, not a
  `social_links` list**: a generic list cannot be validated per platform and
  needs a platform catalogue to render, so a third platform is a migration and
  that is the honest price. Both are **canonicalised** (`SocialLink.java`), which
  puts them with `intro_video_url` and *not* with V34's `map_link` one tab to the
  left — a profile reduces to a handle and a video to an id, both whole facts,
  while a place reduces to nothing. A bare `@handle` is accepted because it is
  what a trainer knows by heart, and share tokens (`igsh=`, `si=`) are dropped.
  What the canonicaliser must never do is rewrite the identifying part: a YouTube
  channel keeps whichever of `/@handle`, `/channel/UC…`, `/c/…`, `/user/…` it
  arrived as, because resolving between them needs a call to YouTube and this
  write path never reaches the network. `youtube_url` is a **channel** and
  `intro_video_url` is one video — two promises, so a watch URL pasted into the
  first is refused with a sentence naming the field that wants it, as is an
  Instagram post or reel. `instagramHandle` / `youtubeHandle` ride the wire
  derived, like `introVideoId`, and are null for a `/channel/UC…` URL that has no
  handle. **V35 is backend + web only**, like V30, V32, V33 and V34 — nothing
  enters sync — so `lib/profile/social.ts` holds the web's two loose *before the
  request* checks and `lib/setup/options.ts` stays a copy of the phone's.
- **The account is not a section of the profile.** V36 added `trainer.email` and
  the routes that change a phone number and close an account — the first work on
  this product about the trainer rather than about their coaching. Three rules
  come out of it. **`email` is a contact detail and not a credential**: there is
  no mail transport in this backend, no verification token and nothing that could
  send one, so it is stored, shown back and branched on by nothing, and it is
  deliberately *not unique and not indexed* because uniqueness is a property of a
  login. **Changing a number proves BOTH numbers** — the old one because a
  seven-day bearer token would otherwise be enough to walk an account onto a
  thief's phone, the new one because a mistyped last digit is an account moved to
  a stranger with no way back — and it needed no schema at all: two codes through
  the existing `OtpService`, one transaction over `trainer.phone` and
  `app_user.phone`, and a ten-minute signed ticket rather than a row for the *you
  proved the old number* step. **Deleting is `deleted_at` on both rows and the
  number is NOT released**, because both phone columns are plain UNIQUE indexes
  rather than partial on `deleted_at` — deliberate, since the trainer's clients,
  packages and payments all still point at that row, and the confirm step says so
  before the button works. **V36 is backend + web only**, like V30 and V32–V35;
  the phone has no account screen, and a phone signed in on a number changed here
  keeps a valid token because a trainer token's subject is the trainer id.
  On the web it also **reshaped `/settings`**, which had been an index of three
  rows into other screens and is now a tab strip like `/settings/profile` — one
  route per tab, Account first. *Your profile* and *Your working week* came off
  it: the profile is what a **client** reads and Settings is what only the
  **trainer** reads, so the first is reached from the account menu and the second
  is a section of the profile's *Work & hours* tab. The strip's layout lives in a
  `(sections)` route group precisely so it does not wrap `/settings/profile`,
  which has seven tabs and a layout of its own.
- **A row belongs to a workspace, and it never moves.** V37–V42 added `tenant`,
  `tenant_member` and an **immutable** `tenant_id` on 29 tables, plus Postgres
  row-level security. The point is that `trainer_id` ("who coaches") and
  `tenant_id` ("whose books") are now **independent**: one person can coach
  privately *and* at a gym with different clients, and one human can be a client
  under two arrangements — which is two `client` rows in two workspaces.
  Consequences that reach past the backend: **`PHONE_ON_ANOTHER_ROSTER` narrowed**
  to mean "another coach *in this workspace*", so the app's copy for that error is
  now wrong on the phone; the money book is **always the active workspace alone**,
  enforced by the database, while the diary spans them all (`X-InclineYou-View`); and
  **nothing entered sync**, so no phone build notices — the same shape as V30 and
  V32–V36. A trainer in two workspaces does pull both onto one phone, mixed, until
  the app adopts the column. `backend/TENANCY.md` is the whole argument. **The backend's dev runtime now
connects as the non-owning `inclineyou_app`, so the policies are live locally**;
production is one variable behind. The database has **two identities and two
pairs of environment variables** — `APP_DB_USERNAME` / `APP_DB_PASSWORD` for
every request, `MIGRATION_DB_USERNAME` / `MIGRATION_DB_PASSWORD` for Flyway, the
seeds and the test suite, sharing one `DATABASE_URL`. `.env.example` at this
level is the checklist and is also what `docker compose` reads.
- **The web signs in with a session, the phone with a JWT.** V41 put both behind
  one interface (`AuthTokenIssuer`): the phone is offline half the time and needs
  a self-contained token, the browser is not and needs a revocable one. Send
  `X-InclineYou-Client: web` to get a session; absence means mobile, and that default is
  load-bearing for every build already in the field. Switching workspace costs the
  web an `UPDATE` and the phone a new token — `POST /v1/tenants/{id}/activate`
  returns `token: null` when the existing credential still works, and the client
  must **not** read that as a sign-out.
- Template days are **ordinal slots**. Weekdays and times are chosen per client at
  apply time into `program.schedule`; the count must match or apply 400s.
- **A gym is a visibility grant too — designed, not built.**
  `notes/InclineYou_gym_platform_prd.md` (Ring 2 of the growth roadmap) extends the team
  law one rung up: a gym never owns a client, `client.trainer_id` stays `NOT NULL`,
  and `client.gym_id` is provenance and the money wall — inside it the gym sees
  everything because it *collected* it, outside it the gym sees nothing, not even a
  count. **Two states, and today's is the majority one:** if the gym is not on
  InclineYou the trainer manages the whole arrangement themselves (`trainer.gym_name` as
  free text, `gym_share_percent`, `payment_mode`, the self-computed
  `gym_settlement`) and **none of that is being deprecated**; only when a trainer
  accepts a gym-org invite does the gym start authoring the commercial facts for
  that gym's clients. What crosses over is *authorship*, not ownership — the
  coaching half never changes hands. So `gym_id IS NULL` means **trainer-managed**,
  not "independent": it covers clients at gyms that never signed up. Two things a change made today must respect: **`app_user.role` stops being
  the authority** (that PRD's first migration re-reads it as the *home* role and
  moves authority to a new `user_role` table, reversing the "one phone = one role"
  decision of V18 — it is written up as V28, and since the forty-two migrations
  were flattened into one baseline its numbers are a **dependency order, not
  file names**: the next free number is `V7`, and `IDENTITY.md`'s plan wants the
  same range, so whichever lands first takes it and the other gets renumbered),
  and
  **a gym-sent reminder has to be a `nudge_log` row**, because the
  once-per-client-per-7-days cap is computed on the phone from that table
  (`app/src/nudges/rules.ts`). Nothing gym-owned will enter sync; the admin console
  is a web app.

## Local development

```bash
docker compose up -d                      # Postgres + Redis for the backend
cd backend && ./mvnw spring-boot:run      # API on :8080
cd app && npm start                       # Expo dev server (needs a dev client)
```

`docker-compose.yml` runs Redis with `--appendonly yes` deliberately: the OTP
wrong-attempt lock and daily send ceiling are abuse controls, and a Redis without
AOF turns "three attempts" into "three attempts per deploy". Don't drop the flag.

## CI

`.github/workflows/ci.yml`, two jobs, both must pass:

- **backend** — `./mvnw -B verify` against a Postgres service container.
  Note there is **no Redis in CI**, so the suite runs on the Postgres OTP store
  and in-process rate-limit buckets. Anything that only works with Redis present
  will pass locally and fail — or silently skip — here.
- **web** (29 Nov 2026, replaced the `app` job — `app/` is not in this
  repository, so that job could never pass) — in `web app/web/`, Node 22:
  `npm ci`, `npx tsc --noEmit`, `npm run lint` (warnings pass, errors fail),
  `npm run build`. The build needs no env: the secrets are read per request.
  There is no web unit-test suite. **Browser tests exist since 30 Nov 2026 but are not in CI yet**
  (launch guide Step 4): Playwright in `web app/web/e2e/`, run against their own Docker stack — `npm run e2e:up`, then
  `npm run e2e` (112 tests, two phone sizes: sign-in, new trainer setup, adding a client, Schedule, Today's queue, session logging, programs, money, assessments, the invite and portal; `TESTING.md` at this level says how); `OTP_DELIVERY=fixed` is that stack's sender and `ProductionGuard` refuses it.

## Product docs — three copies, kept identical

The nine source-of-truth docs (requirements and plan, core data model,
interaction map, developer getting-started, manual test plan, growth roadmap,
deployment runbook, AI feature spec, gym platform PRD) exist in **three
places**, and as of
20 Aug 2026 all three are byte-identical:

- `notes/` — the tracked copy, and the only one under version control
- `backend/agent/` and `app/agent/` — untracked working copies

**Edit one, copy to the other two, and make sure `notes/` is among them** — it is
the only copy git protects. The drift that existed before (`InclineYou_core_data_model.md`
was a version behind in `notes/`, missing the V24/V25 notes on `program.schedule`,
`duration_seconds`, and ordinal day slots) is resolved; keep it that way.

Each location also carries extras the others lack:

- `notes/` only — `core_data_model_erd.html`, `interaction-map/gen_flow.py` (the
  script that renders the flow diagrams), `PushMore_waitlist_copy.html`
- `notes/design system/` and `app/agent/design system/` — `inclineyoudesignsystem.html`,
  the source of truth for `app/src/design/tokens.ts`, plus the 11 screen designs
  the interaction map's frame numbers refer to. Now tracked via `notes/`.

## Stray paths

`out/` is IntelliJ compile output, now gitignored — it had committed a stale
`application.yml` and a duplicate `V1__init_schema.sql`. Nothing builds from it;
don't edit it and don't mistake that migration for the real one in
`backend/src/main/resources/db/migration/`. `system/screens/` is empty and untracked.
