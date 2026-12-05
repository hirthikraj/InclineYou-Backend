/**
 * A FINISHED SESSION, READ BACK — the figures, the "next time" rule and the things worth a look on `/sessions/:id`
 * (5 Dec 2026, from the reference). Pure: everything here is arithmetic over `SessionDetailData`, so the page draws
 * it and nothing else has to agree with it.
 *
 * ── THE NEXT-TIME RULE IS A RULE, NOT A COACH ──────────────────────────────
 *
 * Four cases, in order, and the page says so in its own words beside every suggestion:
 *
 *   1. short of the target on EVERY set  → *Ease off*: next week's target is what they reached;
 *   2. short on some set                 → *Hold*: the same target, aim for all of it;
 *   3. every rep, but a set at RPE ≥ 8.5 → *Hold*: repeat it before going heavier;
 *   4. every rep, nothing harder than 8  → *Up*: +2.5 kg (+1 kg under 10 kg), or +1 rep with no load.
 *
 * RPE 8 with every rep is case 3's cousin and also holds — a set two reps from failure is not a set to load more on.
 * Only plain kilogram or bodyweight rep work with a planned rep target gets a suggestion: a hold, a carry, a % of
 * 1RM or a movement added on the floor has no target to measure against.
 */

import type { ExerciseGroup, LoggedSet, NextPlan, SessionDetailData } from './api';

const kg = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/* ─────────────────────────────────────────────────────────── the figures ── */

export interface Figures {
  sets: { done: number; planned: number | null; allPlanned: boolean };
  reps: { hit: number; planned: number } | null;
  volumeKg: number;
  bodyweightLeftOut: boolean;
  effort: { avg: number; hardest: { exercise: string; set: number; rpe: number } } | null;
  against: { up: number; same: number; down: number } | null;
}

/** The planned movements' rep work: each planned set's reps, capped at the target — so an extra rep is not credit for a missed one. */
export function figuresOf(data: SessionDetailData): Figures | null {
  const w = data.workout;
  if (!w) return null;

  let plannedSetsDone = 0;
  let repsPlanned = 0;
  let repsHit = 0;
  for (const g of w.exercises) {
    const t = g.target;
    if (!t || t.sets == null) continue;
    plannedSetsDone += Math.min(g.sets.length, t.sets);
    if (t.reps != null && !t.effortSaid && !g.sets.some((s) => s.said !== undefined)) {
      repsPlanned += t.reps * t.sets;
      for (const s of g.sets.slice(0, t.sets)) repsHit += Math.min(s.reps ?? 0, t.reps);
    }
  }
  /* A planned movement nobody logged still owes its reps. */
  for (const row of data.plan?.exercises ?? []) {
    if (row.loggedSets > 0 || row.targetSets == null || row.targetReps == null || row.targetEffortSaid) continue;
    repsPlanned += row.targetSets * row.targetReps;
  }

  const rpes: { exercise: string; set: number; rpe: number }[] = [];
  for (const g of w.exercises) for (const s of g.sets) if (s.rpe != null) rpes.push({ exercise: g.exerciseName, set: s.setNumber, rpe: s.rpe });
  const hardest = rpes.reduce<(typeof rpes)[number] | null>((m, r) => (m == null || r.rpe > m.rpe ? r : m), null);

  const trends = w.exercises.map(trendOf).filter((t): t is Trend => t != null && t.kind !== 'first');
  const planned = data.plan?.totalSets || null;

  return {
    sets: { done: w.totalSets, planned, allPlanned: planned != null && plannedSetsDone >= planned },
    reps: repsPlanned > 0 ? { hit: repsHit, planned: repsPlanned } : null,
    volumeKg: w.totalVolumeKg,
    bodyweightLeftOut: w.exercises.some((g) => g.sets.some((s) => s.loadKg == null && s.reps != null && s.said === undefined)),
    effort: hardest
      ? { avg: Math.round((rpes.reduce((a, r) => a + r.rpe, 0) / rpes.length) * 10) / 10, hardest }
      : null,
    against: trends.length
      ? {
          up: trends.filter((t) => t.kind === 'up').length,
          same: trends.filter((t) => t.kind === 'same').length,
          down: trends.filter((t) => t.kind === 'down').length,
        }
      : null,
  };
}

