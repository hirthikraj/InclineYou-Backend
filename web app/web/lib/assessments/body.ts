/**
 * THE BODY, AT A GLANCE — what the client file's Progress tab draws beside the lifting (3 Dec 2026).
 *
 * A body is measured in an assessment and nowhere else, and there is no measurement history read, so this is
 * the same union `lib/reports/client-api.ts` takes: each returned assessment's detail carries every reading of
 * its own measurements across the client's record, and the details of a few of them cover everything that was
 * ever asked. Health keys (`visceral`, `resting_hr`, `bp`) never get here — Progress is an overview of the
 * body and the fitness tests, and a vital is read on its own assessment, not trended next to a squat.
 *
 * Pure: no request, no clock, so the client tab may import it (trap 18 — `api.ts` is `server-only`).
 * Toneless by the rule `detail.ts` states: a change is a signed number, never good or bad.
 */

import type { AssessmentDetailWire } from './detail';
import { HEALTH_MEASUREMENT_KEYS } from './vocab';

export interface BodyPoint {
  at: number;
  value: number;
  assessmentId: string;
}

export interface BodyMeasure {
  key: string;
  label: string;
  /** The catalogue's group: `Body composition`, `Girths`, or `Movement` (the fitness tests). */
  group: string;
  unit: string;
  /** Oldest first. */
  points: BodyPoint[];
}

export interface BodyRecord {
  measures: BodyMeasure[];
  /** Returned assessments this client has, all told. */
  taken: number;
  /** The newest one's id and when — what *Last measured* says, and where it links. */
  last: { id: string; at: number } | null;
}

/** The catalogue's order, which is the order a trainer reads a tape sheet in. */
export const BODY_GROUPS: { group: string; title: string }[] = [
  { group: 'Body composition', title: 'Body composition' },
  { group: 'Girths', title: 'Measurements' },
  { group: 'Movement', title: 'Fitness tests' },
];

/** Merge the details into one record per measurement. Readings repeat across details; one per assessment is kept. */
export function bodyRecordOf(
  details: AssessmentDetailWire[],
  taken: number,
  last: { id: string; at: number } | null,
): BodyRecord {
  const order: string[] = [];
  const byKey = new Map<string, BodyMeasure & { seen: Set<string> }>();
  for (const d of details) {
    const meta = new Map([...d.asked.measurements, ...d.readings].map((m) => [m.key, m] as const));
    for (const h of d.history) {
      if (HEALTH_MEASUREMENT_KEYS.has(h.key)) continue;
      const m = meta.get(h.key);
      let row = byKey.get(h.key);
      if (!row) {
        if (!m || !BODY_GROUPS.some((g) => g.group === m.group)) continue;
        row = { key: h.key, label: m.label, group: m.group, unit: m.unit, points: [], seen: new Set() };
        byKey.set(h.key, row);
        order.push(h.key);
      }
      for (const p of h.points) {
        if (row.seen.has(p.assessmentId)) continue;
        row.seen.add(p.assessmentId);
        row.points.push({ at: p.at, value: p.value, assessmentId: p.assessmentId });
      }
    }
  }
  const measures = order.map((k) => {
    const m = byKey.get(k)!;
    return { key: m.key, label: m.label, group: m.group, unit: m.unit, points: [...m.points].sort((a, b) => a.at - b.at) };
  });
  return { measures, taken, last };
}

export interface BodyWindow {
  latest: BodyPoint;
  /** What the change is read against: the last reading at or before the window opened, else its first. Null when the latest is the only one. */
  base: BodyPoint | null;
  change: number | null;
  /** The points the sparkline draws — from `base` on. */
  series: BodyPoint[];
}

/** One measure inside a window that opens at `from` (null = everything). Null when it has no reading at all. */
export function windowOf(m: BodyMeasure, from: number | null): BodyWindow | null {
  const pts = m.points;
  if (pts.length === 0) return null;
  const latest = pts[pts.length - 1];
  let i = 0;
  if (from !== null) {
    const before = pts.filter((p) => p.at <= from).length;
    i = before > 0 ? before - 1 : 0;
  }
  const base = pts[i] === latest ? null : pts[i];
  return {
    latest,
    base,
    change: base ? Math.round((latest.value - base.value) * 10) / 10 : null,
    series: pts.slice(i),
  };
}
