/**
 * The client's side on a phone: the invite (the client's first entry and their consent), signing in again, the paused and
 * removed walls, and "I've paid". The trainer is the coach (e2e/coach.ts); each test invites a client with a number of
 * its own and opens the client's pages in a browser of their own — no trainer cookie in it.
 */
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';

import { FIXED_CODE, api, national, psql } from './accounts';
import {
  acceptInvite, actAsClient, actAsCoach, coachToken, createPack, deliveredSession, invitedClient, sellPack,
} from './coach';

/** The client's own phone: a fresh browser with the project's screen, and nobody signed in. */
async function clientPhoneBrowser(browser: Browser, info: TestInfo) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, timezoneId } = info.project.use;
  const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, timezoneId });
  return { context, page: await context.newPage() };
}

/** Fill the invite page: date of birth, the privacy notice and the fit-to-train terms. */
async function fillInvite(page: Page, dob: { d: string; m: string; y: string }): Promise<void> {
  await page.getByRole('textbox', { name: 'Your date of birth, day' }).fill(dob.d);
  await page.getByRole('textbox', { name: 'Your date of birth, month' }).fill(dob.m);
  await page.getByRole('textbox', { name: 'Your date of birth, year' }).fill(dob.y);
  await page.getByRole('checkbox', { name: /^I’ve read what .+ can see, and I agree to the privacy notice/ }).check();
  await page.getByRole('checkbox', { name: /^I’m fit to take part in exercise/ }).check();
}

