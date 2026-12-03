'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import { PencilIcon } from '@/components/programs/Icons';

import type { ClientPlanData, ExerciseNameWire } from '@/lib/programs/api';
import {
  collapseSets,
  entriesFor,
  ordinalLabel,
  overloadLine,
  workoutsOf,
  type Entry,
} from '@/lib/programs/blueprint';
import { MAV, MEV, PATTERN_ORDER, SCALE, bandOf, inOrder, ranked, type Balance } from '@/lib/programs/balance';
import { planHref, type PlanOrigin } from '@/lib/programs/plan-origin';
import { isoDateStr } from '@/components/clients/file/shared';
import type { Detail } from '@/components/programs/Builder';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

import { weekOf } from './PlanRail';

/**
 * THE PLAN, READ (the reference, 3 Dec 2026) — the desk's reading surface for one client's copy.
 *
 * The board is the EDITING surface and stays exactly that: *Edit plan* puts it back. Reading is a different
 * question — *what is she doing this week* — so this answers it as a printed sheet would: the block as a strip of
 * weeks, the week's sessions as tables (exercise · sets × reps · load · rest), and what the week adds up to beside
 * them. Everything on it is read off the same draft and the same `balance()` the board uses, so the two cannot
 * disagree about a set count.
 *
 * On a phone (the mobile reference, 3 Dec 2026) the same pieces stack: the strip, the week's figures, a tab per day
 * with ONE day's table under it, the balance folded at the end, and *Edit plan* pinned above the tab bar. The phone's
 * editing surface is still `PhoneProgram`, reached through that button.
 */
