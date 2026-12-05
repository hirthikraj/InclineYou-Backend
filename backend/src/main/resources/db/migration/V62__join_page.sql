-- V62 (5 Dec 2026, branch UI-revamp) — the redesigned join page, the one "Open my page" shows.
--
-- * join_link.show_prices: whether a stranger sees the price of each pack the page offers. On by default (what every page
--   did before V62). Off, join_card() sends each plan without its amount, so the page says "price on asking".
--
-- join_card() is V61's, replaced in place to carry three more things:
--   · show_prices, and each plan's amount only while it is on;
--   · most_chosen_pack_id — of the packs the page offers, the one sold most often (single-session sales and refunds
--     left out), NULL until one has sold; a ranking only, never a count;
--   · hours — the trainer's working week ({weekday 1–7, start, end} 'HH24:MI'), drawn as "When I coach". These are the
--     hours the trainer works, not free slots: a booked hour is still in them, and the page says so by its title.

ALTER TABLE join_link ADD COLUMN show_prices boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.join_card(p_slug character varying)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE l join_link%ROWTYPE; tr record; plans jsonb; coached record; hours jsonb; chosen uuid;
BEGIN
    SELECT jl.* INTO l FROM join_link jl
      JOIN trainer t ON t.id = jl.trainer_id
      JOIN tenant tn ON tn.id = jl.tenant_id
     WHERE jl.slug = lower(p_slug) AND jl.taking_joins AND t.deleted_at IS NULL AND tn.status = 'active';
    IF NOT FOUND THEN RETURN jsonb_build_object('state', 'closed'); END IF;

    SELECT t.name, b.headline, b.bio, b.intro_video_url, shown_certifications(b.certifications, b.certification_details) AS certifications, b.specialities, b.languages,
           b.instagram_url, b.youtube_url, b.city,
           CASE WHEN b.number_on_page THEN u.phone END AS phone,
           b.speciality_notes, b.language_levels, b.training_modes, b.gym_name, b.service_areas, b.online_platform, b.online_anywhere, b.google_reviews_url, b.website_url, b.facebook_url, b.experience_band, b.coaching_since, b.show_since_year, b.clients_before, b.coached_places, b.experience_with, b.highlights
      INTO tr
      FROM trainer t
      LEFT JOIN trainer_business b ON b.trainer_id = t.id
      LEFT JOIN app_user u ON u.id = t.app_user_id AND u.deleted_at IS NULL
     WHERE t.id = l.trainer_id;

    SELECT * INTO coached FROM trainer_coached_counts(l.trainer_id);

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', p.name, 'service', p.service, 'basis', p.basis, 'sessions', p.sessions,
               'validity_days', p.validity_days, 'amount', CASE WHEN l.show_prices THEN p.amount END, 'currency', p.currency) ORDER BY o.ord), '[]'::jsonb)
      INTO plans
      FROM unnest(l.pack_ids) WITH ORDINALITY AS o(pack_id, ord)
      JOIN pack p ON p.id = o.pack_id
     WHERE p.trainer_id = l.trainer_id AND p.tenant_id = l.tenant_id AND p.status = 'active' AND p.deleted_at IS NULL;

    -- The pack on this page sold most often (single-session sales and refunds left out); none until one has sold.
    SELECT o.pack_id INTO chosen
      FROM unnest(l.pack_ids) AS o(pack_id)
      JOIN package pk ON pk.pack_id = o.pack_id AND pk.deleted_at IS NULL AND pk.session_id IS NULL AND pk.status <> 'refunded'
     GROUP BY o.pack_id ORDER BY count(*) DESC, o.pack_id LIMIT 1;

    SELECT COALESCE(jsonb_agg(jsonb_build_object('weekday', wh.weekday, 'start', to_char(wh.start_time, 'HH24:MI'),
                                                 'end', to_char(wh.end_time, 'HH24:MI')) ORDER BY wh.weekday, wh.start_time), '[]'::jsonb)
      INTO hours
      FROM working_hours wh WHERE wh.trainer_id = l.trainer_id AND wh.deleted_at IS NULL;

    RETURN jsonb_build_object(
        'state', 'open',
        'show_prices', l.show_prices,
        'most_chosen_pack_id', chosen,
        'hours', hours,
        'welcome_line', l.welcome_line,
        'questions', l.questions,
        'plans', plans,
        -- with every offered pack gone, joining without one is the only way left in
        'allow_no_plan', l.allow_no_plan OR jsonb_array_length(plans) = 0,
        'trainer', jsonb_build_object('name', tr.name, 'headline', tr.headline, 'bio', tr.bio, 'intro_video_url', tr.intro_video_url,
                                      'certifications', tr.certifications, 'specialities', tr.specialities, 'languages', tr.languages,
                                      'instagram_url', tr.instagram_url, 'youtube_url', tr.youtube_url,
                                      'google_reviews_url', tr.google_reviews_url, 'website_url', tr.website_url, 'facebook_url', tr.facebook_url,
                                      'city', tr.city, 'phone', tr.phone,
                                      'speciality_notes', COALESCE(tr.speciality_notes, '{}'::jsonb),
                                      'language_levels', COALESCE(tr.language_levels, '{}'::jsonb),
                                      'work', jsonb_build_object(
                                          'modes', COALESCE(tr.training_modes, '[]'::jsonb),
                                          'gym_name', CASE WHEN tr.training_modes ? 'gym_floor' THEN tr.gym_name END,
                                          'service_areas', CASE WHEN tr.training_modes ? 'home_visit' THEN COALESCE(tr.service_areas, '[]'::jsonb) ELSE '[]'::jsonb END,
                                          'online_platform', CASE WHEN tr.training_modes ? 'online' THEN tr.online_platform END,
                                          'online_anywhere', tr.training_modes ? 'online' AND COALESCE(tr.online_anywhere, false)),
                                      'experience', jsonb_build_object(
                                          'band', tr.experience_band, 'since', tr.coaching_since, 'show_since', tr.show_since_year,
                                          'clients_coached', CASE WHEN tr.clients_before IS NULL AND coached.clients = 0 THEN NULL
                                                                  ELSE COALESCE(tr.clients_before, 0) + coached.clients END,
                                          'places', COALESCE(tr.coached_places, '[]'::jsonb),
                                          'with', COALESCE(tr.experience_with, '[]'::jsonb),
                                          'highlights', COALESCE(tr.highlights, '[]'::jsonb))));
END $function$

;

