'use client';

import { Fragment } from 'react';

import type { Placed, ScheduleGrid } from '@/lib/schedule/grid';
import type { ScheduleSession } from '@/lib/schedule/session';
import { dayMoney, type RateSource } from '@/lib/today/day';
import { formatMinute, minuteOfDay, rupees } from '@/lib/today/time';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { Tag } from '@/web-components/ui/Tag';
import { Check, Plus } from '@/components/shell/Icons';
import { MarkAnswer } from '@/components/today/MarkAnswer';
import { useMarkRows } from '@/components/today/useMarkRows';
import { WarnTriangle } from './Icons';

/**
 * THE DAY, AS AN AGENDA WITH A SIDE COLUMN (27 Nov 2026) — the owner's day
 * reference, on a desk. The phone's `DayAgenda` was already this idea; this is
 * its desk form, with the answers on the rows.
 *
 * ── WHY A LIST BEATS THE HOUR GRID FOR ONE DAY ───────────────────────────────
 *
 * The grid is right for a WEEK: seven columns, and the eye compares shapes
 * across them. One day is one column, and a column of blocks positioned to the
 * minute spends most of the screen on white space to say *8:30 to 9:30*, which
 * the row can just say. What a trainer does with ONE day is go through it: who
 * is next, who has not been logged, where the free hour is. So the day is rows
 * in order, grouped by the trainer's own working windows (*Morning 6–11 AM*),
 * every row carrying its state and its verb, free time as a row that books, and
 * the hours nobody works as one sentence between the windows.
 *
 * The grid is NOT gone: the toolbar's *List · Hours* switch draws it, unchanged.
 *
 * ── THE ROW'S STATE DECIDES ITS VERB ─────────────────────────────────────────
 *
 *   ran, not marked   *Not logged* + Done / No-show (Today's `MarkAnswer`, so the
 *                     same Undo and the same one-write-at-a-time rule)
 *   happening now     the green row, *In session · ends 9:30*, *Open workout*
 *   the next one      *Up next · in 21 min*, *Open workout*
 *   later             *Open* (the session panel)
 *   done / no-show    a receipt, muted
 *
 * `live` never fires on the Schedule (it is a workout-log fact the Schedule does
 * not fetch — `lib/schedule/api.ts`), so *now* is the CLOCK inside the booking.
 */

type Win = { from: number; to: number };

const WEEK_RE = /Week (\d+)\s*(?:\/|of)\s*(\d+)/;

function windowWord(from: number): string {
  if (from < 12 * 60) return 'Morning';
  if (from < 17 * 60) return 'Afternoon';
  return 'Evening';
}

