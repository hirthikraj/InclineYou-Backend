-- End-to-end test accounts (launch guide Step 3). Loaded ONLY by e2e/global-setup.ts into the e2e stack's database —
-- never a Flyway migration, so these numbers can never reach production.
--
-- Every number is +9190000 · project · four digits (e2e/accounts.ts): obviously fake, in the 9 series so the format check
-- passes, and one set per browser project (1 Pixel 7, 2 iPhone 14, 3 desktop) so they never share a number's resend wait or lock. Re-running is safe: it
-- puts every test number back to "listed and active" and forgets every code they were sent.

DELETE FROM otp_request WHERE phone LIKE '+9190000%';
DELETE FROM signup_allowlist WHERE phone LIKE '+9190000%';

INSERT INTO signup_allowlist (phone, note, added_by)
SELECT '+9190000' || p || lpad(n::text, 4, '0'), 'e2e test account', 'e2e'
FROM generate_series(1, 3) AS p, unnest(ARRAY[1, 2, 3, 4, 5, 6, 7, 8]) AS n;
-- +9190000p0007 is paused by global-setup.ts once its account exists. +91900009xxxx is never listed (the stranger).
