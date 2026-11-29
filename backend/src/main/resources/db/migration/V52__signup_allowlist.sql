-- V52 — invite-only sign-up: the admin's phone allowlist (gated, free first release, decided 6 Nov 2026; built 29 Nov 2026).
--
-- WHO GETS IN
--   · A TRAINER needs a live row here: status 'active'. Checked at sign-in (POST /v1/auth/otp/verify) and again at
--     "I'm a trainer" (POST /v1/trainers), so a number the list does not hold can never open a workspace and a
--     trainer the admin pauses or removes cannot sign back in. `SignUpGate` is the one place that reads it.
--   · A CLIENT needs no row. A client account is only ever made from a trainer's invite or an approved join request
--     (V11, V45), and only a trainer who passed this gate can send either, so the invite IS the client's allowance —
--     "a number associated with an allowlisted number". A number with an invite waiting is let through verify to see it.
--   · The admins themselves (`app.admin.phones`, env ADMIN_PHONES) always pass; they are config, never rows, so no
--     screen can make somebody an admin.
--
-- PAUSE IS NOT REMOVE
--   'paused' keeps the row and its note and refuses sign-in with ACCESS_PAUSED, which tells the person it is on hold;
--   removing sets `removed_at`, after which the number reads exactly like one never added (INVITE_ONLY). A removed row
--   is kept as the record of who was let in and when; adding the number again makes a new row (the unique index is
--   partial on removed_at).
--
-- NO tenant_id AND NO RLS — like app_user and otp_request (TENANCY.md, "No tenant_id — by design"): it is read before
-- anybody has a workspace, and it is about a person, not a book. Only `/v1/admin/**` exposes it.

CREATE TABLE signup_allowlist (
    id          uuid DEFAULT gen_random_uuid() NOT NULL,
    phone       varchar(16) NOT NULL,
    -- Who this is, for the admin's own reading ("Arun — Gold's Anna Nagar"). Never shown to the person.
    note        varchar(120),
    status      varchar(10) DEFAULT 'active' NOT NULL,
    -- The admin number that added it; null for the backfill below.
    added_by    varchar(16),
    created_at  timestamptz DEFAULT now() NOT NULL,
    updated_at  timestamptz DEFAULT now() NOT NULL,
    paused_at   timestamptz,
    removed_at  timestamptz,
    CONSTRAINT signup_allowlist_pkey PRIMARY KEY (id),
    -- The same shape as app_user.phone, so a row here can always match an account.
    CONSTRAINT signup_allowlist_phone_format CHECK (phone ~ '^\+[1-9][0-9]{6,14}$' AND (phone !~ '^\+91' OR phone ~ '^\+91[6-9][0-9]{9}$')),
    CONSTRAINT signup_allowlist_status CHECK (status IN ('active', 'paused')),
    CONSTRAINT signup_allowlist_paused_pair CHECK ((status = 'paused') = (paused_at IS NOT NULL))
);

CREATE UNIQUE INDEX uq_signup_allowlist_phone ON signup_allowlist (phone) WHERE removed_at IS NULL;

-- Everybody who already has a live trainer account keeps it: the gate must not lock out a trainer who signed up before
-- it existed. The admin can pause or remove any of them afterwards.
INSERT INTO signup_allowlist (phone, note)
SELECT DISTINCT u.phone, 'Signed up before the allowlist'
FROM app_user u
JOIN trainer t ON t.app_user_id = u.id AND t.deleted_at IS NULL
WHERE u.role = 'trainer' AND u.deleted_at IS NULL AND u.phone IS NOT NULL;

DO $$
BEGIN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON signup_allowlist TO inclineyou_app';
EXCEPTION WHEN undefined_object THEN
    RAISE WARNING 'role inclineyou_app is absent — grant skipped';
END $$;
