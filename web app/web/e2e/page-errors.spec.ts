/**
 * The trainer's main screens load without an uncaught error in the browser. Found 6 Dec 2026: Today and Schedule threw
 * React's hydration error (#418) on every load, because the web server ran on UTC and rendered the day 5½ hours behind
 * the trainer's browser (fixed with `TZ=Asia/Kolkata` in the web Dockerfile). Works as the coach (e2e/coach.ts).
 */
import { expect, test } from '@playwright/test';

import { actAsCoach } from './coach';

const PAGES = [
  '/today',
  '/schedule',
  '/schedule?view=day',
  '/clients',
  '/clients/assessments',
  '/programs',
  '/programs/templates',
  '/business',
  '/business/payments',
  '/business/packages',
  '/settings',
  '/settings/profile',
  '/sessions/new',
];

test('the main screens load without an error in the browser', async ({ page, context, baseURL }, info) => {
  test.slow();
  await actAsCoach(context, info.project.name, baseURL!);
  const errors: string[] = [];
  let at = '';
  page.on('pageerror', (e) => errors.push(`${at}: ${e.message.slice(0, 200)}`));
  for (const path of PAGES) {
    at = path;
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  expect(errors).toEqual([]);
});
