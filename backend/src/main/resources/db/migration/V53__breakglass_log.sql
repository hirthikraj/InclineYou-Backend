-- V53 — the break-glass log: one row per emergency session somebody opened on the production database by hand
-- (launch guide, Step 15, 30 Nov 2026).
--
-- WHAT WRITES IT
--   Only `deploy/breakglass.sh`. Production has no way into the database except the App; the script opens one, for one
--   session: a temporary DigitalOcean user and a temporary trusted source for the operator's IP, both removed on exit.
--   It INSERTs the row (who, why, read or write, from where) BEFORE it hands over a psql prompt, and on exit closes the
--   row with the whole session — every statement typed and every answer — and a SHA-256 of that text. The session runs
--   as the owner (`SET ROLE inclineyou`), so the policies are off for it; this row is what is left to say so.
--
-- WHY THE LOG IS IN HERE AND NOT IN A BUCKET
--   The answers in it are trainers' and clients' data. Kept here they stay in the same encrypted, Bangalore-hosted
--   database, under the same backups and the same DPDP obligations, instead of in a second store. And at launch there
--   is no second store (no Spaces until the growth ladder's off-site-backup step).
--
-- APPEND-ONLY, BY TRIGGER
--   A row can be closed once — closed_at, log_text and log_sha256 set together, nothing else moved — and never deleted,
--   edited after closing or truncated away, so a later session cannot tidy up after an earlier one. This guards against
--   mistakes and casual cover-ups, not against an owner who drops the trigger: whoever holds the owner credential can
--   do anything. The Sentry alert the script sends on open, and the database's own connection log, are the records
--   that do not live in this database.
--
-- NO tenant_id AND NO RLS — like signup_allowlist and app_user (TENANCY.md, "No tenant_id — by design"): it is about
-- the operator, not a workspace's books. And NO GRANT to inclineyou_app: the running application never reads or
-- writes it, so neither a bug nor a stolen session can see what was looked at or change the record of it.

CREATE TABLE ops_breakglass_log (
    id          uuid DEFAULT gen_random_uuid() NOT NULL,
    opened_at   timestamptz DEFAULT now() NOT NULL,
    closed_at   timestamptz,
    -- The operator's name as the script found it (git config user.name). Not a credential; the database user that
    -- connected (breakglass_<stamp>) is what the cluster's own log names.
    operator    varchar(120) NOT NULL,
    reason      varchar(500) NOT NULL,
    mode        varchar(5) NOT NULL,
    client_ip   inet,
    log_text    text,
    log_sha256  char(64),
    CONSTRAINT ops_breakglass_log_pkey PRIMARY KEY (id),
    CONSTRAINT ops_breakglass_log_reason CHECK (length(btrim(reason)) > 0),
    CONSTRAINT ops_breakglass_log_operator CHECK (length(btrim(operator)) > 0),
    CONSTRAINT ops_breakglass_log_mode CHECK (mode IN ('read', 'write')),
    -- Closing is one act: the end time, the session and its fingerprint arrive together or not at all.
    CONSTRAINT ops_breakglass_log_closed_pair CHECK (
        (closed_at IS NULL AND log_text IS NULL AND log_sha256 IS NULL)
        OR (closed_at IS NOT NULL AND log_text IS NOT NULL AND log_sha256 ~ '^[0-9a-f]{64}$')),
    CONSTRAINT ops_breakglass_log_closed_after CHECK (closed_at IS NULL OR closed_at >= opened_at)
);

-- The admin page's history and "was a session left open?" both read newest first.
CREATE INDEX idx_ops_breakglass_log_opened ON ops_breakglass_log (opened_at DESC);

CREATE FUNCTION ops_breakglass_log_guard() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
        RAISE EXCEPTION 'break-glass log rows are never deleted';
    END IF;
    -- UPDATE: only the one that closes an open row, and it may move nothing that the opening wrote.
    IF OLD.closed_at IS NOT NULL THEN
        RAISE EXCEPTION 'break-glass session % is closed; its record cannot change', OLD.id;
    END IF;
    IF (NEW.id, NEW.opened_at, NEW.operator, NEW.reason, NEW.mode, NEW.client_ip)
       IS DISTINCT FROM (OLD.id, OLD.opened_at, OLD.operator, OLD.reason, OLD.mode, OLD.client_ip) THEN
        RAISE EXCEPTION 'closing a break-glass session may only set closed_at, log_text and log_sha256';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER trg_ops_breakglass_log_guard
    BEFORE UPDATE OR DELETE ON ops_breakglass_log
    FOR EACH ROW EXECUTE FUNCTION ops_breakglass_log_guard();

CREATE TRIGGER trg_ops_breakglass_log_no_truncate
    BEFORE TRUNCATE ON ops_breakglass_log
    FOR EACH STATEMENT EXECUTE FUNCTION ops_breakglass_log_guard();

-- Nothing is granted to the request role. Revoke explicitly anyway, so a later blanket GRANT cannot reach it silently.
REVOKE ALL ON ops_breakglass_log FROM PUBLIC;
DO $$
BEGIN
    EXECUTE 'REVOKE ALL ON ops_breakglass_log FROM inclineyou_app';
EXCEPTION WHEN undefined_object THEN
    RAISE WARNING 'role inclineyou_app is absent — revoke skipped';
END $$;
