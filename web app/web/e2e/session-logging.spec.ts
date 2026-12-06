/**
 * Session logging on a phone — the v1 priority. Each test works as the coach (e2e/coach.ts) with a client of its own.
 */
import { expect, test, type Page } from '@playwright/test';

import { actAsCoach, book, createClient, deliveredSession, uniqueName, walkIn } from './coach';
import { startAdd } from './helpers';

const EXERCISE = 'Barbell bench press';

test.beforeEach(async ({ context, baseURL }, info) => {
  await actAsCoach(context, info.project.name, baseURL!);
});

/** From the empty card: search the library, pick the exercise, close the sheet. */
async function addExercise(page: Page, name = EXERCISE): Promise<void> {
  await page.getByRole('button', { name: /^Add an exercise/ }).filter({ visible: true }).first().click();
  // Found by its search box: the sheet's title changes from "Add an exercise" to "Added 1" after a pick.
  const sheet = page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: 'Search the exercise library' }) });
  await sheet.getByRole('textbox', { name: 'Search the exercise library' }).fill('bench press');
  await sheet.getByRole('button', { name: new RegExp(`^${name}\\b`) }).first().click();
  // A phone's sheet retitles itself "Added 1"; a desk's panel keeps its title and says it on the button.
  await expect(sheet.getByRole('heading', { name: 'Added 1' }).or(sheet.getByRole('button', { name: 'Done · 1 added' }))).toBeVisible();
  await sheet.getByRole('button', { name: /^Done\b/ }).click();
  await expect(sheet).toBeHidden();
  // The console (redesigned 5 Dec 2026) shows one exercise at a time, as a region named after it.
  await expect(exerciseInFocus(page, name)).toBeVisible();
}

/** The exercise in focus: its region is named "{name} About {name}" (the name, then its ⓘ button). Its "recent" card
 *  beside it is a region too, so the name is matched whole. */
function exerciseInFocus(page: Page, name: string) {
  return page.getByRole('region', { name: new RegExp(`^${name} About\\b`) });
}

/** A set on the console: `data-state` is done · active · pending · skipped. */
function setRow(page: Page, n: number) {
  return page.locator(`li[data-set="${n}"]`);
}

/** The set in focus: type weight and reps into its steppers, then "Done · set n". */
async function logActiveSet(page: Page, n: number, load: string, reps: string): Promise<void> {
  const row = setRow(page, n);
  await expect(row).toHaveAttribute('data-state', 'active');
  await row.getByRole('textbox', { name: 'Weight · kg' }).fill(load);
  await row.getByRole('textbox', { name: 'Reps' }).fill(reps);
  await row.getByRole('button', { name: `Done · set ${n}` }).click();
  await expect(row).toHaveAttribute('data-state', 'done');
}

async function tokenOf(page: Page): Promise<string> {
  return (await page.context().cookies()).find((c) => c.name === 'inclineyou_token')!.value;
}

async function finishAndMarkDone(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]+\/finish$/);
  await page.getByRole('button', { name: 'Mark the session done' }).click();
  await expect(page.locator('.msg--ok')).toContainText('Marked');
}

test.describe('session logging', () => {
  test('a walk-in is logged from the + button, set by set on the number pad, and marked done', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Asha');
    await createClient(token, name);

    await startAdd(page, 'workout');
    await expect(page).toHaveURL(/\/sessions\/new$/);
    await page.locator('.lrow', { hasText: name }).getByRole('button', { name: 'Log', exact: true }).click();
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]+\/log$/);
    const sessionId = page.url().split('/').at(-2)!;

    await expect(page.getByText('Nothing planned, and nothing added')).toBeVisible();
    await addExercise(page);
    // Adding the exercise lays down its first set; "Add a set" makes the next.
    await logActiveSet(page, 1, '40', '10');
    await page.getByRole('button', { name: 'Add a set' }).click();
    await logActiveSet(page, 2, '42.5', '8');
    await expect(setRow(page, 2)).toContainText('42.5 kg × 8');
    await expect(page.getByTestId('set-summary')).toContainText('2 of 2 sets');

    await finishAndMarkDone(page);

    // The booking now reads Done, with the sets as logged.
    await page.goto(`/sessions/${sessionId}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
    // The phone's header card and the desk's page header both carry the outcome; only one is drawn.
    await expect(page.getByRole('main').getByText(/^(✓ )?Done$/).filter({ visible: true }).first()).toBeVisible();
    // The review draws each movement as a card, one list item per set: number, load, reps.
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 3, name: EXERCISE }) });
    const sets = card.getByRole('listitem');
    await expect(sets).toHaveCount(2);
    await expect(sets.nth(0)).toContainText('40 kg');
    await expect(sets.nth(0)).toContainText('10');
    await expect(sets.nth(1)).toContainText('42.5 kg');
    await expect(sets.nth(1)).toContainText('8');
  });

  test('a logged set is saved on the server: it survives a reload, and un-logging it does too', async ({ page }) => {
    const token = await tokenOf(page);
    const sessionId = await walkIn(token, await createClient(token, uniqueName('Ravi')));

    await page.goto(`/sessions/${sessionId}/log`);
    await addExercise(page);
    await logActiveSet(page, 1, '60', '5');

    await page.reload();
    await expect(setRow(page, 1)).toHaveAttribute('data-state', 'done');
    await expect(setRow(page, 1)).toContainText('60 kg × 5');

    // Un-logging is the set's panel: Edit → Delete this set (undo after, never confirm before).
    await setRow(page, 1).getByRole('button', { name: 'Edit set 1' }).click();
    await page.getByRole('button', { name: 'Delete this set' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Set 1 deleted.' })).toBeVisible();
    await expect(page.locator('li[data-state="done"]')).toHaveCount(0);
    await page.reload();
    await expect(exerciseInFocus(page, EXERCISE)).toBeVisible();
    await expect(page.locator('li[data-state="done"]')).toHaveCount(0);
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
