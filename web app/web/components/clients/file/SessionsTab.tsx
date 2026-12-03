'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Chevron, ChevronDown } from '@/components/shell/Icons';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { normaliseSlots } from '@/lib/clients/booking';
import { DAY_MS, startOfDay } from '@/lib/today/time';
import type { ClientDetailWire, ClientPackageWire, ClientSessionWire } from '@/lib/clients/client-api';
import { isLive } from '@/lib/clients/packs';
import {
  buildSessionRows,
  columnsFor,
  countsOf,
  filterSessionRows,
  groupByMonth,
  monthRecords,
  splitSessionRows,
  visibleOptions,
  type MonthGroup,
  type MonthRecord,
  type SessionColumn,
  type SessionStatusFilter,
  type SessionTableRow,
} from '@/lib/clients/sessions-table';

import { ClientCalendar } from './ClientCalendar';
import { packInView } from './NeedsCard';
import { MarkButtons } from './SessionMarks';
import { usualDays } from './OverviewTab';
import { dateStr, isoDateStr, type SessionFilter } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Tag } from '@/web-components/ui/Tag';
import { Table, Row, GroupRow, type Cell, type Column } from '@/web-components/ui/Table';

/**
 * SESSIONS — THREE CARDS, FROM THE REFERENCE (3 Dec 2026).
 *
 * 1 · **How it is going**: kept %, done, no-shows and cancelled over the window, and — only when the record
 *     has a story a trainer must act on — one sentence that tells it (*He stopped after 30 Oct. Three no-shows
 *     in a row…*) with the message that answers it.
 * 2 · **Upcoming**: the bookings, or, when there are none, WHY there are none and the ways forward.
 * 3 · **History**: the window, List · Calendar, the outcome chips (history only — bookings have their own
 *     card) and the record by month. The newest two months are open at three rows each with *Show N more from
 *     October*; older months are one line (*4 sessions · from 15 Sep*) that opens in place. A filter shows all.
 *
 * `lib/clients/sessions-table.ts` keeps the row join, the split, the month grouping and the counts. Every row
 * is a real anchor stretched over the `<tr>` (`.cfses__lk::after`); an unmarked row carries *Done* and
 * *No-show* instead of the chevron, because it is the one row silently making the pack wrong.
 */

/* ────────────────────────────────────────────────────────── the columns ── */

const HEAD: Record<SessionColumn, Column> = {
  date: { key: 'date', label: 'Date', className: 'cfses__c-date' },
  clock: { key: 'clock', label: 'Clock', className: 'cfses__c-clock' },
  time: { key: 'time', label: 'Time', className: 'cfses__c-clock' },
  session: { key: 'session', label: 'Session', className: 'cfses__c-ses' },
  duration: { key: 'duration', label: 'Duration', className: 'cfses__c-dur' },
  exercises: { key: 'exercises', label: 'Exercises', numeric: true, className: 'cfses__c-ex' },
  when: { key: 'when', label: 'When', className: 'cfses__c-when' },
  status: { key: 'status', label: 'Status', className: 'cfses__c-st' },
  slot: { key: 'slot', label: 'Time', className: 'cfses__c-slot' },
  outcome: { key: 'outcome', label: 'Done', className: 'cfses__c-out' },
  /* Clipped, not absent: a column with no header is announced as nothing at all. */
  go: { key: 'go', label: <span className="vh">Open</span>, bare: true, className: 'cfses__c-go' },
};

function statusTag(cls: SessionFilter) {
  if (cls === 'done') return <Tag tone="ok">Done</Tag>;
  if (cls === 'no_show') return <Tag tone="danger">No-show</Tag>;
  if (cls === 'cancelled') return <Tag>Cancelled</Tag>;
  if (cls === 'booked') return <Tag tone="info">Booked</Tag>;
  /* `warn`, not `info`: an unmarked past slot is a question the trainer has not answered, not a booking. */
  return <Tag tone="warn">Unmarked</Tag>;
}

/** What the outcome cost, beside the tag — the pack is what a trainer reconciles against. */
function costNote(r: SessionTableRow): string | null {
  if (r.cls === 'no_show') return r.charged ? '1 pack session used' : 'no session used';
  if (r.cls === 'cancelled' && r.charged) return '1 pack session used';
  return null;
}