export function PlanRead({
  data,
  now,
  from,
  entries,
  rows,
  repeat,
  days,
  labels,
  weeks,
  week,
  setWeek,
  detail,
  setDetail,
  names,
  weekBalance,
  onEdit,
}: {
  data: ClientPlanData;
  now: number;
  from: PlanOrigin;
  entries: Entry[];
  /** The rows the shown week resolves to (a repeating week is week 1's). */
  rows: Entry[];
  repeat: boolean;
  days: number[];
  labels: Record<string, string>;
  weeks: number;
  week: number;
  setWeek: (w: number) => void;
  detail: Detail;
  setDetail: (d: Detail) => void;
  names: Record<string, ExerciseNameWire>;
  weekBalance: Balance;
  onEdit: () => void;
}) {
  const { program, client, history } = data;
  const block = program.status === 'active' ? weekOf(program, now) : null;
  const current = block ? Math.min(block.current, weeks) : null;
  const sourceWeek = repeat ? 1 : week;
  const overload = overloadLine(entries);
  const [phoneDay, setPhoneDay] = useState<number | null>(null);
  const shownDay = phoneDay != null && days.includes(phoneDay) ? phoneDay : days[0];
  const seg = (
    <Segment label="How much each row shows" mode="single">
      <SegmentButton mode="single" pressed={detail === 'compact'} onClick={() => setDetail('compact')}>
        Compact
      </SegmentButton>
      <SegmentButton mode="single" pressed={detail === 'full'} onClick={() => setDetail('full')}>
        Detailed
      </SegmentButton>
    </Segment>
  );
  const before = history
    .filter(p => p.id !== program.id && p.createdAt < program.createdAt)
    .sort((a, b) => b.createdAt - a.createdAt)[0];

  return (
    <div className="cpr">
      <div className="cpr__main">
        <section className="cpr__strip" aria-label="Weeks of this block">
          <div className="cpr__striph">
            <p className="cpr__wk">
              <b>
                Week {week} of {weeks}
              </b>
              {current === week && <span className="cpr__mut"> · this week</span>}
            </p>
            {program.startDate && (
              <span className="cpr__mut cpr__dates">
                {isoDateStr(program.startDate)}
                {program.endDate ? ` – ${isoDateStr(program.endDate)}` : ''}
              </span>
            )}
            {overload && (
              <span className="cpr__mut cpr__dk">
                Progresses {overload.split(' · ')[0]} over the block
              </span>
            )}
            {before && (
              <span className="cpr__mut cpr__fol cpr__dk">
                Follows{' '}
                <Link href={planHref(client.id, before.id, from)}>{before.name}</Link>
                {before.startDate &&
                  ` (${isoDateStr(before.startDate)}${before.endDate ? ` – ${isoDateStr(before.endDate)}` : ''})`}
              </span>
            )}
          </div>
          <ol className="cpr__weeks" style={{ ['--n' as string]: Math.min(weeks, 12) }}>
            {Array.from({ length: weeks }, (_, i) => i + 1).map(w => {
              const state = current == null ? null : w < current ? 'done' : w === current ? 'now' : null;
              return (
                <li key={w}>
                  <button
                    type="button"
                    className={`cpr__wkc${state ? ` cpr__wkc--${state}` : ''}`}
                    aria-pressed={w === week}
                    aria-label={`Week ${w}${state === 'now' ? ', this week' : state === 'done' ? ', done' : ''}`}
                    onClick={() => setWeek(w)}
                  >
                    <span className="cpr__wkn">{w}</span>
                    {state && <span className="cpr__wks">{state}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          {(overload || before) && (
            <p className="cpr__stripf cpr__ph">
              {overload && <>Progresses {overload.split(' · ')[0]} over the block</>}
              {overload && before && ' · '}
              {before && (
                <>
                  {overload ? 'follows' : 'Follows'}{' '}
                  <Link href={planHref(client.id, before.id, from)}>{before.name}</Link>
                </>
              )}
            </p>
          )}
        </section>

        <div className="cpr__ph">
          <PhoneTotals b={weekBalance} />
        </div>

        {days.length > 1 && (
          <div className="cpr__tabs cpr__ph" role="tablist" aria-label="Training days">
            {days.map(day => {
              const r = entriesFor(rows, sourceWeek, day);
              const label = labels[String(day)] || workoutsOf(r)[0]?.name || '';
              return (
                <button
                  key={day}
                  type="button"
                  role="tab"
                  aria-selected={day === shownDay}
                  className="cpr__tab"
                  onClick={() => setPhoneDay(day)}
                >
                  <b>Day {day}</b>
                  <span>
                    {label ? `${label} · ` : ''}
                    {r.length} ex
                  </span>
                  {r.some(needsDetail) && <i className="cpr__dot" aria-label="Needs details" />}
                </button>
              );
            })}
          </div>
        )}

        <div className="cpr__sech cpr__dk">
          <h2 className="cpr__h2">Week {week} sessions</h2>
          {repeat && week > 1 && <span className="cpr__mut">Repeats week 1</span>}
          <div className="cpr__seg">{seg}</div>
        </div>

        {days.length === 0 && <p className="cpr__empty">This plan has no training days yet.</p>}
        {days.map(day => (
          <DayTable
            key={day}
            day={day}
            label={labels[String(day)] ?? ''}
            rows={entriesFor(rows, sourceWeek, day)}
            names={names}
            detail={detail}
            onEdit={onEdit}
            off={day !== shownDay}
            seg={seg}
          />
        ))}

        <details className="cpr__fold cpr__ph">
          <summary>
            <b>Week balance</b>
            <span>{balanceLine(weekBalance)}</span>
          </summary>
          <Muscles b={weekBalance} />
          <PushPull b={weekBalance} />
        </details>

        <div className="cpr__editbar cpr__ph">
          <button type="button" className="btn btn--primary" onClick={onEdit}>
            <PencilIcon />
            Edit plan
          </button>
        </div>
      </div>

      <aside className="cpr__side" aria-label={`Week ${week} in numbers`}>
        <Totals week={week} b={weekBalance} />
        <Muscles b={weekBalance} />
        <PushPull b={weekBalance} />
      </aside>
    </div>
  );
}

/* ── one day ── */

function DayTable({
  day,
  label,
  rows,
  names,
  detail,
  onEdit,
  off,
  seg,
}: {
  off: boolean;
  seg: ReactNode;
  day: number;
  label: string;
  rows: Entry[];
  names: Record<string, ExerciseNameWire>;
  detail: Detail;
  onEdit: () => void;
}) {
  const workouts = workoutsOf(rows);
  const sets = rows.reduce((n, e) => n + setCount(e), 0);
  const needs = rows.filter(needsDetail).length;
  const title = label || (workouts.length === 1 ? workouts[0].name : '');

  return (
    <section className={`cpr__day${detail === 'compact' ? ' cpr__day--compact' : ''}${off ? ' cpr__day--off' : ''}`}>
      <header className="cpr__dayh">
        <h3 className="cpr__dayt">
          Day {day}
          {title && <> · {title}</>}
        </h3>
        <div className="cpr__seg cpr__ph">{seg}</div>
        <span className="cpr__mut cpr__dayf">
          {rows.length} exercise{rows.length === 1 ? '' : 's'} · {sets} set{sets === 1 ? '' : 's'}
          {needs > 0 && ` · ${needs} need${needs === 1 ? 's' : ''} details`}
        </span>
        <button type="button" className="cpr__edit" onClick={onEdit}>
          Edit day
        </button>
      </header>

      {rows.length === 0 ? (
        <p className="cpr__empty">Nothing on this day yet.</p>
      ) : (
        <table className="cpr__t">
          <thead>
            <tr>
              <th className="cpr__n" aria-label="Order" />
              <th>Exercise</th>
              <th className="cpr__c">Sets × reps</th>
              <th className="cpr__c">Load</th>
              <th className="cpr__r">Rest</th>
            </tr>
          </thead>
          {workouts.map(w => (
            <tbody key={w.id || w.ordinal}>
              {workouts.length > 1 && (
                <tr className="cpr__wo">
                  <th colSpan={5} scope="rowgroup">
                    {w.name || `Workout ${w.ordinal}`}
                  </th>
                </tr>
              )}
              {w.blocks.flatMap(b =>
                b.entries.map((e, i) => {
                  const name = names[e.exerciseId];
                  const meta = [cap(name?.target ?? name?.muscleGroup), name?.equipment, name?.level]
                    .filter(Boolean)
                    .join(' · ');
                  const missing = needsDetail(e);
                  return (
                    <tr key={e.uid}>
                      <td className="cpr__n">{ordinalLabel(b, i)}</td>
                      <td>
                        <span className="cpr__exn">{name?.name ?? 'Exercise not found'}</span>
                        {detail === 'full' && meta && <span className="cpr__exm">{meta}</span>}
                      </td>
                      {missing ? (
                        <>
                          <td className="cpr__c cpr__mono">{setsReps(e)}</td>
                          <td colSpan={2} className="cpr__r">
                            <button type="button" className="cpr__need" onClick={onEdit}>
                              + Add reps, load and rest
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="cpr__c cpr__mono">{setsReps(e)}</td>
                          <td className="cpr__c cpr__mono">{loadOf(e, name)}</td>
                          <td className="cpr__r cpr__mono">
                            {e.restSeconds ? (
                              <>
                                {e.restSeconds} s<span className="cpr__ph"> rest</span>
                              </>
                            ) : b.entries.length > 1 && i < b.entries.length - 1 ? (
                              'into next'
                            ) : (
                              <span className="cpr__dk">—</span>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                }),
              )}
            </tbody>
          ))}
        </table>
      )}
    </section>
  );
}

/* ── the side ── */

function Totals({ week, b }: { week: number; b: Balance }) {
  const sets = b.total + b.unknown;
  const kg = Math.round(b.ton.kgs);
  return (
    <section className="cpr__card">
      <p className="cpr__k">Week {week} totals</p>
      <dl className="cpr__tot">
        <div>
          <dd>{b.exercises}</dd>
          <dt>exercises</dt>
        </div>
        <div>
          <dd>{sets}</dd>
          <dt>sets</dt>
        </div>
        <div>
          <dd>{kg >= 1000 ? `${trim(kg / 1000)}t` : `${kg} kg`}</dd>
          <dt>volume load</dt>
        </div>
      </dl>
      <p className="cpr__note">
        {kg > 0 ? <>Volume is {kg.toLocaleString('en-IN')} kg</> : <>No volume load yet</>}
        {b.ton.skipped > 0 && (
          <>
            {kg > 0 ? ' and leaves out ' : ': '}
            {b.ton.skipped} exercise{b.ton.skipped === 1 ? '' : 's'} without a load
          </>
        )}
        .
      </p>
    </section>
  );
}

function Muscles({ b }: { b: Balance }) {
  const rows = ranked(b.muscle);
  const inBand = rows.filter(r => bandOf(r.sets) === 'in').length;
  const under = rows.filter(r => bandOf(r.sets) === 'under').length;
  const over = rows.filter(r => bandOf(r.sets) === 'over').length;
  const say = [
    `${inBand} in the ${MEV}–${MAV} target`,
    under > 0 ? `${under} below it` : null,
    over > 0 ? `${over} above it` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <section className="cpr__card">
      <p className="cpr__ct">Sets per muscle</p>
      {rows.length === 0 ? (
        <p className="cpr__note">No sets on this week yet.</p>
      ) : (
        <>
          <p className="cpr__note cpr__note--top">{say}</p>
          <ul className="cpr__mus">
            {rows.map(r => (
              <li key={r.key} className={`cpr__mu cpr__mu--${bandOf(r.sets)}`}>
                <span className="cpr__mun">{cap(r.key)}</span>
                <span className="cpr__bar" aria-hidden="true">
                  <span className="cpr__band" />
                  <span className="cpr__fill" style={{ width: `${Math.min(100, (r.sets / SCALE) * 100)}%` }} />
                </span>
                <span className="cpr__mus-n">{r.sets}</span>
              </li>
            ))}
          </ul>
          <p className="cpr__legend">
            <span className="cpr__sw" aria-hidden="true" />
            Target band, {MEV}–{MAV} sets a week
          </p>
        </>
      )}
    </section>
  );
}

function PushPull({ b }: { b: Balance }) {
  const [open, setOpen] = useState(false);
  const all = b.push + b.pull;
  const ratio = b.pull === 0 ? (b.push === 0 ? 1 : Infinity) : b.push / b.pull;
  const word = all === 0 ? 'None yet' : ratio >= 0.8 && ratio <= 1.25 ? 'Balanced' : ratio > 1.25 ? 'More push' : 'More pull';
  const patterns = inOrder(b.pattern, PATTERN_ORDER.map(p => p.toLowerCase()));
  return (
    <section className="cpr__card">
      <p className="cpr__pph">
        <span className="cpr__ct">Push vs pull</span>
        <span className="cpr__mut">{word}</span>
      </p>
      {all > 0 && (
        <span className="cpr__pp" aria-hidden="true">
          <span className="cpr__pp-push" style={{ flexGrow: b.push }} />
          <span className="cpr__pp-pull" style={{ flexGrow: b.pull }} />
        </span>
      )}
      <p className="cpr__ppn">
        <span>
          <b>{b.push}</b> push sets
        </span>
        <span>
          <b>{b.pull}</b> pull sets
        </span>
      </p>
      {patterns.length > 0 && (
        <>
          <button type="button" className="cpr__more" aria-expanded={open} onClick={() => setOpen(v => !v)}>
            {open ? 'Hide movement patterns' : 'All movement patterns'} <span aria-hidden="true">{open ? '↑' : '→'}</span>
          </button>
          {open && (
            <ul className="cpr__pat">
              {patterns.map(p => (
                <li key={p}>
                  <span>{cap(p)}</span>
                  <b>{b.pattern[p]}</b>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function PhoneTotals({ b }: { b: Balance }) {
  const kg = Math.round(b.ton.kgs);
  return (
    <>
      <dl className="cpr__ptot">
        <div>
          <dd>{b.exercises}</dd>
          <dt>exercises</dt>
        </div>
        <div>
          <dd>{b.total + b.unknown}</dd>
          <dt>sets</dt>
        </div>
        <div>
          <dd>{kg >= 1000 ? `${trim(kg / 1000)}t` : `${kg} kg`}</dd>
          <dt>volume{b.ton.skipped > 0 ? '*' : ''}</dt>
        </div>
      </dl>
      {b.ton.skipped > 0 && (
        <p className="cpr__pfoot">
          *{kg > 0 ? `${kg.toLocaleString('en-IN')} kg, leaving` : 'Leaving'} out {b.ton.skipped} exercise
          {b.ton.skipped === 1 ? '' : 's'} with no load.
        </p>
      )}
    </>
  );
}

function balanceLine(b: Balance): string {
  const rows = ranked(b.muscle);
  if (rows.length === 0) return 'No sets on this week yet';
  const inBand = rows.filter(r => bandOf(r.sets) === 'in').length;
  const under = rows.filter(r => bandOf(r.sets) === 'under').length;
  const over = rows.filter(r => bandOf(r.sets) === 'over').length;
  return [
    `${inBand} muscle${inBand === 1 ? '' : 's'} in the ${MEV}–${MAV} set target`,
    under ? `${under} below` : null,
    over ? `${over} above` : null,
  ]
    .filter(Boolean)
    .join(', ') + ` · push ${b.push} : pull ${b.pull}`;
}

/* ── the row's figures ── */

function setCount(e: Entry): number {
  return e.setDetail && e.setDetail.length > 0 ? e.setDetail.length : e.sets ?? 0;
}

/** A row that has a set count and nothing to do in it — *3 sets* with no reps or time. */
function needsDetail(e: Entry): boolean {
  if (e.setDetail && e.setDetail.length > 0) return false;
  return e.reps == null && e.durationSeconds == null && e.targetLoad == null && e.restSeconds == null;
}

function setsReps(e: Entry): string {
  if (e.setDetail && e.setDetail.length > 0) {
    const runs = collapseSets(e.setDetail);
    const label = (l: string) => (l === 'F' ? 'F' : l.endsWith('s') ? `${l.slice(0, -1)} s` : l);
    return runs.some(r => r.count > 1)
      ? runs.map(r => `${r.count} × ${label(r.label)}`).join(', ')
      : runs.map(r => label(r.label)).join(' · ');
  }
  const work = e.durationSeconds ? `${e.durationSeconds} s` : e.reps;
  if (e.sets && work) return `${e.sets} × ${work}`;
  if (e.sets) return `${e.sets} set${e.sets === 1 ? '' : 's'}`;
  if (work) return String(work);
  return '—';
}

function loadOf(e: Entry, name: ExerciseNameWire | undefined): string {
  const loads = e.setDetail && e.setDetail.length > 0 ? e.setDetail.map(d => d.load ?? e.targetLoad ?? null) : null;
  if (loads && loads.some(l => l != null) && new Set(loads).size > 1) {
    return `${loads.map(l => (l == null ? '—' : trim(l))).join(' / ')} kg`;
  }
  if (e.targetLoad != null) return `${trim(e.targetLoad)} kg`;
  if (name?.equipment && /body ?weight/i.test(name.equipment)) return 'Body weight';
  return '—';
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1)));
}

function cap(s: string | null | undefined): string {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

