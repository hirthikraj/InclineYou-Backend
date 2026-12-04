import { LEAD_SOURCES } from '@/lib/clients/lead';
import type { OwedClient, ReportClient } from './api';
import type { RenewalItem } from './overview';
import type { Practice } from './types';

/**
 * THE REPORTS PAGE'S READINGS (4 Dec 2026, redrawn from the reference) — pure arithmetic over the practice report and
 * the few live facts beside it (`getReportsStart`). Nothing here fetches, and nothing is sample: where the book has no
 * fact for a figure the reference drew, the figure is not drawn — the reference's *late cancels* (no time of
 * cancelling is stored) and *are clients getting results* (no store says whether a goal improved) are the two left
 * out. Each function says the window it reads, because the page puts figures of different windows side by side.
 */

/* ── what a session earns ─────────────────────────────────────────────────────────────────────────────────── */

export interface PerSession {
  /** The trainer's part of what came in ÷ sessions delivered, over the span. Null with no session delivered. */
  all: number | null;
  own: number | null;
  gym: number | null;
  sessions: number;
  yours: number;
}

export function perSession(clients: NonNullable<Practice['clients']>): PerSession {
  const sum = (rows: typeof clients) => ({
    yours: rows.reduce((s, c) => s + c.yours, 0),
    sessions: rows.reduce((s, c) => s + c.sessions, 0),
  });
  const div = (x: { yours: number; sessions: number }) => (x.sessions > 0 ? Math.round(x.yours / x.sessions) : null);
  const all = sum(clients);
  const own = sum(clients.filter((c) => !c.gym));
  const gym = sum(clients.filter((c) => c.gym));
  return { all: div(all), own: div(own), gym: gym.sessions > 0 ? div(gym) : null, sessions: all.sessions, yours: all.yours };
}

/** The own client who earns least a session — only from four sessions up (fewer is a pack just started, not a price). */
export function lowestPerSession(clients: NonNullable<Practice['clients']>, average: number | null) {
  if (average === null) return null;
  const rated = clients
    .filter((c) => !c.gym && !c.deleted && c.sessions >= 4 && c.yours > 0)
    .map((c) => ({ ...c, per: Math.round(c.yours / c.sessions) }))
    .sort((a, b) => a.per - b.per);
  const low = rated[0];
  // Worth saying only when it is clearly below: 15% under the average.
  return low && low.per < average * 0.85 ? low : null;
}

/* ── clients to talk to ───────────────────────────────────────────────────────────────────────────────────── */

export type DriftReason = 'money' | 'missing' | 'quiet' | 'ending';

export interface DriftRow {
  clientId: string;
  name: string;
  reason: DriftReason;
  line: string;
  template: 'payment_reminder' | 'missed_session' | 're_engagement' | 'renewal';
}

/** Gone quiet: an active client with no session for this many days and nothing booked. */
export const QUIET_DAYS = 14;
/** Missing: this many missed in a row. */
export const MISSED_IN_A_ROW = 2;

const DAY = 86_400_000;

/**
 * One row per client, for the most pressing reason they have: money late, then missing sessions, then gone quiet,
 * then a pack about to end. Money not yet due is not a reason; a gym client's money is the gym's to collect.
 */
export function driftList(input: {
  owed: OwedClient[] | null;
  renewals: RenewalItem[] | null;
  clients: ReportClient[] | null;
  now: number;
}): DriftRow[] {
  const rows = new Map<string, DriftRow>();
  const add = (r: DriftRow) => { if (!rows.has(r.clientId)) rows.set(r.clientId, r); };
  const rupee = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

  for (const o of input.owed ?? []) {
    if (o.gym || o.clientDeleted || o.daysLate <= 0) continue;
    add({ clientId: o.clientId, name: o.clientName, reason: 'money', template: 'payment_reminder',
      line: `Owes ${rupee(o.total)}, ${o.daysLate} day${o.daysLate === 1 ? '' : 's'} late` });
  }
  const live = (input.clients ?? []).filter((c) => c.status === 'active');
  for (const c of live) {
    if (c.missedStreak >= MISSED_IN_A_ROW) {
      add({ clientId: c.id, name: c.name, reason: 'missing', template: 'missed_session',
        line: `Missed the last ${c.missedStreak} sessions` });
    }
  }
  for (const c of live) {
    if (c.lastDoneAt === null || c.nextSessionAt !== null) continue;
    const days = Math.floor((input.now - c.lastDoneAt) / DAY);
    if (days >= QUIET_DAYS) {
      add({ clientId: c.id, name: c.name, reason: 'quiet', template: 're_engagement',
        line: `No session for ${days} days, nothing booked` });
    }
  }
  for (const r of input.renewals ?? []) {
    add({ clientId: r.clientId, name: r.clientName, reason: 'ending', template: 'renewal',
      line: r.sessionsLeft !== null && r.reason === 'running-out'
        ? `${r.sessionsLeft} session${r.sessionsLeft === 1 ? '' : 's'} left on ${r.packName}`
        : r.daysLeft === 0 ? `${r.packName} ends today` : `${r.packName} ends in ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'}` });
  }
  return [...rows.values()];
}