const NONE = <span className="ink3 cfses__none">—</span>;

function cellFor(column: SessionColumn, r: SessionTableRow): Cell {
  const href = `/sessions/${r.id}`;
  switch (column) {
    case 'date':
      return {
        key: 'date',
        label: 'Date',
        /* THE DOOR: a real anchor, stretched over the row, so the cells keep their own names in order. */
        content: (
          <Link className="cfses__lk" href={href}>
            <span className="cfses__wd">{r.weekday}</span>
            {r.day}
          </Link>
        ),
      };
    case 'clock':
      return { key: 'clock', label: 'Clock', className: 'cfses__dim', content: r.clock ?? NONE };
    case 'time':
      return { key: 'time', label: 'Time', className: 'cfses__mono', content: r.time };
    case 'slot':
      /* The logged clock once it happened; otherwise the slot it was BOOKED for, said so — a bare time on a
         no-show reads as the time they trained. */
      return {
        key: 'slot',
        label: 'Time',
        className: 'cfses__mono',
        content: r.clock ?? (
          <span className="cfses__dim">
            <span className="cfses__bk">Booked</span> {r.time}
          </span>
        ),
      };
    case 'session':
      if (!r.name) return { key: 'session', label: 'Session', content: NONE };
      return {
        key: 'session',
        label: 'Session',
        content: (
          <>
            <span className="cfses__nm" title={r.name}>{r.name}</span>
            {r.note ? <span className="cfses__sub" title={r.note}>{r.note}</span> : null}
          </>
        ),
      };
    case 'outcome': {
      const text =
        r.cls === 'done'
          ? [r.duration, r.exercises ? `${r.exercises} exercise${r.exercises === 1 ? '' : 's'}` : null]
              .filter(Boolean)
              .join(' · ')
          : r.cls === 'no_show'
            ? 'Not trained'
            : r.cls === 'cancelled'
              ? 'Slot given back'
              : r.cls === 'not_marked'
                ? 'Not marked yet'
                : '';
      return {
        key: 'outcome',
        label: 'Done',
        className: r.cls === 'done' ? undefined : 'cfses__dim',
        content: text || NONE,
      };
    }
    case 'duration':
      return { key: 'duration', label: 'Duration', className: 'cfses__dim', content: r.duration ?? NONE };
    case 'exercises':
      return { key: 'exercises', label: 'Exercises', numeric: true, content: r.exercises ?? NONE };
    case 'when':
      return {
        key: 'when',
        label: 'When',
        content: r.relative ? <span className="cfses__rel">{r.relative}</span> : <span />,
      };
    case 'status': {
      const cost = costNote(r);
      return {
        key: 'status',
        label: 'Status',
        content: (
          <span className="cfses__st">
            {statusTag(r.cls)}
            {r.own && <Tag>Own workout</Tag>}
            {r.feltHard && <Tag tone="warn">Felt hard</Tag>}
            {cost && <span className="cfses__cost">{cost}</span>}
          </span>
        ),
      };
    }
    case 'go':
      return {
        key: 'go',
        label: '',
        className: 'cfses__go',
        content: r.cls === 'not_marked' ? <MarkButtons row={r} /> : <Chevron size={15} />,
      };
  }
}

/**
 * One session on a phone (3 Dec 2026, the mobile reference): the day as a stacked block (*FRI / 6 / Nov*), the
 * session and one line under it (*Booked 8:45 PM · Not trained*, or the logged clock and what it came to), and
 * the outcome tag. The whole row opens the session; an unmarked one carries its two answers under it.
 */
