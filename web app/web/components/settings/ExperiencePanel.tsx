'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';

import { SavePin } from '@/components/settings/IdentityForm';
import { usePublishDraft } from '@/components/settings/ProfileDraft';
import { Plus } from '@/components/shell/Icons';
import type { Message } from '@/lib/auth/copy';
import { saveExperience } from '@/lib/profile/actions';
import type { CoachedPlace, Identity } from '@/lib/profile/api';
import {
  EXPERIENCE_WITH,
  FIRST_YEAR,
  MAX_EXPERIENCE_WITH,
  MAX_HIGHLIGHT,
  MAX_HIGHLIGHTS,
  MAX_PLACE,
  MAX_PLACES,
  bandLabel,
  bandOf,
  newestFirst,
  thisYear,
  yearsLabel,
} from '@/lib/profile/experience';
import { profileTabHref } from '@/lib/profile/tabs';
import { EXPERIENCE_BANDS } from '@/lib/setup/options';
import { Checkbox } from '@/web-components/ui/Checkbox';
import { Chip } from '@/web-components/ui/Chip';
import { TextField } from '@/web-components/ui/Field';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

/**
 * THE EXPERIENCE TAB, redrawn from the reference (4 Dec 2026, V57). Five cards:
 *
 *   · **How long you've been coaching**: the year they started, from which the years are worked out every January, or a
 *     band for someone who'd rather not give a year. Picking a band clears the year; typing a year picks its band. And
 *     what clients see: the band, or "Coaching since 2018".
 *   · **Clients you've coached**: a rough number for before InclineYou, what InclineYou has counted (clients with a
 *     delivered session), and the sum clients see.
 *   · **Where you've coached**: places with what they did and the years. Saved newest first.
 *   · **People you have the most experience with**: up to four. Who, not what: goals are Specialities.
 *   · **Highlights**: up to three lines.
 *
 * The band is still what the phone reads (V8); with a year the server keeps it in step.
 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const HIGHLIGHT_HINTS = ['e.g. 40+ clients to a first pull-up', 'e.g. State-level powerlifter', 'e.g. Ran my gym’s 12-week challenge'];

type Draft = {
  band: string;
  since: string;
  showSince: boolean;
  before: string;
  places: (CoachedPlace & { key: string })[];
  withIds: string[];
  highlights: string[];
};

let nextKey = 0;
const keyed = (p: CoachedPlace) => ({ ...p, key: `p${nextKey++}` });

function draftOf(i: Identity): Draft {
  return {
    band: i.coachingSince ? bandOf(thisYear() - i.coachingSince) : i.experienceBand,
    since: i.coachingSince ? String(i.coachingSince) : '',
    showSince: i.showSinceYear,
    before: i.clientsBefore == null ? '' : String(i.clientsBefore),
    places: i.coachedPlaces.map(keyed),
    withIds: i.experienceWith,
    highlights: [...i.highlights, '', '', ''].slice(0, MAX_HIGHLIGHTS),
  };
}

/** What Save compares and sends, as the server would store it. */
function wire(d: Draft) {
  const year = /^\d{4}$/.test(d.since) ? Number(d.since) : null;
  return {
    band: d.band,
    coachingSince: year,
    showSinceYear: year ? d.showSince : false,
    clientsBefore: d.before.trim() === '' ? null : Number(d.before),
    coachedPlaces: newestFirst(
      d.places
        .filter((p) => p.place.trim())
        .map((p) => ({
          place: p.place.trim(),
          ...(p.role?.trim() ? { role: p.role.trim() } : {}),
          ...(p.from ? { from: p.from } : {}),
          ...(p.current ? { current: true } : p.to ? { to: p.to } : {}),
        })),
    ),
    experienceWith: d.withIds,
    highlights: d.highlights.map((h) => h.trim()).filter(Boolean),
  };
}

