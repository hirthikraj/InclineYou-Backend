/**
 * Session logging on a phone — the v1 priority. Each test works as the coach (e2e/coach.ts) with a client of its own.
 */
import { expect, test, type Page } from '@playwright/test';

import { actAsCoach, book, createClient, deliveredSession, uniqueName, walkIn } from './coach';

const EXERCISE = 'Barbell bench press';

test.beforeEach(async ({ context, baseURL }, info) => {
  await actAsCoach(context, info.project.name, baseURL!);
});

/** From the empty card: search the library, pick the exercise, close the sheet. */
async function addExercise(page: Page, name = EXERCISE): Promise<void> {
  await page.getByRole('button', { name: /^Add an exercise/ }).first().click();
  // Found by its search box: the sheet's title changes from "Add an exercise" to "Added 1" after a pick.
  const sheet = page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: 'Search the exercise library' }) });
  await sheet.getByRole('textbox', { name: 'Search the exercise library' }).fill('bench press');
  await sheet.getByRole('button', { name: new RegExp(`^${name}\\b`) }).first().click();
  await expect(sheet.getByRole('heading', { name: 'Added 1' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
}

function setRow(page: Page, n: number) {
  return page.locator(`tr[data-set="${n}"]`);
}

async function typeOnPad(page: Page, value: string): Promise<void> {
  const pad = page.getByRole('group', { name: 'Number pad' });
  for (const ch of value) {
    await pad.getByRole('button', { name: ch === '.' ? 'Decimal point' : ch, exact: true }).click();
  }
}

/** The phone's way in: tap the load field, type on the number pad, switch to reps, type, log. */
async function logSetOnNumPad(page: Page, n: number, load: string, reps: string): Promise<void> {
  await page.getByRole('textbox', { name: `Load, set ${n}` }).click();
  const pad = page.getByRole('group', { name: 'Number pad' });
  await expect(pad).toBeVisible();
  await typeOnPad(page, load);
  await pad.locator('.npad__f', { hasText: 'Reps' }).click();
  await typeOnPad(page, reps);
  await pad.locator('.npad__go').click();
  await expect(setRow(page, n)).toHaveAttribute('data-state', 'done');
}

/** The set's own panel: real text fields, then Save. */
async function logSetInPanel(page: Page, n: number, load: string, reps: string): Promise<void> {
  await page.getByRole('button', { name: `Set ${n}: RPE and a note` }).click();
  await page.locator('#set-load').fill(load);
  await page.locator('#set-reps').fill(reps);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(setRow(page, n)).toHaveAttribute('data-state', 'done');
}

async function tokenOf(page: Page): Promise<string> {
  return (await page.context().cookies()).find((c) => c.name === 'inclineyou_token')!.value;
}

async function finishAndMarkDone(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish the log' }).click();
  await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]+\/finish$/);
  await page.getByRole('button', { name: 'Mark the session done' }).click();
  await expect(page.locator('.msg--ok')).toContainText('Marked');
}

test.describe('session logging', () => {
  test('a walk-in is logged from the + button, set by set on the number pad, and marked done', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Asha');
    await createClient(token, name);

    await page.goto('/today');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog').getByRole('link', { name: /Log a workout/ }).click();
    await expect(page).toHaveURL(/\/sessions\/new$/);
    await page.locator('.lrow', { hasText: name }).getByRole('button', { name: 'Log', exact: true }).click();
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]+\/log$/);
    const sessionId = page.url().split('/').at(-2)!;

    await expect(page.getByText('Nothing planned, and nothing added')).toBeVisible();
    await addExercise(page);
    // Adding the exercise lays down its first set; "Add a set" makes the next.
    await logSetOnNumPad(page, 1, '40', '10');
    await page.getByRole('button', { name: 'Add a set' }).click();
    await logSetOnNumPad(page, 2, '42.5', '8');
    await expect(page.getByTestId('set-summary')).toContainText('2 of 2 sets');

    await finishAndMarkDone(page);

    // The booking now reads Done, with the sets as logged.
    await page.goto(`/sessions/${sessionId}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
    await expect(page.getByText('Done', { exact: true }).first()).toBeVisible();
    const done = page.locator('tr[data-state="done"]');
    await expect(done).toHaveCount(2);
    await expect(done.first()).toContainText('40');
    await expect(done.first()).toContainText('10');
  });

  test('a logged set is saved on the server: it survives a reload, and un-logging it does too', async ({ page }) => {
    const token = await tokenOf(page);
    const sessionId = await walkIn(token, await createClient(token, uniqueName('Ravi')));

    await page.goto(`/sessions/${sessionId}/log`);
    await addExercise(page);
    await logSetInPanel(page, 1, '60', '5');

    await page.reload();
    await expect(setRow(page, 1)).toHaveAttribute('data-state', 'done');
    await expect(page.getByTestId('set-summary')).toContainText('60 kg × 5');

    await page.getByRole('button', { name: 'Set 1 logged — un-log it' }).click();
    await expect(setRow(page, 1)).not.toHaveAttribute('data-state', 'done');
    await page.reload();
    await expect(setRow(page, 1)).not.toHaveAttribute('data-state', 'done');
  });

  test('a session booked for today is started from the picker', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Meena');
    const sessionId = await book(token, await createClient(token, name), -5);

    await page.goto('/sessions/new');
    const row = page.locator('.lrow', { hasText: name });
    await row.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${sessionId}/log$`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  });

  test('a client who did not come is marked no-show, and the booking can be reopened', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Kiran');
    const sessionId = await book(token, await createClient(token, name), -120);

    await page.goto(`/sessions/${sessionId}`);
    await expect(page.getByText('Not marked', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'No-show · no charge' }).click();
    await expect(page.getByText('No-show', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Reopen · take the no-show back' }).click();
    await expect(page.getByText('Not marked', { exact: true }).first()).toBeVisible();
  });

  test('a client who has not consented cannot be logged a third time', async ({ page }) => {
    // ConsentGate: two delivered sessions are allowed before the client accepts their invite; the third start is refused.
    const token = await tokenOf(page);
    const name = uniqueName('Divya');
    const clientId = await createClient(token, name);
    await deliveredSession(token, clientId, -3 * 24 * 60);
    await deliveredSession(token, clientId, -2 * 24 * 60);

    await page.goto('/sessions/new');
    await page.locator('.lrow', { hasText: name }).getByRole('button', { name: 'Log', exact: true }).click();
    // Filtered by its text: Next's route announcer is a second, empty alert on every page.
    await expect(page.getByRole('alert').filter({ hasText: 'without consent' })).toContainText('They’ve had 2 sessions without consent.');
    await expect(page).toHaveURL(/\/sessions\/new$/);
  });
});
