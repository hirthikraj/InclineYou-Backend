'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';

import { dayProblem, weekHoursProblem, type DayHours } from '@/components/profile/WeeklyHours';
import { SavePin } from '@/components/settings/IdentityForm';
import { usePublishDraft } from '@/components/settings/ProfileDraft';
import { atGym, type PlaceDraft } from '@/components/settings/WorkPlaceFields';
import { daysFrom } from '@/components/settings/WorkingWeekFields';
import { Glyph } from '@/components/shell/Icons';
import type { Message } from '@/lib/auth/copy';
import { saveWorkPlace, saveWorkingDays } from '@/lib/profile/actions';
import type { Identity, StoredHour } from '@/lib/profile/api';
import type { PlaceHit } from '@/lib/places/types';
import {
  AREA_CAP,
  MAX_AREA_LENGTH,
  ONLINE_PLATFORMS,
  PICKED_MODES,
  TRAINING_MODES,
  cleanArea,
  modeLabel,
} from '@/lib/profile/work';
import {
  DEFAULT_WINDOWS,
  MIN_WINDOW_MINUTES,
  RIBBON_END,
  RIBBON_START,
  WEEKDAY_SHORT,
  formatDuration,
  formatMinute,
  formatWindow,
  mergeWindows,
  minutesPerDay,
  moveEdge,
  nextWindowAfter,
  sameWindows,
  type HourWindow,
} from '@/lib/setup/hours';
import { rupees } from '@/lib/setup/money';
import { Button } from '@/web-components/ui/Button';
import { TextField } from '@/web-components/ui/Field';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Switch, SwitchRow } from '@/web-components/ui/Switch';

/** A home-visit pack as the tab draws it: read off the price list, set on Packages. */
export interface HomePack {
  id: string;
  name: string;
  sessions: number | null;
  amount: number;
  basis: string;
  validityDays: number | null;
}

/**
 * WORK & HOURS — the profile's sixth tab, redrawn from the reference (4 Dec 2026, V60).
 *
 *   · **How you coach**: three cards — at a gym, home visits, online — and under them the switch for a client who mixes
 *     in-person and online sessions, which is what the old fourth card, *Hybrid*, meant (it is the same `hybrid` id).
 *   · One card per mode that is on: **your gym** (read-only, set on Gym share), **home visits** (the areas, and the
 *     prices of the home-visit packs on the price list) and **online coaching** (what live sessions run on, and whether
 *     clients outside the city are taken — V60).
 *   · **Weekly hours**: the week drawn as a chart, then a row per day with its switch, its windows and *Copy to working
 *     days*.
 *
 * Left out of the reference on purpose: travel time and a Gym / Home / Online tag per block wait until booking uses
 * them, and nothing here says clients filter or book by any of it, because nothing does yet.
 *
 * ── ONE FORM, ONE SAVE, ONLY WHAT CHANGED ───────────────────────────────────
 *
 * The answers are two records — columns over `PATCH /v1/trainers/me`, rows in `working_hours` over
 * `PATCH /v1/working-hours` — and the trainer cannot see the seam, so there is one Save (two primaries make the worse
 * failure: half the edits silently left behind). `placeDirty` and `weekDirty` gate their own request; a half that fails
 * stays dirty, so pressing Save again retries only it, and the sentence after says which half landed.
 * `saveWorkingDays` sends only the weekdays that changed. The V60 pair is sent only when it changed, so a backend
 * before V60 still takes every other edit here.
 *
 * A mode switched off keeps its answers (the areas, the platform): the server keeps them too, and switching the mode
 * back on brings them back. What a client reads follows the mode — `join_card()` and `workLines`.
 */
