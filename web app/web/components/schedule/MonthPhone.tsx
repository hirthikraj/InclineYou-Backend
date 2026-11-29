'use client';

import { useState } from 'react';

import type { MonthModel, MonthSummary } from '@/lib/schedule/month';
import { onlineOn, shadeFor } from '@/lib/schedule/month';
import type { ScheduleSession } from '@/lib/schedule/session';
import { formatMinute, startOfDay } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { Chevron, ChevronLeft } from '@/components/shell/Icons';

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS_PLURAL = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];

/**
 * THE MONTH ON A PHONE (27 Nov 2026) — the owner's phone reference: a tile
 * calendar, and the DAY you tap shown under it.
 *
 * On a desk a click on a day opens the Day view, because a desk has the room
 * to change screens and come back. On a phone that is a full navigation per
 * glance, so a tap SELECTS the day and its sessions appear below the grid,
 * one tap from each session and one from the Day view (*Open day view*). The
 * month never leaves the screen while a trainer is reading it.
 *
 * Each day is a TILE whose shade is how booked it is (the desk's five bands,
 * drawn only from 25% — an almost-empty day reads as no tile, the reference's
 * call), a blue dot when anything that day is online, and today framed. The
 * figures strip is gone on the phone: the header's sentence says how much and
 * how full, and *This month* says the pattern. Rendered beside the desk grid
 * at every width; CSS shows one (`.mph` under 900px).
 */
export function MonthPhone({
  month,
  summary,
  label,
  now,
  onStep,
  onOpenSession,
  onOpenDay,
}: {
  month: MonthModel;
  summary: MonthSummary;
  label: string;
  now: number;
  onStep: (delta: 1 | -1) => void;
  onOpenSession: (id: string) => void;
  onOpenDay: (at: number) => void;
}) {
  const today = startOfDay(now);
  const inMonth = month.cells.filter((c) => c.inMonth);
  /* Today when it is in this month; otherwise the first day with anything on
     it, so the card under the grid is never an empty example. */
  const fallback = inMonth.find((c) => c.day.at === today) ?? inMonth.find((c) => c.day.count > 0) ?? inMonth[0];
  const [picked, setPicked] = useState<number | null>(null);
  const sel = month.cells.find((c) => c.day.at === picked) ?? fallback;

  const avg = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
  const selDay = sel?.day;
  const selSessions = selDay
    ? [...selDay.placed].sort((a, b) => a.startMinute - b.startMinute)
    : [];
  const selOnline = sel ? onlineOn(sel) : 0;

  return (
    <div className="mph">
      <div className="mph__nav">
        <button type="button" className="mph__step" aria-label="Previous month" onClick={() => onStep(-1)}>
          <ChevronLeft size={18} />
        </button>
        <div className="mph__ttl">
          <b>{label}</b>
          <span>
            {summary.sessions} {summary.sessions === 1 ? 'session' : 'sessions'}
            {summary.utilisation !== null && <> · {summary.utilisation}% of working hours booked</>}
          </span>
        </div>
        <button type="button" className="mph__step" aria-label="Next month" onClick={() => onStep(1)}>
          <Chevron size={18} />
        </button>
      </div>

      <section className="mph__card" aria-label="The month, by how booked each day is">
        <div className="mph__hd" aria-hidden="true">
          {DAY_SHORT.map((d) => <span key={d}>{d}</span>)}
        </div>
        <div className="mph__grid">
          {month.cells.map((c) => {
            const shade = shadeFor(c);
            const online = onlineOn(c) > 0;
            const cls = [
              'mph__d',
              `mph__d--${shade}`,
              c.inMonth ? '' : 'mph__d--out',
              c.day.at === today ? 'mph__d--today' : '',
              sel && c.day.at === sel.day.at ? 'mph__d--sel' : '',
            ].filter(Boolean).join(' ');
            return (
              <button
                key={c.day.at}
                type="button"
                className={cls}
                aria-pressed={sel ? c.day.at === sel.day.at : false}
                aria-label={`${DAY_SHORT[c.day.weekday]} ${c.day.dayOfMonth}: ${c.day.count} ${c.day.count === 1 ? 'session' : 'sessions'}${c.utilisation !== null ? `, ${c.utilisation}% booked` : ', day off'}${online ? ', online' : ''}`}
                onClick={() => setPicked(c.day.at)}
              >
                <span className="mph__n">
                  {c.day.dayOfMonth}
                  {online && <i className="mph__dot" />}
                </span>
                {c.day.count > 0 && <b>{c.day.count}</b>}
              </button>
            );
          })}
        </div>
        <p className="mph__key" aria-hidden="true">
          <span>Booked:</span>
          <span><i className="mph__sw mph__sw--b1" />25–45%</span>
          <span><i className="mph__sw mph__sw--b2" />45–60%</span>
          <span><i className="mph__sw mph__sw--b3" />60%+</span>
          <span className="mph__key-on"><i className="mph__dot" />online</span>
        </p>
      </section>

      {sel && selDay && (
        <section className="mph__card mph__day" aria-live="polite">
          <div className="mph__dh">
            <h3>
              {new Date(selDay.at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
              {selDay.at === today && <span className="mph__today">Today</span>}
            </h3>
            <p>
              {selDay.count} {selDay.count === 1 ? 'session' : 'sessions'}
              {sel.utilisation !== null ? ` · ${sel.utilisation}% booked` : ' · day off'}
              {selOnline > 0 && ` · ${selOnline} online`}
            </p>
          </div>
          {selSessions.length === 0 ? (
            <p className="mph__none">Nothing booked.</p>
          ) : (
            <ul className="mph__list">
              {selSessions.map((p) => {
                const s = p.session as ScheduleSession;
                return (
                  <li key={s.id}>
                    <button type="button" className="mph__s" onClick={() => onOpenSession(s.id)}>
                      <span className="mph__t">{formatMinute(p.startMinute)}</span>
                      <span className="mph__who">
                        <b>
                          {s.clientName}
                          {s.mode === 'remote' && <em className="mph__tag mph__tag--on">Online</em>}
                          {s.noPack && <em className="mph__tag mph__tag--warn">No pack</em>}
                        </b>
                        <span>{s.detail}</span>
                      </span>
                      <Chevron size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mph__foot">
            <Button variant="secondary" wide onClick={() => onOpenDay(selDay.at)}>
              Open day view
            </Button>
          </div>
        </section>
      )}

      {summary.busiest && summary.lightest && (
        <section className="mph__card mph__pat">
          <h3>This month</h3>
          <b>{WEEKDAYS_PLURAL[summary.busiest.weekday]} are busiest</b>
          <p>
            {avg(summary.busiest.avg)} sessions on average. {WEEKDAYS_PLURAL[summary.lightest.weekday]} are
            lightest at {avg(summary.lightest.avg)}.
          </p>
        </section>
      )}
    </div>
  );
}
