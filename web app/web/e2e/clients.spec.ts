/**
 * Adding a client on a phone: an active client through every step, a prospect with where they heard of the trainer and a
 * follow-up day, the 18+ rule, and a number already on the roster. Works as the coach (e2e/coach.ts).
 */
import { expect, test, type Page } from '@playwright/test';

import { randomUUID } from 'node:crypto';

import { api, psql } from './accounts';
import { actAsCoach, clientPhone, istDate, uniqueName } from './coach';
import { onDesktop, startAdd } from './helpers';

test.beforeEach(async ({ context, baseURL }, info) => {
  await actAsCoach(context, info.project.name, baseURL!);
});

/** + → Add a client, then step 1: name, number, date of birth, gender. */
async function whoStep(page: Page, name: string, phone: string, dob: { d: string; m: string; y: string }): Promise<void> {
  await startAdd(page, 'client');
  // A phone opens the full page; a desk opens the same flow as a drawer over the roster.
  if (!onDesktop()) await expect(page).toHaveURL(/\/clients\/new$/);
  await page.locator('#nc-name').fill(name);
  await page.locator('#nc-phone').fill(phone.slice(3));
  // The number check's verdict is on the live preview card, which a phone hides; it still says when the check is done.
  await expect(page.getByRole('main').locator('[aria-live="polite"]').filter({ hasText: /· free to add$/ })).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Date of birth, day' }).fill(dob.d);
  await page.getByRole('textbox', { name: 'Date of birth, month' }).fill(dob.m);
  await page.getByRole('textbox', { name: 'Date of birth, year' }).fill(dob.y);
  await page.getByRole('group', { name: 'Gender' }).getByRole('button', { name: 'Female' }).click();
}

function clientRow(phone: string): string {
  return psql(`SELECT status || '|' || coalesce(gender, '') || '|' || coalesce(date_of_birth::text, '') || '|' ||
                      coalesce(lead_source, '') || '|' || coalesce(next_follow_up_on::text, '')
               FROM client WHERE phone = '${phone}' AND deleted_at IS NULL`);
}

test.describe('adding a client', () => {
  test('an active client is added through every step and lands on their file', async ({ page }) => {
    test.slow();
    const name = uniqueName('Asha');
    const phone = clientPhone();
    await whoStep(page, name, phone, { d: '15', m: '06', y: '1992' });
    await page.getByRole('button', { name: 'Continue' }).click();

    await page.getByRole('group', { name: 'Prospect or active client' }).getByRole('button', { name: 'Active client' }).click();
    await page.getByRole('group', { name: 'Independent or gym client' }).getByRole('button', { name: 'Independent' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();      // creates the client
    await page.getByRole('button', { name: 'Continue' }).click();      // Money: no pack today
    await page.getByRole('button', { name: '3 days a week' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();      // Week
    await page.getByRole('button', { name: /^(Skip for now|Finish)$/ }).click();   // Plan: later

    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
    expect(clientRow(phone)).toBe('active|female|1992-06-15||');
  });

  test('a prospect is added with where they heard of you and a follow-up day', async ({ page }) => {
    const name = uniqueName('Ravi');
    const phone = clientPhone();
    await whoStep(page, name, phone, { d: '01', m: '02', y: '1988' });
    await page.getByRole('button', { name: 'Continue' }).click();

    await page.getByRole('group', { name: 'Prospect or active client' }).getByRole('button', { name: 'Prospect' }).click();
    await page.getByRole('group', { name: 'Independent or gym client' }).getByRole('button', { name: 'Independent' }).click();
    await page.getByRole('group', { name: 'Where did they hear about you' }).getByRole('button', { name: 'Instagram' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('group', { name: 'When to follow up' }).getByRole('button', { name: 'In 3 days' }).click();
    await page.getByRole('button', { name: /^(Finish|Skip the demo)$/ }).click();

    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]+$/);
    expect(clientRow(phone)).toBe(`prospect|female|1988-02-01|instagram|${istDate(3).iso}`);
  });

  test('a client under 18 cannot be added', async ({ page }) => {
    const name = uniqueName('Riya');
    const phone = clientPhone();
    const year = String(new Date().getFullYear() - 16);
    await whoStep(page, name, phone, { d: '01', m: '01', y: year });
    await expect(page.getByRole('alert').filter({ hasText: 'Clients must be 18 or over.' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('group', { name: 'Prospect or active client' })).toHaveCount(0);
    expect(clientRow(phone)).toBe('');
  });

  test('a number already on the roster is flagged, with a way to their file', async ({ page, context }) => {
    const token = (await context.cookies()).find((c) => c.name === 'inclineyou_token')!.value;
    const existing = uniqueName('Meena');
    const phone = clientPhone();
    await api('/v1/clients', { method: 'POST', token, body: { id: randomUUID(), name: existing, clientType: 'independent', phone } });

    await page.goto('/clients/new');
    await page.locator('#nc-name').fill(uniqueName('Meena'));
    await page.locator('#nc-phone').fill(phone.slice(3));
    await expect(page.getByText(/Already on your roster/)).toBeVisible();
    await expect(page.getByText(existing).first()).toBeVisible();
    await expect(page.getByRole('link', { name: `Open ${existing.split(' ')[0]}'s file` })).toBeVisible();
    await expect(page.getByRole('button', { name: "It's a different person" })).toBeVisible();
  });
});
