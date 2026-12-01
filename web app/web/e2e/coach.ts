/**
 * The feature tests' trainer ("coach", slot 8) and the data they set up through the API.
 *
 * The browser is handed the coach's saved session instead of signing in on the screen: sign-in has tests of its own
 * (sign-in.spec.ts), and a dozen tests signing one number in at once would sit out each other's 30-second resend wait.
 * Each test makes its own client with a unique name, so tests never share a diary row and can run in parallel.
 */
import { randomUUID } from 'node:crypto';

import type { BrowserContext } from '@playwright/test';

import { FIXED_CODE, api, phoneFor, projectNumber, savedToken } from './accounts';

export function coachToken(projectName: string): string {
  return savedToken(phoneFor(projectNumber(projectName), 'coach'));
}

/** Put the coach's session in the browser, as a sign-in would (lib/auth/session.ts: setToken). */
export async function actAsCoach(context: BrowserContext, projectName: string, baseURL: string): Promise<string> {
  const token = coachToken(projectName);
  await actAsTrainer(context, token, baseURL);
  return token;
}

/** Put any trainer's session in the browser. */
export async function actAsTrainer(context: BrowserContext, token: string, baseURL: string): Promise<void> {
  const { hostname, protocol } = new URL(baseURL);
  const base = { domain: hostname, path: '/', httpOnly: true, secure: protocol === 'https:' || hostname === 'localhost', sameSite: 'Lax' as const };
  await context.addCookies([
    { ...base, name: 'inclineyou_token', value: token },
    { ...base, name: 'inclineyou_role', value: 'trainer' },
  ]);
}

/** A name nobody else's test uses, so a row can be found by it. */
export function uniqueName(first: string): string {
  return `${first} E2E ${randomUUID().slice(0, 6)}`;
}

export async function createClient(token: string, name: string): Promise<string> {
  const id = randomUUID();
  await api('/v1/clients', { method: 'POST', token, body: { id, name, clientType: 'independent' } });
  return id;
}

/** A booking at a whole minute, `minutesFromNow` away (negative = in the past). */
export async function book(token: string, clientId: string, minutesFromNow: number): Promise<string> {
  return bookAt(token, clientId, Math.floor((Date.now() + minutesFromNow * 60_000) / 60_000) * 60_000);
}

/** A booking at an exact moment (epoch ms, a whole minute). */
export async function bookAt(token: string, clientId: string, at: number): Promise<string> {
  const id = randomUUID();
  await api('/v1/sessions', { method: 'POST', token, body: { id, clientId, scheduledAt: at, durationMinutes: 60 } });
  return id;
}

/** `hh:mm` India time, `days` from today, as epoch ms. */
export function istAt(days: number, hh: number, mm = 0): number {
  return new Date(`${istDate(days).iso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`).getTime();
}

/** A booking that was started and marked done — a delivered session. */
export async function deliveredSession(token: string, clientId: string, minutesFromNow: number): Promise<string> {
  const id = await book(token, clientId, minutesFromNow);
  await api(`/v1/sessions/${id}/start`, { method: 'POST', token, body: { startedAt: null } });
  await api(`/v1/sessions/${id}/done`, { method: 'POST', token, body: {} });
  return id;
}

/** Book now and open the log, in one write — what the picker's "Log" does. */
export async function walkIn(token: string, clientId: string): Promise<string> {
  const id = randomUUID();
  await api('/v1/sessions/walk-in', { method: 'POST', token, body: { id, clientId } });
  return id;
}

/* ───────────────────────────────────────────────────────────── programs ── */

