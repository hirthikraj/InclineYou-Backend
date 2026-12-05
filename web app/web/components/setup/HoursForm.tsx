'use client';

import Link from 'next/link';
import { useState } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { IconCheck } from '@/components/auth/Icons';
import { daysFrom, dayProblem, weekHoursProblem, type DayHours } from '@/components/profile/WeeklyHours';
import { saveHours, skipStep } from '@/lib/setup/actions';
import type { StoredHour } from '@/lib/setup/api';
import {
  DEFAULT_WINDOWS,
  MINUTES_IN_DAY,
  MIN_WINDOW_MINUTES,
  WEEKDAY_SHORT,
  formatDuration,
  mergeWindows,
  minutesPerDay,
  moveEdge,
  nextWindowAfter,
  sameWindows,
  type HourWindow,
} from '@/lib/setup/hours';
import { initialsOf } from '@/lib/setup/options';
import { SETUP_PARTS, partOf } from '@/lib/setup/parts';
import { STEP_LABELS, stepAfter, stepBefore, stepHref, type SetupState } from '@/lib/setup/steps';
import { avatarToken, formatHourMark, formatMinuteRange } from '@/lib/today/time';
import { Switch } from '@/web-components/ui/Switch';
import { SetupFrame } from './SetupFrame';
import { skipHomeAction } from './StepFoot';
import { useStepAction } from './useStepAction';

/**
 * Step 3 · WHEN YOU WORK (5 Dec 2026, from the reference): a usual week to start from, the days, and the hours — one
 * set for every working day, or a day of its own when a row of the week is tapped.
 *
 * Nothing is written until Continue (`saveHours`, which PATCHes only the weekdays whose answer changed), so the foot
 * says what Skip leaves rather than the reference's "Saved as you tap". Its preview's "Book a session" is drawn as
 * *times you can book* — clients do not book themselves on this product (the portal draws booking as Coming soon), the
 * trainer books inside these hours. Its "Your diary opens at 6 AM" and "Reports: booked vs open hours" are left out:
 * neither reads this week today.
 *
 * The usual session length at the foot is V65's `trainer_business.session_minutes`: a booking with no length and no
 * client length takes it (it was a 60 in the server). The reference's "a pack can have its own length" is not said —
 * a pack has no length; a client's week does.
 */

const PRESETS: { key: string; label: string; windows: HourWindow[] }[] = [
  { key: 'split', label: 'Mornings + evenings', windows: DEFAULT_WINDOWS },
  { key: 'morning', label: 'Mornings', windows: [{ startMinute: 360, endMinute: 720 }] },
  { key: 'evening', label: 'Evenings', windows: [{ startMinute: 960, endMinute: 1260 }] },
  { key: 'full', label: 'Full day', windows: [{ startMinute: 360, endMinute: 720 }, { startMinute: 900, endMinute: 1260 }] },
];

/** The lengths the step offers. The column takes 15–240 in 5s; Settings may offer the rest later. */
const LENGTHS = [30, 45, 60, 90];

const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const STEP = 30;
const MAX_BLOCKS = 4;
/** The default week's days, for a trainer who unticks everything and then picks a usual week. */
const MON_SAT = [0, 1, 2, 3, 4, 5];

const copy = (ws: HourWindow[]) => ws.map((w) => ({ ...w }));
const workDays = (week: DayHours) => week.flatMap((d, i) => (d.length > 0 ? [i] : []));

