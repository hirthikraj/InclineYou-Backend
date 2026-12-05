/**
 * A SESSION STILL TO COME, READ AHEAD (5 Dec 2026, from the reference) — the arithmetic behind `/sessions/:id` before
 * it starts. Pure: it reads `SessionDetailData` and the targets the trainer set for this session (V64).
 *
 * ── THE TIME A PLAN NEEDS IS A RULE OF THUMB, AND THE PAGE SAYS WHICH ────────
 *
 * Each set is about 40 seconds of work (a set of reps, a hold of up to a minute counts its own seconds), then the
 * rest the plan gives it — none after a movement's last set — and a minute to move between movements. Rounded to five
 * minutes. It is there to say "this fits in the hour" or "this runs over", not to time anybody.
 */

import type { PlannedRow, SessionDetailData } from './api';

const kg = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** A plan row whose section names a warm-up: drawn as one line above the table and not counted. */
export const isWarmup = (row: PlannedRow) => /warm/i.test(row.section ?? '');

const WORK_SECONDS = 40;
const CHANGE_SECONDS = 60;

export function minutesNeeded(rows: PlannedRow[]): number | null {
  const counted = rows.filter((r) => !isWarmup(r) && r.targetSets != null);
  if (counted.length === 0) return null;
  let s = 0;
  for (const r of counted) {
    const sets = r.targetSets as number;
    s += sets * WORK_SECONDS + Math.max(0, sets - 1) * (r.restSeconds ?? 60);
  }
  s += Math.max(0, counted.length - 1) * CHANGE_SECONDS;
  return Math.max(5, Math.round(s / 300) * 5);
}

/** This session's load for a row: the trainer's change for today, else the program's. */
export function loadFor(row: PlannedRow, targets: Record<string, number>): number | null {
  if (row.plannedFrom && targets[row.plannedFrom] !== undefined) return targets[row.plannedFrom];
  return row.targetLoad;
}

export type Versus = { kind: 'up' | 'same' | 'down'; label: string };

/** Today's target against the last time it was done: kilograms for a loaded movement, reps for one without. */
export function versusLast(row: PlannedRow, load: number | null): Versus | null {
  const last = row.lastTime;
  if (!last || last.said) return null;
  if (load != null && load > 0 && last.loadKg != null) {
    const d = Math.round((load - last.loadKg) * 100) / 100;
    if (d === 0) return { kind: 'same', label: 'Same as last' };
    return { kind: d > 0 ? 'up' : 'down', label: `${d > 0 ? '+' : '−'}${kg(Math.abs(d))} kg` };
  }
  if ((load == null || load === 0) && row.targetReps != null && last.reps != null && last.loadKg == null) {
    const d = row.targetReps - last.reps;
    if (d === 0) return { kind: 'same', label: 'Same reps' };
    return { kind: d > 0 ? 'up' : 'down', label: `${d > 0 ? '+' : '−'}${Math.abs(d)} rep${Math.abs(d) === 1 ? '' : 's'}` };
  }
  return null;
}

export interface Ahead {
  exercises: number;
  sets: number;
  minutes: number | null;
  against: { up: number; same: number; down: number; lastAt: number | null } | null;
}

export function aheadOf(data: SessionDetailData, targets: Record<string, number>): Ahead | null {
  const plan = data.plan;
  if (!plan) return null;
  const rows = plan.exercises.filter((r) => !isWarmup(r));
  const vs = rows.map((r) => versusLast(r, loadFor(r, targets))).filter((v): v is Versus => v != null);
  const lastAt = rows.reduce<number | null>((m, r) => (r.lastTime && (m == null || r.lastTime.at > m) ? r.lastTime.at : m), null);
  return {
    exercises: rows.length,
    sets: rows.reduce((n, r) => n + (r.targetSets ?? 0), 0),
    minutes: minutesNeeded(rows),
    against: vs.length
      ? {
          up: vs.filter((v) => v.kind === 'up').length,
          same: vs.filter((v) => v.kind === 'same').length,
          down: vs.filter((v) => v.kind === 'down').length,
          lastAt,
        }
      : null,
  };
}

/**
 * The one question the plan can raise on its own: a kilogram target BELOW what the client last lifted on it. It could
 * be a planned deload or a program that was never moved on — the page cannot know which, so it asks, and either answer
 * is stored (V64) so it is not asked again. Null once the trainer has set today's load.
 */
export function belowLastTime(row: PlannedRow, targets: Record<string, number>): { planned: number; last: number; reps: number | null } | null {
  if (!row.kgLoad || !row.plannedFrom || targets[row.plannedFrom] !== undefined) return null;
  const planned = row.targetLoad;
  const last = row.lastTime;
  if (planned == null || !last || last.said || last.loadKg == null) return null;
  return last.loadKg > planned ? { planned, last: last.loadKg, reps: last.reps } : null;
}

/** The stepper's step: 2.5 kg, or 1 kg on a light dumbbell. */
export const stepOf = (load: number) => (load < 5 ? 1 : 2.5);
