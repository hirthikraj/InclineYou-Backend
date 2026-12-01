/**
 * Schedule on a phone: book from the + button (with the "No pack" warning and "Make it single"), Undo a booking, move a
 * session into a free gap, cancel and reopen, and a same-client clash refused. Works as the coach (e2e/coach.ts), who
 * works 06:00–22:00 every day (global-setup.ts), with a client per test.
 */
import { expect, test, type Page } from '@playwright/test';

import { api, freshTrainer, psql } from './accounts';
import { actAsTrainer, bookAt, createClient, istAt, istDate, uniqueName } from './coach';

// A trainer of each test's own, working 06:00–22:00 every day: the shared coach's diary fills up run after run (every
// test books tomorrow), and a full day draws the booking panel differently.
test.beforeEach(async ({ context, baseURL }) => {
  const { token } = await freshTrainer();
  await api('/v1/working-hours', {
    method: 'PATCH',
    token,
    body: { days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, windows: [{ start: '06:00', end: '22:00' }] })) },
  });
  await actAsTrainer(context, token, baseURL!);
});

async function tokenOf(page: Page): Promise<string> {
  return (await page.context().cookies()).find((c) => c.name === 'inclineyou_token')!.value;
}

/** The client's live sessions, oldest first: status and IST wall time ("2026-12-02 07:30"). A deleted one (Undo) is a
 *  soft delete — `deleted_at` set, the row kept — so it is left out. */
function sessionsOf(clientId: string): { status: string; at: string }[] {
  const out = psql(`SELECT status || '|' || to_char(scheduled_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI')
                    FROM scheduled_session WHERE client_id = '${clientId}' AND deleted_at IS NULL ORDER BY scheduled_at`);
  return out ? out.split('\n').map((l) => { const [status, at] = l.split('|'); return { status, at }; }) : [];
}

/** Booking panel, step 1 → 2: find the client, then put them on tomorrow at the typed time. */
async function startBooking(page: Page, client: string, hh: string, mm: string, ampm: 'AM' | 'PM'): Promise<void> {
  await page.goto('/today');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('dialog').getByRole('link', { name: /Book a session/ }).click();
  const choose = page.getByRole('region', { name: 'New session, choose a client' });
  await choose.getByRole('searchbox', { name: 'Search the roster' }).or(choose.getByRole('textbox', { name: 'Search the roster' })).first().fill(client.split(' ').at(-1)!);
  await choose.getByRole('option', { name: new RegExp(`^${client}`) }).click();

  const panel = page.getByRole('region', { name: /^New session, / });
  const tomorrow = istDate(1);
  const day = Number(tomorrow.iso.slice(8));
  await panel.getByRole('radiogroup', { name: 'Day' }).getByRole('radio', { name: new RegExp(`^${tomorrow.short} ${day}\\b`) }).click();
  // A day with open times offers them and puts "Another time" behind a button; a full day shows the time field at once.
  const hour = panel.getByRole('textbox', { name: 'Starts, hour' });
  const another = panel.getByRole('button', { name: 'Another time' });
  await expect(hour.or(another).first()).toBeVisible();
  if (await another.isVisible()) await another.click();
  // Typed key by key: the field takes no fill() (every insertion is cancelled and folded into its own buffer), and the
  // hour moves focus on to the minute by itself once it is whole.
  await panel.getByRole('textbox', { name: 'Starts, hour' }).click();
  await page.keyboard.type(hh);
  await panel.getByRole('textbox', { name: 'Starts, minute' }).click();
  await page.keyboard.type(mm);
  await panel.getByRole('combobox', { name: 'Starts, morning or afternoon' }).selectOption(ampm);
}

