# How to run the tests

Two kinds of test, run separately:

| | What it checks | Where | Time |
| --- | --- | --- | --- |
| **Backend tests** | The API and database rules: sign-in, the allowlist, money and the rest (about 900 tests) | `backend/` | ~2 min |
| **Browser tests** | The whole app in a real browser at two phone sizes and on a desktop screen: frontend, backend and database together (171 runs: 57 tests × 3 sizes) | `web app/web/` | ~2½ min, plus the first build |

Docker must be running for both.

---

## Backend tests

### 1. Start the database

```bash
cd ~/InclineYou/InclineYou-Backend
docker compose up -d postgres
```

The tests need Postgres only. Redis is not used: the suite always runs without it, the same as CI.

Name the service. A bare `docker compose up -d` also starts the `backend` and `frontend` containers, and the backend one fails
with `failed to bind host port 0.0.0.0:8080/tcp: address already in use` whenever your own `./mvnw spring-boot:run` is up.
Postgres still starts and the tests still run; clear the leftover containers with `docker compose rm -f backend frontend`.

Stop your own running backend before the tests anyway: its connection pool plus the tests' can pass Postgres's limit
("too many clients").

### 2. Run them

```bash
cd backend
./mvnw clean verify
```

Near the end of the output you should see:

```
Tests run: 961, Failures: 0, Errors: 0, Skipped: 1
BUILD SUCCESS
```

The **1 skipped** test is expected. It is a sign-in lock test that needs Redis, and `LoginRulesTest` covers the same rule on Postgres.

### Run only some tests

```bash
./mvnw test -Dtest=LoginRulesTest                            # one class
./mvnw test -Dtest='LoginRulesTest#wrongCodesLockTheNumber'  # one test
./mvnw test -Dtest='LoginRulesTest,OtpDailyCeilingTest,SignUpGateTest,SignInFlowTest,ProductionGuardTest,FixedCodeOtpSenderTest'
                                                             # all the login rules (launch guide Step 2)
./mvnw test -Dtest='IdorSweepTest,RateLimitHttpTest,WhatsAppWebhookTest,JoinCodeThrottleTest,TenantIsolationTest'
                                                             # the security walls (6 Dec 2026 verification)
```

### The security tests (6 Dec 2026)

- **`IdorSweepTest`** reads every route from Spring at run time and, as trainer B, calls each one with trainer A's real ids
  (and B's own parent with A's child, e.g. B's session + A's set). It passes only if the answer is 403/404 or exactly what a
  made-up id gets (a 400 always fails: the request never reached the ownership check), nothing of A's comes back, and a hash of every row in A's workspace is unchanged. The same for one client
  against another on the portal, A's ids inside B's request bodies, A's ids as query parameters on B's lists, and the role
  walls (no token, client, pending number, trainer on the portal) over every route. **A new route with an id fails
  `everyRouteIsCovered` until it is given a fixture in the test, or a written reason it is not somebody's row.** The suite
  connects as the schema owner, so this is the application's wall; `TenantIsolationTest` is the database's.
  A pending number (signed in, no account yet) is also tried on another number's invite: read, accept, decline.
- **`RateLimitHttpTest`**: every rate-limit tier through the real filter — sign-in per address (failed guesses count too),
  the forwarded address only with the proxy key, an invite link's own ceiling, the join page, `/health` exempt, signed-in
  callers by subject, nudges, the webhook, and the portal download's five an hour.
- **`WhatsAppWebhookTest`**: an unsigned, mis-signed or other-secret status post is 401 and moves nothing; the handshake
  answers only our token.
- **`JoinCodeThrottleTest`**: the join page's "Send me a code" waits like sign-in does.
- **`SignUpGateTest`** (allowlist) also covers: removed or paused between the code and the claim, pause ending every browser
  and nobody else's, note-only edits signing nobody out, admin-route 404/400 edges, the admin seat outranking a paused row,
  and a listed and an unlisted number getting the same answer.
- **`UiRoutesHttpTest`**: the UI actions that had no HTTP test — the lead log, the gym's terms, Mark done on several, and
  marking a payment paid.

