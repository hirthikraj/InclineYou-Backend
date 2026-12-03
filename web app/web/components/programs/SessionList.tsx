'use client';

/**
 * THE SESSION TABS OF WORKOUTS (3 Dec 2026, from the reference) — *Completed*, *Scheduled* and *Missed* as one card
 * of day bands, with a line above it that says what the page holds.
 *
 * It replaces the `WorkoutRow` table on this screen (the catalogue keeps that component). What the reference changed:
 *
 * - the column head is gone — the clock leads each row in mono, and every other figure reads as what it is;
 * - each day is a band across the card that carries its own count and the hours in it;
 * - a mode is drawn only when it is *Online* — *In person* on twenty rows of twenty is furniture;
 * - the status is a word on every row (*Done*, *Booked*, *Unmarked*, *Missed*), and *Missed* is not red: red is for
 *   money that is overdue and for verbs that destroy, and a no-show is a fact the trainer recorded;
 * - the summary line counts the page — its span, how many, how many online, about how many hours — and names the
 *   month's misses beside it, as a link to that tab.
 *
 * The page is still twenty-five rows (`WORKOUTS_PAGE_SIZE`), grouped after the slice — `groupByDay`'s note says why.
 */

import { useMemo, type ReactNode } from 'react';
import Link from 'next/link';

import type { SessionRow } from '@/lib/sessions/api';
import { groupByDay } from '@/lib/sessions/group';
import { workoutsHref, WORKOUTS_PAGE_SIZE, type WorkoutsQuery, type WorkoutsView } from '@/lib/sessions/tabs';
import { clockParts, formatSpan, MONTHS, startOfMonth } from '@/lib/today/time';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Pager } from '@/web-components/ui/Pager';
import { Tag } from '@/web-components/ui/Tag';
import type { RowMenuItem } from '@/web-components/ui/RowMenu';
import { RowMenu } from '@/web-components/ui/RowMenu';

export type SessionStatus = 'done' | 'scheduled' | 'missed' | 'unmarked';

/** A row still `scheduled` whose slot is past is a question nobody has answered — `unmarked`, never *Booked*. */
export function statusOf(row: SessionRow, now: number): SessionStatus {
  if (row.status === 'done' || row.status === 'completed') return 'done';
  if (row.status === 'no_show' || row.status === 'noshow') return 'missed';
  return row.scheduledAt < now ? 'unmarked' : 'scheduled';
}

