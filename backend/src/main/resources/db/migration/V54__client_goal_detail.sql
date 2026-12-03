-- V54 — a client's goal, with the why, a date and up to three measures (3 Dec 2026, the owner's call).
--
-- `client.goal` has been free text since V1: the client's aim in their own words, consent-locked (ConsentGate) and
-- editable by the client on the portal. The client file's Plan tab now opens on it, and a sentence alone could not say
-- what the plans below it are measured against. Four columns beside it, all part of the same consent-locked profile:
--
--   · goal_why        — why it matters to them, ≤ 280 characters;
--   · goal_target_on  — the day they aim to reach it by;
--   · goal_targets    — up to three measures, `[{"key": "waist", "target": 78}]`, keyed by the assessment catalogue
--                       (AssessmentCatalogue.BY_KEY, never the health items). The START and NOW of each are never stored:
--                       they are readings, and a body is measured in an assessment and nowhere else (V22), so the file
--                       reads them from `assessment.readings` every time;
--   · goal_set_on / goal_set_by — stamped by trg_client_goal_stamp whenever the goal's wording changes, by whoever
--                       changed it (a client's own session on the portal, otherwise the trainer). A cleared goal clears
--                       all five, because a why or a target with no goal is a sentence about nothing.
--
-- Like V43's gender it is a personal field: a trigger on erased_at scrubs all five and client_erased_goal holds them
-- there; the trainer's soft delete clears them in Java; client_export() is V50's replaced in place with the four added
-- to each arrangement and nothing else changed (same signature, so the V25 grants stand).
--
-- trg_client_client_guard (V44) is untouched: a client's own session may still change `goal`, and may not write the four
-- new columns — the stamp below fires after the guard (triggers run in name order), so the guard never sees its writes.

ALTER TABLE client ADD COLUMN goal_why text;
ALTER TABLE client ADD COLUMN goal_target_on date;
ALTER TABLE client ADD COLUMN goal_targets jsonb;
ALTER TABLE client ADD COLUMN goal_set_on date;
ALTER TABLE client ADD COLUMN goal_set_by varchar(10);

ALTER TABLE client ADD CONSTRAINT client_goal_why_len CHECK (goal_why IS NULL OR char_length(goal_why) <= 280);
ALTER TABLE client ADD CONSTRAINT client_goal_targets_shape
    CHECK (goal_targets IS NULL OR (jsonb_typeof(goal_targets) = 'array' AND jsonb_array_length(goal_targets) BETWEEN 1 AND 3));
ALTER TABLE client ADD CONSTRAINT client_goal_set_by CHECK (goal_set_by IS NULL OR goal_set_by IN ('trainer', 'client'));

CREATE FUNCTION stamp_client_goal() RETURNS trigger
    LANGUAGE plpgsql SET search_path TO public, pg_catalog AS $$
BEGIN
    IF NEW.goal IS NULL THEN
        NEW.goal_why := NULL;
        NEW.goal_target_on := NULL;
        NEW.goal_targets := NULL;
        NEW.goal_set_on := NULL;
        NEW.goal_set_by := NULL;
    ELSIF TG_OP = 'INSERT' OR NEW.goal IS DISTINCT FROM OLD.goal THEN
        NEW.goal_set_on := current_date;
        NEW.goal_set_by := CASE WHEN app_actor() = 'client' THEN 'client' ELSE 'trainer' END;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER trg_client_goal_stamp BEFORE INSERT OR UPDATE OF goal, goal_why, goal_target_on, goal_targets ON client
    FOR EACH ROW EXECUTE FUNCTION stamp_client_goal();

-- Goals already written get the day their row last changed, which is the honest upper bound the database has.
UPDATE client SET goal_set_on = updated_at::date, goal_set_by = 'trainer' WHERE goal IS NOT NULL AND erased_at IS NULL;

CREATE FUNCTION scrub_erased_client_goal() RETURNS trigger
    LANGUAGE plpgsql SET search_path TO public, pg_catalog AS $$
BEGIN
    IF NEW.erased_at IS NOT NULL THEN
        NEW.goal_why := NULL;
        NEW.goal_target_on := NULL;
        NEW.goal_targets := NULL;
        NEW.goal_set_on := NULL;
        NEW.goal_set_by := NULL;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER trg_client_scrub_erased_goal BEFORE UPDATE OF erased_at ON client
    FOR EACH ROW EXECUTE FUNCTION scrub_erased_client_goal();

ALTER TABLE client ADD CONSTRAINT client_erased_goal
    CHECK (erased_at IS NULL OR (goal_why IS NULL AND goal_target_on IS NULL AND goal_targets IS NULL AND goal_set_on IS NULL));

-- V50's client_export(), replaced in place: goal_why, goal_target_on, goal_targets and goal_set_on beside 'goal'.
CREATE OR REPLACE FUNCTION client_export(p_phone text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_catalog AS $$
DECLARE ids uuid[]; money uuid[];
BEGIN
    IF session_user = 'inclineyou_app' AND app_actor() <> 'system' AND p_phone IS DISTINCT FROM app_phone() THEN
        RAISE EXCEPTION 'a download can be made only for the number that signed in' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO ids FROM client WHERE phone = p_phone AND erased_at IS NULL AND membership_status IN ('accepted', 'paused', 'removed');
    SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO money FROM client WHERE id = ANY (ids) AND client_can_see_money(id);

    RETURN jsonb_build_object(
        'exported_at', now(),
        'arrangements', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'trainer', t.name, 'name', c.name, 'phone', c.phone, 'date_of_birth', c.date_of_birth, 'goal', c.goal, 'goal_why', c.goal_why, 'goal_target_on', c.goal_target_on, 'goal_targets', c.goal_targets, 'goal_set_on', c.goal_set_on, 'height_cm', c.height_cm,
                'activity_level', c.activity_level, 'gender', c.gender, 'lead_source', c.lead_source, 'timezone', c.timezone, 'status', c.membership_status, 'accepted_at', c.accepted_at,
                'removed_at', c.removed_at, 'removed_by', c.removed_by) ORDER BY c.created_at)
              FROM client c JOIN trainer t ON t.id = c.trainer_id WHERE c.id = ANY (ids)), '[]'::jsonb),
        'programs', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', p.name, 'status', p.status, 'weeks', p.weeks, 'start_date', p.start_date, 'end_date', p.end_date,
                'workouts', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', w.name, 'week', w.week, 'day', w.day,
                    'exercises', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', e.name, 'cue', we.notes,
                        'sets', COALESCE((SELECT jsonb_agg(jsonb_build_object('position', ws.position, 'load_kind', ws.load_kind, 'load', ws.load_value,
                                'effort_kind', ws.effort_kind, 'effort', ws.effort_value, 'rest_seconds', ws.rest_seconds) ORDER BY ws.position)
                              FROM workout_set ws WHERE ws.workout_exercise_id = we.id), '[]'::jsonb)) ORDER BY we.position)
                      FROM workout_exercise we JOIN exercise e ON e.id = we.exercise_id WHERE we.workout_id = w.id AND we.alternative_of IS NULL), '[]'::jsonb))
                    ORDER BY w.week, w.day, w.position)
                  FROM workout w WHERE w.program_id = p.id AND w.deleted_at IS NULL), '[]'::jsonb)) ORDER BY p.created_at)
              FROM program p WHERE p.client_id = ANY (ids) AND p.deleted_at IS NULL), '[]'::jsonb),
        'sessions', COALESCE((SELECT jsonb_agg(jsonb_build_object('at', s.scheduled_at, 'status', s.status, 'logged_by', s.logged_by, 'started_at', s.started_at, 'ended_at', s.ended_at,
                'paused_seconds', s.paused_seconds, 'workout', w.name,
                'exercises', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', e.name, 'swapped_from', sf.name, 'removed', se.removed_at IS NOT NULL,
                    'sets', COALESCE((SELECT jsonb_agg(jsonb_build_object('position', sl.position, 'planned', sl.planned, 'load_kind', sl.load_kind, 'load', sl.load_value,
                            'effort_kind', sl.effort_kind, 'effort', sl.effort_value, 'rpe', sl.rpe, 'notes', CASE WHEN s.logged_by = 'client' THEN sl.notes END, 'done_at', sl.done_at, 'entered_by', sl.entered_by)
                            ORDER BY sl.position) FROM set_log sl WHERE sl.session_exercise_id = se.id), '[]'::jsonb)) ORDER BY se.position)
                  FROM session_exercise se JOIN exercise e ON e.id = se.exercise_id LEFT JOIN exercise sf ON sf.id = se.swapped_from_exercise_id
                 WHERE se.session_id = s.id), '[]'::jsonb)) ORDER BY s.scheduled_at)
              FROM scheduled_session s LEFT JOIN workout w ON w.id = s.workout_id
             WHERE s.client_id = ANY (ids) AND s.deleted_at IS NULL AND s.status IN ('scheduled', 'done')
               AND (s.logged_by = 'trainer' OR s.status = 'done' OR EXISTS (SELECT 1 FROM session_exercise x JOIN set_log y ON y.session_exercise_id = x.id WHERE x.session_id = s.id AND y.done_at IS NOT NULL))), '[]'::jsonb),
        'feedback', COALESCE((SELECT jsonb_agg(jsonb_build_object('session_at', s.scheduled_at, 'effort', f.effort, 'note', f.note, 'at', f.at) ORDER BY f.at)
              FROM workout_feedback f JOIN scheduled_session s ON s.id = f.session_id WHERE f.client_id = ANY (ids) AND f.deleted_at IS NULL), '[]'::jsonb),
        'assessments', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', a.name, 'due_on', a.due_on, 'sent_at', a.sent_at, 'completed_at', a.completed_at, 'entered_by', a.entered_by,
                'readings', a.readings, 'answers', a.answers, 'asked', a.form) ORDER BY a.created_at)
              FROM assessment a WHERE a.client_id = ANY (ids) AND a.deleted_at IS NULL), '[]'::jsonb),
        'messages', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', m.kind, 'body', m.body, 'at', m.at, 'read_at', m.read_at) ORDER BY m.at)
              FROM client_message m WHERE m.client_id = ANY (ids) AND m.deleted_at IS NULL), '[]'::jsonb),
        'shared_notes', COALESCE((SELECT jsonb_agg(jsonb_build_object('text', n.body, 'shared_at', n.shared_at, 'created_at', n.created_at) ORDER BY n.created_at)
              FROM client_note n WHERE n.client_id = ANY (ids) AND n.shared_with_client AND n.deleted_at IS NULL), '[]'::jsonb),
        'notices', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', x.kind, 'text', x.text, 'at', x.at, 'read_at', x.read_at) ORDER BY x.at)
              FROM client_notification x WHERE x.client_id = ANY (ids) AND x.deleted_at IS NULL), '[]'::jsonb),
        'milestones', COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', ms.kind, 'label', ms.label, 'at', ms.at) ORDER BY ms.at)
              FROM milestone ms WHERE ms.client_id = ANY (ids) AND ms.deleted_at IS NULL), '[]'::jsonb),
        'preferences', COALESCE((SELECT jsonb_agg(to_jsonb(cp) - 'client_id' - 'tenant_id' - 'created_at' - 'updated_at' - 'deleted_at') FROM client_prefs cp WHERE cp.client_id = ANY (ids) AND cp.deleted_at IS NULL), '[]'::jsonb),
        'contacts', COALESCE((SELECT jsonb_agg(jsonb_build_object('channel', lc.channel, 'outcome', lc.outcome, 'at', lc.created_at,
                'follow_up_on', lc.follow_up_on) ORDER BY lc.created_at)
              FROM lead_contact lc WHERE lc.client_id = ANY (ids) AND lc.deleted_at IS NULL), '[]'::jsonb),
        'packages', CASE WHEN cardinality(money) = 0 THEN NULL ELSE COALESCE((SELECT jsonb_agg(jsonb_build_object('name', k.name, 'status', k.status, 'sessions_total', k.sessions_total,
                'sessions_left', k.sessions_remaining, 'amount', k.amount, 'currency', k.currency, 'start_date', k.start_date, 'end_date', k.end_date) ORDER BY k.created_at)
              FROM package k WHERE k.client_id = ANY (money) AND k.deleted_at IS NULL), '[]'::jsonb) END,
        'payments', CASE WHEN cardinality(money) = 0 THEN NULL ELSE COALESCE((SELECT jsonb_agg(jsonb_build_object('paid_at', y.paid_at, 'amount', y.amount, 'currency', y.currency,
                'method', y.method, 'reference', y.reference, 'status', y.status, 'package', k.name) ORDER BY y.paid_at NULLS LAST, y.created_at)
              FROM payment y JOIN package k ON k.id = y.package_id WHERE y.client_id = ANY (money) AND y.deleted_at IS NULL), '[]'::jsonb) END,
        'payment_claims', CASE WHEN cardinality(money) = 0 THEN NULL ELSE COALESCE((SELECT jsonb_agg(jsonb_build_object('amount', pc.amount, 'currency', pc.currency,
                'paid_on', pc.paid_on, 'reference', pc.reference, 'note', pc.note, 'paid_to', pc.collector, 'status', pc.status,
                'claimed_at', pc.created_at, 'decided_at', pc.decided_at, 'decline_reason', pc.decline_reason) ORDER BY pc.created_at)
              FROM payment_claim pc WHERE pc.client_id = ANY (money) AND pc.deleted_at IS NULL), '[]'::jsonb) END);
END $$;
