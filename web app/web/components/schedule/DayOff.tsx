'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { buildGrid } from '@/lib/schedule/grid';
import type { ScheduleSession } from '@/lib/schedule/session';
import type { WorkWindow } from '@/lib/today/day';
import { DAY_MS, isoWeekday, startOfDay } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { Chevron, Glyph, Plus } from '@/components/shell/Icons';

/**
 * A DAY OFF, SAID AS ONE (27 Nov 2026, the owner's day-off reference).
 *
 * A weekday with no working hours and nothing booked used to draw the whole
 * working-day chrome over nothing: an *Agenda · Hours* switch, *0 in person ·
 * 0 online*, a notice bar about clicking empty slots on a grid that was not
 * drawn, and a glance card of dashes. None of that is a question anybody asks
 * on a Sunday. What is worth saying is that it is a day off, the two ways out of
 * that (book anyway, or change the hours), and what the working days either
 * side hold — the thing a trainer actually opens a Sunday to check.
 *
 * *Either side* is the nearest WORKING day each way, not merely the calendar
 * neighbour: on a trainer who rests Saturday and Sunday, Sunday's left card is
 * Friday. Those days are outside the fetched window (the day view fetches one
 * day), so they are asked for here, once per day off on screen.
 *
 * A day off that has something booked on it is NOT this screen — the board
 * draws those sessions under *Outside your hours*, because a session is never
 * hidden for being somewhere the hours do not reach.
 */

const LONG = new Intl.DateTimeFormat('en-IN', { weekday: 'long' });
const SHORT = new Intl.DateTimeFormat('en-IN', { weekday: 'short' });

export const Cup = ({ size = 22 }: { size?: number }) => (
  <Glyph size={size}>
    <path d="M3.5 9.5h13v5.5a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5V9.5Z" />
    <path d="M16.5 11h1.75a2.75 2.75 0 0 1 0 5.5H16.2" />
    <path d="M7.5 2.5c-1 1.2 1 2.3 0 3.5M11.5 2.5c-1 1.2 1 2.3 0 3.5" />
  </Glyph>
);

/** `Sundays` — the plural the day-off sentence names. */
export function weekdaysWord(at: number): string {
  return `${LONG.format(new Date(at))}s`;
}

/** The nearest day each way whose weekday has working hours. */
function nearestWorking(at: number, hours: WorkWindow[], dir: 1 | -1): number | null {
  const working = new Set(hours.map((w) => w.weekday));
  for (let i = 1; i <= 6; i += 1) {
    const d = startOfDay(at + dir * i * DAY_MS + DAY_MS / 2);
    if (working.has(isoWeekday(d))) return d;
  }
  return null;
}

