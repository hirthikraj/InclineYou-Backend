/**
 * Assessments, both sides: the trainer schedules the weekly check-in for a client on the portal, the client fills it in
 * on their phone and hands it in, and the trainer marks it reviewed. Works as the coach (e2e/coach.ts).
 */
import { expect, test, type Browser, type TestInfo } from '@playwright/test';

import { api } from './accounts';
import { acceptInvite, actAsClient, actAsCoach, coachToken, invitedClient } from './coach';

async function weeklyTemplate(token: string): Promise<string> {
  // Harmless to repeat: the product's weekly check-in exists once per trainer.
  const t = await api<{ id: string }>('/v1/assessment-templates', { method: 'POST', token, body: { systemKey: 'weekly_check_in' } });
  return t.id;
}

async function clientBrowser(browser: Browser, info: TestInfo, clientToken: string) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, timezoneId } = info.project.use;
  const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, timezoneId });
  await actAsClient(context, clientToken, baseURL!);
  return { context, page: await context.newPage() };
}

type AssessmentRow = { id: string; clientId: string; sentAt: string | null; completedAt: string | null; reviewedAt: string | null };

async function assessmentsOf(token: string, clientId: string): Promise<AssessmentRow[]> {
  return (await api<{ items: AssessmentRow[] }>(`/v1/assessments?clientId=${clientId}`, { token })).items;
}

test.describe('assessments', () => {
  test('the trainer sends the weekly check-in, the client hands it in on their phone, the trainer marks it reviewed', async ({ page, context, browser, baseURL }, info) => {
    test.slow();
    const token = coachToken(info.project.name);
    await weeklyTemplate(token);
    const invite = await invitedClient(token, 'Isha');
    const clientToken = await acceptInvite(invite);

    // Trainer: the client's Assessments tab → Schedule an assessment → once, sent to them on the portal.
    await actAsCoach(context, info.project.name, baseURL!);
    await page.goto(`/clients/${invite.clientId}/assessments`);
    // "Schedule the first assessment" while the client has none.
    await page.getByRole('button', { name: /^Schedule (an|the first) assessment$/ }).filter({ visible: true }).first().click();
    const dialog = page.getByRole('dialog');
    const pick = dialog.getByRole('combobox', { name: 'Assessment' });
    const weekly = await pick.locator('option', { hasText: 'Weekly check-in' }).first().getAttribute('value');
    await pick.selectOption(weekly!);
    await expect(dialog.getByRole('switch', { name: /^Send it to .+ on the portal/ })).toBeChecked();
    await dialog.getByRole('button', { name: 'Schedule it' }).click();
    await expect.poll(async () => (await assessmentsOf(token, invite.clientId)).filter((a) => a.sentAt).length).toBe(1);

    // Client, on their own phone: Progress → Assessments → fill it in → hand it in.
    const client = await clientBrowser(browser, info, clientToken);
    await client.page.goto('/me/progress/assessments');
    await client.page.getByRole('link', { name: /^(Fill it in|Start with)/ }).or(client.page.getByRole('button', { name: /^(Fill it in|Start with)/ })).first().click();
    await expect(client.page).toHaveURL(/\/me\/assessments\/[0-9a-f-]+$/);
    await client.page.getByRole('textbox', { name: /Body weight/ }).fill('72.5');
    await client.page.getByRole('button', { name: '4', exact: true }).click();
    await client.page.getByRole('textbox', { name: /Anything you want your trainer to know/ }).fill('Knee felt fine this week.');
    await client.page.getByRole('button', { name: /^Hand it in to / }).click();
    await expect.poll(async () => (await assessmentsOf(token, invite.clientId))[0]?.completedAt).not.toBeNull();
    await client.context.close();

    // Trainer: it waits under To review; open it and mark it reviewed.
    const [done] = await assessmentsOf(token, invite.clientId);
    await page.goto(`/clients/assessments/${done.id}`);
    // "This check-in: 72.5 kg" — under the phone's Measurements cards, and under the desk's measurement table.
    await expect(page.getByRole('main').getByRole('definition').filter({ hasText: /^72\.5 kg$/ }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Knee felt fine this week.')).toBeVisible();
    await page.getByRole('button', { name: 'Mark as reviewed' }).click();
    await expect.poll(async () => (await assessmentsOf(token, invite.clientId))[0]?.reviewedAt).not.toBeNull();
  });

  test('an assessment cannot be scheduled for a client who has not consented', async ({ page, context, baseURL }, info) => {
    const token = coachToken(info.project.name);
    const templateId = await weeklyTemplate(token);
    const invite = await invitedClient(token, 'Neel');   // invited, never accepted
    await actAsCoach(context, info.project.name, baseURL!);

    const res = await fetch(`${process.env.E2E_API_URL ?? 'http://localhost:18080'}/v1/assessments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-InclineYou-Client': 'web', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: crypto.randomUUID(), clientId: invite.clientId, templateId, dueOn: new Date().toISOString().slice(0, 10) }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('CONSENT_REQUIRED');
    void page;
  });
});