function PhoneRow({ r }: { r: SessionTableRow }) {
  const [dayNum, mon] = r.day.split(' ');
  const line =
    r.cls === 'done'
      ? [r.clock, r.duration, r.exercises ? `${r.exercises} exercise${r.exercises === 1 ? '' : 's'}` : null]
          .filter(Boolean)
          .join(' · ')
      : `Booked ${r.time} · ${r.cls === 'no_show' ? 'Not trained' : r.cls === 'cancelled' ? 'Slot given back' : 'Not marked yet'}`;
  return (
    <li className={r.cls === 'not_marked' ? 'cfph__r cfph__r--open' : 'cfph__r'}>
      <span className="cfph__d" aria-hidden="true">
        <span className="cfph__wd">{r.weekday}</span>
        <b>{dayNum}</b>
        <b>{mon}</b>
      </span>
      <span className="cfph__b">
        <Link className="cfses__lk cfph__nm" href={`/sessions/${r.id}`}>
          <span className="vh">{r.weekday} {r.day}, </span>
          {r.name ?? 'Session'}
        </Link>
        <span className="cfph__sub">{line}</span>
      </span>
      <span className="cfph__st">
        {statusTag(r.cls)}
        {r.own && <Tag>Own workout</Tag>}
      </span>
      {r.cls === 'not_marked' && (
        <span className="cfph__acts">
          <MarkButtons row={r} />
        </span>
      )}
    </li>
  );
}

function Rows({ rows, columns }: { rows: SessionTableRow[]; columns: SessionColumn[] }) {
  return (
    <>
      {rows.map((r) => (
        <Row
          key={r.id}
          /* No spine on a no-show (3 Dec 2026, the reference): its red tag says it once. An unmarked row keeps
             its amber edge — it is the one row still owed an answer. */
          className={r.cls === 'not_marked' ? 'alert' : undefined}
          cells={columns.map((c) => cellFor(c, r))}
        />
      ))}
    </>
  );
}

/* ─────────────────────────────────────────────────────────── the words ── */

/** The window is a place (R76): `?range=30d|90d|all`, `all` being the newest 400 days; *Load older* is `?older=n`. */
const WINDOWS: { value: '30d' | '90d' | 'all'; label: string }[] = [
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
];