### Which database the tests use

By default the tests use your **dev database** (`inclineyoudb`). Any migration that hasn't run yet is applied to it, and after that it can't be edited, only followed by a new one. To leave the dev database alone, use a throwaway one. Starting from an empty database also matches CI.

```bash
docker exec inclineyou-postgres psql -U inclineyou -d postgres -c "CREATE DATABASE inclineyou_scratch OWNER inclineyou;"
DATABASE_URL=jdbc:postgresql://localhost:5432/inclineyou_scratch ./mvnw clean verify
docker exec inclineyou-postgres psql -U inclineyou -d postgres -c "DROP DATABASE inclineyou_scratch;"
```

### If something fails

- Details for each class are in `backend/target/surefire-reports/`. Open the `.txt` file named after the class.
- **"too many clients":** stop any running `./mvnw spring-boot:run` (or another test run) and try again.
- **Odd migration errors:** keep `clean` in the command. A stale `target/` folder can make Flyway run old migration files.

---

## Frontend checks

These are the three checks the pipeline runs on every pull request. They need no Docker and no backend.

```bash
cd ~/InclineYou/InclineYou-Backend/"web app"/web
npx tsc --noEmit     # type check: no output means it passed
npm run lint         # warnings are fine, errors are not
npm run build        # production build
```

---

## Browser tests (Playwright)

These run against a **test stack** of their own (`e2e/docker-compose.e2e.yml`): the whole app built from your current code, on its own ports and its own in-memory database. It runs alongside the dev stack without touching it.

The test stack never sends a WhatsApp message. Its OTP sender is a fake (`OTP_DELIVERY=fixed`) that sends nothing and accepts one code, `246810`. The backend refuses to start with that sender in production.

### One-time setup

```bash
cd ~/InclineYou/InclineYou-Backend/"web app"/web
npm install
npx playwright install chromium     # on a fresh Linux machine: npx playwright install --with-deps chromium
```

### Every time

```bash
npm run e2e:up      # build and start the test stack: web on :13000, API on :18080
npm run e2e         # load the test accounts, then run every test
npm run e2e:down    # stop the stack and delete its database
```

The first `e2e:up` takes a few minutes to build; later ones are faster. When the tests pass you should see `171 passed`.

**After changing any code, run `npm run e2e:up` again before `npm run e2e`.** That rebuilds the app; without it, the tests run against the old build.

### What the tests cover

Each test runs on three screens: two phone sizes, Pixel 7 and iPhone 14, and a 1440×900 desktop (added 6 Dec 2026).
The desktop is a different layout, not a wider phone: a sidebar instead of the bottom bar, side panels, the week's time
grid, the log console's side columns. Where a test starts from the phone's **+** button, the desktop goes in through
that screen's own button instead (`startAdd` in `e2e/helpers.ts`): Clients → *Add client*, Today → *New session*,
Payments → *Record a payment*. *Log a workout* has no desktop button anywhere, so the desktop test opens `/sessions/new`
directly.

One more test, `e2e/page-errors.spec.ts`, opens the main trainer screens and fails on any uncaught error in the browser.
It caught the web server running on UTC: Today and Schedule were rendered 5½ hours behind the trainer's browser (React
error #418 on every load), now fixed with `TZ=Asia/Kolkata` in the web `Dockerfile`.

1. A number not on the allowlist is sent no code and never gets in *(smoke test)*
2. A paused number is refused at the code, with the reason
3. An allowlisted trainer enters the code and lands on Today
4. A wrong code shows an error
5. Resend stays disabled during the 30-second wait, then sends a new code
6. After closing and reopening the browser, the trainer is still signed in
7. After signing out, Today can't be reached
8. A trainer paused while signed in is sent back to sign-in

Two more smoke tests check that the sign-in page loads and that pages needing a sign-in send visitors away.

**Session logging** (`e2e/session-logging.spec.ts`):

