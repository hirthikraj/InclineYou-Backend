/**
 * A brand-new trainer's first minutes: an allowlisted number nobody has seen signs in, opens a trainer account, goes
 * through setup, and lands on Today. Each test lists a number of its own (+918…, random), because an account can only
 * be opened once per number.
 */
import { expect, test, type Page } from '@playwright/test';

import { FIXED_CODE, api, national, psql } from './accounts';
import { expectToday } from './helpers';

function newTrainerNumber(): string {
  const phone = '+918' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  psql(`INSERT INTO signup_allowlist (phone, note, added_by) VALUES ('${phone}', 'e2e new trainer', 'e2e')`);
  return phone;
}

/** Sign in as a number with no account, and open the trainer account from the "new to InclineYou" page (pick trainer, then open). */
async function openAccount(page: Page, phone: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByTestId('phone-input').fill(national(phone));
  await page.getByTestId('send-code').click();
  await page.getByTestId('otp-input').fill(FIXED_CODE);
  await expect(page).toHaveURL(/\/sign-in\/new$/);
  await expect(page.getByRole('heading', { name: 'This number is new to InclineYou' })).toBeVisible();
  await page.getByRole('radio', { name: /I’m a trainer/ }).click();
  await page.getByRole('button', { name: 'Open my trainer account' }).click();
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByRole('link', { name: 'Start' }).or(page.getByRole('button', { name: 'Start' })).first().click();
  await expect(page).toHaveURL(/\/setup\/name$/);
}

async function nameStep(page: Page, name: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Your name' }).fill(name);
  // The redesigned name step (5 Dec 2026) asks gender as "You are", one radio per answer.
  await page.getByRole('radiogroup', { name: 'You are' }).getByRole('radio', { name: 'Woman' }).click();
}

/** The new trainer's own profile, read as the app reads it: with the session the browser now holds. */
async function myProfile(page: Page): Promise<{ name: string; experienceBand: string | null; languages: string[]; setupCompletedAt: number | null }> {
  const token = (await page.context().cookies()).find((c) => c.name === 'inclineyou_token')!.value;
  return api('/v1/trainers/me', { token });
}

test.describe('new trainer setup', () => {
  test('a new trainer answers setup, skips what can wait, and lands on Today', async ({ page }) => {
    test.slow();
    const phone = newTrainerNumber();
    await openAccount(page, phone);

    await nameStep(page, 'Lakshmi Iyer');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();

    // Six parts since 5 Dec 2026: about you · how you coach · when you work · what you sell · getting paid · known for.
    await expect(page).toHaveURL(/\/setup\/coach$/);
    await page.getByRole('radio', { name: /On my own/ }).click();
    await page.getByRole('checkbox', { name: /At their home/ }).click();
    await page.getByRole('button', { name: /^Continue/ }).click();
    // Hours, packs and payment can wait.
    for (const step of ['hours', 'packs', 'payment']) {
      await expect(page).toHaveURL(new RegExp(`/setup/${step}$`));
      await page.getByRole('button', { name: 'Skip this step' }).first().click();
    }
    // The four profile questions are one page now ("What are you known for"), whichever of their routes it opens on.
    await expect(page).toHaveURL(/\/setup\/(experience|specialities|certifications|languages)$/);
    await expect(page.getByRole('heading', { name: /What are you known for/ })).toBeVisible();
    await page.getByRole('button', { name: 'Strength & conditioning', exact: true }).click();
    await page.getByRole('radiogroup', { name: 'Years coaching' }).getByRole('radio', { name: '3–5 years' }).click();
    await page.getByRole('button', { name: /^Tamil/ }).click();
    await page.getByRole('button', { name: 'Finish setup' }).click();

    await expect(page).toHaveURL(/\/setup\/done$/);
    await expect(page.getByRole('heading', { name: 'You’re set up, Lakshmi.' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to Today' }).click();
    await expectToday(page);

    const me = await myProfile(page);
    expect(me.name).toBe('Lakshmi Iyer');
    expect(me.experienceBand).toBeTruthy();
    expect(me.languages.join(',')).toMatch(/ta/);
    expect(me.setupCompletedAt).not.toBeNull();
  });

  test('"Finish later" on the name step goes straight to Today, setup stamped', async ({ page }) => {
    const phone = newTrainerNumber();
    await openAccount(page, phone);
    await nameStep(page, 'Vikram Rao');
    await page.getByRole('button', { name: 'Finish later' }).or(page.getByRole('link', { name: 'Finish later' })).first().click();
    await expectToday(page);
    expect((await myProfile(page)).setupCompletedAt).not.toBeNull();
  });

  test('setup cannot be left before the trainer has a name', async ({ page }) => {
    const phone = newTrainerNumber();
    await openAccount(page, phone);
    await page.getByRole('button', { name: 'Add your name to continue' }).click();
    await expect(page.getByText('Your name is the one thing we can’t skip.')).toBeVisible();
    await expect(page).toHaveURL(/\/setup\/name$/);
  });
});
