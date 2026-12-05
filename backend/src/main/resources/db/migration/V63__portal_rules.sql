-- V63 · What a client sees and may do on the portal (Settings → Client portal, 5 Dec 2026).
--
--   Until now the trainer had ONE switch over the portal, clients_see_money (V11). Everything else a client's portal
--   showed or offered was simply always on. The redesigned Client portal tab draws two cards of switches, "What
--   clients see" and "What clients can do", and the owner chose to make each one real rather than draw facts:
--
--   what clients see
--   · portal_show_sessions       their booked sessions (Home's session card and next session, the plan's upcoming list)
--   · portal_plan_scope          'program' (the whole block) or 'week' (this week's days only, and no program tree)
--   · portal_show_progress       the Progress screen (strength and consistency)
--   · portal_show_profile        the trainer's profile on the portal (headline, bio, video, certificates, links);
--                                the name is always shown, a client has to know whose client they are
--   · portal_show_session_notes  the notes the trainer types on sets of a session THEY ran — off by default, because
--                                the logger's set panel calls it "Note" and nothing there says a client reads it
--                                (the 21 Nov 2026 rule in PortalWorkoutService); the trainer opting in is what lifts it
--   what clients can do
--   · portal_self_log            start a workout from their plan and log it themselves
--   · portal_self_assess         start an assessment themselves (ones the trainer sends still come through)
--   · portal_payment_claims      tell the trainer they've paid ("I've paid", V50)
--   · portal_whatsapp            the WhatsApp buttons to the trainer (message, move a session)
--
--   On the trainer row, like clients_see_money: they are the trainer's rules, the same in every workspace they coach in.
--   Every default is what the portal did before this migration, so no client's portal changes until a trainer
--   changes a switch — except that portal_show_session_notes defaults to false, which is also what it did.
--
--   A client's session cannot read the trainer row, so the portal reads the rules through client_portal_rules(),
--   which answers for one client row and, for a client session, only for one of its own (app_client_ids()).
--   Not consent-gated and not erased: they hold nothing about a client.

ALTER TABLE trainer
    ADD COLUMN portal_show_sessions      boolean NOT NULL DEFAULT true,
    ADD COLUMN portal_plan_scope         text    NOT NULL DEFAULT 'program',
    ADD COLUMN portal_show_progress      boolean NOT NULL DEFAULT true,
    ADD COLUMN portal_show_profile       boolean NOT NULL DEFAULT true,
    ADD COLUMN portal_show_session_notes boolean NOT NULL DEFAULT false,
    ADD COLUMN portal_self_log           boolean NOT NULL DEFAULT true,
    ADD COLUMN portal_self_assess        boolean NOT NULL DEFAULT true,
    ADD COLUMN portal_payment_claims     boolean NOT NULL DEFAULT true,
    ADD COLUMN portal_whatsapp           boolean NOT NULL DEFAULT true,
    ADD CONSTRAINT trainer_portal_plan_scope_check CHECK (portal_plan_scope IN ('program', 'week'));

CREATE FUNCTION client_portal_rules(p_client uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_catalog AS $$
    SELECT jsonb_build_object(
               'sessions',     t.portal_show_sessions,
               'planScope',    t.portal_plan_scope,
               'progress',     t.portal_show_progress,
               'profile',      t.portal_show_profile,
               'sessionNotes', t.portal_show_session_notes,
               'selfLog',      t.portal_self_log,
               'selfAssess',   t.portal_self_assess,
               'paymentClaims', t.portal_payment_claims,
               'whatsapp',     t.portal_whatsapp)
      FROM client c
      JOIN trainer t ON t.id = c.trainer_id
     WHERE c.id = p_client
       AND (app_actor() IS DISTINCT FROM 'client' OR p_client = ANY (app_client_ids()))
$$;

DO $$
BEGIN
    EXECUTE 'REVOKE ALL ON FUNCTION client_portal_rules(uuid) FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION client_portal_rules(uuid) TO inclineyou_app';
EXCEPTION WHEN undefined_object THEN
    RAISE WARNING 'role inclineyou_app is absent — grants skipped';
END $$;