1. A walk-in, start to finish: the **+** button → *Log a workout* → pick the client → add an exercise from the library → log two sets in the set-in-focus console (40 kg × 10, 42.5 kg × 8, typed into the Weight and Reps steppers, then *Done · set n*) → *Finish* → *Mark the session done*. The session page then shows Done with both sets.
2. A logged set is saved on the server: it is still there after a reload, and deleting it (*Edit* → *Delete this set*) survives a reload too.
3. A session booked for today is started from the picker's *Booked today*.
4. A client who didn't come is marked *No-show · no charge*, and the no-show can be taken back.
5. A client who hasn't consented can't be logged a third time (two sessions are allowed before they accept their invite).

**Programs** (`e2e/programs.spec.ts`):

1. A template is built on the phone: named, 1 day a week, 4 weeks, a workout with bench press at 3 × 10 @ 40 kg. It saves by itself, and the saved sets are checked on the server.
2. A ready-made program is copied into the trainer's templates as "… (copy)".
3. A template is assigned to a client on fixed days. The booked session then shows on Schedule (tomorrow, 6:00 AM).
4. A program session's log opens with set 1 in focus and the plan's numbers offered (40 × 10), and one tap (*Done · set 1*) logs it.
5. A client on a 2-day plan is re-assigned a 3-day template on fixed days, and ends up with three weekly slots. (This was refused until 30 Nov 2026; see `postApply` in `lib/programs/api.ts`.)

**Money** (`e2e/money.spec.ts`):

1. A pack is added to the price list (10 sessions for ₹8,000, shown as "₹800 a session").
2. A pack is sold from the client's file; the pack bar reads 12 / 12 and they owe ₹9,000.
3. A part payment of ₹5,000 in cash is taken from the client's file, and ₹4,000 is still owed.
4. A payment is recorded from **+** → *Record a payment*; the client's one pack is picked with what it owes, and the pack is settled.
5. Marking a session done takes one session off the pack (11 / 12).
6. A sale is taken back with the toast's *Undo*.
7. A client who owes shows on *Who owes you* with the amount.
8. A client's "I've paid" (₹3,000 by UPI) is confirmed into a payment, and ₹6,000 is still owed.

Every money test also reads the result back from the server (amount owed, paid, sessions left), not only from the screen. Test 8 creates the client's claim straight in the test database (`psql` in `e2e/accounts.ts`), because signing a client in is the portal tests' job.

**Client invite and portal** (`e2e/portal.spec.ts`):

1. The whole invite: the trainer presses *Send invite* on the client's file, and the link is taken from the WhatsApp message. The client opens it in a browser of their own and fills in the date of birth, the privacy notice and the fit-to-train terms. They get a code, tap *Let me in*, and land on the portal's Home ("Hi {name}"). In the database they are then `accepted`, with the training terms stamped. That is their consent.
2. A date of birth under 18 is refused ("This isn't available for you…"), and no code is sent.
3. *This isn't for me* declines the invite, and the link stops working.
4. A client who has joined signs in again on the ordinary sign-in page and lands in the portal.
5. Once a client has accepted, the two-session consent limit is lifted, so a third session can be logged.
6. A client their trainer pauses sees *Your training is on hold* on their next step.
7. A client their trainer archives sees that the arrangement has ended.
8. A client reports a payment ("I've paid", ₹2,000) from the portal, and it is waiting for their trainer to confirm.

**New trainer setup** (`e2e/setup.spec.ts`):

1. A brand-new allowlisted number signs in, opens a trainer account (*New to InclineYou?*), and goes through setup. It answers name, gender, experience, a speciality and a language, skips packs, payment, hours and certifications, and lands on *You're set up* and then Today. The answers are read back from `GET /v1/trainers/me`.
2. *Finish later* on the name step goes straight to Today, with setup stamped.
3. Setup can't be left before the trainer has a name.

**Adding a client** (`e2e/clients.spec.ts`):

1. An active client through every step (who, type, money, week, plan) lands on their file, saved with their gender and date of birth.
2. A prospect is saved with where they heard of you (Instagram) and a follow-up day three days out.
3. A date of birth under 18 is refused on the first step, and nothing is saved.
4. A number already on the roster is flagged, with *Open {name}'s file* and *It's a different person*.

**Schedule** (`e2e/schedule.spec.ts`):