function hour(m: number): string {
  const hh = Math.floor(m / 60) % 24;
  const mm = m % 60;
  const t = hh % 12 === 0 ? 12 : hh % 12;
  return mm ? `${t}:${String(mm).padStart(2, '0')}` : String(t);
}
function mer(m: number): string {
  return Math.floor(m / 60) % 24 < 12 ? 'AM' : 'PM';
}
/** `6–11 AM`, `11 AM – 5 PM`: one meridiem when both ends share it. */
function range(from: number, to: number): string {
  return mer(from) === mer(to) ? `${hour(from)}–${hour(to)} ${mer(to)}` : `${hour(from)} ${mer(from)} – ${hour(to)} ${mer(to)}`;
}
function span(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h} h ${m} m` : h ? `${h} h` : `${m} m`;
}

type Item =
  | { kind: 'ses'; at: number; p: Placed }
  | { kind: 'gap'; at: number; to: number; minutes: number };

interface Group {
  key: string;
  label: string;
  win: Win | null;
  items: Item[];
}

export function DayBoard({
  grid,
  rates,
  now,
  hoursSet,
  layout = 'list',
  onOpenSession,
  onBook,
}: {
  grid: ScheduleGrid;
  rates: RateSource;
  now: number;
  hoursSet: boolean;
  /** `list` is the agenda; `hours` the same day on an hour track. The side
   *  column is the same for both. */
  layout?: 'list' | 'hours';
  onOpenSession: (id: string) => void;
  onBook: (dayAt: number, minute: number) => void;
}) {
  const { stateOf, answer } = useMarkRows();
  const day = grid.days[0];
  if (!day) return null;

  const nowMin = day.isToday ? minuteOfDay(now) : day.isPast ? 24 * 60 : -1;
  const placed = [...day.placed].sort((a, b) => a.startMinute - b.startMinute);
  const sessions = placed.map((p) => p.session as ScheduleSession);
  const live = placed.find(
    (p) => !p.session.done && !p.session.dead && p.startMinute <= nowMin && nowMin < p.endMinute,
  );
  /* *Up next* is a fact about today; on another day the first row is just the first. */
  const next = day.isToday
    ? placed.find((p) => !p.session.done && !p.session.dead && p.startMinute > nowMin)
    : undefined;

  /* Groups: one per working window, in order; anything booked outside every
     window gets its own group, because a session is never hidden for being
     somewhere the hours do not reach. */
  const wins: Win[] = [...day.windows]
    .map((w) => ({ from: w.startMinute, to: w.endMinute }))
    .sort((a, b) => a.from - b.from);
  const inWin = (m: number) => wins.find((w) => m >= w.from && m < w.to) ?? null;

  const groups: Group[] = wins.map((w) => ({
    key: `w${w.from}`,
    label: windowWord(w.from),
    win: w,
    items: [],
  }));
  const outside: Group = { key: 'out', label: 'Outside your hours', win: null, items: [] };
  for (const p of placed) {
    const w = inWin(p.startMinute);
    const g = w ? groups.find((x) => x.win === w)! : outside;
    g.items.push({ kind: 'ses', at: p.startMinute, p });
  }
  for (const gap of day.gaps) {
    const w = inWin(gap.startMinute);
    if (!w) continue;
    groups.find((x) => x.win === w)!.items.push({
      kind: 'gap', at: gap.startMinute, to: gap.endMinute, minutes: gap.minutes,
    });
  }
  for (const g of [...groups, outside]) g.items.sort((a, b) => a.at - b.at || (a.kind === 'gap' ? 1 : -1));
  const shown = [...groups, ...(outside.items.length ? [outside] : [])];

  /* The glance. */
  const money = dayMoney(sessions, rates);
  const counted = sessions.filter((s) => !s.dead);
  const logged = counted.filter((s) => s.done || s.noShow).length;
  const util = grid.totals.utilisation;

  /* Heads up: the two things about TODAY's people worth knowing before they
     arrive — no pack covering a session, and a plan about to run out. */
  const heads: { key: string; tone: 'warn' | 'info'; title: string; body: string; href?: string; verb?: string }[] = [];
  for (const p of placed) {
    const s = p.session as ScheduleSession;
    if (s.noPack && !s.dead && !s.done) {
      heads.push({
        key: `np${s.id}`,
        tone: 'warn',
        title: `${s.clientName} has no pack`,
        body: `The ${formatMinute(p.startMinute)} session isn’t covered. Sell a pack before the session.`,
        href: `/clients/${s.clientId}/payments?renew=1`,
        verb: 'Renew pack',
      });
    }
  }
  const seen = new Set<string>();
  for (const s of sessions) {
    const m = WEEK_RE.exec(s.detail ?? '');
    if (!m || seen.has(s.clientId)) continue;
    const [w, of] = [Number(m[1]), Number(m[2])];
    if (of - w <= 2 && w <= of) {
      seen.add(s.clientId);
      const left = of - w;
      heads.push({
        key: `pl${s.id}`,
        tone: 'info',
        title: `${s.clientName.split(' ')[0]} is in week ${w} of ${of}`,
        body: left === 0
          ? 'The program ends this week. A good time to plan what’s next.'
          : `The program ends in about ${left === 1 ? 'a week' : `${left} weeks`}. A good time to plan what’s next.`,
        href: `/clients/${s.clientId}/plan`,
        verb: 'Plan next',
      });
    }
  }
  if (day.hasClash) {
    heads.unshift({ key: 'clash', tone: 'warn', title: 'Two sessions overlap', body: 'Open the Hours view to see where, and move one.' });
  }

  return (
    <div className="dayb">
      <section className={layout === 'hours' ? 'dayb__main dayb__main--hrs' : 'dayb__main'} aria-label="The day, in order">
        {layout === 'hours' && placed.length + day.gaps.length > 0 ? (
          <HourTrack
            day={day}
            placed={placed}
            nowMin={nowMin}
            liveId={live?.session.id}
            nextId={next?.session.id}
            rates={rates}
            stateOf={stateOf}
            answer={answer}
            onOpenSession={onOpenSession}
            onBook={onBook}
          />
        ) : shown.length === 0 || (placed.length === 0 && day.gaps.length === 0) ? (
          <div className="dayb__empty">
            <p>{hoursSet && day.windows.length === 0 ? 'A day off.' : 'Nothing booked.'}</p>
            <Button variant="secondary" onClick={() => onBook(day.at, wins[0]?.from ?? 9 * 60)}>
              <Plus size={15} />
              Book a session
            </Button>
          </div>
        ) : (
          shown.map((g, gi) => {
            const prev = gi > 0 ? shown[gi - 1].win : null;
            const quiet = prev && g.win && g.win.from > prev.to ? { from: prev.to, to: g.win.from } : null;
            const count = g.items.filter((i) => i.kind === 'ses').length;
            return (
              <Fragment key={g.key}>
                {quiet && (
                  <p className="dayb__quiet">
                    <b>{range(quiet.from, quiet.to)}</b> · outside your working hours<span className="dayb__until">, nothing booked</span>
                  </p>
                )}
                <div className="dayb__grp">
                  <h3 className="dayb__gh">
                    {g.label}
                    {g.win && <span>{range(g.win.from, g.win.to)} · {count} {count === 1 ? 'session' : 'sessions'}</span>}
                  </h3>
                  {g.items.map((it) =>
                    it.kind === 'gap' ? (
                      <div className="dayb__r dayb__r--gap" key={`g${it.at}`}>
                        <span className="dayb__t">{formatMinute(it.at)}</span>
                        <button
                          type="button"
                          className="dayb__gap"
                          onClick={() => onBook(day.at, it.at)}
                          /* The same name as the hour track's gaps; the visible one drops *until* on a phone. */
                          aria-label={`Free from ${formatMinute(it.at)} until ${formatMinute(it.to)}. Book.`}
                        >
                          {/* The phone puts the time inside the box and drops *until*. */}
                          <span>
                            <i className="dayb__gt">{formatMinute(it.at).replace(/ [AP]M$/, '')}</i>
                            Free<span className="dayb__until"> until {formatMinute(it.to)}</span> · {span(it.minutes)}
                          </span>
                          <em><Plus size={13} />Book</em>
                        </button>
                      </div>
                    ) : (
                      <SessionRow
                        key={it.p.session.id}
                        p={it.p}
                        nowMin={nowMin}
                        isLive={live?.session.id === it.p.session.id}
                        isNext={next?.session.id === it.p.session.id}
                        price={rates.perSession.get(it.p.session.clientId)}
                        state={stateOf(it.p.session.id)}
                        onAnswer={(came) => void answer(it.p.session, came)}
                        onOpen={() => onOpenSession(it.p.session.id)}
                      />
                    ),
                  )}
                </div>
              </Fragment>
            );
          })
        )}
      </section>

      <aside className="dayb__side" aria-label="The day in short">
        <section className="dayb__card">
          <h3 className="dayb__ch">{day.isToday ? 'Today at a glance' : 'This day at a glance'}</h3>
          <div className="dayb__figs">
            <div>
              <b>{money.billed ? rupees(money.billed) : '—'}</b>
              <span>session value{money.partial ? ` · ${money.priced} of ${money.total} priced` : ''}</span>
            </div>
            <div>
              <b>{util === null ? '—' : `${util}%`}</b>
              <span>{grid.totals.work ? `${span(grid.totals.booked)} of ${span(grid.totals.work)} booked` : 'no working hours'}</span>
            </div>
            <div>
              <b>{logged}</b>
              <span>of {counted.length} logged</span>
            </div>
            <div>
              <b>{grid.totals.gapMinutes ? span(grid.totals.gapMinutes) : '0'}</b>
              <span>free in {day.gaps.length} {day.gaps.length === 1 ? 'slot' : 'slots'}</span>
            </div>
          </div>
          {wins.length > 0 && (
            <div className="dayb__tl" aria-hidden="true">
              {wins.map((w) => (
                <div className="dayb__tlr" key={w.from}>
                  <span>{range(w.from, w.to)}</span>
                  <div className="dayb__tlb">
                    {placed
                      .filter((p) => p.startMinute < w.to && p.endMinute > w.from && !p.session.dead)
                      .map((p) => {
                        const a = Math.max(p.startMinute, w.from);
                        const b = Math.min(p.endMinute, w.to);
                        const st = live?.session.id === p.session.id ? 'now' : p.endMinute <= nowMin || p.session.done ? 'past' : 'up';
                        return (
                          <i
                            key={p.session.id}
                            className={`dayb__seg dayb__seg--${st}`}
                            style={{ left: `${((a - w.from) / (w.to - w.from)) * 100}%`, width: `${((b - a) / (w.to - w.from)) * 100}%` }}
                          />
                        );
                      })}
                    {nowMin >= w.from && nowMin < w.to && (
                      <s style={{ left: `${((nowMin - w.from) / (w.to - w.from)) * 100}%` }} />
                    )}
                  </div>
                </div>
              ))}
              <p className="dayb__tlk">
                <span><i className="dayb__seg--past" />Done or past</span>
                <span><i className="dayb__seg--now" />Now</span>
                <span><i className="dayb__seg--up" />Coming up</span>
              </p>
            </div>
          )}
          <p className="dayb__note">Session value is each client’s per-session rate from their pack.</p>
        </section>

        <section className="dayb__card">
          <h3 className="dayb__ch">Heads up</h3>
          {heads.length === 0 ? (
            <p className="dayb__note">Nothing to sort out before this day — every session is covered.</p>
          ) : (
            <ul className="dayb__hu">
              {heads.map((h) => (
                <li key={h.key} className={`dayb__h dayb__h--${h.tone}`}>
                  <b>{h.title}</b>
                  <span>{h.body}</span>
                  {h.href && h.verb && (
                    <Button href={h.href} variant="secondary" size="sm">
                      {h.verb}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

function SessionRow({
  p, nowMin, isLive, isNext, price, state, onAnswer, onOpen,
}: {
  p: Placed;
  nowMin: number;
  isLive: boolean;
  isNext: boolean;
  price: number | undefined;
  state: MarkState;
  onAnswer: (came: boolean) => void;
  onOpen: () => void;
}) {
  const s = p.session as ScheduleSession;
  const clash = p.clashesWith.length > 0;
  const cls = [
    'dayb__s',
    isLive ? 'dayb__s--now' : '',
    s.done || s.noShow || s.dead ? 'dayb__s--past' : '',
    clash ? 'dayb__s--clash' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className="dayb__r">
      <span className="dayb__t">
        {formatMinute(p.startMinute)}
        <small>to {formatMinute(p.endMinute).replace(/ [AP]M$/, '')}</small>
      </span>
      <div className={cls}>
        {isLive && <span className="dayb__nowtag">Now {formatMinute(nowMin)}</span>}
        <Avatar name={s.clientName} id={s.clientId} />
        <button type="button" className="dayb__who" onClick={onOpen} aria-label={whoLabel(s, p.startMinute, p.endMinute, p.clashesWith)}>
          <b>
            {s.clientName}
            {s.noPack && <em className="dayb__tag dayb__tag--warn">No pack</em>}
            {s.mode === 'remote' && <em className="dayb__tag dayb__tag--on">Online</em>}
            {clash && <span className="dayb__cl" title={`Overlaps ${p.clashesWith.join(', ')}`}><WarnTriangle size={12} /></span>}
          </b>
          <span>
            {s.detail}
            {price ? ` · ${rupees(price)}` : ''}
          </span>
        </button>
        <Verbs p={p} nowMin={nowMin} isLive={isLive} isNext={isNext} state={state} onAnswer={onAnswer} onOpen={onOpen} />
      </div>
    </div>
  );
}

type MarkState = ReturnType<ReturnType<typeof useMarkRows>['stateOf']>;

/** A row's name for a screen reader: who and WHEN first. The visible row puts the time in a column beside the button,
 *  so without this every 6:00 and 7:15 row on a day read as the bare client name — the time the old blocks led with. */
function whoLabel(s: ScheduleSession, startMinute: number, endMinute: number, clashesWith: string[]): string {
  return [
    s.clientName,
    `${formatMinute(startMinute)} to ${formatMinute(endMinute)}`,
    s.noPack ? 'no pack covers it' : null,
    s.mode === 'remote' ? 'online' : null,
    clashesWith.length ? `overlaps ${clashesWith.join(', ')}` : null,
    s.detail || null,
  ].filter(Boolean).join(', ');
}

/** The row's state and its verb — one place, so the agenda and the hour track
 *  can never disagree about what a session is waiting for. */
function Verbs({
  p, nowMin, isLive, isNext, state, onAnswer, onOpen, compact = false,
}: {
  p: Placed;
  nowMin: number;
  isLive: boolean;
  isNext: boolean;
  state: MarkState;
  onAnswer: (came: boolean) => void;
  onOpen: () => void;
  /** Short card: the state's words drop, the verb stays. */
  compact?: boolean;
}) {
  const s = p.session as ScheduleSession;
  /* The Schedule's `late` turns on at the START (it has no log to say a
     session is running), so a session in progress is NOT late here: it is the
     green row with its workout, and it becomes *Not logged* when it ends. */
  const late = s.late && !isLive && !s.done && !s.noShow && !s.dead && p.endMinute <= nowMin;
  const answered = state.kind === 'done';
  return (
          <span className={compact ? 'dayb__st dayb__st--compact' : 'dayb__st'}>
            {late && !answered ? (
              <>
                <Tag tone="warn">Not logged</Tag>
                <MarkAnswer state={state} clientName={s.clientName} onAnswer={onAnswer} />
              </>
            ) : answered ? (
              <MarkAnswer state={state} clientName={s.clientName} onAnswer={onAnswer} />
            ) : s.done ? (
              <Tag tone="ok"><Check size={12} />Done</Tag>
            ) : s.noShow ? (
              <Tag tone="danger">No-show</Tag>
            ) : s.dead ? (
              <Tag>Cancelled</Tag>
            ) : isLive ? (
              <>
                <span className="dayb__sl dayb__sl--now">In session · ends {formatMinute(p.endMinute).replace(/ [AP]M$/, '')}</span>
                <Button href={`/sessions/new?session=${s.id}`} variant="ink" size="sm">Open workout</Button>
              </>
            ) : isNext ? (
              <>
                <span className="dayb__sl">Up next · in {span(p.startMinute - nowMin)}</span>
                <Button href={`/sessions/new?session=${s.id}`} variant="secondary" size="sm">Open workout</Button>
              </>
            ) : (
              <Button variant="secondary" size="sm" onClick={onOpen}>Open</Button>
            )}
          </span>
  );
}

/* ── THE HOUR TRACK (desk Hours, 27 Nov 2026) ────────────────────────────────
 *
 * The same day as the agenda, drawn to the clock: 80px an hour, so a one-hour
 * card is 76px and a 45-minute one 56px — both hold the avatar, two lines and
 * the row's verbs, the agenda's own. A card under 52px (30 minutes) keeps its
 * name, its times and its verb on one line. The working windows are segments
 * with their hour labels; the hours nobody works between them are one band,
 * as in the agenda; free time is a dashed box at its real height that books.
 * A session outside every window widens a segment to the hours around it
 * rather than vanishing. Overlapping sessions split the width (the grid's
 * lanes) and drop to their name and time, with the clash mark.
 */
const PX = 80 / 60;
const SHORT = 52;

function clockLabel(m: number): string {
  return `${hour(Math.floor(m / 60) * 60)} ${mer(m)}`;
}

function HourTrack({
  day, placed, nowMin, liveId, nextId, rates, stateOf, answer, onOpenSession, onBook,
}: {
  day: ScheduleGrid['days'][number];
  placed: Placed[];
  nowMin: number;
  liveId: string | undefined;
  nextId: string | undefined;
  rates: RateSource;
  stateOf: ReturnType<typeof useMarkRows>['stateOf'];
  answer: ReturnType<typeof useMarkRows>['answer'];
  onOpenSession: (id: string) => void;
  onBook: (dayAt: number, minute: number) => void;
}) {
  const raw: Win[] = day.windows.map((w) => ({ from: w.startMinute, to: w.endMinute }));
  for (const p of placed) {
    if (!raw.some((w) => p.startMinute >= w.from && p.startMinute < w.to)) {
      raw.push({ from: Math.floor(p.startMinute / 60) * 60, to: Math.ceil(p.endMinute / 60) * 60 });
    }
  }
  raw.sort((a, b) => a.from - b.from);
  const segs: Win[] = [];
  for (const w of raw) {
    const last = segs[segs.length - 1];
    if (last && w.from <= last.to) last.to = Math.max(last.to, w.to);
    else segs.push({ ...w });
  }

  return (
    <div className="dayh">
      {segs.map((seg, i) => {
        const prev = segs[i - 1];
        const y = (m: number) => (m - seg.from) * PX;
        const inSeg = (m: number) => m >= seg.from && m < seg.to;
        const lines: number[] = [];
        for (let m = Math.ceil(seg.from / 30) * 30; m <= seg.to; m += 30) lines.push(m);
        const count = placed.filter((p) => inSeg(p.startMinute)).length;
        return (
          <Fragment key={seg.from}>
            {prev && (
              <p className="dayb__quiet dayh__quiet">
                <b>{range(prev.to, seg.from)}</b> · outside your working hours<span className="dayb__until">, nothing booked</span>
              </p>
            )}
            <h3 className="dayb__gh dayh__gh">
              {windowWord(seg.from)}
              <span>{range(seg.from, seg.to)} · {count} {count === 1 ? 'session' : 'sessions'}</span>
            </h3>
            <div className="dayh__seg" style={{ height: (seg.to - seg.from) * PX }}>
              {lines.map((m) => (
                <Fragment key={m}>
                  {m % 60 === 0 && (
                    <span className="dayh__h" style={{ top: y(m) }} aria-hidden="true">{clockLabel(m)}</span>
                  )}
                  <i className={m % 60 === 0 ? 'dayh__ln' : 'dayh__ln dayh__ln--half'} style={{ top: y(m) }} aria-hidden="true" />
                </Fragment>
              ))}

              <div className="dayh__tk">
                {day.gaps.filter((g) => inSeg(g.startMinute)).map((g) => {
                  const h = g.minutes * PX - 6;
                  return (
                    <button
                      key={`g${g.startMinute}`}
                      type="button"
                      className={h < 30 ? 'dayh__gap dayh__gap--thin' : 'dayh__gap'}
                      style={{ top: y(g.startMinute) + 3, height: Math.max(h, 18) }}
                      onClick={() => onBook(day.at, g.startMinute)}
                      aria-label={`Free from ${formatMinute(g.startMinute)} until ${formatMinute(g.endMinute)}. Book.`}
                    >
                      <span>
                        Free · {formatMinute(g.startMinute).replace(/ [AP]M$/, '')}–{formatMinute(g.endMinute)}
                        <span className="dayh__dim"> · {span(g.minutes)}</span>
                      </span>
                      <em><Plus size={13} />Book</em>
                    </button>
                  );
                })}

                {placed.filter((p) => inSeg(p.startMinute)).map((p) => {
                  const s = p.session as ScheduleSession;
                  const isLive = liveId === s.id;
                  const clash = p.clashesWith.length > 0;
                  const h = Math.max((p.endMinute - p.startMinute) * PX - 4, 30);
                  const short = h < SHORT;
                  const split = p.lanes > 1;
                  const w = 100 / Math.max(1, p.lanes);
                  const price = rates.perSession.get(s.clientId);
                  return (
                    <div
                      key={s.id}
                      className={[
                        'dayb__s dayh__s',
                        isLive ? 'dayb__s--now' : '',
                        s.done || s.noShow || s.dead ? 'dayb__s--past' : '',
                        clash ? 'dayb__s--clash' : '',
                        short ? 'dayh__s--short' : '',
                        split ? 'dayh__s--split' : '',
                      ].filter(Boolean).join(' ')}
                      style={{
                        top: y(p.startMinute) + 2,
                        height: h,
                        left: `calc(${p.lane * w}% + ${p.lane ? 3 : 0}px)`,
                        width: `calc(${w}% - ${p.lanes > 1 ? 3 : 0}px)`,
                      }}
                    >
                      {!short && !split && <Avatar name={s.clientName} id={s.clientId} />}
                      <button
                        type="button"
                        className="dayb__who"
                        onClick={() => onOpenSession(s.id)}
                        aria-label={whoLabel(s, p.startMinute, p.endMinute, p.clashesWith)}
                      >
                        <b>
                          <span className="dayh__name">{s.clientName}</span>
                          {s.noPack && <em className="dayb__tag dayb__tag--warn">No pack</em>}
                          {s.mode === 'remote' && <em className="dayb__tag dayb__tag--on">Online</em>}
                          {clash && <span className="dayb__cl" title={`Overlaps ${p.clashesWith.join(', ')}`}><WarnTriangle size={12} /></span>}
                          {short && (
                            <span className="dayh__when">{formatMinute(p.startMinute).replace(/ [AP]M$/, '')}–{formatMinute(p.endMinute)}</span>
                          )}
                        </b>
                        {!short && (
                          <span>
                            <span className="dayh__when">{formatMinute(p.startMinute).replace(/ [AP]M$/, '')}–{formatMinute(p.endMinute)}</span>
                            {!split && s.detail ? ` · ${s.detail}` : ''}
                            {!split && price ? ` · ${rupees(price)}` : ''}
                          </span>
                        )}
                      </button>
                      {!split && (
                        <Verbs
                          p={p}
                          nowMin={nowMin}
                          isLive={isLive}
                          isNext={nextId === s.id}
                          state={stateOf(s.id)}
                          onAnswer={(came) => void answer(p.session, came)}
                          onOpen={() => onOpenSession(s.id)}
                          compact={short}
                        />
                      )}
                    </div>
                  );
                })}

                {nowMin >= seg.from && nowMin < seg.to && (
                  <i className="dayh__now" style={{ top: y(nowMin) }} aria-hidden="true">
                    <s>{formatMinute(nowMin).replace(/ [AP]M$/, '')}</s>
                  </i>
                )}
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
