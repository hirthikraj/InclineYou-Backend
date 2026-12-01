import { expect, type Page } from '@playwright/test';

import { FIXED_CODE, national } from './accounts';

/** The sign-in page: type the number, press Send, and land on the code screen. */
export async function askForCode(page: Page, phone: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByTestId('phone-input').fill(national(phone));
  await page.getByTestId('send-code').click();
  await expect(page).toHaveURL(/\/sign-in\/verify$/);
}

/** Type a code. The sixth digit submits it, as it does for a trainer. */
export async function typeCode(page: Page, code: string): Promise<void> {
  await page.getByTestId('otp-input').fill(code);
}

/** The whole sign-in, ending on Today. */
export async function signIn(page: Page, phone: string): Promise<void> {
  await askForCode(page, phone);
  await typeCode(page, FIXED_CODE);
  await expectToday(page);
}

export async function expectToday(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByTestId('today-heading')).toBeVisible();
}

/** A page that needs a session sends a visitor without one back to sign-in. */
export async function expectSentToSignIn(page: Page, route = '/today'): Promise<void> {
  await page.goto(route);
  await expect(page).toHaveURL(/\/sign-in(\/[a-z]+)?$/);
  await expect(page.getByTestId('today-heading')).toHaveCount(0);
}