1. A session is booked from **+** → *Book a session* for tomorrow, with the *No pack* warning.
2. A typed time keeps both digits (11:45 AM). Until 1 Dec 2026 the time field booked 7:30 as 7:03; see `components/shell/TimeField.tsx`.
3. *Make it single* books a single session at ₹800, owed on the day.
4. A booking is taken back with the toast's *Undo*.
5. A session is moved into a free gap on the day view and saved.
6. A cancelled session leaves the day.
7. A cancelled session is put back with the toast's *Reopen* (the toast lasts 5 seconds).
8. A second session for the same client at the same time is refused.

**Today's queue** (`e2e/today.spec.ts`):

1. A client who owes shows "₹6,000 due · raised today". *Remind* holds for 10 seconds, then drafts the WhatsApp message ("Hi Meera, gentle reminder on the pending ₹6,000…"), logs it, and opens WhatsApp to the client's number.
2. A client who missed their last two sessions shows *Missed the last 2 sessions* with *Check in*.
3. *Dismiss* stops raising the row, and it stays gone after a reload ("1 row is silenced").

**Assessments** (`e2e/assessments.spec.ts`):

1. The trainer schedules the weekly check-in from the client's file, sent to the portal. The client fills it in on their phone (weight, a rating, a note) and hands it in, and the trainer marks it reviewed.
2. An assessment can't be scheduled for a client who hasn't consented (`CONSENT_REQUIRED`).

The Schedule and Today tests each make a **trainer of their own** (`freshTrainer` in `e2e/accounts.ts`: a random allowlisted `+918…` number with a finished account). The shared coach's diary and queue fill up run after run, and a full day or a crowded queue draws those screens differently.

Each client gets a random number of its own (`+917…`), so no test waits out another's resend wait. Tests 1–4 use the screens; the others get a client signed in through the API (`invitedClient`, `acceptInvite` and `actAsClient` in `e2e/coach.ts`).

The browser runs in India time (`timezoneId: 'Asia/Kolkata'`), so "today", "tomorrow" and weekdays match the app's.

These feature tests don't sign in on the screen. They use the session of one test trainer, `+9190000p0008` (`e2e/coach.ts`), and each test creates its own client with a unique name, so they can run in parallel. Clients pile up on a stack that stays up; `npm run e2e:down` clears them.