export function WorkPanel({
  identity,
  hours,
  homePacks,
}: {
  identity: Identity;
  hours: StoredHour[];
  /** Null when the price list could not be read. */
  homePacks: HomePack[] | null;
}) {
  const [savedPlace, setSavedPlace] = useState<Identity>(identity);
  const [place, setPlace] = useState<PlaceDraft>(() => draftOf(identity));
  const [platform, setPlatform] = useState(identity.onlinePlatform);
  const [anywhere, setAnywhere] = useState(identity.onlineAnywhere);

  const [savedWeek, setSavedWeek] = useState<DayHours>(() => daysFrom(hours));
  const [week, setWeek] = useState<DayHours>(() => daysFrom(hours));
  const [unanswered, setUnanswered] = useState(hours.length === 0);

  const [pressed, setPressed] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const publish = usePublishDraft();

  /* What a client reads goes to the preview card. The week and the map link do not: no client is shown either. */
  useEffect(() => {
    publish({
      trainingModes: place.modes,
      gymName: place.gymName,
      serviceAreas: place.areas,
      onlinePlatform: platform,
      onlineAnywhere: anywhere,
    });
  }, [publish, place.modes, place.gymName, place.areas, platform, anywhere]);

  const onlineDirty = platform !== savedPlace.onlinePlatform || anywhere !== savedPlace.onlineAnywhere;
  const placeDirty =
    // Compared as sets: a card toggled off and on again is not an edit.
    !sameSet(place.modes, savedPlace.trainingModes) || !sameSet(place.areas, savedPlace.serviceAreas) || onlineDirty;

  const weekChanged = week.some((windows, d) => !sameWindows(mergeWindows(windows), mergeWindows(savedWeek[d])));
  // An unanswered week is dirty from the first render: the suggestion on screen is not what the server holds.
  const weekDirty = weekChanged || unanswered;
  const dirty = placeDirty || weekDirty;
  const weekProblemNow = weekHoursProblem(week);

  function touch() {
    if (message) setMessage(null);
  }
  function setModes(modes: string[]) {
    touch();
    setPlace((p) => ({ ...p, modes }));
  }
  function toggleMode(id: string) {
    setModes(place.modes.includes(id) ? place.modes.filter((m) => m !== id) : [...place.modes, id]);
  }

  function submit() {
    setPressed(true);
    // The week's own validity blocks the whole save: two halves landing at different times because one had an error
    // is the partial-success confusion this screen is built to avoid, and the row already says what to fix.
    if (weekDirty && weekProblemNow !== 'none') return;
    setMessage(null);

    start(async () => {
      const saved: string[] = [];
      const failures: { half: string; message: string }[] = [];

      if (placeDirty) {
        const result = await saveWorkPlace({
          // The gym is Gym share's: these four go back exactly as they were loaded, so a Save here never moves it.
          workMode: place.mode,
          gymName: place.gymName,
          gymPlace: asHit(place.gymPlace),
          mapLink: place.mapLink,
          trainingModes: place.modes,
          serviceAreas: place.areas,
          ...(onlineDirty ? { onlinePlatform: platform, onlineAnywhere: anywhere } : {}),
        });
        if (result.ok) {
          setSavedPlace(result.identity);
          setPlace(draftOf(result.identity));
          setPlatform(result.identity.onlinePlatform);
          setAnywhere(result.identity.onlineAnywhere);
          saved.push('how you coach');
        } else {
          failures.push({ half: 'How you coach', message: result.message });
        }
      }

      if (weekDirty) {
        const result = await saveWorkingDays(week);
        if (result.ok) {
          // Merged, because that is what was written: two touching windows become one row.
          const merged = week.map((windows) => mergeWindows(windows));
          setSavedWeek(merged);
          setWeek(merged);
          setUnanswered(false);
          saved.push('your weekly hours');
        } else {
          failures.push({ half: 'Your weekly hours', message: result.message });
        }
      }

      setPressed(false);
      setMessage(outcome(saved, failures, week));
    });
  }

  const modes = place.modes;
  const unknownModes = modes.filter((id) => !TRAINING_MODES.some((m) => m.id === id));
  const inPerson = modes.includes('gym_floor') || modes.includes('home_visit');

  return (
    <form
      className="idx wkx"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="idx-card" aria-labelledby="wkx-how-t">
        <h2 className="idx-card__t" id="wkx-how-t">How you coach</h2>
        <p className="idx-card__sub">Pick every way you take clients. Your page says these, with the details below.</p>
        <div className="wkx-modes" role="group" aria-label="Ways you coach">
          {PICKED_MODES.map((id) => {
            const option = TRAINING_MODES.find((m) => m.id === id)!;
            const on = modes.includes(id);
            return (
              <button
                key={id}
                type="button"
                className={`wkx-mode${on ? ' is-on' : ''}`}
                aria-pressed={on}
                disabled={pending}
                onClick={() => toggleMode(id)}
              >
                <span className="wkx-mode__ic" aria-hidden="true">{MODE_ICON[id]}</span>
                <span className="wkx-mode__t">
                  <b>{option.label}</b>
                  <span>{MODE_NOTE[id]}</span>
                </span>
                <span className="wkx-mode__ck" aria-hidden="true">
                  {on && <Glyph size={14}><path d="M5 12.5l4.5 4.5L19 7" /></Glyph>}
                </span>
              </button>
            );
          })}
        </div>
        <SwitchRow
          className="wkx-sw"
          checked={modes.includes('hybrid')}
          disabled={pending}
          title="A client can mix in-person and online sessions"
          example={
            modes.includes('online') && inPerson
              ? 'Some weeks on the floor or at home, some on a call. This is what “Hybrid” used to mean.'
              : 'Means something once online and an in-person way are both on. This is what “Hybrid” used to mean.'
          }
          onChange={(on) => setModes(on ? [...modes, 'hybrid'] : modes.filter((m) => m !== 'hybrid'))}
        />
        {/* A mode the catalogue has lost (a newer build, a `custom:` entry) is drawn rather than hidden: an id nobody can
            see is still counted and is written back on every Save. */}
        {unknownModes.length > 0 && (
          <div className="spx-chips" role="group" aria-label="Other ways you coach">
            {unknownModes.map((id) => (
              <button key={id} type="button" className="spx-chip is-on" disabled={pending} aria-label={`Remove ${modeLabel(id)}`} onClick={() => toggleMode(id)}>
                {modeLabel(id)} <XGlyph />
              </button>
            ))}
          </div>
        )}
        {modes.filter((m) => m !== 'hybrid').length === 0 && (
          <p className="crt-empty">Pick at least one, or your page will not say how you coach.</p>
        )}
      </section>

      {modes.includes('gym_floor') && <GymCard place={place} saved={savedPlace} />}

      {modes.includes('home_visit') && (
        <HomeCard
          areas={place.areas}
          packs={homePacks}
          disabled={pending}
          onAreas={(areas) => {
            touch();
            setPlace((p) => ({ ...p, areas }));
          }}
        />
      )}

      {modes.includes('online') && (
        <section className="idx-card" aria-labelledby="wkx-on-t">
          <h2 className="idx-card__t" id="wkx-on-t">Online coaching</h2>
          <div className="wkx-on">
            <div className="wkx-field wkx-plat">
              <span className="wkx-field__l">Live sessions on</span>
              <Segment label="Live sessions on" mode="single">
                {ONLINE_PLATFORMS.map((p) => (
                  <SegmentButton
                    key={p.id}
                    mode="single"
                    pressed={platform === p.id}
                    disabled={pending}
                    onClick={() => {
                      touch();
                      // Pressing the one already picked un-says it: there is no "none" button to reach for.
                      setPlatform(platform === p.id ? '' : p.id);
                    }}
                  >
                    {p.label}
                  </SegmentButton>
                ))}
              </Segment>
              <p className="xpx-hint">Shown on your page so a client knows what to use. You send the link yourself.</p>
            </div>
            <div className="wkx-panel">
              <span className="wkx-panel__t">
                <b>Take online clients outside {identity.city.trim() || 'your city'}</b>
                <small>You show up for clients anywhere in India.</small>
              </span>
              <Switch
                checked={anywhere}
                disabled={pending}
                label={`Take online clients outside ${identity.city.trim() || 'your city'}`}
                onChange={(on) => {
                  touch();
                  setAnywhere(on);
                }}
              />
            </div>
          </div>
        </section>
      )}

      <WeekCard
        week={week}
        unanswered={unanswered}
        showProblem={pressed}
        disabled={pending}
        onChange={(next) => {
          touch();
          setWeek(next);
        }}
      />

      <SavePin
        pending={pending}
        dirty={dirty}
        message={message}
        unsaved={
          <>
            <b style={{ color: 'var(--tx-warn)' }}>Unsaved changes.</b>{' '}
            {placeDirty && weekDirty
              ? 'Saving writes how you coach and your weekly hours.'
              : placeDirty
                ? 'Saving writes how you coach.'
                : 'Saving writes your weekly hours.'}{' '}
            Switching tab loses them.
          </>
        }
      />
    </form>
  );
}

