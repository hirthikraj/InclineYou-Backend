/**
 * The test accounts (e2e/test-accounts.sql) and the stack's fixed code. One number per test per browser project:
 * `+9190000` · project (1 = Pixel 7, 2 = iPhone 14, 3 = desktop) · a four-digit slot. A number is never shared between two tests, so
 * no test can trip another's resend wait or lock.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Keep in step with OTP_FIXED_CODE in e2e/docker-compose.e2e.yml. */
export const FIXED_CODE = process.env.E2E_OTP_CODE ?? '246810';
/** A code the fixed sender never answers. */
export const WRONG_CODE = FIXED_CODE === '000000' ? '111111' : '000000';

export const API_URL = process.env.E2E_API_URL ?? 'http://localhost:18080';

export const SLOTS = {
  login: 1,
  wrongCode: 2,
  resend: 3,
  stayIn: 4,
  signOut: 5,
  revokedLive: 6,
  paused: 7,
  /** The trainer the feature tests (session logging, …) work as. Never signs in through the screen: see e2e/coach.ts. */
  coach: 8,
  admin: 99,
} as const;
export type Slot = keyof typeof SLOTS;

/** The slots global-setup.ts opens a finished trainer account on. */
export const TRAINER_SLOTS: Slot[] = ['login', 'wrongCode', 'resend', 'stayIn', 'signOut', 'revokedLive', 'paused', 'coach', 'admin'];

export const PROJECTS = [1, 2, 3] as const;

export function projectNumber(projectName: string): 1 | 2 | 3 {
  return projectName.startsWith('iphone') ? 2 : projectName === 'desktop' ? 3 : 1;
}

export function phoneFor(project: number, slot: Slot): string {
  return `+9190000${project}${String(SLOTS[slot]).padStart(4, '0')}`;
}

/** Never listed: the stranger. */
export function strangerPhone(project: number): string {
  return `+91900009${project}001`;
}

/** What a trainer types after the fixed +91. */
export function national(phone: string): string {
  return phone.slice(3);
}

/** Session tokens global-setup.ts saved, by phone. Only the admins' are read (to pause somebody mid-session). */
export const TOKENS_FILE = path.join(__dirname, '.auth', 'tokens.json');

export function savedToken(phone: string): string {
  const tokens = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8')) as Record<string, string>;
  const token = tokens[phone];
  if (!token) throw new Error(`No saved token for ${phone}: run the full suite so global-setup.ts runs first.`);
  return token;
}

/** A call straight to the e2e stack's API, as the web's server would make it. */
export async function api<T = unknown>(
  route: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(API_URL + route, {
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-InclineYou-Client': 'web',
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${route} → ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

/**
 * SQL straight into the e2e stack's database (`docker compose exec`), for setup no screen or route can make — the test
 * accounts, and a client's "I've paid" without signing a client in. Set E2E_PSQL to any command that reads SQL on stdin
 * (CI's Postgres service, say) to point it elsewhere. Answers psql's unaligned, tuples-only output.
 */
export function psql(sql: string): string {
  const cmd =
    process.env.E2E_PSQL ??
    'docker compose -f e2e/docker-compose.e2e.yml exec -T postgres psql -q -At -v ON_ERROR_STOP=1 -U inclineyou -d inclineyoudb';
  return execSync(cmd, { cwd: path.join(__dirname, '..'), input: sql, stdio: ['pipe', 'pipe', 'inherit'] }).toString().trim();
}

type Verified = { role: string; token: string; currentPolicyVersion: string; setupCompletedAt?: number | null };

/** Sign in as a test number, becoming a trainer if it is new, and finish setup. Answers the session token. */
export async function openTrainer(phone: string): Promise<string> {
  const { requestId } = await api<{ requestId: string }>('/v1/auth/otp/request', { method: 'POST', body: { phone } });
  const verified = await api<Verified>('/v1/auth/otp/verify', { method: 'POST', body: { requestId, otp: FIXED_CODE } });
  let token = verified.token;
  if (verified.role === 'pending') {
    const claimed = await api<{ token: string }>('/v1/trainers', {
      method: 'POST',
      token,
      body: { privacyPolicyVersion: verified.currentPolicyVersion },
    });
    token = claimed.token;
  } else if (verified.role !== 'trainer') {
    throw new Error(`${phone} signed in as ${verified.role}, not a trainer`);
  }
  // Stamped once and never un-stamped, so a second run's call is harmless.
  await api('/v1/trainers/me/setup/complete', { method: 'POST', token });
  return token;
}

/**
 * A trainer of the test's own: a random allowlisted number (+918…) with a finished account and nobody on its roster.
 * For screens that read the whole roster (Today's queue), where the shared coach's hundreds of test clients would
 * crowd out the one the test is about. Answers the number and the session token.
 */
export async function freshTrainer(): Promise<{ phone: string; token: string }> {
  const phone = '+918' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  psql(`INSERT INTO signup_allowlist (phone, note, added_by) VALUES ('${phone}', 'e2e fresh trainer', 'e2e')`);
  return { phone, token: await openTrainer(phone) };
}