const STATUS: Record<SessionStatus, string> = {
  done: 'Done',
  scheduled: 'Booked',
  missed: 'Missed',
  unmarked: 'Unmarked',
};

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Sat 28 Nov" — the band's day, the reference's spelling (no middle dot). */
function dayName(at: number): string {
  const d = new Date(at);
  return `${WD[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "Wed 25 – Sat 28 Nov", or across a month "Mon 30 Nov – Wed 2 Dec". One day is just that day. */
function spanName(from: number, to: number): string {
  const a = new Date(from);
  const b = new Date(to);
  if (a.toDateString() === b.toDateString()) return dayName(from);
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  const left = sameMonth ? `${WD[a.getDay()]} ${a.getDate()}` : dayName(from);
  return `${left} – ${dayName(to)}`;
}

/** Hours as a person says them: "2 h", "12.8 h", and under an hour "45 min". */
function hoursOf(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.round((minutes / 60) * 10) / 10;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
}

const HOURS_WORD: Record<Exclude<WorkoutsView, 'templates'>, string | null> = {
  completed: 'coached',
  scheduled: 'booked',
  missed: null,
};

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function SessionList({
  rows,
  total,
  now,
  page,
  view,
  query,
  missed,
  emptyText,
  filtered,
  onClearFilters,
  menuFor,
}: {
  /** The page — searched, mode-filtered and sliced by the caller. */
  rows: SessionRow[];
  /** How many rows the tab holds after the filters — the pager's denominator. */
  total: number;
  now: number;
  page: number;
  view: Exclude<WorkoutsView, 'templates'>;
  query: WorkoutsQuery;
  /** The whole *Missed* bucket, for the month's line beside the summary. */
  missed: SessionRow[];
  emptyText: string;
  /** Whether the search or the mode is narrowing — an empty list then means "no match". */
  filtered: boolean;
  onClearFilters: () => void;
  menuFor: (row: SessionRow) => RowMenuItem[];
}) {
  const groups = useMemo(() => groupByDay(rows, r => r.scheduledAt, now), [rows, now]);
  const word = HOURS_WORD[view];

  /* The month's misses, split the way the tab's rows are: a no-show is a fact, an unmarked slot is a question. */
  const month = useMemo(() => {
    if (view === 'missed') return null;
    const from = startOfMonth(now);
    let noShow = 0;
    let open = 0;
    for (const r of missed) {
      if (r.scheduledAt < from) continue;
      if (statusOf(r, now) === 'missed') noShow += 1;
      else open += 1;
    }
    if (noShow + open === 0) return null;
    const parts = [noShow > 0 ? `${noShow} missed` : null, open > 0 ? `${open} unmarked` : null].filter(Boolean);
    return `${parts.join(' · ')} this month`;
  }, [missed, now, view]);

  if (total === 0) {
    return (
      <div className="wsl__card">
        <EmptyState
          kind={filtered ? 'filtered' : 'first-run'}
          title={filtered ? 'No workouts match' : 'Nothing here yet'}
          body={filtered ? 'Try a shorter search, another mode, or a different tab.' : emptyText}
          action={filtered ? <Button variant="secondary" onClick={onClearFilters}>Clear the filters</Button> : undefined}
        />
      </div>
    );
  }

  /* PAST THE END — a stale link to page 9 of a list that is now three pages. A URL that says page 9 and draws page 1
     is a URL that lies, so it says so and offers the way out. */
  if (rows.length === 0) {
    const pages = Math.ceil(total / WORKOUTS_PAGE_SIZE);
    return (
      <div className="wsl__card">
        <EmptyState
          kind="filtered"
          title="That page is past the end"
          body={`This list is ${pages} page${pages === 1 ? '' : 's'} long. The link you followed points past it.`}
          action={<Button variant="secondary" href={workoutsHref(view, { ...query, page: 0 })}>Back to the first page</Button>}
        />
      </div>
    );
  }

  const times = rows.map(r => r.scheduledAt);
  const online = rows.filter(r => r.mode === 'remote').length;
  const minutes = rows.reduce((s, r) => s + r.minutes, 0);
  /* A zero is left out — *0 in person* under the Online filter says nothing the filter did not. */
  const facts: ReactNode[] = [`${rows.length} workout${rows.length === 1 ? '' : 's'}`];
  if (rows.length - online > 0) facts.push(`${rows.length - online} in person`);
  if (online > 0) facts.push(`${online} online`);
  if (word) facts.push(`about ${hoursOf(minutes)} ${word}`);
  else {
    const open = rows.filter(r => statusOf(r, now) === 'unmarked').length;
    if (open > 0) facts.push(`${open} still unmarked`);
  }

  return (
    <>
      <div className="wsl__sum">
        <b>{spanName(Math.min(...times), Math.max(...times))}</b>
        <span>{facts.join(' · ')}</span>
        {month && (
          <Link
            className="wsl__miss"
            href={workoutsHref('missed')}
            scroll={false}
            onNavigate={e => {
              e.preventDefault();
              window.history.pushState(null, '', workoutsHref('missed'));
            }}
          >
            {month} <span aria-hidden="true">›</span>
          </Link>
        )}
      </div>

      <div className="wsl__card">
        <ul className="wsl__days" role="list">
          {groups.map(g => {
            const gm = g.rows.reduce((s, r) => s + r.minutes, 0);
            return (
              <li key={g.at} className="wsl__g">
                <div className="wsl__band">
                  <h2 className="wsl__d">
                    {dayName(g.at)}
                    {g.relative && <span>{g.relative}</span>}
                  </h2>
                  <span className="wsl__bn">
                    {g.rows.length} workout{g.rows.length === 1 ? '' : 's'}
                    {word && <span className="wsl__bh">{` · ${hoursOf(gm)} ${word}`}</span>}
                  </span>
                </div>
                <ul className="wsl__rows" role="list">
                  {g.rows.map(row => (
                    <li key={row.id}>
                      <Row row={row} now={now} menu={menuFor(row)} day={dayName(g.at)} />
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </div>

      <Pager
        className="wsl__pager"
        page={page}
        size={WORKOUTS_PAGE_SIZE}
        total={total}
        href={p => workoutsHref(view, { ...query, page: p })}
        label="Workout list pages"
        noun="workouts"
        shallow
      />
    </>
  );
}

function Row({ row, now, menu, day }: { row: SessionRow; now: number; menu: RowMenuItem[]; day: string }) {
  const { time, meridiem } = clockParts(row.scheduledAt);
  const status = statusOf(row, now);
  const workout = row.dayLabel ?? row.programName;
  const program = row.dayLabel && row.programName !== row.dayLabel ? row.programName : null;

  return (
    <div className="wsl__r">
      <span className="wsl__t">
        {time} <span>{meridiem}</span>
      </span>
      <span className="wsl__who">
        <Avatar name={row.clientName} id={row.clientId} size="sm" />
        {/* The name is the row's link, stretched over it; the ⋯ sits above and stays its own control. */}
        <Link className="wsl__nm" href={`/sessions/${row.id}`}>{row.clientName}</Link>
      </span>
      <span className="wsl__w">
        {workout ? <b>{workout}</b> : <b className="wsl__none">&mdash;</b>}
        {program && <span>{program}</span>}
      </span>
      <span className="wsl__len">{formatSpan(row.minutes)}</span>
      <span className="wsl__md">{row.mode === 'remote' && <Tag tone="remote">Online</Tag>}</span>
      <span className={`wsl__st wsl__st--${status}`}>
        {status === 'done' && <CheckIcon />}
        {STATUS[status]}
      </span>
      <span className="wsl__act">
        <RowMenu label={`${row.clientName}'s workout on ${day}`} items={menu} />
      </span>
    </div>
  );
}