test.describe('client invite and portal', () => {
  test('a client invited from their file accepts on their own phone and lands in the portal', async ({ browser, context, baseURL }, info) => {
    const token = coachToken(info.project.name);
    const invite = await invitedClient(token, 'Asha');

    // The trainer: client file → Send invite → the WhatsApp message carries the link.
    await actAsCoach(context, info.project.name, baseURL!);
    const trainer = await context.newPage();
    await trainer.goto(`/clients/${invite.clientId}`);
    await trainer.getByRole('button', { name: /^Send (invite|again)$/ }).filter({ visible: true }).first().click();
    const whatsapp = trainer.getByRole('link', { name: 'Open WhatsApp' });
    await expect(whatsapp).toBeVisible();
    const text = new URL((await whatsapp.getAttribute('href'))!).searchParams.get('text')!;
    const link = text.match(/https?:\/\/\S+\/invite\/\S+/)![0];
    expect(new URL(link).searchParams.toString()).toBe('');

    // The client, on their own phone, from the message.
    const client = await clientPhoneBrowser(browser, info);
    const page = client.page;
    await page.goto(link.replace(/^https?:\/\/[^/]+/, ''));
    await fillInvite(page, { d: '15', m: '06', y: '1992' });
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page).toHaveURL(/\/invite\/[^/]+\/verify$/);
    await page.getByTestId('otp-input').fill(FIXED_CODE);
    await page.getByRole('button', { name: 'Let me in' }).click();
    await expect(page).toHaveURL(/\/me\/today$/);
    await expect(page.getByRole('heading', { name: `Hi ${invite.name.split(' ')[0]}` })).toBeVisible();

    // That was their consent.
    const status = psql(`SELECT membership_status || ',' || (training_terms_accepted_at IS NOT NULL) FROM client WHERE id = '${invite.clientId}'`);
    expect(status).toBe('accepted,true');
    await client.context.close();
  });

  test('a date of birth under 18 is refused, and no code is sent', async ({ browser }, info) => {
    const invite = await invitedClient(coachToken(info.project.name), 'Riya');
    const { context, page } = await clientPhoneBrowser(browser, info);
    await page.goto(`/invite/${invite.token}`);
    const year = String(new Date().getFullYear() - 16);
    await fillInvite(page, { d: '01', m: '01', y: year });
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(page.getByText('This isn’t available for you. Please talk to your trainer.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/invite/${invite.token}$`));
    expect(psql(`SELECT count(*) FROM otp_request WHERE phone = '${invite.phone}'`)).toBe('0');
    await context.close();
  });

  test('"This isn’t for me" declines the invite, and the link stops working', async ({ browser }, info) => {
    const invite = await invitedClient(coachToken(info.project.name), 'Kabir');
    const { context, page } = await clientPhoneBrowser(browser, info);
    await page.goto(`/invite/${invite.token}`);
    await page.getByRole('button', { name: 'This isn’t for me' }).click();
    await page.getByRole('group', { name: 'Decline this invite' }).getByRole('button', { name: 'Yes, decline' }).click();
    await expect(page.getByText(/will know/)).toBeVisible();

    await page.goto(`/invite/${invite.token}`);
    await expect(page.getByText('This link isn’t working any more')).toBeVisible();
    await context.close();
  });

  test('a client who has joined signs in again on the ordinary sign-in page and lands in the portal', async ({ browser }, info) => {
    const invite = await invitedClient(coachToken(info.project.name), 'Meera');
    await acceptInvite(invite);
    // Accepting spent a code on this number a moment ago; forget it, so the resend wait is not what this test measures.
    psql(`DELETE FROM otp_request WHERE phone = '${invite.phone}'`);

    const { context, page } = await clientPhoneBrowser(browser, info);
    await page.goto('/sign-in');
    await page.getByTestId('phone-input').fill(national(invite.phone));
    await page.getByTestId('send-code').click();
    await expect(page).toHaveURL(/\/sign-in\/verify$/);
    await page.getByTestId('otp-input').fill(FIXED_CODE);
    await expect(page).toHaveURL(/\/me\/today$/);
    await expect(page.getByRole('heading', { name: `Hi ${invite.name.split(' ')[0]}` })).toBeVisible();
    await context.close();
  });

  test('once a client has accepted, the two-session consent limit is lifted', async ({ page, context, baseURL }, info) => {
    const token = coachToken(info.project.name);
    const invite = await invitedClient(token, 'Divya');
    await acceptInvite(invite);
    await deliveredSession(token, invite.clientId, -3 * 24 * 60);
    await deliveredSession(token, invite.clientId, -2 * 24 * 60);

    await actAsCoach(context, info.project.name, baseURL!);
    await page.goto('/sessions/new');
    await page.locator('.lrow', { hasText: invite.name }).getByRole('button', { name: 'Log', exact: true }).click();
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]+\/log$/);
  });

  test('a client paused by their trainer sees the paused wall on their next step', async ({ browser, baseURL }, info) => {
    const token = coachToken(info.project.name);
    const invite = await invitedClient(token, 'Nikhil');
    const { context, page } = await clientPhoneBrowser(browser, info);
    await actAsClient(context, await acceptInvite(invite), baseURL!);
    await page.goto('/me/today');
    await expect(page.getByRole('heading', { name: `Hi ${invite.name.split(' ')[0]}` })).toBeVisible();

    await api(`/v1/clients/${invite.clientId}/pause`, { method: 'POST', token, body: {} });
    await page.reload();
    await expect(page).toHaveURL(/\/sign-in\/paused$/);
    await expect(page.getByRole('heading', { name: 'Your training is on hold' })).toBeVisible();
    await context.close();
  });

  test('a client their trainer archived sees that the arrangement has ended', async ({ browser, baseURL }, info) => {
    const token = coachToken(info.project.name);
    const invite = await invitedClient(token, 'Farah');
    const { context, page } = await clientPhoneBrowser(browser, info);
    await actAsClient(context, await acceptInvite(invite), baseURL!);
    await page.goto('/me/today');
    await expect(page.getByRole('heading', { name: `Hi ${invite.name.split(' ')[0]}` })).toBeVisible();

    await api(`/v1/clients/${invite.clientId}/archive`, { method: 'POST', token, body: { reason: 'moved_away' } });
    await page.reload();
    await expect(page).toHaveURL(/\/sign-in\/removed$/);
    await expect(page.getByRole('heading', { name: /ended this arrangement$/ })).toBeVisible();
    await context.close();
  });

  test('a client reports a payment from the portal, and it reaches their trainer to confirm', async ({ browser, baseURL }, info) => {
    const token = coachToken(info.project.name);
    const invite = await invitedClient(token, 'Rohan');
    const clientToken = await acceptInvite(invite);
    await sellPack(token, invite.clientId, await createPack(token, `Pack for ${invite.name}`, 12, 9000));

    const { context, page } = await clientPhoneBrowser(browser, info);
    await actAsClient(context, clientToken, baseURL!);
    await page.goto('/me/today');
    await page.getByRole('link', { name: 'I’ve paid' }).or(page.getByRole('button', { name: 'I’ve paid' })).first().click();
    await expect(page).toHaveURL(/\/me\/payments/);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('spinbutton', { name: /Amount you paid/ }).or(dialog.getByRole('textbox', { name: /Amount you paid/ })).first().fill('2000');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Sent to your trainer')).toBeVisible();

    const claims = await api<{ items: { amount: string; status: string }[] }>(`/v1/payment-claims?status=open&clientId=${invite.clientId}`, { token });
    expect(claims.items.map((c) => Number(c.amount))).toEqual([2000]);
    await context.close();
  });
});