/* ─────────────────────────────────────────────────── against last time ── */

export type Trend = { kind: 'up' | 'down' | 'same' | 'first'; label: string };

/** The top set — most load, then most reps — the same rule the last-time figure is picked by. */
export function topSetOf(sets: LoggedSet[]): LoggedSet | null {
  if (sets.length === 0) return null;
  return [...sets].sort((a, b) => (b.loadKg ?? 0) - (a.loadKg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
}

/** Load first, reps when the load did not move; a hold or a carry has no delta to state (null). */
export function trendOf(group: ExerciseGroup): Trend | null {
  const top = topSetOf(group.sets);
  if (!top) return null;
  const last = group.lastTime;
  if (!last) return { kind: 'first', label: 'First time' };
  if (group.sets.some((s) => s.said !== undefined)) return null;
  if (top.loadKg != null && last.loadKg != null && top.loadKg !== last.loadKg) {
    const d = top.loadKg - last.loadKg;
    return { kind: d > 0 ? 'up' : 'down', label: `${d > 0 ? '+' : '−'}${kg(Math.abs(d))} kg` };
  }
  if (top.reps != null && last.reps != null && top.reps !== last.reps) {
    const d = top.reps - last.reps;
    return { kind: d > 0 ? 'up' : 'down', label: `${d > 0 ? '+' : '−'}${Math.abs(d)} rep${Math.abs(d) === 1 ? '' : 's'}` };
  }
  return { kind: 'same', label: 'Same as last time' };
}

/* ─────────────────────────────────────────────────────────── next time ── */

export interface Suggestion {
  kind: 'up' | 'hold' | 'ease';
  /** The chip: *+2.5 kg*, *+1 rep*, *Hold*, *Ease off*. */
  chip: string;
  /** What next week would ask: *45 kg × 8*, *3 × 12*. */
  figure: string;
  reason: string;
  /** What changes in the plan. Null for a hold — there is nothing to write. */
  change: { reps: number | null; load: number | null } | null;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function figure(sets: number | null, reps: number, load: number | null): string {
  if (load != null && load > 0) return `${kg(load)} kg × ${reps}`;
  return sets != null ? `${sets} × ${reps}` : `${reps} reps`;
}

/** Next week's step for one movement, or null when the rule has nothing to measure against. */
export function suggest(group: ExerciseGroup): Suggestion | null {
  const t = group.target;
  if (!t || t.reps == null || t.effortSaid || t.loadSaid || group.unplanned) return null;
  if (group.sets.length === 0 || group.sets.some((s) => s.said !== undefined || s.reps == null)) return null;

  const target = t.reps;
  const load = t.load ?? topSetOf(group.sets)?.loadKg ?? null;
  const short = group.sets.filter((s) => (s.reps as number) < target);
  const rated = group.sets.filter((s) => s.rpe != null);
  const hardest = rated.reduce<LoggedSet | null>((m, s) => (m == null || (s.rpe as number) > (m.rpe as number) ? s : m), null);
  const maxRpe = hardest?.rpe ?? null;

  if (short.length === group.sets.length) {
    const reached = Math.max(...group.sets.map((s) => s.reps as number));
    return {
      kind: 'ease',
      chip: 'Ease off',
      figure: figure(t.sets, reached, load),
      reason: `Short of ${target} on every set. Set the target at what they reached, ${reached}, and build back up.`,
      change: { reps: reached, load: null },
    };
  }
  if (short.length > 0) {
    const first = short[0];
    const gap = target - (first.reps as number);
    return {
      kind: 'hold',
      chip: 'Hold',
      figure: figure(t.sets, target, load),
      reason:
        `Set ${first.setNumber} was ${plural(gap, 'rep')} short` +
        (short.length > 1 ? `, and ${plural(short.length - 1, 'other set')} too` : '') +
        (maxRpe != null && maxRpe >= 8.5 && hardest ? `; set ${hardest.setNumber} felt hard at RPE ${maxRpe}` : '') +
        `. Keep the target and own every set first.`,
      change: null,
    };
  }
  if (maxRpe != null && maxRpe >= 8 && hardest) {
    return {
      kind: 'hold',
      chip: 'Hold',
      figure: figure(t.sets, target, load),
      reason: `Every rep, but set ${hardest.setNumber} was RPE ${maxRpe}. Repeat it before going heavier.`,
      change: null,
    };
  }
  const how = maxRpe != null ? `Every rep, nothing harder than RPE ${maxRpe}.` : 'Every rep hit (no RPE was logged).';
  if (load != null && load > 0) {
    const step = load >= 10 ? 2.5 : 1;
    return {
      kind: 'up',
      chip: `+${kg(step)} kg`,
      figure: figure(t.sets, target, load + step),
      reason: `${how} Add ${kg(step)} kg and keep the reps.`,
      change: { reps: null, load: load + step },
    };
  }
  return {
    kind: 'up',
    chip: '+1 rep',
    figure: figure(t.sets, target + 1, null),
    reason: `${how} Add a rep to every set.`,
    change: { reps: target + 1, load: null },
  };
}

/**
 * Whether next week's plan for this movement is still this week's — so the suggestion is a change to make — or the
 * trainer already wrote something else there, which the page keeps and says.
 */
export function nextIsThisWeek(group: ExerciseGroup, next: NextPlan): boolean {
  const t = group.target;
  if (!t) return false;
  return (next.reps ?? null) === (t.reps ?? null) && (next.load ?? null) === (t.load ?? null);
}

export function nextFigure(next: NextPlan): string {
  if (next.reps == null) return next.sets != null ? `${next.sets} sets` : 'as planned';
  return figure(next.sets, next.reps, next.load);
}

/* ─────────────────────────────────────────────────────── worth a look ── */

export interface Look {
  tone: 'warn' | 'ok' | 'ink';
  lead: string;
  rest: string;
}

/** At most four, problems first. Only what the log says — never a guess at why. */
export function worthALook(data: SessionDetailData): Look[] {
  const w = data.workout;
  if (!w) return [];
  const out: Look[] = [];

  for (const g of w.exercises) {
    const t = g.target?.reps;
    if (t == null || g.sets.length < 2 || g.sets.some((s) => s.reps == null || s.said !== undefined)) continue;
    if (g.sets.every((s) => (s.reps as number) < t)) {
      const last = g.sets[g.sets.length - 1];
      out.push({
        tone: 'warn',
        lead: `${g.exerciseName} fell short on every set`,
        rest: `— ${g.sets.map((s) => s.reps).join(', ')} against ${t}${last.rpe != null ? `, RPE ${last.rpe} at the end` : ''}.`,
      });
    }
  }
  for (const g of w.exercises) {
    const tr = trendOf(g);
    if (tr?.kind === 'down') out.push({ tone: 'warn', lead: `${g.exerciseName} came down ${tr.label.replace('−', '')}`, rest: 'on last time.' });
  }

  const f = figuresOf(data);
  if (f?.effort && f.effort.hardest.rpe >= 8.5) {
    out.push({
      tone: 'warn',
      lead: `${f.effort.hardest.exercise} at RPE ${f.effort.hardest.rpe}`,
      rest: `on set ${f.effort.hardest.set}, the hardest of the session.`,
    });
  }
  for (const g of w.exercises) {
    const s = g.sets.find((x) => x.best === 'heaviest' || x.best === 'reps');
    if (!s) continue;
    const what = s.loadKg != null ? `${kg(s.loadKg)} kg × ${s.reps}` : `${s.reps} reps`;
    out.push({
      tone: 'ok',
      lead: `${g.exerciseName} ${s.best === 'heaviest' ? 'heaviest yet' : 'most reps yet'}`,
      rest: `— ${what}. Worth telling them.`,
    });
  }
  return out.slice(0, 4);
}