export function HoursForm({ stored, state }: { stored: StoredHour[]; state: SetupState }) {
  const { run, pending, message, setMessage } = useStepAction();

  // A resumed trainer sees the week they saved; a fresh one the Mon–Sat suggestion, not stored until Continue.
  const [week, setWeek] = useState<DayHours>(() => daysFrom(stored));
  const [tpl, setTpl] = useState<HourWindow[]>(() => {
    const d = workDays(week);
    return copy(d.length ? week[d[0]] : DEFAULT_WINDOWS);
  });
  const [same, setSame] = useState(() => {
    const d = workDays(week);
    return d.every((x) => sameWindows(week[x], week[d[0]]));
  });
  const [day, setDay] = useState<number>(() => workDays(week)[0] ?? 0);
  const [minutes, setMinutes] = useState<number>(state.sessionMinutes || 60);

  const days = workDays(week);
  const problem = weekHoursProblem(week);
  /** The windows being edited: every working day's while they share hours (`tpl`), else the picked day's. */
  const editing = same ? tpl : week[day];
  const editingProblem = dayProblem(editing);
  const preset = same ? PRESETS.find((p) => sameWindows(mergeWindows(tpl), p.windows))?.key : undefined;
  const first = state.name.split(' ')[0] || 'coach';
  const here = partOf('hours');
  const next = stepAfter('hours');
  const back = stepBefore('hours');
  const skipHome = skipHomeAction(state, run);

  function touch() {
    if (message) setMessage(null);
  }

  function pickPreset(windows: HourWindow[]) {
    const on = days.length ? days : MON_SAT;
    setTpl(copy(windows));
    setSame(true);
    setWeek(week.map((_, d) => (on.includes(d) ? copy(windows) : [])));
    touch();
  }

  function toggleDay(d: number) {
    const on = week[d].length > 0;
    setWeek(week.map((w, i) => (i === d ? (on ? [] : copy(tpl.length ? tpl : DEFAULT_WINDOWS)) : w)));
    if (!same && !on) setDay(d);
    if (!same && on && day === d) setDay(days.find((x) => x !== d) ?? d);
    touch();
  }

  function edit(windows: HourWindow[]) {
    if (same) {
      setTpl(windows);
      setWeek(week.map((w) => (w.length > 0 ? copy(windows) : w)));
    } else {
      setWeek(week.map((w, i) => (i === day ? windows : w)));
    }
    touch();
  }

  function setSameHours(on: boolean) {
    if (on) {
      // Back to one set: the day being looked at becomes everybody's.
      const from = week[day].length ? week[day] : tpl;
      setTpl(copy(from));
      setWeek(week.map((w) => (w.length > 0 ? copy(from) : w)));
    } else {
      setDay(days.includes(day) ? day : (days[0] ?? 0));
    }
    setSame(on);
    touch();
  }

  function pickDay(d: number) {
    if (week[d].length === 0) return;
    if (same) setSame(false);
    setDay(d);
  }

  function submit() {
    if (problem === 'empty') {
      setMessage({ tone: 'warn', icon: 'warn', lead: 'Give at least one day some hours,', rest: 'or skip the step.' });
      return;
    }
    if (problem !== 'none') {
      setMessage({ tone: 'warn', icon: 'warn', lead: 'Two blocks on one day overlap, or one is under 30 minutes.', rest: 'Fix it in the hours above.' });
      return;
    }
    run(() => saveHours(week, minutes));
  }

  const off = WEEKDAY_SHORT.filter((_, d) => week[d].length === 0);
  const daysLine = days.length
    ? `${days.length} day${days.length === 1 ? '' : 's'} a week${off.length ? ` · ${listOff(off)} off` : ''}`
    : 'No days picked';

  return (
    <SetupFrame
      current="hours"
      state={state}
      out={skipHome ? <button type="button" className="stf__later" onClick={skipHome} disabled={pending}>Finish later</button> : null}
      foot={
        <>
          {back ? <Link className="stf__back" href={stepHref(back)}>Back</Link> : <span />}
          <span className="stf__note">Skip it and we&rsquo;ll use Mon&ndash;Sat, 6&ndash;11 AM and 5&ndash;9 PM.</span>
          <button type="button" className="stf__skip" disabled={pending} onClick={() => run(() => skipStep('hours'))}>
            Skip this step
          </button>
          <button type="submit" form="hours-form" className="stf__go stf__go--ink" disabled={pending}>
            {pending ? 'Saving…' : next ? <>Continue<span className="stf__to"> <span aria-hidden="true">→</span> {STEP_LABELS[next]}</span></> : 'Continue'}
          </button>
        </>
      }
    >
      <div className="stn">
        <form
          id="hours-form"
          className="stn__form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <p className="stn__k">Step {here + 1} of {SETUP_PARTS.length} · {SETUP_PARTS[here].title}</p>
          <h1 className="stn__h">When are you free to train, {first}?</h1>
          <p className="stn__sub">Pick the week that looks most like yours, then nudge it. Clients&rsquo; sessions are booked inside these hours.</p>

          <p className="stn__l stc__q" id="preset-l">Start from a usual week</p>
          <div className="sth__presets" role="radiogroup" aria-labelledby="preset-l">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={preset === p.key}
                className="sth__preset"
                disabled={pending}
                onClick={() => pickPreset(p.windows)}
              >
                <b>{p.label}</b>
                <Track windows={p.windows} from={300} to={1320} mini />
                <small>
                  {p.windows.map((w, i) => (
                    <span key={i}>{i > 0 ? ' · ' : ''}<span className="sth__nb">{shortRange(w)}</span></span>
                  ))}
                </small>
              </button>
            ))}
          </div>

          <div className="stn__lrow stc__q">
            <p className="stn__l" id="days-l">Days you work</p>
            <span className="sth__count">{daysLine}</span>
          </div>
          <div className="sth__days" role="group" aria-labelledby="days-l">
            {WEEKDAY_SHORT.map((name, d) => (
              <button
                key={name}
                type="button"
                aria-pressed={week[d].length > 0}
                aria-label={DAY_LONG[d]}
                className="sth__day"
                disabled={pending}
                onClick={() => toggleDay(d)}
              >
                {name}
              </button>
            ))}
          </div>

          <section className="sth__card" aria-labelledby="hrs-l">
            <div className="sth__head">
              <div>
                <p className="sth__t" id="hrs-l">{same ? 'Hours for every working day' : `Hours for ${DAY_LONG[day]}`}</p>
                <p className="sth__s">
                  {same
                    ? 'Change once, every day follows. Tap a day below to give it its own hours.'
                    : 'Only this day changes. Tap another day below, or switch back to the same hours.'}
                </p>
              </div>
              <span className="sth__same">
                <span aria-hidden="true">Same hours every day</span>
                <Switch checked={same} onChange={setSameHours} label="Same hours every working day" disabled={pending || days.length === 0} />
              </span>
            </div>

            {days.length === 0 ? (
              <p className="sth__empty">Pick the days you work above.</p>
            ) : (
              <>
                <div className="sth__blocks">
                  {editing.map((w, i) => (
                    <div key={i} className="sth__block">
                      <span className="sth__bl">
                        <b>Block {i + 1}</b>
                        <small>{formatDuration(Math.max(0, w.endMinute - w.startMinute))}</small>
                      </span>
                      <Stepper
                        label={`Block ${i + 1} starts`}
                        value={w.startMinute}
                        disabled={pending}
                        canDown={w.startMinute - STEP >= 0}
                        canUp={w.startMinute + STEP <= MINUTES_IN_DAY - MIN_WINDOW_MINUTES}
                        onStep={(dir) => edit(editing.map((x, j) => (j === i ? moveEdge(x, 'start', x.startMinute + dir * STEP) : x)))}
                      />
                      <span className="sth__to">to</span>
                      <Stepper
                        label={`Block ${i + 1} ends`}
                        value={w.endMinute}
                        disabled={pending}
                        canDown={w.endMinute - STEP >= MIN_WINDOW_MINUTES}
                        canUp={w.endMinute + STEP <= MINUTES_IN_DAY}
                        onStep={(dir) => edit(editing.map((x, j) => (j === i ? moveEdge(x, 'end', x.endMinute + dir * STEP) : x)))}
                      />
                      <button
                        type="button"
                        className="sth__x"
                        aria-label={`Remove block ${i + 1}`}
                        disabled={pending}
                        onClick={() => edit(editing.filter((_, j) => j !== i))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {editing.length === 0 ? (
                    <p className="sth__empty">{same ? 'No hours yet. Add a block.' : `${DAY_LONG[day]} has no hours. Add a block, or untick the day.`}</p>
                  ) : null}
                  {editingProblem ? (
                    <p className="fld__e">{editingProblem === 'overlap' ? 'Two blocks overlap. Move one of them.' : 'A block needs at least 30 minutes.'}</p>
                  ) : null}
                  {editing.length < MAX_BLOCKS ? (
                    <button type="button" className="sth__add" disabled={pending} onClick={() => edit([...editing, nextWindowAfter(editing)])}>
                      + Add a block
                    </button>
                  ) : null}
                </div>

                <WeekChart week={week} same={same} day={day} onPick={pickDay} disabled={pending} />
                <p className="sth__total">{weekLine(week, minutes)}</p>
              </>
            )}
          </section>

          <p className="stn__l stc__q" id="len-l">How long is a usual session?</p>
          <div className="sth__lens" role="radiogroup" aria-labelledby="len-l">
            {LENGTHS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={minutes === m}
                className="sth__len"
                disabled={pending}
                onClick={() => {
                  setMinutes(m);
                  touch();
                }}
              >
                {m} min
              </button>
            ))}
          </div>
          <p className="stn__hint">
            A new booking takes this length, and so do a client&rsquo;s weekly sessions. You can still change any one session.
          </p>

          <MessageSlot message={message} />
        </form>

        <Preview state={state} week={week} minutes={minutes} />
      </div>
    </SetupFrame>
  );
}

