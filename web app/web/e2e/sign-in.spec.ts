/**
 * The launch guide's Step 3 browser tests: sign-in and the allowlist, end to end on a phone-sized screen.
 */
import { expect, test } from '@playwright/test';

import { FIXED_CODE, WRONG_CODE, api, national, phoneFor, projectNumber, savedToken, strangerPhone } from './accounts';
import { askForCode, expectSentToSignIn, expectToday, onDesktop, signIn, typeCode } from './helpers';

test.describe('sign-in', () => {
  // A smoke test: it runs against the live site after every release, so it must not need the fixed code or send a message.
  test('a number not on the allowlist is sent no code and never gets in', { tag: '@smoke' }, async ({ page }, info) => {
    // By design (pre-launch review, 29 Nov 2026) the code screen looks the same for every number, so the screen cannot be
    // used to learn who is on the allowlist; the server sends a stranger nothing, so no code can ever work.
    await askForCode(page, strangerPhone(projectNumber(info.project.name)));
    await typeCode(page, WRONG_CODE);
    await expect(page.getByTestId('auth-message')).toContainText('That code is wrong.');
    await expect(page).toHaveURL(/\/sign-in\/verify$/);
    await expectSentToSignIn(page);
  });

  test('a paused number is refused at the code, with the reason', async ({ page }, info) => {
    // Decided 30 Nov 2026: a paused trainer is sent a code so they can be told why they cannot get in.
    await askForCode(page, phoneFor(projectNumber(info.project.name), 'paused'));
    await typeCode(page, FIXED_CODE);
    await expect(page.getByTestId('auth-message')).toContainText('Access for this number is paused.');
    await expectSentToSignIn(page);
  });

  test('an allowlisted trainer enters the code and lands on Today', async ({ page }, info) => {
    await signIn(page, phoneFor(projectNumber(info.project.name), 'login'));
  });

  test('a wrong code shows an error and keeps the trainer on the code screen', async ({ page }, info) => {
    await askForCode(page, phoneFor(projectNumber(info.project.name), 'wrongCode'));
    await typeCode(page, WRONG_CODE);
    await expect(page.getByTestId('auth-message')).toContainText('That code is wrong.');
    await expect(page.getByTestId('auth-message')).toContainText('2 attempts left');
    await expect(page).toHaveURL(/\/sign-in\/verify$/);
    // The right code still works after one wrong one.
    await typeCode(page, FIXED_CODE);
    await expectToday(page);
  });

  test('resend stays disabled through the wait, then sends a new code', async ({ page }, info) => {
    test.slow();
    await askForCode(page, phoneFor(projectNumber(info.project.name), 'resend'));
    const resend = page.getByTestId('resend-code');
    await expect(resend).toBeDisabled();
    await expect(resend).toContainText(/Send a new code \(\d:\d\d\)/);

    // The server's first wait is 30 seconds.
    await expect(resend).toBeEnabled({ timeout: 45_000 });
    await expect(resend).toHaveText('Send a new code');
    await resend.click();
    // A new code went out: the countdown restarts on the next, longer rung.
    await expect(resend).toBeDisabled();
    await expect(resend).toContainText(/Send a new code \(\d:\d\d\)/);

    // Only the newest request can be verified, so landing on Today proves the resend replaced the first code.
    await typeCode(page, FIXED_CODE);
    await expectToday(page);
  });

  test('closing and reopening the browser keeps the trainer signed in', async ({ browser, page }, info) => {
    await signIn(page, phoneFor(projectNumber(info.project.name), 'stayIn'));
    const saved = await page.context().storageState();
    await page.context().close();

    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = info.project.use;
    const reopened = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, storageState: saved });
    const again = await reopened.newPage();
    await again.goto('/today');
    await expectToday(again);
    await reopened.close();
  });

  test('after signing out, Today cannot be reached', async ({ page }, info) => {
    await signIn(page, phoneFor(projectNumber(info.project.name), 'signOut'));
    // A phone: the top bar's initials open a sheet whose Sign out goes at once (`AccountSheet.tsx`). A desk: the
    // sidebar's account button opens a menu, and its Sign out asks once more (`AccountMenu.tsx`). Both triggers are in
    // the page; only the one for this screen is visible.
    await page.getByTestId('account-menu').filter({ visible: true }).click();
    if (onDesktop()) await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.getByTestId('sign-out').filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expectSentToSignIn(page);
  });

  test('a trainer paused while signed in is sent back to sign-in on their next step', async ({ page }, info) => {
    const project = projectNumber(info.project.name);
    const phone = phoneFor(project, 'revokedLive');
    await signIn(page, phone);

    // The admin pauses them, as /admin/allowlist does.
    const admin = savedToken(phoneFor(project, 'admin'));
    const list = await api<{ items: { id: string; phone: string }[] }>(
      `/v1/admin/allowlist?q=${national(phone)}`,
      { token: admin },
    );
    const entry = list.items.find((i) => i.phone === phone);
    expect(entry, `${phone} is on the allowlist`).toBeTruthy();
    await api(`/v1/admin/allowlist/${entry!.id}`, { method: 'PATCH', token: admin, body: { status: 'paused' } });

    await page.reload();
    // Back to sign-in, told why (the sign-in page reads `why=revoked`).
    await expect(page).toHaveURL(/\/sign-in\?why=revoked$/);
    await expect(page.getByTestId('today-heading')).toHaveCount(0);
  });
});