/* ------------------------------------------------------------------ the gym */

function GymCard({ place, saved }: { place: PlaceDraft; saved: Identity }) {
  const has = atGym(place) && place.gymName.trim() !== '';
  const where = saved.gymPlace ? [saved.gymPlace.address, saved.gymPlace.city].filter(Boolean).join(', ') : '';
  return (
    <section className="idx-card" aria-labelledby="wkx-gym-t">
      <div className="wkx-hd">
        <h2 className="idx-card__t" id="wkx-gym-t">Your gym</h2>
        <Link className="inv-link" href="/business/gym">{has ? 'Deal on Gym share' : 'Set up Gym share'}</Link>
      </div>
      {has ? (
        <div className="wkx-gym">
          <span className="wkg__ic" aria-hidden="true">{place.gymName.trim().charAt(0).toUpperCase()}</span>
          <span className="wkg__t">
            <b>{place.gymName}</b>
            <small>
              {where || 'No address on file'}
              {saved.mapLink && (
                <>
                  {' · '}
                  <a href={saved.mapLink} target="_blank" rel="noreferrer noopener">Map</a>
                </>
              )}
            </small>
          </span>
        </div>
      ) : (
        <p className="crt-empty">No gym yet. Add it on Gym share, with your pay terms and payouts, and it shows here.</p>
      )}
      <p className="xpx-hint">Clients see the gym’s name. Its deal and payouts stay between you and the gym.</p>
    </section>
  );
}

