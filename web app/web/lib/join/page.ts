import type { JoinPlanWire } from './types';

/**
 * Helpers for the redesigned join page (5 Dec 2026, V62) — the page `/join/{slug}` draws and "Open my page" previews.
 * Pure, so both the public page and the trainer's preview read them the same way.
 */

export type DayWindows = { start: number; end: number }[][];

/** The wire's `{weekday 1–7, "HH:mm"}` rows as seven days (0 = Monday) of minute windows, in order. */
export function weekOf(rows: { weekday: number; start: string; end: string }[] | undefined): DayWindows {
  const days: DayWindows = [[], [], [], [], [], [], []];
  for (const r of rows ?? []) {
    const d = r.weekday - 1;
    const start = minutes(r.start);
    let end = minutes(r.end);
    if (d < 0 || d > 6 || start === null || end === null) continue;
    if (end === 0) end = 24 * 60;
    if (end > start) days[d].push({ start, end });
  }
  for (const d of days) d.sort((a, b) => a.start - b.start);
  return days;
}

function minutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "6 am", "5:30 pm"; with `bare` the meridiem is left off. */
export function clock(m: number, bare = false): string {
  const v = m % (24 * 60);
  const h = Math.floor(v / 60);
  const min = v % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const t = min === 0 ? `${h12}` : `${h12}:${String(min).padStart(2, '0')}`;
  return bare ? t : `${t} ${h < 12 ? 'am' : 'pm'}`;
}

/** "6–11 am", "11 am–2 pm". */
export function span(w: { start: number; end: number }): string {
  const am = (m: number) => m % (24 * 60) < 12 * 60;
  return am(w.start) === am(w.end) ? `${clock(w.start, true)}–${clock(w.end)}` : `${clock(w.start)}–${clock(w.end)}`;
}

/**
 * The week in one sentence: days with the same hours run together. "Mon–Sat, 6–11 am and 5–10 pm. Sunday off."
 * Empty when no hours are set.
 */
export function hoursSentence(week: DayWindows): string {
  if (week.every((d) => d.length === 0)) return '';
  const key = (d: number) => week[d].map(span).join(' and ');
  const parts: string[] = [];
  let d = 0;
  while (d < 7) {
    if (week[d].length === 0) {
      d++;
      continue;
    }
    let e = d;
    while (e + 1 < 7 && week[e + 1].length > 0 && key(e + 1) === key(d)) e++;
    const days = e === d ? DAY_SHORT[d] : e === d + 1 ? `${DAY_SHORT[d]} and ${DAY_SHORT[e]}` : `${DAY_SHORT[d]}–${DAY_SHORT[e]}`;
    parts.push(`${days}, ${key(d)}`);
    d = e + 1;
  }
  const off = [0, 1, 2, 3, 4, 5, 6].filter((x) => week[x].length === 0).map((x) => DAY[x]);
  const offLine = off.length === 0 ? '' : off.length === 1 ? ` ${off[0]} off.` : ` ${off.slice(0, -1).join(', ')} and ${off[off.length - 1]} off.`;
  return `${parts.join('. ')}.${offLine}`;
}

/** The pack tabs, in this order, each only when the page offers a pack of that service. */
export const SERVICE_TABS: { id: JoinPlanWire['service']; label: string }[] = [
  { id: 'floor', label: 'At the gym' },
  { id: 'home_visit', label: 'Home visits' },
  { id: 'remote', label: 'Online' },
  { id: 'programming', label: 'Programming' },
];

/** Price per session, when the plan is a count of sessions with a price; null otherwise. */
export function perSession(p: JoinPlanWire): number | null {
  if (p.amount === null || p.basis !== 'sessions' || !p.sessions || p.sessions < 1) return null;
  const n = Number(p.amount);
  return Number.isFinite(n) ? n / p.sessions : null;
}

/**
 * The plan in a tab that costs least per session — "Best value". Only when at least two plans in it can be compared and
 * the cheapest is strictly cheaper than the next, so a tie names nobody.
 */
export function bestValue(plans: JoinPlanWire[]): string | null {
  const priced = plans.map((p) => ({ id: p.id, v: perSession(p) })).filter((x): x is { id: string; v: number } => x.v !== null);
  if (priced.length < 2) return null;
  priced.sort((a, b) => a.v - b.v);
  return priced[0].v < priced[1].v ? priced[0].id : null;
}