**After the UI revamp (6 Dec 2026)** the suite was brought up to the redesigned screens: 50 of 112 had failed on
changed labels and flows (the six-part setup, the add-client preview card, the Payments tab's summary strip and payment
sheet, the booking panel, the day board, the set-in-focus log console, Today's row menu, the template dialog). Three
app fixes came out of it: the log console's heading had no accessible name on a phone, the day board's session buttons
had lost their time from their accessible name (and the agenda's gaps had none), and the session pages had no `<h1>` on a
phone. The console's set rows carry `data-set` / `data-state` (done · active · pending · skipped) and its count
`data-testid="set-summary"`, so the tests do not depend on its wording.

### If a test fails

```bash
npm run e2e:report
```

This opens a report in your browser. Each failure has a screenshot, a video and a step-by-step trace.

### Useful variations

```bash
npx playwright test --headed                    # watch the browser while the tests run
npx playwright test --ui                        # interactive: pick tests and step through them
npx playwright test -g "wrong code"             # only tests whose name matches
npx playwright test --project=pixel-7           # one screen only: pixel-7, iphone-14 or desktop
E2E_SMOKE=1 npx playwright test                 # only the 3 smoke tests
E2E_SMOKE=1 E2E_BASE_URL=https://your-live-site npx playwright test
                                                # smoke tests against the live site (no sign-in, no messages)
```

### Run one test with the browser visible

From `web app/web/`, with the test stack up (`npm run e2e:up`):

```bash
npx playwright test e2e/money.spec.ts --headed                  # one spec file
npx playwright test -g "part payment" --headed                  # one test, by part of its name
npx playwright test e2e/schedule.spec.ts:67 --headed            # one test, by file and line number
npx playwright test -g "part payment" --headed --project=pixel-7
                                                                # one screen (otherwise it runs three times, once per size)
npx playwright test -g "part payment" --project=pixel-7 --debug # Playwright Inspector: headed, paused, one step at a time
npx playwright test --ui                                        # pick a test, watch it, step back through every action
```

The feature tests sign in using a session that `npm run e2e` saves, so run the whole suite once before running a single
test (otherwise you get "No saved token").

### Run it slowly, to watch

Playwright has no command-line flag for this, so the config reads `E2E_SLOWMO`: a pause in milliseconds before every
click, keystroke and page load. Use it with `--headed` so there is something to watch:

```bash
E2E_SLOWMO=500 npx playwright test -g "part payment" --headed --project=desktop   # one test, half a second per action
E2E_SLOWMO=1000 npx playwright test e2e/schedule.spec.ts --headed --project=pixel-7 --workers=1
                                                                                   # a whole file, one test at a time
```

Under `E2E_SLOWMO` a test may take up to 10 minutes before it times out (normally 1 minute), so a slowed test isn't failed
for being slow. Use it on one test or one file: the whole suite at 500 ms takes a very long time. Waiting for something to
appear is not slowed, only the actions. To pause and step yourself instead, use `--debug`.

### Run the tests one at a time

By default the tests run side by side in several browsers at once (`fullyParallel` in `playwright.config.ts`). One worker
runs them one after another, in file order:

```bash
npx playwright test --workers=1                          # the whole suite, one test at a time
npx playwright test --workers=1 --project=desktop        # one screen only, one at a time
npx playwright test e2e/money.spec.ts --workers=1        # one file, its tests in order
npx playwright test --workers=1 --headed                 # one at a time, with the browser visible
npx playwright test --workers=1 -x                       # stop at the first failure
```

Expect 10 minutes or more for the whole suite this way, against about 2½ in parallel. The sign-in resend test alone waits
out the real 30-second countdown on each screen.

### Test accounts

The accounts are in `e2e/test-accounts.sql`, which only the test setup loads; it is never a Flyway migration. Numbers are `+9190000` + project (`1` = Pixel 7, `2` = iPhone 14, `3` = desktop) + a slot (`0001`–`0007`, admin `0099`), for example `+919000010001`. Each test has its own number, so tests never get in each other's way. `+91900009…` numbers are never on the list: they are the "stranger".

Setup puts every account back to a clean state each time, so `npm run e2e` can be run as often as you like on the same stack.

### If something goes wrong

- **Port already in use:** pick other ports, and point the tests at them:
  ```bash
  E2E_WEB_PORT=13001 E2E_API_PORT=18081 npm run e2e:up
  E2E_BASE_URL=http://localhost:13001 E2E_API_URL=http://localhost:18081 npm run e2e
  ```
- **"No saved token":** a single test was run before setup had ever run. Run `npm run e2e` once in full first.
- **The stack won't start:** read the logs:
  ```bash
  docker compose -f e2e/docker-compose.e2e.yml logs backend
  docker compose -f e2e/docker-compose.e2e.yml logs frontend
  ```
- **"429" or "The server could not build this page":** the backend's request limiter refused the tests. The test stack raises the per-trainer limit (`APP_RATELIMIT_STANDARD_LIMIT`) because the feature tests all run as one trainer; if you add many more, raise it further.
- **The invite page shows "This page couldn't load" and the frontend log says `INVITE_COOKIE_SECRET is not set`:** the web refuses to seal an invite with its development key in a production build. The test stack sets a test-only value; production must set its own (launch guide Step 6).
- **`401 Unauthorized` from Docker Hub during `e2e:up`:** a registry hiccup or an expired Docker login on this machine. Run it again, or `docker login`.
- **A test you just added a `data-testid` for can't find it:** run `npm run e2e:up` again. The app runs from a built image.
- **Why iPhone 14 runs in Chrome's engine:** the sign-in cookie is marked secure (HTTPS only). Safari's engine on Linux won't accept it over the test stack's plain HTTP, so a Safari-engine run would only test the missing HTTPS. The iPhone 14 run keeps that phone's screen size, touch and browser ID.
