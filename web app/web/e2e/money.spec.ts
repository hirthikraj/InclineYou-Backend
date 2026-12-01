/**
 * The money book on a phone: the price list, selling a pack, taking payments, dues, the session charge, Undo, and a
 * client's "I've paid". Works as the coach (e2e/coach.ts), with a client and a pack per test.
 */
import { randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import { api, psql } from './accounts';
import { actAsCoach, createClient, createPack, packagesOf, sellPack, uniqueName, walkIn } from './coach';

test.beforeEach(async ({ context, baseURL }, info) => {
  await actAsCoach(context, info.project.name, baseURL!);
});

async function tokenOf(page: Page): Promise<string> {
  return (await page.context().cookies()).find((c) => c.name === 'inclineyou_token')!.value;
}

/** Pick a <select> option by part of its text (options read "{name} · ₹9,000 · 12 sessions"). */
async function pickOption(page: Page, select: string, text: string): Promise<void> {
  const value = await page.locator(`${select} option`, { hasText: text }).first().getAttribute('value');
  await page.locator(select).selectOption(value!);
}

function packBar(page: Page) {
  return page.getByRole('region', { name: 'The pack in play' });
}

test.describe('money', () => {
  test('a pack is added to the price list', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Ten pack');

    await page.goto('/business/packages');
    await page.getByRole('button', { name: /^New pack$/ }).filter({ visible: true }).first().click();
    await page.locator('#pkx-n').fill('10');
    await page.locator('#pkx-a').fill('8000');
    // In the form: packs from earlier runs on the list read the same.
    await expect(page.getByRole('dialog', { name: 'New pack' }).getByText('₹800 a session')).toBeVisible();
    await page.locator('#pkx-name').fill(name);
    await page.getByRole('button', { name: 'Add pack' }).click();
    await expect(page.getByText(name).first()).toBeVisible();

    const packs = await api<{ items: { name: string; sessions: number; amount: string }[] }>('/v1/packs', { token });
    const made = packs.items.find((p) => p.name === name);
    expect(made?.sessions).toBe(10);
    expect(Number(made?.amount)).toBe(8000);
  });

  test('a pack is sold from the client’s file, and they owe its price', async ({ page }) => {
    const token = await tokenOf(page);
    const clientId = await createClient(token, uniqueName('Asha'));
    const pack = uniqueName('Twelve');
    await createPack(token, pack, 12, 9000);

    await page.goto(`/clients/${clientId}/payments`);
    await page.getByRole('button', { name: 'Sell a pack' }).filter({ visible: true }).first().click();
    const panel = page.getByRole('dialog', { name: 'Sell a pack' });
    await pickOption(page, '#pp-pack', pack);
    await panel.getByRole('button', { name: 'Sell it' }).click();
    await expect(page.getByText('Pack sold')).toBeVisible();

    await expect(packBar(page)).toContainText('12 / 12');
    await expect(packBar(page)).toContainText('₹9,000');
    const [sold] = await packagesOf(token, clientId);
    expect(Number(sold.amountDue)).toBe(9000);
  });

  test('a part payment is taken from the client’s file, and the rest is still owed', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Ravi');
    const clientId = await createClient(token, name);
    await sellPack(token, clientId, await createPack(token, uniqueName('Twelve'), 12, 9000));

    await page.goto(`/clients/${clientId}/payments`);
    await page.getByRole('button', { name: 'Take a payment' }).filter({ visible: true }).first().click();
    await expect(page.locator('#cs-amount')).toHaveValue(/^9,?000/);
    await page.locator('#cs-amount').fill('5000');
    await expect(page.getByText('₹4,000 will still be owed on this pack.')).toBeVisible();
    await page.getByLabel('Paid by').selectOption({ label: 'Cash' });
    await page.getByRole('button', { name: 'Record it' }).click();
    await expect(page.getByText(`₹5,000 from ${name.split(' ')[0]}`)).toBeVisible();

    await expect(packBar(page)).toContainText('₹4,000');
    const [pkg] = await packagesOf(token, clientId);
    expect(Number(pkg.amountPaid)).toBe(5000);
    expect(Number(pkg.amountDue)).toBe(4000);
  });

  test('a payment is recorded from the + button and settles the pack', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Meena');
    const clientId = await createClient(token, name);
    await sellPack(token, clientId, await createPack(token, uniqueName('Eight'), 8, 6400));

    await page.goto('/today');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog').getByRole('link', { name: /Record a payment/ }).click();
    const panel = page.getByRole('dialog', { name: 'Record payment' });
    await expect(panel).toBeVisible();
    await pickOption(page, '#rp-client', name);
    // Their one pack is picked, with what it owes.
    await expect(page.locator('#rp-amount')).toHaveValue(/^6,?400/);
    await panel.getByRole('button', { name: 'Cash', exact: true }).click();
    await panel.getByRole('button', { name: 'Record payment' }).click();
    await expect(panel).toBeHidden();

    const [pkg] = await packagesOf(token, clientId);
    expect(Number(pkg.amountDue)).toBe(0);
    await expect(page.getByText(name).first()).toBeVisible();
  });

  test('marking a session done takes one session off the pack', async ({ page }) => {
    const token = await tokenOf(page);
    const clientId = await createClient(token, uniqueName('Kiran'));
    await sellPack(token, clientId, await createPack(token, uniqueName('Twelve'), 12, 9000));
    const sessionId = await walkIn(token, clientId);

    await page.goto(`/sessions/${sessionId}/finish`);
    await page.getByRole('button', { name: 'Mark the session done' }).click();
    await expect(page.locator('.msg--ok')).toContainText('Marked');

    await page.goto(`/clients/${clientId}/payments`);
    await expect(packBar(page)).toContainText('11 / 12');
    const [pkg] = await packagesOf(token, clientId);
    expect(pkg.sessionsRemaining).toBe(11);
  });

  test('a sale is taken back with Undo', async ({ page }) => {
    const token = await tokenOf(page);
    const clientId = await createClient(token, uniqueName('Divya'));
    const pack = uniqueName('Twelve');
    await createPack(token, pack, 12, 9000);

    await page.goto(`/clients/${clientId}/payments`);
    await page.getByRole('button', { name: 'Sell a pack' }).filter({ visible: true }).first().click();
    await pickOption(page, '#pp-pack', pack);
    await page.getByRole('dialog', { name: 'Sell a pack' }).getByRole('button', { name: 'Sell it' }).click();
    await expect(page.getByText('Pack sold')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();

    await expect(packBar(page)).toHaveCount(0);
    await expect.poll(async () => (await packagesOf(token, clientId)).length).toBe(0);
  });

  test('a client who owes is on the "Who owes you" list', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Arjun');
    const clientId = await createClient(token, name);
    await sellPack(token, clientId, await createPack(token, uniqueName('Five'), 5, 4500));

    await page.goto('/business/payments');
    const owed = page.locator('#owed');
    const row = owed.locator('li', { hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText('₹4,500');
  });

  test('a client’s "I’ve paid" is confirmed into a payment', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Neha');
    const clientId = await createClient(token, name);
    const packageId = await sellPack(token, clientId, await createPack(token, uniqueName('Twelve'), 12, 9000));
    // The client reports ₹3,000 by UPI. Made in the database: a client's own sign-in is the portal's test, not this one.
    // Its own 12-digit UTR: the app refuses a reference it has already recorded ("That reference is already recorded.").
    const utr = String(Date.now()).slice(-9) + String(Math.floor(Math.random() * 1000)).padStart(3, '0');
    psql(`
      INSERT INTO payment_claim (id, tenant_id, trainer_id, client_id, package_id, amount, currency, paid_on, reference, collector)
      SELECT '${randomUUID()}', c.tenant_id, c.trainer_id, c.id, '${packageId}', 3000, 'INR', current_date, '${utr}', 'trainer'
      FROM client c WHERE c.id = '${clientId}';
    `);

    await page.goto('/business');
    const queue = page.locator('#to-confirm');
    const row = queue.locator('li, .clq__row', { hasText: name }).first();
    await expect(row).toContainText('₹3,000');
    await row.getByRole('button', { name: 'Confirm', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: new RegExp(`^Confirm ${name}`) });
    await sheet.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByText(`₹3,000 confirmed from ${name}`)).toBeVisible();

    const [pkg] = await packagesOf(token, clientId);
    expect(Number(pkg.amountPaid)).toBe(3000);
    expect(Number(pkg.amountDue)).toBe(6000);
  });
});