/* ── the week ─────────────────────────────────────────────────────────────────────────────────────────────── */

export interface WeekCell {
  /** Inside the trainer's working hours. */
  working: boolean;
  /** In how many of the weeks this hour held a session (0..weeks). */
  booked: number;
  sessions: number;
}

export interface WeekGrid {
  weeks: number;
  /** ISO weekdays drawn, 1 = Monday. */
  days: number[];
  /** Starting hours drawn, ascending; a gap between two is a break in the working day. */
  hours: number[];
  cell: (weekday: number, hour: number) => WeekCell;
  /** Working hours a week. */
  workingHours: number;
  /** Working hours booked, on average a week. */
  bookedHours: number;
  /** Working hours not booked in any of the weeks. */
  emptyHours: { weekday: number; hour: number }[];
}

/** `06:00`–`11:00` → 6, 7, 8, 9, 10: every hour the window touches. */
function hoursOf(start: string, end: string): number[] {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const out: number[] = [];
  const last = em > 0 ? eh : eh - 1;
  for (let h = sh + (sm >= 45 ? 1 : 0); h <= last; h += 1) out.push(h);
  return out;
}

export function weekGrid(week: NonNullable<Practice['week']>, hours: { weekday: number; start: string; end: string }[] | null): WeekGrid {
  const working = new Set<string>();
  for (const w of hours ?? []) for (const h of hoursOf(w.start, w.end)) working.add(`${w.weekday + 1}:${h}`); // 0 = Monday there
  const booked = new Map<string, { booked: number; sessions: number }>();
  for (const c of week.cells) booked.set(`${c.weekday}:${c.hour}`, { booked: c.weeksBooked, sessions: c.sessions });

  const hourSet = new Set<number>();
  for (const k of [...working, ...booked.keys()]) hourSet.add(Number(k.split(':')[1]));
  const allHours = [...hourSet].sort((a, b) => a - b);

  const cell = (d: number, h: number): WeekCell => {
    const b = booked.get(`${d}:${h}`);
    return { working: working.has(`${d}:${h}`), booked: b?.booked ?? 0, sessions: b?.sessions ?? 0 };
  };

  let bookedHours = 0;
  const empty: { weekday: number; hour: number }[] = [];
  for (const k of working) {
    const [d, h] = k.split(':').map(Number);
    const c = cell(d, h);
    bookedHours += c.booked / week.weeks;
    if (c.booked === 0) empty.push({ weekday: d, hour: h });
  }
  return {
    weeks: week.weeks,
    days: [1, 2, 3, 4, 5, 6, 7],
    hours: allHours,
    cell,
    workingHours: working.size,
    bookedHours: Math.round(bookedHours * 10) / 10,
    emptyHours: empty,
  };
}

export type DayPart = 'mornings' | 'afternoons' | 'evenings';
const partOf = (h: number): DayPart => (h < 12 ? 'mornings' : h < 17 ? 'afternoons' : 'evenings');

/** The part of the day with the most empty working hours — at least three a week, or nothing worth saying. */
export function emptiestPart(grid: WeekGrid): { part: DayPart; hours: number; from: number } | null {
  const by = new Map<DayPart, number[]>();
  for (const e of grid.emptyHours) by.set(partOf(e.hour), [...(by.get(partOf(e.hour)) ?? []), e.hour]);
  let best: { part: DayPart; hours: number; from: number } | null = null;
  for (const [part, hs] of by) {
    if (hs.length >= 3 && (!best || hs.length > best.hours)) best = { part, hours: hs.length, from: Math.min(...hs) };
  }
  return best;
}

/** The part of the day whose working hours are most booked, when it is nearly full. */
export function fullestPart(grid: WeekGrid): DayPart | null {
  const tally = new Map<DayPart, { booked: number; total: number }>();
  for (const d of grid.days) for (const h of grid.hours) {
    const c = grid.cell(d, h);
    if (!c.working) continue;
    const t = tally.get(partOf(h)) ?? { booked: 0, total: 0 };
    t.booked += c.booked / grid.weeks;
    t.total += 1;
    tally.set(partOf(h), t);
  }
  let best: DayPart | null = null;
  let bestRate = 0.8;
  for (const [part, t] of tally) if (t.total > 0 && t.booked / t.total >= bestRate) { best = part; bestRate = t.booked / t.total; }
  return best;
}

export function hourLabel(h: number): string {
  const ap = h < 12 ? 'am' : 'pm';
  const x = h % 12 === 0 ? 12 : h % 12;
  return `${x} ${ap}`;
}

/* ── sources ──────────────────────────────────────────────────────────────────────────────────────────────── */

export function sourceLabel(id: string | null): string {
  if (id === null) return 'Not recorded';
  return LEAD_SOURCES.find((s) => s.id === id)?.label ?? id;
}

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAY_PLURAL = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