function Stepper({
  label,
  value,
  onStep,
  canDown,
  canUp,
  disabled,
}: {
  label: string;
  value: number;
  onStep: (dir: 1 | -1) => void;
  canDown: boolean;
  canUp: boolean;
  disabled?: boolean;
}) {
  return (
    <span className="sth__step" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} earlier`} disabled={disabled || !canDown} onClick={() => onStep(-1)}>−</button>
      <output aria-live="polite">{clockOf(value)}</output>
      <button type="button" aria-label={`${label} later`} disabled={disabled || !canUp} onClick={() => onStep(1)}>+</button>
    </span>
  );
}

/** One day's blocks on a track from `from` to `to` minutes. */
function Track({ windows, from, to, mini }: { windows: HourWindow[]; from: number; to: number; mini?: boolean }) {
  const span = to - from;
  return (
    <span className={mini ? 'sth__track sth__track--mini' : 'sth__track'} aria-hidden="true">
      {mergeWindows(windows).map((w) => {
        const a = Math.max(from, w.startMinute);
        const b = Math.min(to, w.endMinute);
        if (b <= a) return null;
        return <i key={w.startMinute} style={{ left: `${((a - from) / span) * 100}%`, width: `${((b - a) / span) * 100}%` }} />;
      })}
    </span>
  );
}

function WeekChart({
  week,
  same,
  day,
  onPick,
  disabled,
}: {
  week: DayHours;
  same: boolean;
  day: number;
  onPick: (d: number) => void;
  disabled?: boolean;
}) {
  // 5 AM to 11 PM, stretched to whole three-hour marks when a block runs outside it.
  const all = week.flat();
  const from = Math.min(300, ...all.map((w) => Math.floor(w.startMinute / 180) * 180));
  const to = Math.max(1380, ...all.map((w) => Math.ceil(w.endMinute / 180) * 180));
  const ticks: number[] = [];
  for (let m = Math.ceil(from / 180) * 180; m < to; m += 180) ticks.push(m);
  const tick = (m: number) => formatHourMark(m % MINUTES_IN_DAY).replace(' AM', 'a').replace(' PM', 'p');

  return (
    <div className="sth__chart">
      <div className="sth__ax" aria-hidden="true">
        <span />
        <span className="sth__ticks">
          {ticks.map((m) => (
            <span key={m} style={{ left: `${((m - from) / (to - from)) * 100}%` }}>{tick(m)}</span>
          ))}
        </span>
        <span />
      </div>
      {week.map((windows, d) => {
        const on = windows.length > 0;
        const said = on
          ? `${DAY_LONG[d]}: ${windows.map((w) => formatMinuteRange(w.startMinute, w.endMinute)).join(' and ')}`
          : `${DAY_LONG[d]}: off`;
        return (
          <button
            key={d}
            type="button"
            className="sth__row"
            aria-label={on ? `${said}. Give ${DAY_LONG[d]} its own hours` : said}
            aria-current={!same && d === day ? 'true' : undefined}
            disabled={disabled || !on}
            onClick={() => onPick(d)}
          >
            <b>{WEEKDAY_SHORT[d]}</b>
            <Track windows={windows} from={from} to={to} />
            <small>{on ? formatDuration(minutesPerDay(windows)) : 'Off'}</small>
          </button>
        );
      })}
    </div>
  );
}

function Preview({ state, week, minutes }: { state: SetupState; week: DayHours; minutes: number }) {
  const initials = initialsOf(state.name);
  const groups = groupDays(week);
  const total = week.reduce((s, d) => s + minutesPerDay(d), 0);
  const count = workDays(week).length;
  const bookable = nextWorkingDay(week);
  const slots = bookable ? startsIn(week[bookable.weekday], minutes) : [];
  const shown = slots.slice(0, 8);
  const tick = (on: boolean) => <span aria-hidden="true">{on ? <IconCheck size={10} /> : null}</span>;

  return (
    <aside className="stn__side" aria-label="Your page, as it fills in">
      <p className="stn__live"><i aria-hidden="true" />Your page, live</p>
      <div className="stc__card">
        <div className="stc__me">
          <span className="av stc__av" style={{ background: avatarToken(state.name) }}>{initials || '?'}</span>
          <span>
            <b>{state.name || 'Your name'}</b>
            {state.headline ? <small>{state.headline}</small> : null}
          </span>
        </div>
        <div className="stc__where2">
          <p>When I coach</p>
          {groups.length ? (
            <dl className="sth__when">
              {groups.map((g) => (
                <div key={g.days} data-off={g.off || undefined}>
                  <dt>{g.days}</dt>
                  <dd>{g.hours}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <small className="stc__none">Pick the days you work</small>
          )}
        </div>
        {bookable && shown.length ? (
          <div className="sth__book">
            <p>
              Times you can book · <span suppressHydrationWarning>{bookable.label}</span>
            </p>
            <div className="sth__slots">
              {shown.map((m) => (
                <span key={m}>{formatHourMark(m)}</span>
              ))}
            </div>
            {slots.length > shown.length ? <small>+{slots.length - shown.length} more that day</small> : null}
          </div>
        ) : null}
      </div>
      <div className="stc__sets">
        <p>This sets up for you</p>
        <ul>
          <li data-on={count > 0 || undefined}>{tick(count > 0)}A new client&rsquo;s days and times come from these hours</li>
          <li data-on>{tick(true)}You can still book any time yourself</li>
          <li data-on={count > 0 || undefined}>{tick(count > 0)}Your page shows when you coach</li>
          <li data-on={total > 0 || undefined}>
            {tick(total > 0)}
            {total > 0 ? `${formatDuration(total)} a week, over ${count} day${count === 1 ? '' : 's'}` : 'Your hours a week'}
          </li>
        </ul>
      </div>
    </aside>
  );
}

/* ── helpers ── */

function clockOf(minute: number): string {
  return minute >= MINUTES_IN_DAY ? 'Midnight' : formatHourMark(minute);
}

/** `6–11 AM`, `5–9 PM`, `6 AM–12 PM`: the meridiem once when both ends share it. */
function shortRange(w: HourWindow): string {
  const a = clockOf(w.startMinute);
  const b = clockOf(w.endMinute);
  return b !== 'Midnight' && a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}

/** `Sun`, `Sat and Sun`, `Tue, Thu and Sun`. */
function listOff(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Runs of neighbouring days with the same hours: `Mon–Sat · 6–11 AM, 5–9 PM`, then `Sun · Off`. */
function groupDays(week: DayHours): { days: string; hours: string; off: boolean }[] {
  if (week.every((d) => d.length === 0)) return [];
  const out: { from: number; to: number; ws: HourWindow[] }[] = [];
  week.forEach((ws, d) => {
    const last = out[out.length - 1];
    if (last && sameWindows(mergeWindows(last.ws), mergeWindows(ws))) last.to = d;
    else out.push({ from: d, to: d, ws });
  });
  return out.map((g) => ({
    days: g.from === g.to ? WEEKDAY_SHORT[g.from] : `${WEEKDAY_SHORT[g.from]}–${WEEKDAY_SHORT[g.to]}`,
    hours: g.ws.length ? mergeWindows(g.ws).map(shortRange).join(', ') : 'Off',
    off: g.ws.length === 0,
  }));
}

/** The first day from tomorrow with hours, as a Monday-first weekday and `Mon 7 Dec`. */
function nextWorkingDay(week: DayHours): { weekday: number; label: string } | null {
  const now = new Date();
  for (let i = 1; i <= 7; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const weekday = (d.getDay() + 6) % 7;
    if (week[weekday].length > 0) {
      return { weekday, label: `${WEEKDAY_SHORT[weekday]} ${d.getDate()} ${d.toLocaleString('en-IN', { month: 'short' })}` };
    }
  }
  return null;
}

/** Back-to-back sessions of the usual length from the start of each of the day's blocks. */
function startsIn(windows: HourWindow[], minutes: number): number[] {
  const out: number[] = [];
  for (const w of mergeWindows(windows)) {
    for (let m = w.startMinute; m + minutes <= w.endMinute; m += minutes) out.push(m);
  }
  return out;
}

/** `6 days · 54 h a week · 54 sessions of 60 min`: whole sessions of the usual length, block by block. */
function weekLine(week: DayHours, minutes: number): string {
  const days = workDays(week).length;
  const total = week.reduce((s, d) => s + minutesPerDay(d), 0);
  const sessions = week.reduce((s, d) => s + startsIn(d, minutes).length, 0);
  return `${days} day${days === 1 ? '' : 's'} · ${formatDuration(total)} a week · ${sessions} session${sessions === 1 ? '' : 's'} of ${minutes} min`;
}
