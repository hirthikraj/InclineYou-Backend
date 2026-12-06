import { expect, test, type Page } from '@playwright/test';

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

/** The desktop project (1440×900): a sidebar instead of the phone's bottom bar, so no + button. */
export function onDesktop(): boolean {
  return test.info().project.name === 'desktop';
}

export type AddAction = 'client' | 'session' | 'payment' | 'workout';

const ADD_LINK: Record<AddAction, RegExp> = {
  client: /Add a client/,
  session: /Book a session/,
  payment: /Record a payment/,
  workout: /Log a workout/,
};

/**
 * Start one of the + sheet's four actions the way a trainer on this screen would. A phone: Today → + → the row. A desk
 * has no + (the bar it sits in is the phone's), so each goes in through its own screen: Clients' *Add client* (a
 * drawer), Today's *New session*, Payments' *Record a payment*. *Log a workout* has NO desk entry — nothing on a desk
 * screen opens `/sessions/new` for a walk-in — so the desktop goes to the URL.
 */
export async function startAdd(page: Page, what: AddAction): Promise<void> {
  if (!onDesktop()) {
    await page.goto('/today');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog').getByRole('link', { name: ADD_LINK[what] }).click();
    return;
  }
  switch (what) {
    case 'client':
      await page.goto('/clients');
      await page.getByRole('button', { name: 'Add client' }).filter({ visible: true }).first().click();
      await expect(page.getByRole('dialog', { name: 'Add a client' })).toBeVisible();
      return;
    case 'session':
      await page.goto('/today');
      await page.getByRole('button', { name: 'New session' }).click();
      return;
    case 'payment':
      await page.goto('/business/payments');
      await page.getByRole('button', { name: 'Record a payment' }).filter({ visible: true }).first().click();
      return;
    case 'workout':
      await page.goto('/sessions/new');
      return;
  }
}
