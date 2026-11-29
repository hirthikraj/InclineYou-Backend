'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';

import type { Placed, ScheduleDay, ScheduleGrid } from '@/lib/schedule/grid';
import type { WeekPivot, WeekLayout } from '@/lib/schedule/pivot';
import type { ScheduleSession } from '@/lib/schedule/session';
import { formatMinute, startOfDay } from '@/lib/today/time';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { Chevron, ChevronLeft, Plus } from '@/components/shell/Icons';
import { useThumb } from './useThumb';

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function hour(m: number) {
  const hh = Math.floor(m / 60) % 24;
  const mm = m % 60;
  const t = hh % 12 === 0 ? 12 : hh % 12;
  const mer = hh < 12 ? 'AM' : 'PM';
  return mm ? `${t}:${String(mm).padStart(2, '0')} ${mer}` : `${t} ${mer}`;
}
function span(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h} h ${m} m` : h ? `${h} h` : `${m} m`;
}
const bare = (m: number) => formatMinute(m).replace(/ [AP]M$/, '');

/**
 * THE WEEK ON A PHONE (27 Nov 2026) — the owner's phone reference.
 *
 * Seven columns of an hour grid do not survive 390px, and the old answer
 * (`WeekPips`, a per-day summary) made the week a count you could not act on.
 * The reference's answer is the desk's DAY, inside the week: a strip of the
 * seven days to pick from, and the picked day as rows — every session with its
 * time and its state, free time that books, the hours nobody works as one
 * band. A tap on a day SELECTS it; nothing navigates until a session is opened.
 *
 * *By client* is offered here too (the reference draws the switch); it is the
 * desk table's question — who trains when — as one card per person with their
 * week's sessions as chips, because a table of seven 40px columns is not
 * readable at this width.
 */
export function WeekPhone({
  grid,
  pivot,
  layout,
  onLayout,
  label,
  sub,
  now,
  unlogged,
  onStep,
  onOpenSession,
  onBook,
  onCell,
}: {
  grid: ScheduleGrid;
  pivot: WeekPivot | null;
  layout: WeekLayout;
  onLayout: (l: WeekLayout) => void;
  label: string;
  sub: string;
  now: number;
  unlogged: number;
  onStep: (d: 1 | -1) => void;
  onOpenSession: (id: string) => void;
  onBook: (dayAt: number, minute: number) => void;
  /** Book a client on a day at their usual hour (the desk table's cell click). */
  onCell: (clientId: string, dayAt: number) => void;
}) {
  const today = startOfDay(now);
  const fallback = grid.days.find((d) => d.at === today) ?? grid.days.find((d) => d.count > 0) ?? grid.days[0];
  const [picked, setPicked] = useState<number | null>(null);
  const [showFree, setShowFree] = useState(true);
  const day = grid.days.find((d) => d.at === picked) ?? fallback;
  const [layRef, layBox] = useThumb<HTMLDivElement>(layout);

  return (
    <div className="wph">
      <div className="mph__nav">
        <button type="button" className="mph__step" aria-label="Previous week" onClick={() => onStep(-1)}>
          <ChevronLeft size={18} />
        </button>
        <div className="mph__ttl">
          <b>{label}</b>
          <span>{sub}</span>
        </div>
        <button type="button" className="mph__step" aria-label="Next week" onClick={() => onStep(1)}>
          <Chevron size={18} />
        </button>
      </div>

      <div className="btngroup sch__views sch__slide wph__lay" role="group" aria-label="Week layout" ref={layRef}>
        <span
          className="sch__thumb"
          aria-hidden="true"
          style={layBox ? { transform: `translateX(${layBox.x}px)`, width: layBox.w } : undefined}
          data-ready={layBox ? '' : undefined}
        />
        {(['hours', 'clients'] as const).map((k) => (
          <button key={k} type="button" className="btn" aria-pressed={layout === k} onClick={() => onLayout(k)}>
            {k === 'hours' ? 'By time' : 'By client'}
          </button>
        ))}
      </div>

      {unlogged > 0 && (
        <Link href="/today" className="wph__bar">
          <span className="sch__ring" aria-hidden="true" />
          <span>
            <b>{unlogged} {layout === 'clients' ? 'past ' : ''}{unlogged === 1 ? 'session isn’t' : 'sessions aren’t'} logged.</b> Tap to log them.
          </span>
          <Chevron size={16} />
        </Link>
      )}

      {layout === 'clients' && pivot ? (
        <ByClient pivot={pivot} onOpenSession={onOpenSession} onCell={onCell} />
      ) : (
        <>
          <div className="wph__strip" role="group" aria-label="Days this week">
            {grid.days.map((d) => {
              const off = d.windows.length === 0;
              return (
                <button
                  key={d.at}
                  type="button"
                  className={[
                    'wph__d',
                    d.at === day?.at ? 'wph__d--sel' : '',
                    d.at === today ? 'wph__d--today' : '',
                    off ? 'wph__d--off' : '',
                  ].filter(Boolean).join(' ')}
                  aria-pressed={d.at === day?.at}
                  onClick={() => setPicked(d.at)}
                >
                  <span>{DAY_SHORT[d.weekday]}</span>
                  <b>{d.dayOfMonth}</b>
                  <em>{off && !d.count ? 'off' : d.count}</em>
                </button>
              );
            })}
          </div>
          {day && (
            <DayCard
              day={day}
              today={today}
              now={now}
              showFree={showFree}
              onFree={() => setShowFree((v) => !v)}
              onOpenSession={onOpenSession}
              onBook={onBook}
            />
          )}
        </>
      )}
    </div>
  );
}

type Row =
  | { kind: 'ses'; at: number; p: Placed }
  | { kind: 'gap'; at: number; minutes: number }
  | { kind: 'quiet'; at: number; to: number };

function DayCard({
  day, today, now, showFree, onFree, onOpenSession, onBook,
}: {
  day: ScheduleDay;
  today: number;
  now: number;
  showFree: boolean;
  onFree: () => void;
  onOpenSession: (id: string) => void;
  onBook: (dayAt: number, minute: number) => void;
}) {
  const wins = [...day.windows].sort((a, b) => a.startMinute - b.startMinute);
  const rows: Row[] = [
    ...day.placed.map((p) => ({ kind: 'ses' as const, at: p.startMinute, p })),
    ...(showFree ? day.gaps.map((g) => ({ kind: 'gap' as const, at: g.startMinute, minutes: g.minutes })) : []),
    ...wins.slice(1).map((w, i) => ({ kind: 'quiet' as const, at: wins[i].endMinute, to: w.startMinute }))
      .filter((q) => q.to > q.at),
  ].sort((a, b) => a.at - b.at || (a.kind === 'quiet' ? -1 : 0));
  const free = day.gaps.reduce((n, g) => n + g.minutes, 0);
  const isToday = day.at === today;
  const nowMin = isToday ? (now - day.at) / 60_000 : -1;

  return (
    <section className="mph__card wph__day" aria-live="polite">
      <div className="wph__dh">
        <div>
          <h3>
            {new Date(day.at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}
            {isToday && <span className="mph__today">Today</span>}
          </h3>
          <p>
            {day.count} {day.count === 1 ? 'session' : 'sessions'}
            {day.windows.length === 0 ? ' · day off' : free ? ` · ${span(free)} free` : ''}
          </p>
        </div>
        {day.gaps.length > 0 && (
          <button type="button" className="wph__free" aria-pressed={showFree} onClick={onFree}>
            <i aria-hidden="true" />
            Free slots
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="mph__none">{day.windows.length === 0 ? 'A day off.' : 'Nothing booked.'}</p>
      ) : (
        <div className="wph__rows">
          {rows.map((r) => (
            <Fragment key={`${r.kind}${r.at}`}>
              {r.kind === 'quiet' ? (
                <p className="wph__quiet">
                  <b>{hour(r.at)} – {hour(r.to)}</b> · outside working hours
                </p>
              ) : r.kind === 'gap' ? (
                <div className="wph__r">
                  <span className="wph__t">{formatMinute(r.at)}</span>
                  <button type="button" className="wph__gap" onClick={() => onBook(day.at, r.at)}>
                    <span>Free · {span(r.minutes)}</span>
                    <em><Plus size={13} />Book</em>
                  </button>
                </div>
              ) : (
                <SessionRow p={r.p} nowMin={nowMin} onOpen={() => onOpenSession(r.p.session.id)} />
              )}
            </Fragment>
          ))}
        </div>
      )}
    </section>
  );
}

function SessionRow({ p, nowMin, onOpen }: { p: Placed; nowMin: number; onOpen: () => void }) {
  const s = p.session as ScheduleSession;
  const late = s.late && !s.done && !s.noShow && !s.dead && p.endMinute <= nowMin;
  const now = !s.done && !s.dead && p.startMinute <= nowMin && nowMin < p.endMinute;
  const cls = [
    'wph__r', 'wph__s',
    s.mode === 'remote' ? 'wph__s--on' : '',
    now ? 'wph__s--now' : '',
    s.done || s.noShow || s.dead ? 'wph__s--past' : '',
  ].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} onClick={onOpen}>
      <span className="wph__t">
        {formatMinute(p.startMinute)}
        <small>to {bare(p.endMinute)}</small>
      </span>
      <span className="wph__who">
        <b>
          {s.clientName}
          {s.mode === 'remote' && <em className="mph__tag mph__tag--on">Online</em>}
          {s.noPack && <em className="mph__tag mph__tag--warn">No pack</em>}
        </b>
        <span>{s.detail}</span>
      </span>
      <span className="wph__st" aria-hidden="true">
        {s.done ? <span className="wph__done">✓</span>
          : s.noShow ? <span className="wph__ns">No-show</span>
          : late ? <span className="sch__ring" />
          : null}
      </span>
      <span className="vh">
        {s.done ? 'done' : s.noShow ? 'no-show' : late ? 'not logged yet' : now ? 'happening now' : ''}
      </span>
    </button>
  );
}

/** *Mon · Wed at 5:00 PM* — the week's shape for one person, in words. */
function rhythm(row: WeekPivot['booked'][number]): string {
  const ses = row.days.flatMap((cell, i) => cell.map((p) => ({ p, i })));
  if (ses.length === 0) return '';
  const days = [...new Set(ses.map((x) => x.i))].map((i) => DAY_SHORT[i]);
  const times = [...new Set(ses.map((x) => x.p.startMinute))];
  const online = ses.every((x) => x.p.session.mode === 'remote');
  const when = times.length === 1
    ? `${days.join(' · ')} at ${formatMinute(times[0])}`
    : ses.map((x) => `${DAY_SHORT[x.i]} ${bare(x.p.startMinute)}`).join(' · ');
  return online ? `${when} · Online` : when;
}

/**
 * THE WEEK BY CLIENT ON A PHONE (27 Nov 2026) — the owner's reference: one
 * row per person in a card, their week as a sentence and as a seven-cell
 * strip, the to-log count as a badge, and the people with nothing booked
 * under it with their verbs full width.
 */
function ByClient({
  pivot, onOpenSession, onCell,
}: {
  pivot: WeekPivot;
  onOpenSession: (id: string) => void;
  onCell: (clientId: string, dayAt: number) => void;
}) {
  const todayIdx = pivot.days.findIndex((d) => d.isToday);
  const bookDay = pivot.days.find((d) => (d.isToday || !d.isPast) && !d.closed) ?? null;
  const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  return (
    <div className="wph__cl">
      {pivot.booked.length > 0 && (
        <>
          <h3 className="wph__sec">
            {pivot.isPastWeek ? 'Trained this week' : 'Booked this week'} <em>{pivot.booked.length}</em>
          </h3>
          <section className="mph__card wph__cards">
            {pivot.booked.map((row) => {
              const noPack = row.days.some((d) => d.some((p) => (p.session as ScheduleSession).noPack));
              return (
                <div key={row.client.id} className="wph__c">
                  <div className="wph__ch">
                    <Avatar name={row.client.name} id={row.client.id} />
                    <div className="wph__cw">
                      <b>
                        {row.client.name}
                        {noPack && <em className="mph__tag mph__tag--warn">No pack</em>}
                      </b>
                      <span>{rhythm(row)}</span>
                    </div>
                    {row.late > 0 && <span className="wph__log">{row.late} to log</span>}
                  </div>
                  <div className="wph__wk" role="group" aria-label={`${row.client.name}'s week`}>
                    {row.days.map((cell, i) => {
                      const p = cell[0];
                      const s = p?.session as ScheduleSession | undefined;
                      const cls = [
                        'wph__wc',
                        s ? (s.mode === 'remote' ? 'wph__wc--on' : 'wph__wc--ses') : '',
                        i === todayIdx ? 'wph__wc--today' : '',
                        pivot.days[i]?.closed ? 'wph__wc--off' : '',
                      ].filter(Boolean).join(' ');
                      return (
                        <div key={i} className="wph__wd">
                          <span className={i === todayIdx ? 'wph__wl wph__wl--today' : 'wph__wl'}>{letters[i]}</span>
                          {s ? (
                            <button
                              type="button"
                              className={cls}
                              onClick={() => onOpenSession(s.id)}
                              aria-label={`${DAY_SHORT[i]} ${formatMinute(p.startMinute)}${s.late ? ', not logged' : s.done ? ', done' : ''}`}
                            >
                              {s.late && !s.done && <span className="sch__ring" aria-hidden="true" />}
                              {s.done && <span className="wph__done" aria-hidden="true">✓</span>}
                            </button>
                          ) : (
                            <span className={cls} aria-hidden="true" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        </>
      )}

      {pivot.empty.length > 0 && (
        <>
          <h3 className="wph__sec">Nothing booked <em>{pivot.empty.length}</em></h3>
          <section className="mph__card wph__cards">
            {pivot.empty.map((row) => (
              <div key={row.client.id} className="wph__c">
                <div className="wph__ch">
                  <Avatar name={row.client.name} id={row.client.id} />
                  <div className="wph__cw">
                    <b>
                      {row.client.name}
                      {row.absence === 'prospect' && <em className="mph__tag mph__tag--info">Prospect</em>}
                      {row.absence === 'paused' && <em className="mph__tag">Paused</em>}
                    </b>
                    <span>
                      {row.absence === 'prospect' ? 'Hasn’t started yet'
                        : row.absence === 'paused' ? 'Paused, so nothing is booked'
                        : 'No sessions this week'}
                    </span>
                  </div>
                </div>
                <div className="wph__acts">
                  {row.absence === 'none' && (
                    <NudgeButton
                      clientId={row.client.id}
                      clientName={row.client.name}
                      template="re_engagement"
                      label="Message"
                      className="btn btn--secondary"
                      showContactedNote={false}
                    />
                  )}
                  {row.absence !== 'paused' && bookDay && (
                    <Button variant={row.absence === 'none' ? 'ink' : 'secondary'} onClick={() => onCell(row.client.id, bookDay.at)}>
                      Book a session
                    </Button>
                  )}
                  {row.absence === 'paused' && (
                    <Button variant="secondary" href={`/clients/${row.client.id}`}>Open file</Button>
                  )}
                </div>
              </div>
            ))}
          </section>
        </>
      )}

      <p className="wph__key" aria-hidden="true">
        <span><i className="wph__wc wph__wc--ses" />Session</span>
        <span><i className="wph__wc wph__wc--on" />Online</span>
        <span><i className="sch__ring" />Not logged</span>
      </p>
    </div>
  );
}