/* -------------------------------------------------------------- home visits */

function HomeCard({
  areas,
  packs,
  disabled,
  onAreas,
}: {
  areas: string[];
  packs: HomePack[] | null;
  disabled: boolean;
  onAreas: (next: string[]) => void;
}) {
  const [own, setOwn] = useState('');
  const full = areas.length >= AREA_CAP;

  function add() {
    const area = cleanArea(own);
    setOwn('');
    // Case-insensitively: "Indiranagar" and "indiranagar" are one neighbourhood and the server's de-duplication is exact.
    if (!area || full || areas.some((a) => a.toLowerCase() === area.toLowerCase())) return;
    onAreas([...areas, area]);
  }

  return (
    <section className="idx-card" aria-labelledby="wkx-home-t">
      <h2 className="idx-card__t" id="wkx-home-t">Home visits</h2>
      <p className="idx-card__sub">The neighbourhoods you travel to, as a client would say them.</p>
      {areas.length > 0 ? (
        <div className="spx-chips" role="group" aria-label="Areas you cover">
          {areas.map((a) => (
            <button key={a} type="button" className="spx-chip is-on" disabled={disabled} aria-label={`Remove ${a}`} onClick={() => onAreas(areas.filter((x) => x !== a))}>
              {a} <XGlyph />
            </button>
          ))}
        </div>
      ) : (
        <p className="crt-empty">No areas yet. Without them, “home visits” is not something a client can act on.</p>
      )}
      <div className="spx-own">
        <TextField
          label="Add an area"
          placeholder="e.g. Adyar, Indiranagar"
          maxLength={MAX_AREA_LENGTH}
          value={own}
          disabled={disabled || full}
          hint={full ? `That is ${AREA_CAP}. Remove one to add another.` : undefined}
          onChange={(e) => setOwn(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button variant="secondary" disabled={disabled || full || !own.trim()} onClick={add}>
          Add
        </Button>
      </div>

      <div className="wkx-price">
        <div className="wkx-hd">
          <span className="wkx-field__l">Home visit price</span>
          <Link className="inv-link" href="/business/packages">Open Packages</Link>
        </div>
        {packs === null ? (
          <p className="crt-empty">Your price list didn’t load. Packages has it.</p>
        ) : packs.length === 0 ? (
          <p className="crt-empty">No home-visit packs on your price list yet. Add one on Packages and it shows here.</p>
        ) : (
          <ul className="wkx-packs">
            {packs.map((p) => (
              <li key={p.id}>
                <span className="wkx-packs__n">
                  <b>{p.name}</b>
                  <span>{packTerms(p)}</span>
                </span>
                <span className="wkx-packs__a tnum">
                  {rupees(p.amount)}
                  {p.basis === 'sessions' && p.sessions != null && p.sessions > 1 && (
                    <small>{rupees(p.amount / p.sessions)} a session</small>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function packTerms(p: HomePack): string {
  if (p.basis === 'sessions') {
    const n = p.sessions ?? 0;
    const s = n === 1 ? '1 session' : `${n} sessions`;
    return p.validityDays ? `${s} · ${p.validityDays} days` : s;
  }
  return p.validityDays ? `${p.validityDays} days, unlimited sessions` : 'By the period';
}

/* ------------------------------------------------------------ weekly hours */

const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function WeekCard({
  week,
  unanswered,
  showProblem,
  disabled,
  onChange,
}: {
  week: DayHours;
  unanswered: boolean;
  showProblem: boolean;
  disabled: boolean;
  onChange: (next: DayHours) => void;
}) {
  // A day switched off remembers its hours until the tab is left, so switching it back on is not retyping them.
  const [parked, setParked] = useState<Record<number, HourWindow[]>>({});
  const workDays = week.filter((d) => d.length > 0).length;
  const total = week.reduce((sum, d) => sum + minutesPerDay(d), 0);
  const problem = weekHoursProblem(week);

  const setDay = (day: number, windows: HourWindow[]) => onChange(week.map((w, d) => (d === day ? windows : w)));

  function toggleDay(day: number, on: boolean) {
    if (on) {
      const back = parked[day];
      setDay(day, (back && back.length > 0 ? back : DEFAULT_WINDOWS).map((w) => ({ ...w })));
    } else {
      setParked((p) => ({ ...p, [day]: week[day] }));
      setDay(day, []);
    }
  }

  function copyToWorkingDays(from: number) {
    onChange(week.map((w, d) => (d !== from && w.length > 0 ? week[from].map((x) => ({ ...x })) : w)));
  }

  function setEdge(day: number, i: number, edge: 'start' | 'end', value: string) {
    const m = minuteOf(value);
    if (m === null) return;
    setDay(day, week[day].map((x, j) => (j === i ? moveEdge(x, edge, edge === 'end' && m === 0 ? 24 * 60 : m) : x)));
  }

  return (
    <section className="idx-card wkx-wk" aria-labelledby="wkx-wk-t">
      <div className="wkx-wk__hd">
        <span>
          <h2 className="idx-card__t" id="wkx-wk-t">Weekly hours</h2>
          <p className="idx-card__sub">
            {unanswered
              ? 'You have not set a week yet, so this is a suggestion. Nothing below is stored until you press Save.'
              : 'The hours your diary is laid out on, and the times offered when you book a client.'}
          </p>
        </span>
        <span className="wkx-total">
          <b className="tnum">{formatDuration(total)}</b>
          <small>
            a week · {workDays} {workDays === 1 ? 'day' : 'days'}
          </small>
        </span>
      </div>

      <WeekChart week={week} />

      {showProblem && problem === 'empty' && (
        <p className="fld__e">Give at least one day some hours. A week with none leaves add-client no times to offer.</p>
      )}

      <ul className="wkx-days">
        {week.map((windows, day) => {
          const on = windows.length > 0;
          const name = DAY_LONG[day];
          const bad = dayProblem(windows);
          return (
            <li key={day} className={`wkx-day${on ? '' : ' is-off'}`}>
              <span className="wkx-day__n">
                <Switch checked={on} disabled={disabled} label={`Work on ${name}`} onChange={(v) => toggleDay(day, v)} />
                <b>{WEEKDAY_SHORT[day]}</b>
              </span>
              <div className="wkx-day__w">
                {!on ? (
                  <span className="wkx-day__off">Rest day</span>
                ) : (
                  windows.map((w, i) => (
                    <div key={i} className="wkx-win">
                      <TextField
                        type="time"
                        step={300}
                        label={`${name}, hours ${i + 1} start`}
                        hideLabel
                        className="wkx-time"
                        value={hhmm(w.startMinute)}
                        disabled={disabled}
                        onChange={(e) => setEdge(day, i, 'start', e.target.value)}
                      />
                      <span className="wkp__to">to</span>
                      <TextField
                        type="time"
                        step={300}
                        label={`${name}, hours ${i + 1} end`}
                        hideLabel
                        className="wkx-time"
                        value={hhmm(w.endMinute)}
                        disabled={disabled}
                        onChange={(e) => setEdge(day, i, 'end', e.target.value)}
                      />
                      <span className="wkx-win__len tnum">{formatDuration(Math.max(0, w.endMinute - w.startMinute))}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        className="wkx-win__x"
                        label={`Remove ${name} hours ${i + 1}`}
                        icon={<XGlyph />}
                        disabled={disabled}
                        onClick={() => setDay(day, windows.filter((_, j) => j !== i))}
                      />
                    </div>
                  ))
                )}
                {bad === 'too-short' ? (
                  <p className="fld__e">Hours have to run at least {MIN_WINDOW_MINUTES} minutes.</p>
                ) : bad === 'overlap' ? (
                  <p className="fld__e">These hours overlap. Change one so they do not.</p>
                ) : null}
              </div>
              <span className="wkx-day__a">
                {on && (
                  <>
                    <Button variant="secondary" size="sm" disabled={disabled} onClick={() => setDay(day, [...windows, nextWindowAfter(windows)])}>
                      + Hours
                    </Button>
                    <button type="button" className="wkx-copy" disabled={disabled} onClick={() => copyToWorkingDays(day)}>
                      Copy to working days
                    </button>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "06:00" for a minute of the day, as a time input takes it; the day's end is "00:00". */
function hhmm(m: number): string {
  const v = m % (24 * 60);
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

function minuteOf(value: string): number | null {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * The week at a glance: a row per day, time running across, each window a bar. The scale is 05:30–21:30 and widens to
 * fit any window outside it, so an early start is drawn rather than clipped.
 */
function WeekChart({ week }: { week: DayHours }) {
  const all = week.flat();
  const left = Math.min(RIBBON_START, ...all.map((w) => Math.floor(w.startMinute / 60) * 60));
  const right = Math.max(RIBBON_END, ...all.map((w) => Math.ceil(w.endMinute / 60) * 60 + 30));
  const span = right - left;
  const ticks = [6, 9, 12, 15, 18, 21].map((h) => h * 60).filter((m) => m > left && m < right);
  const pct = (m: number) => `${((m - left) / span) * 100}%`;

  return (
    <figure className="wkx-chart">
      <div className="wkx-chart__row wkx-chart__row--axis" aria-hidden="true">
        <span />
        <div className="wkx-chart__ticks">
          {ticks.map((m) => (
            <span key={m} style={{ left: pct(m) }}>{formatMinute(m).replace(':00', '').toLowerCase()}</span>
          ))}
        </div>
      </div>
      {week.map((windows, d) => (
        <div key={d} className={`wkx-chart__row${windows.length > 0 ? '' : ' is-off'}`} aria-hidden="true">
          <b className="wkx-chart__d">{WEEKDAY_SHORT[d].slice(0, 2)}</b>
          <div className="wkx-chart__track">
            {mergeWindows(windows).map((w, i) => (
              <span
                key={i}
                className="wkx-chart__bar"
                style={{ left: pct(w.startMinute), width: `${((w.endMinute - w.startMinute) / span) * 100}%` }}
                title={`${DAY_LONG[d]} ${formatWindow(w)}`}
              />
            ))}
          </div>
        </div>
      ))}
      <figcaption className="sr-only">
        {week
          .map((w, d) => `${DAY_LONG[d]}: ${w.length > 0 ? mergeWindows(w).map(formatWindow).join(', ') : 'rest day'}`)
          .join('. ')}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ helpers */

const MODE_NOTE: Record<string, string> = {
  gym_floor: 'They come to the floor you work on',
  home_visit: 'You travel to them, in the areas below',
  online: 'Live on a call, or a plan checked on one',
};

const MODE_ICON: Record<string, React.ReactNode> = {
  gym_floor: (
    <Glyph size={20}>
      <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
    </Glyph>
  ),
  home_visit: (
    <Glyph size={20}>
      <path d="M3.5 11 12 4l8.5 7" />
      <path d="M5.5 9.5V20h13V9.5M10 20v-5.5h4V20" />
    </Glyph>
  ),
  online: (
    <Glyph size={20}>
      <rect x="3" y="6.5" width="12.5" height="11" rx="2" />
      <path d="m15.5 10.5 5-3v9l-5-3" />
    </Glyph>
  ),
};

function XGlyph() {
  return (
    <Glyph size={13}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Glyph>
  );
}

function draftOf(identity: Identity): PlaceDraft {
  return {
    mode: identity.workMode,
    gymName: identity.gymName,
    gymPlace: identity.gymPlace,
    mapLink: identity.mapLink,
    modes: identity.trainingModes,
    areas: identity.serviceAreas,
  };
}

/** A stored directory row, or a fresh pick, as what `saveWorkPlace` sends. Coordinates the store has and we do not are left null — the server keeps its own. */
function asHit(p: PlaceDraft['gymPlace']): PlaceHit | null {
  if (!p) return null;
  if ('lat' in p) return p;
  return {
    placeId: p.placeId,
    name: p.name,
    address: p.address ?? '',
    city: p.city ?? '',
    lat: null,
    lng: null,
    mapLink: p.mapLink ?? '',
  };
}

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v) => b.includes(v));
}

/** What the save did, as one sentence — and when it half worked, which half, so pressing Save again is understood. */
function outcome(saved: string[], failures: { half: string; message: string }[], week: DayHours): Message {
  if (failures.length === 0) {
    return {
      tone: 'ok',
      icon: 'check',
      lead: 'Saved.',
      rest: saved.includes('your weekly hours')
        ? `${week.filter((d) => d.length > 0).length} working days, ${formatDuration(week.reduce((sum, d) => sum + minutesPerDay(d), 0))} a week.`
        : 'Your page shows it now.',
    };
  }
  if (saved.length === 0) {
    return { tone: 'err', icon: 'warn', lead: failures[0].message, rest: failures.length > 1 ? failures[1].message : undefined };
  }
  return {
    tone: 'warn',
    icon: 'warn',
    lead: `${saved[0].charAt(0).toUpperCase()}${saved[0].slice(1)} saved. ${failures[0].half} did not.`,
    rest: `${failures[0].message} Your unsaved changes are still on screen. Press Save again to retry just that half.`,
  };
}