/** A date in the workspace's zone (Asia/Kolkata), `days` from today. */
export function istDate(days = 0): { iso: string; isoWeekday: number; short: string } {
  const d = new Date(Date.now() + days * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
    .formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const short = get('weekday'); // Mon … Sun
  return { iso: `${get('year')}-${get('month')}-${get('day')}`, isoWeekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(short) + 1, short };
}

export async function exerciseId(token: string, name: string): Promise<string> {
  const res = await api<{ items: { id: string; name: string }[] }>(`/v1/exercises?q=${encodeURIComponent(name)}&limit=10`, { token });
  const hit = res.items.find((e) => e.name === name);
  if (!hit) throw new Error(`No exercise called ${name} in the library`);
  return hit.id;
}

/** A template with one workout per day, each with `sets` planned sets of load × reps of one exercise. */
export async function createTemplate(
  token: string,
  opts: { name: string; days?: number; weeks?: number; exercise?: string; load?: number; reps?: number; sets?: number },
): Promise<string> {
  const id = randomUUID();
  const days = opts.days ?? 1;
  const exId = await exerciseId(token, opts.exercise ?? 'Barbell bench press');
  const sets = Array.from({ length: opts.sets ?? 2 }, () => ({
    loadKind: 'weight', loadValue: opts.load ?? 40, effortKind: 'reps', effortValue: opts.reps ?? 10, restSeconds: 90,
  }));
  const workouts = Array.from({ length: days }, (_, i) => ({ name: `Day ${i + 1} work`, week: 1, day: i + 1, exercises: [{ exerciseId: exId, sets }] }));
  await api('/v1/programs', { method: 'POST', token, body: { id, name: opts.name, weeks: opts.weeks ?? 4, days, workouts } });
  return id;
}

export async function applyTemplate(token: string, templateId: string, clientId: string, startDate = istDate().iso): Promise<string> {
  const id = randomUUID();
  await api(`/v1/programs/${templateId}/apply`, { method: 'POST', token, body: { id, clientId, startDate } });
  return id;
}

/* ──────────────────────────────────────────────────────────────── money ── */

export type PackageWire = { id: string; name: string; sessionsTotal: number | null; sessionsRemaining: number | null; amount: string; amountPaid: string; amountDue: string; status: string };

/** A pack on the coach's price list: `sessions` sessions for `amount` rupees, no expiry. */
export async function createPack(token: string, name: string, sessions = 12, amount = 9000): Promise<string> {
  const id = randomUUID();
  await api('/v1/packs', {
    method: 'POST',
    token,
    body: { id, name, service: 'floor', basis: 'sessions', sessions, validityDays: null, amount: amount.toFixed(2), owner: 'trainer' },
  });
  return id;
}

/** Sell a pack from the price list to a client. Answers the package id. */
export async function sellPack(token: string, clientId: string, packId: string): Promise<string> {
  const id = randomUUID();
  await api(`/v1/clients/${clientId}/packages`, { method: 'POST', token, body: { id, packId } });
  return id;
}

export async function packagesOf(token: string, clientId: string): Promise<PackageWire[]> {
  return (await api<{ items: PackageWire[] }>(`/v1/packages?clientId=${clientId}`, { token })).items;
}

/* ─────────────────────────────────────────────────────────────── portal ── */

/**
 * A client number nobody else's test uses: +91 7 then nine random digits. Clients are never on the allowlist (their
 * trainer's invite is the allowance), and a number of its own means no test sits out another's resend wait.
 */
export function clientPhone(): string {
  return '+917' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
}

export type Invite = { clientId: string; name: string; phone: string; token: string; link: string };

/** A client with a phone, and an invite for them. The raw token is only ever in this response. */
export async function invitedClient(token: string, first: string): Promise<Invite> {
  const id = randomUUID();
  const name = uniqueName(first);
  const phone = clientPhone();
  await api('/v1/clients', { method: 'POST', token, body: { id, name, clientType: 'independent', phone } });
  const res = await api<{ link: string }>(`/v1/clients/${id}/invites`, { method: 'POST', token });
  return { clientId: id, name, phone, link: res.link, token: res.link.split('/invite/')[1] };
}

/** Accept an invite as the client would (code to their number, then "Let me in"). Answers the client's session token. */
export async function acceptInvite(invite: Invite, dateOfBirth = '1990-01-01'): Promise<string> {
  const card = await api<{ policyVersion: string }>(`/v1/invites/${invite.token}`);
  const { requestId } = await api<{ requestId: string }>(`/v1/invites/${invite.token}/code`, {
    method: 'POST',
    body: { dateOfBirth, policyVersion: card.policyVersion },
  });
  const accepted = await api<{ token: string }>(`/v1/invites/${invite.token}/accept`, {
    method: 'POST',
    body: { requestId, otp: FIXED_CODE, dateOfBirth, policyVersion: card.policyVersion, whatsappReminders: false, trainingTerms: true },
  });
  return accepted.token;
}

/** Put a client's session in the browser, as accepting or signing in would. */
export async function actAsClient(context: BrowserContext, clientToken: string, baseURL: string): Promise<void> {
  const { hostname } = new URL(baseURL);
  const base = { domain: hostname, path: '/', httpOnly: true, secure: true, sameSite: 'Lax' as const };
  await context.addCookies([
    { ...base, name: 'inclineyou_token', value: clientToken },
    { ...base, name: 'inclineyou_role', value: 'client' },
  ]);
}
