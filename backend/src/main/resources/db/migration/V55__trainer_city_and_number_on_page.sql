-- V55 (4 Dec 2026, branch UI-revamp) — two answers on the profile's Identity tab, from the redesign.
--
-- * trainer_business.city: the city the trainer is based in, one line of free text (≤ 80). Not a catalogue: no list of
--   Indian cities would be right, and it is drawn under the name on the join page, never matched on. The localities a
--   trainer covers stay in service_areas (V34); this is the one place they would name to a stranger.
-- * trainer_business.number_on_page: whether the trainer's own number is on their join page, so someone deciding can
--   WhatsApp them before asking to join. Off by default: a number is shown to strangers only when the trainer says so.
--   A client who has joined already sees it on the portal (portal_wall, V11/V44); that does not change.
--
-- Both are on trainer_business and not trainer, so erase_account() — which deletes that row — takes them with it, and
-- trainer_erased_scrubbed needs no new column.
--
-- join_card() is V45's, replaced in place to carry `city` and, only when number_on_page is on, `phone` inside `trainer`.

ALTER TABLE trainer_business
    ADD COLUMN city varchar(80),
    ADD COLUMN number_on_page boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION join_card(p_slug varchar) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_catalog AS $$
DECLARE l join_link%ROWTYPE; tr record; plans jsonb;
BEGIN
    SELECT jl.* INTO l FROM join_link jl
      JOIN trainer t ON t.id = jl.trainer_id
      JOIN tenant tn ON tn.id = jl.tenant_id
     WHERE jl.slug = lower(p_slug) AND jl.taking_joins AND t.deleted_at IS NULL AND tn.status = 'active';
    IF NOT FOUND THEN RETURN jsonb_build_object('state', 'closed'); END IF;

    SELECT t.name, b.headline, b.bio, b.intro_video_url, b.certifications, b.specialities, b.languages,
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
END $$;
