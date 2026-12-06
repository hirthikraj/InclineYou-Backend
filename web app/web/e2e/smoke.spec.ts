/**
 * Smoke tests (launch guide Steps 3 and 7): safe to run against the live site after every release. None signs in, and
 * none causes a WhatsApp message. The third smoke test — a stranger is never let in — is in sign-in.spec.ts.
 */
import { expect, test } from '@playwright/test';

test('the sign-in page loads', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByTestId('phone-input')).toBeVisible();
  await expect(page.getByTestId('send-code')).toBeVisible();
});

test('pages that need a sign-in send a visitor to sign-in', { tag: '@smoke' }, async ({ page }) => {
  for (const route of ['/today', '/clients', '/schedule', '/business', '/settings', '/admin/allowlist']) {
    await page.goto(route);
    await expect(page, `${route} lets a visitor in`).toHaveURL(/\/sign-in$/);
  }
});