function clock(m: number): string {
  const h24 = Math.floor(m / 60) % 24;
  return `${h24 % 12 === 0 ? 12 : h24 % 12}:${String(m % 60).padStart(2, '0')}`;
}
function mer(m: number): string {
  return Math.floor(m / 60) % 24 < 12 ? 'AM' : 'PM';
}
/** `6:00–9:30 AM`, `11:00 AM – 1:00 PM`. */
function range(from: number, to: number): string {
  return mer(from) === mer(to)
    ? `${clock(from)}–${clock(to)} ${mer(to)}`
    : `${clock(from)} ${mer(from)} – ${clock(to)} ${mer(to)}`;
}
function names(list: string[]): string {
  if (list.length <= 3) {
    return list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  }
  return `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;
}

type Side = { at: number; sessions: ScheduleSession[] };

function summary(side: Side, hours: WorkWindow[], now: number): { title: string; body: string } {
  const grid = buildGrid({
    start: side.at,
    dayCount: 1,
    hours,
    sessions: side.sessions,
    now,
    modes: { floor: true, remote: true },
    withRows: false,
  });
  const day = grid.days[0];
  const live = (day?.placed ?? []).filter((p) => !p.session.dead).sort((a, b) => a.startMinute - b.startMinute);
  const util = grid.totals.utilisation;
  if (!day || live.length === 0) {
    return {
      title: 'Nothing booked yet',
      body: day && day.windows.length
        ? `Your hours: ${day.windows.map((w) => range(w.startMinute, w.endMinute)).join(', ')}`
        : 'No working hours that day.',
    };
  }
  const first = live[0].startMinute;
  const last = Math.max(...live.map((p) => p.endMinute));
  const people: string[] = [];
  const noPack: string[] = [];
  for (const p of live) {
    const s = p.session as ScheduleSession;
    const name = s.clientName.split(' ')[0];
    if (!people.includes(name)) people.push(name);
    if (s.noPack && !s.done && !noPack.includes(name)) noPack.push(name);
  }
  const count = `${live.length} ${live.length === 1 ? 'session' : 'sessions'}`;
  return {
    title: `${count}, ${range(first, last)}`,
    body: [
      util !== null ? `${util}% booked` : null,
      names(people),
      noPack.length ? `${names(noPack)} ${noPack.length === 1 ? 'has' : 'have'} no pack` : null,
    ].filter(Boolean).join(' · '),
  };
}

export function DayOff({
  at,
  hours,
  now,
  loadDay,
  onBook,
  onOpenDay,
}: {
  at: number;
  hours: WorkWindow[];
  now: number;
  /** One day of the diary, mapped like the window's own rows; null on failure. */
  loadDay: (at: number) => Promise<ScheduleSession[] | null>;
  onBook: () => void;
  onOpenDay: (at: number) => void;
}) {
  const before = nearestWorking(at, hours, -1);
  const after = nearestWorking(at, hours, 1);
  const [sides, setSides] = useState<{ key: number; prev: Side | null; next: Side | null } | null>(null);

  useEffect(() => {
    let gone = false;
    const get = async (d: number | null): Promise<Side | null> => {
      if (d === null) return null;
      const s = await loadDay(d);
      return s ? { at: d, sessions: s } : null;
    };
    void Promise.all([get(before), get(after)]).then(([prev, next]) => {
      if (!gone) setSides({ key: at, prev, next });
    });
    return () => { gone = true; };
  }, [at, before, after, loadDay]);

  const weekday = LONG.format(new Date(at));
  const shown = sides?.key === at ? sides : null;
  const cards = [
    before !== null ? { at: before, side: shown?.prev } : null,
    after !== null ? { at: after, side: shown?.next } : null,
  ].filter((c) => c !== null);

  return (
    <div className="doff">
      <section className="doff__card" aria-labelledby="doff-t">
        <span className="doff__icon" aria-hidden="true"><Cup size={28} /></span>
        <h2 id="doff-t" className="doff__t">{weekday} is your day off</h2>
        <p className="doff__p">
          Nothing is booked, and {weekdaysWord(at)} are outside your working hours.
          <br className="doff__br" />
          {' '}Enjoy the break.
        </p>
        <div className="doff__acts">
          <Button variant="secondary" onClick={onBook}>
            <Plus size={15} />
            Book a session anyway
          </Button>
          <Link className="doff__link" href="/settings/hours">Change working hours</Link>
        </div>
      </section>

      {cards.length > 0 && (
        <section className="doff__side" aria-labelledby="doff-s">
          <h3 id="doff-s" className="doff__sh">Either side</h3>
          <div className="doff__grid">
            {cards.map((c) => {
              const d = new Date(c.at);
              /* `undefined` is still loading; `null` failed — the card still
                 goes to the day, it just cannot say what is on it. */
              const s = c.side === undefined ? null : c.side === null ? undefined : summary(c.side, hours, now);
              return (
                <button key={c.at} type="button" className="doff__day" onClick={() => onOpenDay(c.at)}>
                  <span className="doff__date">
                    <small>{SHORT.format(d).toUpperCase()}</small>
                    <b>{d.getDate()}</b>
                  </span>
                  <span className="doff__sum" aria-busy={s === null || undefined}>
                    <b>{s === null ? '…' : s === undefined ? LONG.format(d) : s.title}</b>
                    <span>{s === null ? 'Loading' : s === undefined ? 'Open the day to see what’s booked.' : s.body}</span>
                  </span>
                  <Chevron size={16} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      <p className="doff__tip">
        Tip: press <kbd>N</kbd> anywhere to book a session.
      </p>
    </div>
  );
}
