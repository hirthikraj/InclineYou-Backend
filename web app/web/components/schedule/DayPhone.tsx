'use client';

import type { ScheduleGrid } from '@/lib/schedule/grid';
import type { ScheduleSession } from '@/lib/schedule/session';
import { dayMoney, type RateSource } from '@/lib/today/day';
import { rupees } from '@/lib/today/time';
import { Chevron, ChevronLeft } from '@/components/shell/Icons';
import { DayHours } from './DayHours';
import { useThumb } from './useThumb';

function span(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h} h ${m} m` : h ? `${h} h` : `${m} m`;
}

/**
 * THE DAY ON A PHONE (27 Nov 2026) — the owner's phone reference.
 *
 * This is the HEAD of the phone's day and nothing else: ‹ the date ›, its
 * one-line sentence, the three figures, and *Agenda · Hours*. The rows under it
 * are the desk's own `DayBoard` (or the hour grid), restyled under 900px — one
 * component deciding a row's state and verb, so the phone and the desk cannot
 * disagree about whether 8:30 is *In session* or *Not logged*. The board's
 * glance card stands down on a phone because these figures are it.
 *
 * Hours is `DayHours`, the phone's own hour track (the desk grid stands
 * down here). *Agenda · Hours* is the same state as the desk toolbar's *List · Hours*
 * (which is hidden here), so a trainer who picks Hours on one width finds it
 * on the other.
 */
export function DayPhone({
  grid,
  dayOff = false,
  rates,
  now,
  layout,
  onLayout,
  onStep,
  onOpenSession,
  onBook,
}: {
  grid: ScheduleGrid;
  /** A day off (`DayOff` draws the body): no figures, no Agenda · Hours. */
  dayOff?: boolean;
  rates: RateSource;
  now: number;
  layout: 'list' | 'hours';
  onLayout: (l: 'list' | 'hours') => void;
  onStep: (d: 1 | -1) => void;
  onOpenSession: (id: string) => void;
  onBook: (dayAt: number, minute: number) => void;
}) {
  const [layRef, layBox] = useThumb<HTMLDivElement>(layout);
  const day = grid.days[0];
  if (!day) return null;

  const sessions = day.placed.map((p) => p.session as ScheduleSession);
  const counted = sessions.filter((s) => !s.dead);
  const logged = counted.filter((s) => s.done || s.noShow).length;
  const money = dayMoney(sessions, rates);
  const util = grid.totals.utilisation;
  const free = grid.totals.gapMinutes;
  const off = day.windows.length === 0;

  const sub = dayOff ? 'Day off' : [
    `${counted.length} ${counted.length === 1 ? 'session' : 'sessions'}`,
    off ? 'day off' : util === null ? null : `${util}% booked`,
    !off && free ? `${span(free)} free` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="dph">
      <div className="mph__nav">
        <button type="button" className="mph__step" aria-label="Previous day" onClick={() => onStep(-1)}>
          <ChevronLeft size={18} />
        </button>
        <div className="mph__ttl" aria-live="polite">
          <b className="dph__ttl">
            {new Date(day.at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}
            {day.isToday && <span className="mph__today">Today</span>}
          </b>
          <span>{sub}</span>
        </div>
        <button type="button" className="mph__step" aria-label="Next day" onClick={() => onStep(1)}>
          <Chevron size={18} />
        </button>
      </div>

      {!dayOff && <>
      <div className="mph__card dph__figs">
        <div>
          <b>{money.billed ? rupees(money.billed) : '—'}</b>
          <span>session value</span>
        </div>
        <div>
          <b>{util === null ? '—' : `${util}%`}</b>
          <span>hours booked</span>
        </div>
        <div>
          <b>{logged}/{counted.length}</b>
          <span>logged</span>
        </div>
      </div>

      <div className="btngroup sch__views sch__slide dph__lay" role="group" aria-label="Day layout" ref={layRef}>
        <span
          className="sch__thumb"
          aria-hidden="true"
          style={layBox ? { transform: `translateX(${layBox.x}px)`, width: layBox.w } : undefined}
          data-ready={layBox ? '' : undefined}
        />
        {(['list', 'hours'] as const).map((k) => (
          <button key={k} type="button" className="btn" aria-pressed={layout === k} onClick={() => onLayout(k)}>
            {k === 'list' ? 'Agenda' : 'Hours'}
          </button>
        ))}
      </div>

      {/* Hours is drawn here on a phone; the desk's grid in `.sch__tg` is not. */}
      </>}
      {layout === 'hours' && !dayOff && <DayHours day={day} now={now} onOpenSession={onOpenSession} onBook={onBook} />}
    </div>
  );
}
