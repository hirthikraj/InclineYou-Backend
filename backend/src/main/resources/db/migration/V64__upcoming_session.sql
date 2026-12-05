-- V64 — the upcoming session page (5 Dec 2026, branch UI-revamp, from the reference).
--
-- Three things a trainer does to a session BEFORE it happens, none of which had anywhere to live:
--
--   1. scheduled_session.confirmed_at — the client said yes. Nothing reads a reply off WhatsApp (nothing sends, and
--      nudges open the trainer's own WhatsApp), so it is the trainer's mark: *Mark confirmed* when they replied. A move
--      clears it (SessionBookingService / PATCH), because a yes to Monday 5 pm is not a yes to Tuesday. Outside the
--      client's column guard, so a client's session can never stamp it.
--
--   2. session_target — *change a target for this session only*. One row per planned movement whose load the trainer
--      changed for this one session; the program is untouched. It is read by the unstarted log's preview and laid down
--      onto the planned sets when the log opens (SessionLogJdbcRepository.layDownPlan), so the console starts on it.
--      Load only — the reference changes kilograms and nothing else. A row whose load equals the plan is a decision
--      too (*it's a deload, keep it*): it silences the page's planned-below-last-time question and lays down the same.
--      Once the log is open the sets carry their own targets and these rows are history; nothing writes one then.
--
--   3. session_checklist_item — *your checklist for this session, only you see this*. Short lines, ticked or not.
--      Staff tier, no client policy, never in client_export(). Free text, so erasure deletes it (V43's pattern: a
--      trigger on client.erased_at, not a rewrite of erase_clients()).
--
-- Both tables are staff tier like client_note: the active workspace's rows.

-- ─── 1. confirmed ────────────────────────────────────────────────────────────
ALTER TABLE scheduled_session ADD COLUMN confirmed_at timestamptz;
COMMENT ON COLUMN scheduled_session.confirmed_at IS
    'V64: the trainer marked that the client confirmed this booking. Cleared when the session is moved. Never set by a client.';

-- ─── 2. session-only targets ─────────────────────────────────────────────────
CREATE TABLE session_target (
    session_id uuid NOT NULL,
    client_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    workout_exercise_id uuid NOT NULL,
    load_value numeric(7,2) NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT session_target_pkey PRIMARY KEY (session_id, workout_exercise_id),
    CONSTRAINT session_target_session FOREIGN KEY (session_id, client_id, tenant_id)
        REFERENCES scheduled_session (id, client_id, tenant_id) ON DELETE CASCADE,
    CONSTRAINT session_target_movement FOREIGN KEY (workout_exercise_id, tenant_id)
        REFERENCES workout_exercise (id, tenant_id) ON DELETE CASCADE,
    CONSTRAINT session_target_load CHECK (load_value >= 0 AND load_value <= 1000)
);
CREATE INDEX idx_session_target_client ON session_target (client_id);

CREATE TRIGGER trg_session_target_stamp_tenant BEFORE INSERT ON session_target FOR EACH ROW EXECUTE FUNCTION stamp_tenant_id();
CREATE TRIGGER trg_session_target_freeze_tenant BEFORE UPDATE ON session_target FOR EACH ROW EXECUTE FUNCTION freeze_tenant_id();
CREATE TRIGGER trg_session_target_updated_at BEFORE UPDATE ON session_target FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE session_target IS
    'V64: a planned movement''s load changed for one upcoming session only; laid down onto its planned sets when the log opens. Staff tier.';

-- ─── 3. the checklist ────────────────────────────────────────────────────────
CREATE TABLE session_checklist_item (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    client_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    body varchar(140) NOT NULL,
    done_at timestamptz,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT session_checklist_item_pkey PRIMARY KEY (id),
    CONSTRAINT session_checklist_item_session FOREIGN KEY (session_id, client_id, tenant_id)
        REFERENCES scheduled_session (id, client_id, tenant_id) ON DELETE CASCADE,
    CONSTRAINT session_checklist_item_body CHECK (btrim(body) <> '')
);
CREATE INDEX idx_session_checklist_item_session ON session_checklist_item (session_id, created_at);
CREATE INDEX idx_session_checklist_item_client ON session_checklist_item (client_id);

CREATE TRIGGER trg_session_checklist_item_stamp_tenant BEFORE INSERT ON session_checklist_item FOR EACH ROW EXECUTE FUNCTION stamp_tenant_id();
CREATE TRIGGER trg_session_checklist_item_freeze_tenant BEFORE UPDATE ON session_checklist_item FOR EACH ROW EXECUTE FUNCTION freeze_tenant_id();
CREATE TRIGGER trg_session_checklist_item_updated_at BEFORE UPDATE ON session_checklist_item FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE session_checklist_item IS
    'V64: the trainer''s own checklist for one session ("only you see this"). Staff tier, no client policy, not exported, deleted on erasure.';

-- ─── 4. the walls ────────────────────────────────────────────────────────────
ALTER TABLE session_target ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_checklist_item ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    EXECUTE 'CREATE POLICY session_target_tenant ON session_target TO inclineyou_app
        USING (app_actor() = ''staff'' AND tenant_id = app_tenant_id())
        WITH CHECK (app_actor() = ''staff'' AND tenant_id = app_tenant_id())';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON session_target TO inclineyou_app';
    EXECUTE 'CREATE POLICY session_checklist_item_tenant ON session_checklist_item TO inclineyou_app
        USING (app_actor() = ''staff'' AND tenant_id = app_tenant_id())
        WITH CHECK (app_actor() = ''staff'' AND tenant_id = app_tenant_id())';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON session_checklist_item TO inclineyou_app';
EXCEPTION WHEN undefined_object THEN
    RAISE WARNING 'role inclineyou_app is absent — policies and grants skipped';
END $$;

-- ─── 5. erasure ──────────────────────────────────────────────────────────────
-- A delivered session stays as a money-book tombstone, so its checklist would outlive the person; the lines are free
-- text about them and go with the erasure. The targets are numbers on a session and go too — nothing reads them after
-- the log opened, and an erased client's upcoming sessions are cancelled.
CREATE FUNCTION scrub_erased_client_session_prep() RETURNS trigger
    LANGUAGE plpgsql SET search_path TO public, pg_catalog AS $$
BEGIN
    IF NEW.erased_at IS NOT NULL AND OLD.erased_at IS NULL THEN
        DELETE FROM session_checklist_item WHERE client_id = NEW.id;
        DELETE FROM session_target WHERE client_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER trg_client_scrub_erased_session_prep BEFORE UPDATE OF erased_at ON client
    FOR EACH ROW EXECUTE FUNCTION scrub_erased_client_session_prep();
