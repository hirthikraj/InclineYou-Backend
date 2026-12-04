-- V57 (4 Dec 2026, branch UI-revamp) — the profile's redesigned Experience tab.
--
-- All on trainer_business, so erase_account()'s delete of that row takes them. experience_band (V8) is unchanged and
-- still what the phone reads; when a start year is given the service also writes the band it implies.
--
-- * coaching_since: the year the trainer started coaching for pay. The number of years is derived, never stored, so it
--   stays true next year without an edit. show_since_year: clients see "Coaching since 2018" rather than the band.
-- * clients_before: about how many clients they coached before InclineYou. The public figure is this plus the clients
--   InclineYou has seen them deliver a session to (trainer_coached_counts()).
-- * coached_places: [{place, role, from, to, current}], newest first, ≤ 10 — where they have coached. Free text.
-- * experience_with: ≤ 4 ids of the people they have coached most (a catalogue in TrainerService, adults only).
-- * highlights: ≤ 3 lines, ≤ 120 characters each.
--
-- trainer_coached_counts() counts what InclineYou has seen: distinct clients with a delivered session the trainer ran
-- (logged_by = 'trainer'; a client's own self-run day is not the trainer's work), those sessions, and the first one's day.
-- It is not SECURITY DEFINER: called from a request it counts what the caller's row-level security lets it see; from
-- join_card() (definer) it counts every workspace.
--
-- join_card() is V56's, replaced in place to carry `experience` inside `trainer`. The invite card and the portal are
-- unchanged.

ALTER TABLE trainer_business
    ADD COLUMN coaching_since smallint,
    ADD COLUMN show_since_year boolean NOT NULL DEFAULT false,
    ADD COLUMN clients_before integer,
    ADD COLUMN coached_places jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN experience_with jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN highlights jsonb NOT NULL DEFAULT '[]',
    ADD CONSTRAINT trainer_business_coaching_since CHECK (coaching_since BETWEEN 1950 AND 2100),
    ADD CONSTRAINT trainer_business_clients_before CHECK (clients_before BETWEEN 0 AND 100000),
    ADD CONSTRAINT trainer_business_experience_arrays CHECK (jsonb_typeof(coached_places) = 'array'
        AND jsonb_typeof(experience_with) = 'array' AND jsonb_typeof(highlights) = 'array');

CREATE FUNCTION trainer_coached_counts(p_trainer uuid, OUT clients integer, OUT sessions integer, OUT first_on date)
    LANGUAGE sql STABLE SET search_path TO public, pg_catalog AS $$
    SELECT count(DISTINCT s.client_id)::int, count(*)::int, (min(s.scheduled_at) AT TIME ZONE 'Asia/Kolkata')::date
      FROM scheduled_session s
     WHERE s.trainer_id = p_trainer AND s.status = 'done' AND s.logged_by = 'trainer' AND s.deleted_at IS NULL
$$;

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
           b.experience_band, b.coaching_since, b.show_since_year, b.clients_before, b.coached_places, b.experience_with, b.highlights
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
                                      'experience', jsonb_build_object(
                                          'band', tr.experience_band, 'since', tr.coaching_since, 'show_since', tr.show_since_year,
                                          'clients_coached', CASE WHEN tr.clients_before IS NULL AND coached.clients = 0 THEN NULL
                                                                  ELSE COALESCE(tr.clients_before, 0) + coached.clients END,
                                          'places', COALESCE(tr.coached_places, '[]'::jsonb),
                                          'with', COALESCE(tr.experience_with, '[]'::jsonb),
                                          'highlights', COALESCE(tr.highlights, '[]'::jsonb))));
END $function$

;

