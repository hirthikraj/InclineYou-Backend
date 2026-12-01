/**
 * Before the browser tests: load the test accounts, open a finished trainer account on each test number (through the
 * API, with the fixed code), pause the "paused" ones, and forget every code that took — so each test starts with no
 * resend wait and no wrong attempts on its number.
 *
 * Talks to the e2e stack's database through `docker compose exec`. Set E2E_PSQL to any command that reads SQL on stdin
 * (CI's Postgres service, say) to point it elsewhere.
 */
import fs from 'node:fs';
import path from 'node:path';

import { API_URL, PROJECTS, TOKENS_FILE, TRAINER_SLOTS, api, openTrainer, phoneFor, psql } from './accounts';

export default async function globalSetup(): Promise<void> {
  try {
    await api('/health');
  } catch {
    throw new Error(`The e2e stack is not answering at ${API_URL}. Start it first: npm run e2e:up`);
  }
  psql(fs.readFileSync(path.join(__dirname, 'test-accounts.sql'), 'utf8'));

  const tokens: Record<string, string> = {};
  for (const project of PROJECTS) {
    for (const slot of TRAINER_SLOTS) {
      const phone = phoneFor(project, slot);
      tokens[phone] = await openTrainer(phone);
    }
  }
  // The coach works 06:00–22:00 every day, so Schedule's day view has free gaps (they exist only inside working hours,
  // and are where a session is moved to on a phone).
  for (const project of PROJECTS) {
    await api('/v1/working-hours', {
      method: 'PATCH',
      token: tokens[phoneFor(project, 'coach')],
      body: { days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, windows: [{ start: '06:00', end: '22:00' }] })) },
    });
  }
  fs.mkdirSync(path.dirname(TOKENS_FILE), { recursive: true });
  fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokens, null, 2));

  const paused = PROJECTS.map((p) => `'${phoneFor(p, 'paused')}'`).join(', ');
  psql(`
    UPDATE signup_allowlist SET status = 'paused', paused_at = now() WHERE phone IN (${paused}) AND removed_at IS NULL;
    DELETE FROM otp_request WHERE phone LIKE '+9190000%';
  `);
}