export function ExperiencePanel({ initial }: { initial: Identity }) {
  const [saved, setSaved] = useState(() => wire(draftOf(initial)));
  const [d, setD] = useState<Draft>(() => draftOf(initial));
  const [coached, setCoached] = useState(initial.coached);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const publish = usePublishDraft();
  const now = thisYear();

  const w = wire(d);
  useEffect(() => {
    publish({
      experienceBand: w.band,
      coachingSince: w.coachingSince,
      showSinceYear: w.showSinceYear,
      clientsBefore: w.clientsBefore,
      coachedPlaces: w.coachedPlaces,
      experienceWith: w.experienceWith,
      highlights: w.highlights,
    });
    // `w` is rebuilt each render; its JSON is the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publish, JSON.stringify(w)]);

  const changed = <K extends keyof typeof w>(k: K) => JSON.stringify(w[k]) !== JSON.stringify(saved[k]);
  const dirty = (Object.keys(w) as (keyof typeof w)[]).some(changed);

  const yearError =
    d.since && !/^\d{4}$/.test(d.since) ? 'A year, like 2018.'
    : d.since && (Number(d.since) < FIRST_YEAR || Number(d.since) > now) ? `A year between ${FIRST_YEAR} and ${now}.`
    : null;
  const beforeError = d.before && (!/^\d+$/.test(d.before) || Number(d.before) > 100000) ? 'A whole number, like 120.' : null;
  const placeError = d.places.some((p) => p.from && p.to && !p.current && p.to < p.from) ? 'A place ends after it starts.' : null;
  const years = w.coachingSince ? now - w.coachingSince : null;

  function set(patch: Partial<Draft>) {
    if (message) setMessage(null);
    setD((x) => ({ ...x, ...patch }));
  }
  function setPlace(key: string, patch: Partial<CoachedPlace>) {
    set({ places: d.places.map((p) => (p.key === key ? { ...p, ...patch } : p)) });
  }

  function submit() {
    if (yearError || beforeError || placeError) {
      setMessage({ tone: 'err', icon: 'warn', lead: 'Check the fields marked above.', rest: yearError ?? beforeError ?? placeError ?? '' });
      return;
    }
    if (!w.band) {
      setMessage({ tone: 'err', icon: 'warn', lead: 'Give the year you started, or pick a band.' });
      return;
    }
    setMessage(null);
    start(async () => {
      const result = await saveExperience({
        band: w.band,
        ...(changed('coachingSince') ? { coachingSince: w.coachingSince } : {}),
        ...(changed('showSinceYear') ? { showSinceYear: w.showSinceYear } : {}),
        ...(changed('clientsBefore') ? { clientsBefore: w.clientsBefore } : {}),
        ...(changed('coachedPlaces') ? { coachedPlaces: w.coachedPlaces } : {}),
        ...(changed('experienceWith') ? { experienceWith: w.experienceWith } : {}),
        ...(changed('highlights') ? { highlights: w.highlights } : {}),
      });
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      const next = draftOf(result.identity);
      setD(next);
      setSaved(wire(next));
      setCoached(result.identity.coached);
      setMessage({ tone: 'ok', icon: 'check', lead: 'Saved.', rest: 'Clients see this on your page.' });
    });
  }

  const total = (w.clientsBefore ?? 0) + coached.clients;
  const firstOn = coached.firstSessionOn ? `${MONTHS[Number(coached.firstSessionOn.slice(5, 7)) - 1]} ${coached.firstSessionOn.slice(0, 4)}` : null;

  return (
    <form
      className="idx xpx"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {/* ── HOW LONG ───────────────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="xpx-long-t">
        <h2 className="idx-card__t" id="xpx-long-t">How long you’ve been coaching</h2>
        <p className="idx-card__sub">Count from your first paying client. Give the year and we keep the number right every January.</p>
        <div className="xpx-since">
          <TextField
            label="Started in"
            inputMode="numeric"
            maxLength={4}
            placeholder="e.g. 2018"
            value={d.since}
            error={yearError}
            disabled={pending}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '');
              const ok = /^\d{4}$/.test(v) && Number(v) >= FIRST_YEAR && Number(v) <= now;
              set({ since: v, ...(ok ? { band: bandOf(now - Number(v)) } : {}) });
            }}
          />
          <div className="xpx-since__n" aria-live="polite">
            {years !== null && !yearError ? (
              <>
                <b>{yearsLabel(years)}</b>
                <span>Becomes {yearsLabel(years + 1).toLowerCase()} in January {now + 1}. Nothing to update.</span>
              </>
            ) : (
              <span>Type the year and the years are worked out for you.</span>
            )}
          </div>
        </div>
        <div className="xpx-bands" role="radiogroup" aria-label="Or a band">
          {EXPERIENCE_BANDS.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={d.band === b.id}
              className="xpx-band"
              disabled={pending}
              onClick={() => set({ band: b.id, since: '', showSince: false })}
            >
              {b.label}
            </button>
          ))}
        </div>
        <p className="xpx-hint">Rather not give a year? Pick a band instead.</p>
        <div className="xpx-see">
          <span className="xpx-see__k">Clients see</span>
          <Segment label="Clients see" mode="single">
            <SegmentButton mode="single" pressed={!w.showSinceYear} onClick={() => set({ showSince: false })}>
              {bandLabel(d.band) || 'Your band'}
            </SegmentButton>
            <SegmentButton mode="single" pressed={w.showSinceYear} disabled={!w.coachingSince} onClick={() => set({ showSince: true })}>
              {w.coachingSince ? `Coaching since ${w.coachingSince}` : 'Coaching since…'}
            </SegmentButton>
          </Segment>
        </div>
      </section>

      {/* ── CLIENTS COACHED ────────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="xpx-clients-t">
        <h2 className="idx-card__t" id="xpx-clients-t">Clients you’ve coached</h2>
        <p className="idx-card__sub">
          {firstOn ? `InclineYou counts from ${firstOn}.` : 'InclineYou counts every client you deliver a session to here.'} Add a rough
          number for the years before.
        </p>
        <div className="xpx-tiles">
          <div className="xpx-tile">
            <TextField
              label="Before InclineYou, about"
              inputMode="numeric"
              placeholder="e.g. 120"
              value={d.before}
              error={beforeError}
              disabled={pending}
              onChange={(e) => set({ before: e.target.value.replace(/\D/g, '').slice(0, 6) })}
            />
            <span className="xpx-tile__f">Your best honest guess</span>
          </div>
          <div className="xpx-tile">
            <span className="xpx-tile__k">On InclineYou</span>
            <b className="tnum">{coached.clients}</b>
            <span className="xpx-tile__f">
              Counted for you · {coached.sessions} session{coached.sessions === 1 ? '' : 's'}
            </span>
          </div>
          <div className="xpx-tile xpx-tile--on">
            <span className="xpx-tile__k">Clients see</span>
            <b className="tnum">{total}</b>
            <span className="xpx-tile__f">{total === 0 ? 'Not shown until there is one' : `client${total === 1 ? '' : 's'} coached`}</span>
          </div>
        </div>
      </section>

      {/* ── WHERE ──────────────────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="xpx-where-t">
        <h2 className="idx-card__t" id="xpx-where-t">Where you’ve coached</h2>
        <p className="idx-card__sub">Gyms, studios, or on your own. Saved newest first.</p>
        {d.places.length > 0 && (
          <ol className="xpx-places">
            {d.places.map((p, i) => (
              <li key={p.key} className={`xpx-place${p.current ? ' is-now' : ''}`}>
                <div className="xpx-place__row">
                  <TextField
                    label="Place"
                    placeholder="Gym, studio or “Independent”"
                    maxLength={MAX_PLACE}
                    value={p.place}
                    disabled={pending}
                    onChange={(e) => setPlace(p.key, { place: e.target.value })}
                  />
                  <TextField
                    label="What you did"
                    placeholder="Personal trainer"
                    maxLength={MAX_PLACE}
                    value={p.role ?? ''}
                    disabled={pending}
                    onChange={(e) => setPlace(p.key, { role: e.target.value })}
                  />
                </div>
                <div className="xpx-place__row xpx-place__row--y">
                  <YearField label="From" value={p.from} disabled={pending} onChange={(v) => setPlace(p.key, { from: v })} />
                  <YearField
                    label="To"
                    value={p.current ? undefined : p.to}
                    placeholder={p.current ? 'Now' : 'Year'}
                    disabled={pending || !!p.current}
                    onChange={(v) => setPlace(p.key, { to: v })}
                  />
                  <Checkbox
                    label="I still work here"
                    checked={!!p.current}
                    disabled={pending}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPlace(p.key, { current: e.target.checked, ...(e.target.checked ? { to: undefined } : {}) })}
                  />
                  <button
                    type="button"
                    className="xpx-remove"
                    disabled={pending}
                    aria-label={`Remove ${p.place.trim() || `place ${i + 1}`}`}
                    onClick={() => set({ places: d.places.filter((x) => x.key !== p.key) })}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
        {placeError && <p className="xpx-err">{placeError}</p>}
        {d.places.length < MAX_PLACES ? (
          <button type="button" className="crt-own" disabled={pending} onClick={() => set({ places: [...d.places, keyed({ place: '' })] })}>
            <Plus size={14} /> Add a place
          </button>
        ) : (
          <p className="xpx-hint">That’s the most a profile holds ({MAX_PLACES}).</p>
        )}
      </section>

      {/* ── WHO WITH ───────────────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="xpx-with-t">
        <h2 className="idx-card__t" id="xpx-with-t">
          People you have the most experience with <span className="crt-opt">Optional · up to {MAX_EXPERIENCE_WITH}</span>
        </h2>
        <p className="idx-card__sub">
          Who, not what. Goals like weight loss go in <Link className="inv-link" href={profileTabHref('specialities')}>Specialities</Link>.
        </p>
        <div className="crt-cats" role="group" aria-label="People you have the most experience with">
          {EXPERIENCE_WITH.map((o) => {
            const on = d.withIds.includes(o.id);
            return (
              <Chip
                key={o.id}
                pressed={on}
                disabled={pending || (!on && d.withIds.length >= MAX_EXPERIENCE_WITH)}
                onClick={() => set({ withIds: on ? d.withIds.filter((x) => x !== o.id) : [...d.withIds, o.id] })}
              >
                {o.label}
              </Chip>
            );
          })}
        </div>
        <p className="xpx-hint tnum">
          {d.withIds.length} of {MAX_EXPERIENCE_WITH} picked
        </p>
      </section>

      {/* ── HIGHLIGHTS ─────────────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="xpx-hl-t">
        <h2 className="idx-card__t" id="xpx-hl-t">
          Highlights <span className="crt-opt">Optional · up to {MAX_HIGHLIGHTS}</span>
        </h2>
        <p className="idx-card__sub">Things a client would be glad to know. One line each, plain and true.</p>
        <ol className="xpx-hl">
          {d.highlights.map((h, i) => (
            <li key={i}>
              <span className="xpx-hl__n" aria-hidden="true">{i + 1}</span>
              <TextField
                label={`Highlight ${i + 1}`}
                hideLabel
                placeholder={HIGHLIGHT_HINTS[i]}
                maxLength={MAX_HIGHLIGHT}
                value={h}
                disabled={pending}
                onChange={(e) => set({ highlights: d.highlights.map((x, j) => (j === i ? e.target.value : x)) })}
              />
            </li>
          ))}
        </ol>
      </section>

      <SavePin pending={pending} dirty={dirty} message={message} />
    </form>
  );
}

/** A four-digit year as a short numeric field; half-typed is held as nothing until it is four digits. */
function YearField({
  label,
  value,
  placeholder = 'Year',
  disabled,
  onChange,
}: {
  label: string;
  value: number | undefined;
  placeholder?: string;
  disabled: boolean;
  onChange: (v: number | undefined) => void;
}) {
  const [text, setText] = useState(value ? String(value) : '');
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (value || text.length === 4) setText(value ? String(value) : '');
  }
  const now = thisYear();
  const bad = text.length === 4 && (Number(text) < FIRST_YEAR || Number(text) > now);
  return (
    <TextField
      label={label}
      inputMode="numeric"
      maxLength={4}
      placeholder={placeholder}
      value={text}
      disabled={disabled}
      error={bad ? `${FIRST_YEAR}–${now}` : text && text.length < 4 ? 'Four digits' : null}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, '');
        setText(v);
        const n = Number(v);
        onChange(v.length === 4 && n >= FIRST_YEAR && n <= now ? n : undefined);
      }}
    />
  );
}
