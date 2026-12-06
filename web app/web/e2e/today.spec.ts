/**
 * Today's "Needs you today" queue on a phone: a client who owes, the Remind that drafts their WhatsApp message, a client
 * who missed two sessions, and Dismiss. Each test is a trainer of its own (freshTrainer), so the queue holds only the
 * client the test is about.
 */
import { randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import { api, freshTrainer, psql } from './accounts';
import { actAsTrainer, createPack, istAt, bookAt, sellPack, uniqueName, clientPhone } from './coach';

async function clientWithPhone(token: string, first: string): Promise<{ id: string; name: string; phone: string }> {
  const id = randomUUID();
  const name = uniqueName(first);
  const phone = clientPhone();
  await api('/v1/clients', { method: 'POST', token, body: { id, name, clientType: 'independent', phone } });
  return { id, name, phone };
}

/** The client's row in "Needs you today" — one row per client, a table row even on a phone. */
function rowOf(page: Page, name: string) {
  return page.getByRole('row', { name: new RegExp(`^${name} `) });
}

test.describe('today’s queue', () => {
  test('a client who owes is raised, and Remind drafts their WhatsApp message with the amount', async ({ page, context, baseURL }) => {
    test.slow();
    const { token } = await freshTrainer();
    await actAsTrainer(context, token, baseURL!);
    const client = await clientWithPhone(token, 'Meera');
    await sellPack(token, client.id, await createPack(token, '12 sessions', 12, 6000));

    await page.goto('/today');
    const row = rowOf(page, client.name);
    await expect(row).toContainText('₹6,000 due · raised today');
    await row.getByRole('button', { name: 'Remind' }).click();
    // Held ten seconds, with an Undo, before anything is drafted; then WhatsApp opens in a new window with the message.
    await expect(page.getByText(/is told in \d+s/)).toBeVisible();
    // `window.open(…, 'noopener')`: the new window is the context's, not this page's popup.
    const opened = context.waitForEvent('page', { timeout: 20_000 });
    await expect.poll(() => psql(`SELECT count(*) FROM nudge_log WHERE client_id = '${client.id}'`), { timeout: 20_000 }).toBe('1');
    const whatsapp = await opened;
    const href = new URL(whatsapp.url());
    await whatsapp.close();
    expect(href.hostname).toBe('api.whatsapp.com');
    expect(href.searchParams.get('phone')).toBe(client.phone.slice(1));
    expect(href.searchParams.get('text')).toContain(`Hi ${client.name.split(' ')[0]}, gentle reminder on the pending ₹6,000`);
  });

  test('a client who missed their last two sessions is raised with a check-in', async ({ page, context, baseURL }) => {
    const { token } = await freshTrainer();
    await actAsTrainer(context, token, baseURL!);
    const client = await clientWithPhone(token, 'Kabir');
    for (const days of [-3, -2]) {
      const id = await bookAt(token, client.id, istAt(days, 7));
      await api(`/v1/sessions/${id}/no-show`, { method: 'POST', token, body: { charge: false } });
    }

    await page.goto('/today');
    const row = rowOf(page, client.name);
    await expect(row).toContainText('Missed the last 2 sessions');
    await expect(row.getByRole('button', { name: 'Check in' })).toBeVisible();
  });

  test('Dismiss stops raising a row, and it stays gone after a reload', async ({ page, context, baseURL }) => {
    const { token } = await freshTrainer();
    await actAsTrainer(context, token, baseURL!);
    const client = await clientWithPhone(token, 'Tara');
    await sellPack(token, client.id, await createPack(token, '12 sessions', 12, 6000));

    await page.goto('/today');
    await expect(rowOf(page, client.name)).toContainText('₹6,000 due');
    // Snooze and Dismiss moved into the row's actions menu (Today revamp).
    await page.getByRole('button', { name: `Actions for ${client.name}` }).click();
    await page.getByRole('menuitem', { name: 'Dismiss', exact: true }).click();
    await expect(page.getByText(/^Dismissed: this will not be raised again/)).toBeVisible();

    await page.reload();
    // The money line is gone. The row itself may stay for the client's other card (their invite, not yet sent).
    await expect(page.getByText('₹6,000 due')).toHaveCount(0);
    await expect(page.getByText(/row(s)? (is|are) silenced/)).toBeVisible();
  });
});
