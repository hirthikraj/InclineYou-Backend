import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests (launch guide Step 3). Two modes:
 *
 * - `npm run e2e` — the whole suite against the e2e stack (`e2e/docker-compose.e2e.yml`, started by `npm run e2e:up`).
 *   `e2e/global-setup.ts` loads the test accounts first.
 * - `E2E_SMOKE=1 E2E_BASE_URL=https://… npm run e2e` — only the tests tagged `@smoke`, against a live site, after a
 *   release (Step 7). No setup runs and no account is touched: none of them signs in or causes a WhatsApp message.
 *
 * Both phone sizes and the 1440×900 desktop run in Chromium. The iPhone 14 project keeps that phone's screen, touch and user agent but not WebKit:
 * the session cookie is `Secure`, which Chromium honours on http://localhost and WebKit on Linux does not, so WebKit here
 * would test the stack's lack of TLS rather than the app.
 *
 * No retries: each test owns its phone number, and a retry inside the 30-second resend wait would fail for that reason
 * alone. A failure keeps its trace, screenshot and video — `npx playwright show-report`.
 */
const smoke = process.env.E2E_SMOKE === '1';
/** `E2E_SLOWMO=500` pauses that many milliseconds before every browser action, to watch a run (with `--headed`). The
 *  test timeout grows to match, since a slowed test does the same work in more time. 0, the default, is full speed. */
const slowMo = Number(process.env.E2E_SLOWMO ?? 0) || 0;

export default defineConfig({
  testDir: './e2e',
  timeout: slowMo ? 600_000 : 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: smoke ? undefined : './e2e/global-setup.ts',
  grep: smoke ? /@smoke/ : undefined,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:13000',
    // The workspace's zone (tenant.timezone defaults to it), so "today" and weekdays agree between test and app.
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: { slowMo },
  },
  projects: [
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    { name: 'iphone-14', use: { ...devices['iPhone 14'], browserName: 'chromium' } },
    // The desk layout: the rail instead of the bottom bar, side panels, the week's time grid, the console's side columns.
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
});