function windowPhrase(range: '30d' | '90d' | 'all', older: number): string {
  if (older > 0) return `the ${older === 1 ? 'window' : `${older} windows`} before the latest`;
  return range === '30d' ? 'the last 30 days' : range === '90d' ? 'the last 90 days' : 'the last 400 days';
}

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n);

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** `2, 4 and 6 Nov` within a month; `28 Oct, 2 Nov and 4 Nov` across one. Oldest first, as they happened. */
function dayList(ats: number[]): string {
  const asc = [...ats].sort((a, b) => a - b);
  const sameMonth = asc.every((t) => new Date(t).getMonth() === new Date(asc[0]).getMonth());
  const parts = sameMonth
    ? asc.map((t, i) => (i === asc.length - 1 ? dateStr(t) : String(new Date(t).getDate())))
    : asc.map(dateStr);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

interface Who {
  Subj: string;
  subj: string;
  /** `his` / `her`, or `Rohan’s`. */
  his: string;
}

/** *He* / *She* from the client's own stated gender (V43), else the first name — never guessed from a name. */
function whoOf(gender: string | null | undefined, first: string): Who {
  if (gender === 'male') return { Subj: 'He', subj: 'he', his: 'his' };
  if (gender === 'female') return { Subj: 'She', subj: 'she', his: 'her' };
  return { Subj: first, subj: first, his: `${first}’s` };
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

interface Story {
  tone: 'bad' | 'warn';
  lead: string;
  rest: string;
  /** The phone's one line (3 Dec 2026, the mobile reference): *He stopped after 30 Oct: 3 no-shows in a row,
      then nothing booked.* — the dates and October's record are one tab away. */
  short: { lead: string; rest: string };
}

/**
 * THE ONE SENTENCE, when the record has one. Two shapes, worst first:
 * - a run of two or more no-shows at the newest end — *He stopped after 30 Oct. Three no-shows in a row (2, 4
 *   and 6 Nov), then nothing booked. Before that he kept 10 of 11 in October.*
 * - nothing booked and nothing done for two weeks — *No session since 12 Nov.*
 * Otherwise nothing: a band on every client is a band nobody reads.
 */
function storyOf(
  history: SessionTableRow[],
  upcoming: SessionTableRow[],
  records: Map<number, MonthRecord>,
  who: Who,
  now: number,
): Story | null {
  const marked = history.filter((r) => r.cls === 'done' || r.cls === 'no_show');
  let streak = 0;
  while (streak < marked.length && marked[streak].cls === 'no_show') streak += 1;
  const lastDone = marked.find((r) => r.cls === 'done') ?? null;
  const next = upcoming.find((r) => r.cls === 'booked') ?? null;
  const then = next
    ? `. Next booked ${next.relative ? next.relative.toLowerCase() : `for ${dateStr(next.at)}`}`
    : ', then nothing booked';

  if (streak >= 2) {
    const runDates = dayList(marked.slice(0, streak).map((r) => r.at));
    const rec = lastDone ? records.get(lastDone.month) : undefined;
    const before =
      lastDone && rec && rec.spent > 0
        ? ` Before that ${who.subj} kept ${rec.kept} of ${rec.spent} in ${MONTHS_LONG[new Date(lastDone.at).getMonth()]}.`
        : '';
    return {
      tone: 'bad',
      lead: lastDone ? `${who.Subj} stopped after ${dateStr(lastDone.at)}.` : `${countWord(streak)} no-shows in a row.`,
      rest: `${lastDone ? `${countWord(streak)} no-shows in a row (${runDates})` : `On ${runDates}`}${then}.${before}`,
      short: lastDone
        ? { lead: `${who.Subj} stopped after ${dateStr(lastDone.at)}:`, rest: `${streak} no-shows in a row${then}.` }
        : { lead: `${countWord(streak)} no-shows in a row`, rest: `(${runDates})${then}.` },
    };
  }
  if (!next && lastDone && now - lastDone.at > 14 * 86_400_000) {
    const days = Math.floor((now - lastDone.at) / 86_400_000);
    return {
      tone: 'warn',
      lead: `No session since ${dateStr(lastDone.at)}.`,
      rest: `That is ${days} days, and nothing is booked.`,
      short: { lead: `No session since ${dateStr(lastDone.at)}:`, rest: `${days} days, nothing booked.` },
    };
  }
  return null;
}

/* ───────────────────────────────────────────────────────────── the tab ── */

/** Open months show this many rows before *Show N more*. Three is a week of a three-a-week client. */
const MONTH_PREVIEW = 3;
/**
 * How many months WITH A RECORD (something done or missed) open by themselves, plus any newer month before
 * them; older ones are one line each until asked. Counted on record, not on months: a December holding one
 * unmarked session took a slot and folded away the October the story band was talking about.
 */
const OPEN_MONTHS = 2;
/** Bookings shown before *Show all N booked* — a fortnight of a twice-a-week client. */
const DIARY_PREVIEW = 4;

type MonthMode = 'all' | 'open' | 'shut';

export function SessionsTab({
  client,
  packages,
  sessions,
  range,
  older,
  views,
  view = 'list',
  month = null,
  packHistory = [],
  now,
}: {
  client: ClientDetailWire;
  packages: ClientPackageWire[];
  sessions: ClientSessionWire[];
  range: '30d' | '90d' | 'all';
  older: number;
  /** List · Calendar, drawn in History's head. */
  views: ReactNode;
  /** `month` draws History as the calendar; the summary and Upcoming stay the list's 90-day window. */
  view?: 'list' | 'month';
  /** Calendar: `yyyy-MM`. */
  month?: string | null;
  /** Calendar: every pack bought, for the term line, *Pack ends* and *₹ due*. */
  packHistory?: ClientPackageWire[];
  now: number;
}) {
  const router = useRouter();
  const clientId = client.id;
  const first = client.name.split(' ')[0];
  const who = useMemo(() => whoOf(client.gender, first), [client.gender, first]);
  const [filter, setFilter] = useState<SessionStatusFilter>('all');
  /* Months the trainer opened by hand, over the default (newest two open at three rows, the rest shut). */
  const [opened, setOpened] = useState<Record<number, MonthMode>>({});
  const [wholeDiary, setWholeDiary] = useState(false);

  const place = (r: string, n: number) =>
    router.push(`/clients/${clientId}/sessions?range=${r}${n > 0 ? `&older=${n}` : ''}`);

  const allRows = useMemo(() => buildSessionRows(sessions, now), [sessions, now]);
  /* The calendar's read spans its month AND the list's default window; the cards above it describe the
     window alone, as they do on the list (`getClientFilePayload`, 3 Dec 2026). */
  const rows = useMemo(() => {
    if (view === 'list') return allRows;
    const from = startOfDay(now) - 61 * DAY_MS;
    const to = startOfDay(now) + 29 * DAY_MS;
    return allRows.filter((r) => r.at >= from && r.at < to);
  }, [allRows, view, now]);
  const calendar = view === 'month';
  const { upcoming, history: allHistory } = useMemo(() => splitSessionRows(rows), [rows]);
  /* Counts off the window's WHOLE history, never the filtered view: a chip whose number changes when its
     neighbour is pressed cannot be read before it is pressed. */
  const counts = useMemo(() => countsOf(allHistory), [allHistory]);
  const options = useMemo(() => visibleOptions(counts).filter((o) => o.value !== 'booked'), [counts]);
  const history = useMemo(() => filterSessionRows(allHistory, filter), [allHistory, filter]);
  const months: MonthGroup[] = useMemo(() => groupByMonth(history), [history]);
  const records = useMemo(() => monthRecords(allHistory), [allHistory]);
  const story = useMemo(() => storyOf(allHistory, upcoming, records, who, now), [allHistory, upcoming, records, who, now]);

  const upcomingStatus = upcoming.some((r) => r.cls !== 'booked');
  const upcomingCols = columnsFor('upcoming', upcomingStatus);
  const historyCols = columnsFor('history', true);
  const label = options.find((o) => o.value === filter)?.label ?? 'All';
  const phrase = windowPhrase(range, older);
  const filtered = filter !== 'all';
  const diary = wholeDiary ? upcoming : upcoming.slice(0, DIARY_PREVIEW);
  const thisYear = new Date(now).getFullYear();

  /* ── the figures ── */
  const spent = counts.done + counts.missed;
  const kept = spent > 0 ? Math.round((counts.done / spent) * 100) : null;
  const lastDone = allHistory.find((r) => r.cls === 'done') ?? null;
  const chargedMisses = allHistory.filter((r) => r.cls === 'no_show' && r.charged).length;
  const windowLabel =
    older > 0 ? 'that window' : range === 'all' ? 'all time' : range === '30d' ? 'last 30 days' : 'last 90 days';
  const missNote =
    counts.missed === 0
      ? 'none in this window'
      : chargedMisses === counts.missed
        ? counts.missed === 1 ? 'used a pack session' : 'each used a pack session'
        : chargedMisses === 0
          ? 'no pack session used'
          : `${chargedMisses} used a pack session`;

  /* ── why the diary is empty ── */
  const pack = packInView(packages);
  const packLive = pack ? isLive(pack) : false;
  const usual = usualDays(
    normaliseSlots(client.slots.map((sl) => ({ weekday: sl.weekday, time: sl.start, templateDay: sl.programDay }))),
  );
  const book = `/schedule?new=1&client=${clientId}`;
  const left = pack?.basis === 'sessions' ? (pack.sessionsRemaining ?? 0) : 0;
  const ended = pack !== null && !packLive && pack.status !== 'refunded' && pack.status !== 'cancelled';
  const endedOn = pack?.endDate ? ` on ${isoDateStr(pack.endDate)}` : pack?.closedAt ? ` on ${dateStr(pack.closedAt)}` : '';
  const usualPhrase = usual ? `${who.his} usual ${usual}` : 'the next session';
  const emptyDiary: { text: string; verbs: ReactNode } =
    client.status === 'paused'
      ? { text: `Nothing booked while ${first} is paused. Resume from the Overview to book again.`, verbs: null }
      : ended && left > 0
        ? {
            text: `Nothing booked. ${cap(who.his)} pack ended${endedOn} with ${left} session${left === 1 ? '' : 's'} unused, so extend it before booking ${usualPhrase}.`,
            verbs: (
              <>
                <Button href={`/clients/${clientId}/payments`} variant="secondary" size="sm">Extend pack</Button>
                <Button href={book} variant="secondary" size="sm">Book anyway</Button>
              </>
            ),
          }
        : ended
          ? {
              text: `Nothing booked. ${cap(who.his)} pack ended${endedOn}, so renew it before booking ${usualPhrase}.`,
              verbs: (
                <>
                  <Button href={`/clients/${clientId}/payments?renew=1`} variant="secondary" size="sm">Renew pack</Button>
                  <Button href={book} variant="secondary" size="sm">Book anyway</Button>
                </>
              ),
            }
          : {
              text: usual ? `Nothing booked. ${cap(who.his)} usual is ${usual}.` : 'Nothing booked after today.',
              verbs: <Button href={book} variant="secondary" size="sm">Book a session</Button>,
            };

  /* One model per month, drawn twice: the table on a desk, the phone list under 900px. */
  const monthViews = months.map((m, i) => {
    const rec = records.get(m.at);
    const recordedBefore = months.slice(0, i).filter((x) => (records.get(x.at)?.spent ?? 0) > 0).length;
    const mode: MonthMode = filtered ? 'all' : (opened[m.at] ?? (recordedBefore < OPEN_MONTHS ? 'open' : 'shut'));
    const shown = mode === 'all' ? m.rows : mode === 'open' ? m.rows.slice(0, MONTH_PREVIEW) : [];
    const more = m.rows.length - shown.length;
    const monthName = m.label.endsWith(` ${thisYear}`) ? m.label.slice(0, -5) : m.label;
    const ratio = rec && rec.spent > 0 ? rec.kept / rec.spent : null;
    const tone = ratio === null ? '' : ratio >= 0.8 ? ' cfhist__k--ok' : ratio < 0.5 ? ' cfhist__k--bad' : '';
    const oldest = m.rows[m.rows.length - 1];
    const trailing = filtered
      ? `${m.rows.length} ${label.toLowerCase()} of ${rec?.total ?? m.rows.length}`
      : mode === 'shut'
        ? `${m.rows.length} session${m.rows.length === 1 ? '' : 's'} · from ${dateStr(oldest.at)}`
        : rec && rec.spent > 0
          ? `${rec.kept} of ${rec.spent} kept${rec.unmarked > 0 ? ` · ${rec.unmarked} not marked` : ''}`
          : `${m.rows.length} session${m.rows.length === 1 ? '' : 's'}`;
    return { m, mode, shown, more, monthName, tone, trailing };
  });

  if (rows.length === 0 && !calendar) {
    return (
      <div className="cfses__wrap">
        <Card bare>
          {older > 0 ? (
            <EmptyState
              inCard
              title={`Nothing in ${phrase}`}
              body="Their earlier sessions are not in this window."
              action={<Button variant="secondary" size="sm" onClick={() => place(range, 0)}>Back to the latest</Button>}
            />
          ) : range !== 'all' ? (
            <EmptyState
              inCard
              title={`No sessions in ${phrase}`}
              body="Look further back, or book the next one."
              action={<Button variant="secondary" size="sm" onClick={() => place('all', 0)}>Show all time</Button>}
            />
          ) : (
            <EmptyState
              inCard
              title="No sessions on this file yet"
              body="Book the first one and it is kept here."
              action={<Button variant="primary" size="sm" href={book}>Book the first session</Button>}
            />
          )}
        </Card>
        <div className="cfses__aside">{views}</div>
      </div>
    );
  }

  return (
    <div className="cfses__wrap">
      {/* ── 1 · HOW IT IS GOING ── */}
      {allHistory.length > 0 && (
        <Card bare className="cfsum">
          <dl className="cfsum__figs">
            <div className="cfsum__f cfsum__f--kept">
              <dt>Kept · {windowLabel}</dt>
              <dd className="cfsum__v">{kept === null ? '—' : `${kept}%`}</dd>
              <dd className="cfsum__s">
                {spent > 0 ? `${counts.done} of ${spent} sessions that weren’t cancelled` : 'nothing marked yet'}
              </dd>
            </div>
            <div className="cfsum__f cfsum__f--done">
              <dt>Done</dt>
              <dd className="cfsum__v">{counts.done}</dd>
              <dd className="cfsum__s">{lastDone ? `last on ${dateStr(lastDone.at)}` : 'none in this window'}</dd>
            </div>
            <div className={counts.missed > 0 ? 'cfsum__f cfsum__f--miss' : 'cfsum__f'}>
              <dt>No-shows</dt>
              <dd className={counts.missed > 0 ? 'cfsum__v cfsum__v--bad' : 'cfsum__v'}>{counts.missed}</dd>
              <dd className="cfsum__s">{missNote}</dd>
            </div>
            <div className="cfsum__f cfsum__f--cancel">
              <dt>Cancelled</dt>
              <dd className="cfsum__v">{counts.cancelled}</dd>
              <dd className="cfsum__s">{counts.cancelled === 0 ? 'none in this window' : 'no session used'}</dd>
            </div>
          </dl>
          {story && (
            <div className={`cfsum__band cfsum__band--${story.tone}`}>
              <svg className="cfsum__ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7l6 6 4-4 8 8" />
                <path d="M15 17h6v-6" />
              </svg>
              <p className="cfsum__t cfsum__t--long">
                <b>{story.lead}</b> {story.rest}
              </p>
              <p className="cfsum__t cfsum__t--short">
                <b>{story.short.lead}</b> {story.short.rest}
              </p>
              {client.phone && (
                <NudgeButton
                  clientId={clientId}
                  clientName={client.name}
                  template="re_engagement"
                  label={`Message ${first}`}
                  className="btn btn--sm btn--secondary"
                  showContactedNote={false}
                  now={now}
                />
              )}
            </div>
          )}
        </Card>
      )}

      {/* ── 2 · UPCOMING ── */}
      {older === 0 &&
        (upcoming.length === 0 ? (
          <Card bare className="cfup">
            <div className="cfup__txt">
              <h3 className="card__t">Upcoming</h3>
              <p>{emptyDiary.text}</p>
            </div>
            {emptyDiary.verbs && <div className="cfup__acts">{emptyDiary.verbs}</div>}
          </Card>
        ) : (
          <Card className="cfses">
            <Card.Head title="Upcoming" level={3}>
              <span className="cfses__n">
                {upcoming.length} booked
                {upcoming[0].relative
                  ? ` · next ${upcoming[0].relative.toLowerCase()}`
                  : ` · through ${upcoming[upcoming.length - 1].day}`}
              </span>
            </Card.Head>
            <Card.Body flush>
              <Table
                caption={`${upcoming.length} sessions booked ahead on this client's file`}
                className={`cfses__t cfses__t--${upcomingStatus ? 'up-st' : 'up'}`}
                columns={upcomingCols.map((c) => HEAD[c])}
                style={{ width: '100%', borderCollapse: 'collapse' }}
              >
                <Rows rows={diary} columns={upcomingCols} />
              </Table>
            </Card.Body>
            {upcoming.length > DIARY_PREVIEW && (
              <Card.Band>
                <Button variant="ghost" size="sm" onClick={() => setWholeDiary((v) => !v)} aria-expanded={wholeDiary}>
                  {wholeDiary ? `Show the next ${DIARY_PREVIEW}` : `Show all ${upcoming.length} booked`}
                </Button>
              </Card.Band>
            )}
          </Card>
        ))}

      {/* ── 3 · HISTORY ── */}
      <Card bare className="cfses cfhist">
        <div className="card__hd cfhist__hd">
          <h3 className="card__t">History</h3>
          {!calendar && (
          <span className="cfhist__win">
            <Segment label="Sessions window" mode="single">
              {WINDOWS.map((w) => (
                <SegmentButton key={w.value} mode="single" pressed={range === w.value} onClick={() => place(w.value, 0)}>
                  {w.label}
                </SegmentButton>
              ))}
            </Segment>
          </span>
          )}
          <span className="cfhist__views">{views}</span>
        </div>

        {calendar ? (
          <Card.Body className="cfhist__cal">
            <ClientCalendar client={client} rows={allRows} packs={packHistory} month={month} who={who} now={now} />
          </Card.Body>
        ) : (
          <>
        {allHistory.length > 0 && (
          <div className="cfhist__chips">
            <Segment label="Filter sessions by outcome" mode="single">
              {options.map((o) => (
                <SegmentButton
                  key={o.value}
                  mode="single"
                  pressed={filter === o.value}
                  onClick={() => setFilter(o.value)}
                  count={o.count}
                  className={`cfhist__chip cfhist__chip--${o.value}`}
                >
                  {o.value !== 'all' && <span className="cfhist__dot" aria-hidden="true" />}
                  {o.label}
                </SegmentButton>
              ))}
            </Segment>
          </div>
        )}

        {counts.unmarked > 0 && (
          <p className="cfses__warn">
            {counts.unmarked} unmarked. A pack moves on <b>Done</b> or <b>No-show</b>, so{' '}
            {counts.unmarked === 1 ? 'this one has' : 'these have'} not counted yet.
          </p>
        )}

        <Card.Body flush>
          {allHistory.length === 0 ? (
            <p className="cfhist__empty">Nothing has happened in {phrase} yet. What is booked is above.</p>
          ) : history.length === 0 ? (
            <EmptyState
              kind="filtered"
              inCard
              title={`Nothing ${label.toLowerCase()} in ${phrase}`}
              body="Every other outcome is still on the record."
              action={<Button variant="secondary" size="sm" onClick={() => setFilter('all')}>Show all {counts.all}</Button>}
            />
          ) : (
            <Table
              caption={`${history.length} sessions on this client's record — ${label}`}
              className="cfses__t cfses__t--hist"
              columns={historyCols.map((c) => HEAD[c])}
              style={{ width: '100%', borderCollapse: 'collapse' }}
            >
              {monthViews.map(({ m, mode, shown, more, monthName, tone, trailing }) => {
                return (
                  <Fragment key={m.at}>
                    <GroupRow span={historyCols.length} className="cfhist__m">
                      {mode === 'shut' ? (
                        <button
                          type="button"
                          className="cfhist__mh cfhist__mh--btn"
                          aria-expanded={false}
                          onClick={() => setOpened((o) => ({ ...o, [m.at]: 'all' }))}
                        >
                          <b>{monthName}</b>
                          <span className="cfhist__k">{trailing}</span>
                          <ChevronDown size={14} />
                        </button>
                      ) : (
                        <div className="cfhist__mh">
                          <b>{monthName}</b>
                          <span className={`cfhist__k${filtered ? '' : tone}`}>{trailing}</span>
                        </div>
                      )}
                    </GroupRow>
                    <Rows rows={shown} columns={historyCols} />
                    {mode === 'open' && more > 0 && (
                      <tr className="cfhist__more">
                        <td colSpan={historyCols.length}>
                          <button type="button" onClick={() => setOpened((o) => ({ ...o, [m.at]: 'all' }))}>
                            Show {more} more from {MONTHS_LONG[new Date(m.at).getMonth()]}
                          </button>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </Table>
          )}
          {history.length > 0 && (
            <ol className="cfph" aria-label={`${history.length} sessions on this client's record — ${label}`}>
              {monthViews.map(({ m, mode, shown, more, monthName, tone, trailing }) => {
                const monthWord = MONTHS_LONG[new Date(m.at).getMonth()];
                return (
                  <li key={m.at} className="cfph__m">
                    <div className="cfph__mh">
                      <b>{monthName}</b>
                      <span className={`cfhist__k${filtered ? '' : tone}`}>{trailing}</span>
                    </div>
                    {shown.length > 0 && (
                      <ul className="cfph__rows">
                        {shown.map((r) => <PhoneRow key={r.id} r={r} />)}
                      </ul>
                    )}
                    {mode === 'open' && more > 0 && (
                      <button type="button" className="cfph__more" onClick={() => setOpened((o) => ({ ...o, [m.at]: 'all' }))}>
                        Show {more} more from {monthWord}
                      </button>
                    )}
                    {mode === 'shut' && (
                      <button type="button" className="cfph__more" onClick={() => setOpened((o) => ({ ...o, [m.at]: 'all' }))}>
                        Show {monthWord}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </Card.Body>
          </>
        )}
      </Card>

      {!calendar && (
      <p className="cfses__note">
        {older > 0 ? `${older} window${older === 1 ? '' : 's'} back. ` : ''}
        Older sessions are on the record.{' '}
        <Button variant="ghost" size="sm" onClick={() => place(range, older + 1)}>
          Load older
        </Button>
        {older > 0 && (
          <Button variant="ghost" size="sm" onClick={() => place(range, 0)}>
            Back to the latest
          </Button>
        )}
      </p>
      )}
    </div>
  );
}
