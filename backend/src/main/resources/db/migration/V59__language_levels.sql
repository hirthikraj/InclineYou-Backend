-- V59 (4 Dec 2026, branch UI-revamp) — the profile's redesigned Languages tab.
--
-- * trainer_business.language_levels: how well the trainer coaches in each language, keyed by its id in `languages`
--   (V8): fluent (can explain anything) · comfortable (sessions run fine) · basic (counting reps and simple cues).
--   Checked in TrainerService; an id that leaves the list is pruned there. A language with no entry reads as fluent,
--   which is what every list written before V59 meant. The list and its order are unchanged and still what the phone
--   reads. On trainer_business, so erase_account()'s delete of that row takes it.
--
-- join_card() is V58's, replaced in place to carry `language_levels` inside `trainer`.

ALTER TABLE trainer_business
    ADD COLUMN language_levels jsonb NOT NULL DEFAULT '{}',
    ADD CONSTRAINT trainer_business_language_levels_object CHECK (jsonb_typeof(language_levels) = 'object');

CREATE OR REPLACE FUNCTION public.join_card(p_slug character varying)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE l join_link%ROWTYPE; tr record; plans jsonb; coached record;
BEGIN
    SELECT jl.* INTO l FROM join_link jl
      JOIN trainer t ON t.id = jl.trainer_id
      JOIN tenant tn ON tn.id = jl.tenant_id
     WHERE jl.slug = lower(p_slug) AND jl.taking_joins AND t.deleted_at IS NULL AND tn.status = 'active';
    IF NOT FOUND THEN RETURN jsonb_build_object('state', 'closed'); END IF;

    SELECT t.name, b.headline, b.bio, b.intro_video_url, shown_certifications(b.certifications, b.certification_details) AS certifications, b.specialities, b.languages,
           b.instagram_url, b.youtube_url, b.city,
           CASE WHEN b.number_on_page THEN u.phone END AS phone,
           b.speciality_notes, b.language_levels, b.experience_band, b.coaching_since, b.show_since_year, b.clients_before, b.coached_places, b.experience_with, b.highlights
      INTO tr
      FROM trainer t
      LEFT JOIN trainer_business b ON b.trainer_id = t.id
      LEFT JOIN app_user u ON u.id = t.app_user_id AND u.deleted_at IS NULL
     WHERE t.id = l.trainer_id;

    SELECT * INTO coached FROM trainer_coached_counts(l.trainer_id);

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
                                      'city', tr.city, 'phone', tr.phone,
                                      'speciality_notes', COALESCE(tr.speciality_notes, '{}'::jsonb),
                                      'language_levels', COALESCE(tr.language_levels, '{}'::jsonb),
                                      'experience', jsonb_build_object(
                                          'band', tr.experience_band, 'since', tr.coaching_since, 'show_since', tr.show_since_year,
                                          'clients_coached', CASE WHEN tr.clients_before IS NULL AND coached.clients = 0 THEN NULL
                                                                  ELSE COALESCE(tr.clients_before, 0) + coached.clients END,
                                          'places', COALESCE(tr.coached_places, '[]'::jsonb),
                                          'with', COALESCE(tr.experience_with, '[]'::jsonb),
                                          'highlights', COALESCE(tr.highlights, '[]'::jsonb))));
END $function$

;