test.describe('schedule', () => {
  test('a session is booked from the + button for tomorrow, with a warning that no pack covers it', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Asha');
    const clientId = await createClient(token, name);

    await startBooking(page, name, '07', '30', 'AM');
    const panel = page.getByRole('region', { name: /^New session, / });
    await expect(panel.getByText('No pack', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: /^Book (session|anyway)$/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Booked' })).toContainText(name);

    expect(sessionsOf(clientId)).toEqual([{ status: 'scheduled', at: `${istDate(1).iso} 07:30` }]);
  });

  test('a typed time keeps both digits of the hour and the minute', async ({ page }) => {
    // Until 1 Dec 2026 the time field kept only the first digit of a two-digit minute (7:30 was booked as 7:03) and of
    // an hour of 10–12 (components/shell/TimeField.tsx).
    const token = await tokenOf(page);
    const name = uniqueName('Sana');
    const clientId = await createClient(token, name);

    await startBooking(page, name, '11', '45', 'AM');
    await page.getByRole('region', { name: /^New session, / }).getByRole('button', { name: /^Book (session|anyway)$/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Booked' })).toContainText('11:45 AM');
    expect(sessionsOf(clientId)).toEqual([{ status: 'scheduled', at: `${istDate(1).iso} 11:45` }]);
  });

  test('"Make it single" books the session sold on its own, owed on the day', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Ravi');
    const clientId = await createClient(token, name);

    await startBooking(page, name, '08', '00', 'AM');
    const panel = page.getByRole('region', { name: /^New session, / });
    await panel.getByRole('button', { name: /^Make it single/ }).click();
    const price = panel.getByRole('textbox', { name: /^Price/ });
    await price.fill('800');
    await panel.getByRole('button', { name: /^Book (session|anyway)$/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Booked' })).toContainText('owes ₹800');

    const sale = psql(`SELECT p.amount || '|' || p.due_date FROM package p JOIN scheduled_session s ON s.id = p.session_id
                       WHERE s.client_id = '${clientId}'`);
    expect(sale).toBe(`800.00|${istDate(1).iso}`);
  });

  test('a booking is taken back with Undo', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Meena');
    const clientId = await createClient(token, name);

    await startBooking(page, name, '09', '00', 'AM');
    await page.getByRole('region', { name: /^New session, / }).getByRole('button', { name: /^Book (session|anyway)$/ }).click();
    const toast = page.getByRole('status').filter({ hasText: 'Booked' });
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => sessionsOf(clientId).length).toBe(0);
  });

  test('a session is moved into a free gap on the day view, and saved', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Kiran');
    const clientId = await createClient(token, name);
    await bookAt(token, clientId, istAt(1, 10));

    await page.goto(`/schedule?view=day&d=${istDate(1).iso}`);
    await page.getByRole('button', { name: new RegExp(`^${name}, 10:00 AM`) }).click();
    await page.getByRole('region', { name: new RegExp(`^${name}, `) }).getByRole('button', { name: 'Move this session' }).click();
    await expect(page.getByText(/tap or click where it should go/)).toBeVisible();
    // A free hour later in the day: the last gap is always after everybody's morning bookings.
    await page.getByRole('button', { name: /free · .+\. Tap to book\.$/ }).last().click();
    await page.getByRole('button', { name: 'Save now' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Moved' }).first()).toContainText(name);

    const [moved] = sessionsOf(clientId);
    expect(moved.status).toBe('scheduled');
    expect(moved.at).not.toBe(`${istDate(1).iso} 10:00`);
  });

  /** Open a booked session on tomorrow's day view and cancel it, through the footer's two-step confirm. */
  async function cancelFromPanel(page: Page, name: string, time: string) {
    await page.goto(`/schedule?view=day&d=${istDate(1).iso}`);
    await page.getByRole('button', { name: new RegExp(`^${name}, ${time}`) }).click();
    const panel = page.getByRole('region', { name: new RegExp(`^${name}, `) });
    await panel.getByRole('button', { name: 'Cancel session' }).click();
    // The confirm repeats the footer's label; its button is the danger one.
    await panel.locator('.btn--danger', { hasText: 'Cancel session' }).click();
    const toast = page.getByRole('status').filter({ hasText: 'Session cancelled' });
    await expect(toast).toBeVisible();
    return toast;
  }

  test('a session cancelled from its panel leaves the day', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Divya');
    const clientId = await createClient(token, name);
    await bookAt(token, clientId, istAt(1, 11));

    await cancelFromPanel(page, name, '11:00 AM');
    await expect.poll(() => sessionsOf(clientId)[0].status).toBe('cancelled');
    await expect(page.getByRole('button', { name: new RegExp(`^${name}, 11:00 AM`) })).toHaveCount(0);
  });

  test('a cancelled session is put back with the toast’s Reopen', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Farah');
    const clientId = await createClient(token, name);
    await bookAt(token, clientId, istAt(1, 15));

    // The toast lasts five seconds: Reopen at once, as a trainer who tapped the wrong session would.
    const toast = await cancelFromPanel(page, name, '3:00 PM');
    await toast.getByRole('button', { name: 'Reopen' }).click();
    await expect.poll(() => sessionsOf(clientId)[0].status).toBe('scheduled');
  });

  test('a second session for the same client at the same time is refused', async ({ page }) => {
    const token = await tokenOf(page);
    const name = uniqueName('Arjun');
    const clientId = await createClient(token, name);
    await bookAt(token, clientId, istAt(1, 12));

    await startBooking(page, name, '12', '00', 'PM');
    await page.getByRole('region', { name: /^New session, / }).getByRole('button', { name: /^Book (session|anyway)$/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'already has a session' })).toBeVisible();
    expect(sessionsOf(clientId)).toHaveLength(1);
  });
});
