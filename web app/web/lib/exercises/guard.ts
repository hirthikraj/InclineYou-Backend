import 'server-only';

import { redirect } from 'next/navigation';

import { getToken } from '@/lib/auth/session';
import {
  ExercisesApiError,
  getExerciseCounts,
  getExercises,
  getExercisesMeta,
  getLibraryMeta,
  type ExerciseCounts,
  type ExercisesMeta,
  type ExercisesPage,
  type LibraryMeta,
} from './api';
import { CARDIO, kitKeysFor } from './muscles';
import { EXERCISES_PAGE_SIZE, PICKED_LIMIT, resolveMuscles, type LibraryQuery } from './tabs';

export interface LibraryData {
  meta: LibraryMeta;
  /** For the create form's pickers. */
  createMeta: ExercisesMeta;
  query: LibraryQuery;
  /** The muscles in force (`resolveMuscles`), which the address may spell differently. */
  muscles: string[];
  /** With muscles picked: their exercises whole (to `PICKED_LIMIT`), to be grouped. Without: one page of the library. */
  main: ExercisesPage;
  /** Exercises that work a picked muscle as a SECONDARY one. Null with nothing picked, or cardio alone. */
  also: ExercisesPage | null;
  /** The map's live counts; null on a server that predates the route, and the map then draws `/meta`'s. */
  counts: ExerciseCounts | null;
  size: number;
}

export type ExercisesResult =
  | { ok: true; data: LibraryData }
  | { ok: false; kind: 'unreachable' }
  | { ok: false; kind: 'refused'; status: number };

/**
 * Every filter but the muscles, as the server names them. A specific kit wins over a preset: the screen clears one
 * when the other is chosen, so both arrive together only from a hand-made address.
 */
function filtersOf(q: LibraryQuery) {
  return {
    q: q.q || undefined,
    bodyPart: q.body,
    secondary: q.also,
    equipmentKey: q.kit.length > 0 ? q.kit : kitKeysFor(q.train),
    pattern: q.pattern,
    level: q.level,
    logType: q.counted,
    category: q.type,
    source: q.source !== 'all' ? q.source : undefined,
  };
}

export async function requireExercises(query: LibraryQuery): Promise<ExercisesResult> {
  if (!(await getToken())) redirect('/sign-in');

  try {
    const [meta, createMeta] = await Promise.all([getLibraryMeta(), getExercisesMeta()]);
    const muscles = resolveMuscles(query, meta);
    const f = filtersOf(query);
    const picked = muscles.length > 0;
    const worked = muscles.filter(m => m !== CARDIO);

    const [main, also, counts] = await Promise.all([
      picked
        ? getExercises({ ...f, target: muscles, size: PICKED_LIMIT, page: 0 })
        : getExercises({ ...f, size: EXERCISES_PAGE_SIZE, page: query.page }),
      /* *Also works these*: the picked muscles as secondary ones. The trainer's own *Also works* filter is replaced
         for this read — AND-ing it with the picked muscles would answer a question nobody asked. Cardio is no
         exercise's secondary muscle, so it is not asked. */
      worked.length > 0 ? getExercises({ ...f, secondary: worked, size: PICKED_LIMIT, page: 0 }) : null,
      getExerciseCounts({
        q: f.q, equipmentKey: f.equipmentKey, pattern: f.pattern, level: f.level,
        logType: f.logType, category: f.category, source: f.source,
      }),
    ]);
    return { ok: true, data: { meta, createMeta, query, muscles, main, also, counts, size: EXERCISES_PAGE_SIZE } };
  } catch (error) {
    if (error instanceof ExercisesApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return error.status === null
        ? { ok: false, kind: 'unreachable' }
        : { ok: false, kind: 'refused', status: error.status };
    }
    throw error;
  }
}
