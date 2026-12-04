-- V56 (4 Dec 2026, branch UI-revamp) — the details behind each certificate, from the redesigned Certifications tab.
--
-- * trainer_business.certification_details: one object keyed by the certificate's id (a catalogue id or a `custom:`
--   entry in `certifications`, V8), each {year, validUntil, number, hidden}. `certifications` itself is unchanged —
--   the list and its order stay what the phone reads (drawer 2a), and a key whose id has left the list means nothing.
--   year: the year it was earned · validUntil: 'YYYY-MM' when it expires · number: the certificate number as printed ·
--   hidden: true keeps it off everything a client reads. Checked for shape in TrainerService, not here.
-- * trainer_business.studying_for / studying_expected_on: a certificate the trainer is working towards, and the month
--   they expect it (stored as that month's first day). Not shown to clients yet; it moves to the list when they pass.
--
-- shown_certifications() is the one rule for what a client sees: the list, in order, without the hidden ones. The three
-- functions that hand a trainer's certificates to someone else — invite_card() (V14), portal_wall() (V44) and
-- join_card() (V55) — are replaced in place to read through it, and are otherwise byte-for-byte what they were.
-- All on trainer_business, so erase_account()'s delete of that row takes them with it.

ALTER TABLE trainer_business
    ADD COLUMN certification_details jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN studying_for varchar(120),
    ADD COLUMN studying_expected_on date,
    ADD CONSTRAINT trainer_business_cert_details_object CHECK (jsonb_typeof(certification_details) = 'object');

CREATE FUNCTION shown_certifications(p_list jsonb, p_details jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE SET search_path TO public, pg_catalog AS $$
    SELECT COALESCE(jsonb_agg(e.value ORDER BY e.ord), '[]'::jsonb)
      FROM jsonb_array_elements(COALESCE(p_list, '[]'::jsonb)) WITH ORDINALITY AS e(value, ord)
     WHERE NOT COALESCE((p_details -> (e.value #>> '{}') ->> 'hidden')::boolean, false)
$$;

CREATE OR REPLACE FUNCTION public.invite_card(p_token_hash character varying)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE inv client_invite%ROWTYPE; tr record;
BEGIN
    SELECT * INTO inv FROM client_invite WHERE token_hash = p_token_hash;
    IF NOT FOUND OR inv.status IN ('declined', 'revoked') OR (inv.status = 'pending' AND inv.expires_at <= now()) THEN
        RETURN jsonb_build_object('state', 'expired');
    END IF;
    IF inv.status = 'accepted' THEN
        RETURN jsonb_build_object('state', 'used');
    END IF;
    SELECT t.name, b.headline, b.bio, b.intro_video_url, shown_certifications(b.certifications, b.certification_details) AS certifications, b.specialities, b.languages,
           b.instagram_url, b.youtube_url
      INTO tr
      FROM trainer t LEFT JOIN trainer_business b ON b.trainer_id = t.id
     WHERE t.id = inv.trainer_id;
    RETURN jsonb_build_object(
        'state', 'valid', 'invite_id', inv.id,
        'phone_masked', repeat('•', 5) || right(inv.phone, 4),
        'expires_at', (extract(epoch FROM inv.expires_at) * 1000)::bigint,
        'trainer', jsonb_build_object('name', tr.name, 'headline', tr.headline, 'bio', tr.bio, 'intro_video_url', tr.intro_video_url,
                                      'certifications', tr.certifications, 'specialities', tr.specialities, 'languages', tr.languages,
                                      'instagram_url', tr.instagram_url, 'youtube_url', tr.youtube_url));
END $function$

;

CREATE OR REPLACE FUNCTION public.portal_wall(p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE c client%ROWTYPE; t trainer%ROWTYPE; b trainer_business%ROWTYPE; tphone text; access text;
BEGIN
    IF session_user = 'inclineyou_app' AND app_actor() <> 'system' AND p_phone IS DISTINCT FROM app_phone() THEN
        RAISE EXCEPTION 'the wall can be read only for the number that signed in' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT * INTO c FROM client WHERE id = client_best_row(p_phone);
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT * INTO t FROM trainer WHERE id = c.trainer_id;
    SELECT * INTO b FROM trainer_business WHERE trainer_id = t.id;
    SELECT u.phone INTO tphone FROM app_user u WHERE u.id = t.app_user_id;
    access := CASE WHEN c.membership_status = 'removed' THEN 'removed'
                   WHEN c.membership_status = 'paused' OR c.status = 'paused' THEN 'paused' ELSE 'active' END;
    RETURN jsonb_build_object(
        'client_id', c.id, 'access', access,
        'paused_until', c.paused_until, 'removed_at', (extract(epoch FROM c.removed_at) * 1000)::bigint,
        'removed_by', c.removed_by, 'acknowledged_at', (extract(epoch FROM c.removed_ack_at) * 1000)::bigint,
        'trainer', CASE WHEN access = 'removed'
                        THEN jsonb_build_object('name', t.name)
                        ELSE jsonb_build_object('name', t.name, 'headline', b.headline, 'bio', b.bio, 'intro_video_url', b.intro_video_url,
                                                'certifications', shown_certifications(b.certifications, b.certification_details), 'specialities', b.specialities, 'languages', b.languages,
                                                'instagram_url', b.instagram_url, 'youtube_url', b.youtube_url, 'phone', tphone,
                                                'gym_name', b.gym_name) END,
        'my_details', CASE WHEN access = 'removed' THEN NULL
                           ELSE jsonb_build_object('name', c.name, 'goal', c.goal, 'height_cm', c.height_cm, 'timezone', c.timezone,
                                                   'activity_level', c.activity_level, 'gender', c.gender, 'date_of_birth', c.date_of_birth, 'phone', c.phone,
                                                   'version', (extract(epoch FROM c.updated_at) * 1000)::bigint) END);
END $function$

;

CREATE OR REPLACE FUNCTION public.join_card(p_slug character varying)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE l join_link%ROWTYPE; tr record; plans jsonb;
BEGIN
    SELECT jl.* INTO l FROM join_link jl
      JOIN trainer t ON t.id = jl.trainer_id
      JOIN tenant tn ON tn.id = jl.tenant_id
     WHERE jl.slug = lower(p_slug) AND jl.taking_joins AND t.deleted_at IS NULL AND tn.status = 'active';
    IF NOT FOUND THEN RETURN jsonb_build_object('state', 'closed'); END IF;

    SELECT t.name, b.headline, b.bio, b.intro_video_url, shown_certifications(b.certifications, b.certification_details) AS certifications, b.specialities, b.languages,
           b.instagram_url, b.youtube_url, b.city,
           CASE WHEN b.number_on_page THEN u.phone END AS phone
      INTO tr
      FROM trainer t
      LEFT JOIN trainer_business b ON b.trainer_id = t.id
      LEFT JOIN app_user u ON u.id = t.app_user_id AND u.deleted_at IS NULL
     WHERE t.id = l.trainer_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', p.name, 'service', p.service, 'basis', p.basis, 'sessions', p.sessions,
               'validity_days', p.validity_days, 'amount', p.amount, 'currency', p.currency) ORDER BY o.ord), '[]'::jsonb)
      INTO plans
      FROM unnest(l.pack_ids) WITH ORDINALITY AS o(pack_id, ord)
      JOIN pack p ON p.id = o.pack_id
     WHERE p.trainer_id = l.trainer_id AND p.tenant_id = l.tenant_id AND p.status = 'active' AND p.deleted_at IS NULL;

    RETURN jsonb_build_object(
        'state', 'open',
        'welcome_line', l.welcome_line,
        'questions', l.questions,
        'plans', plans,
        -- with every offered pack gone, joining without one is the only way left in
        'allow_no_plan', l.allow_no_plan OR jsonb_array_length(plans) = 0,
        'trainer', jsonb_build_object('name', tr.name, 'headline', tr.headline, 'bio', tr.bio, 'intro_video_url', tr.intro_video_url,
                                      'certifications', tr.certifications, 'specialities', tr.specialities, 'languages', tr.languages,
                                      'instagram_url', tr.instagram_url, 'youtube_url', tr.youtube_url,
                                      'city', tr.city, 'phone', tr.phone));
END $function$

;

