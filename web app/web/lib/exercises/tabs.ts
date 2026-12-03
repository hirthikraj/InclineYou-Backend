import type { ExerciseSource, LibraryMeta } from './api';
import { TRAIN_WITH, type TrainWith } from './muscles';

/**
 * THE LIBRARY'S ADDRESS — one screen, every choice a search parameter (3 Dec 2026).
 *
 * The library was two tabs, *Body map* and *Search & filter*, and each sent the trainer to the other: *See all* and
 * a typed search left the map, and a muscle could not be picked from the search. They are one screen now — the map
 * is a filter that stays on screen beside the list — so there is no `view`. The parameters are the old search
 * tab's, plus `train` (*Training with*):
 *
 * - `muscles` — the main muscles picked on the map, several at once (OR-ed); cardio is `cardiovascular system`;
 * - `q`, `kit`, `pattern`, `level`, `counted`, `type`, `also`, `body`, `source` — the list's filters (AND-ed);
 * - `train` — a kit preset (*Home visit*, *No kit*), the quick form of `kit`;
 * - `page` — only when no muscle is picked: then the list is the whole library, a page at a time.
 *
 * Older addresses still land: `view=search` and `view=categories` are ignored, `muscle=x` is `muscles=x`, a body
 * part (`group=`) is read as its biggest muscle (`resolveMuscles`, which needs the facets), and the retired
 * Equipment tab's `ekey=` is `kit=`.
 */
export const EXERCISES_BASE = '/programs/exercises';
export const EXERCISES_PAGE_SIZE = 24;
/** With muscles picked the list is read whole, to group it; past this it says so rather than paging groups. */
export const PICKED_LIMIT = 200;

export interface LibraryQuery {
  muscles: string[];
  /** An older address's body part; `resolveMuscles` turns it into a muscle. Never written. */
  group: string;
  q: string;
  train: TrainWith;
  body: string[];
  also: string[];
  kit: string[];
  pattern: string[];
  level: string[];
  counted: string[];
  type: string[];
  source: ExerciseSource;
  page: number;
}

export const emptyQuery = (): LibraryQuery => ({
  muscles: [], group: '', q: '', train: 'any',
  body: [], also: [], kit: [], pattern: [], level: [], counted: [], type: [],
  source: 'all', page: 0,
});

const LISTS = ['muscles', 'body', 'also', 'kit', 'pattern', 'level', 'counted', 'type'] as const;

/** The address of a state. Defaults are left out, so the bare route is the whole library. */
export function libraryHref(next: Partial<LibraryQuery>): string {
  const q = { ...emptyQuery(), ...next };
  const qs = new URLSearchParams();
  if (q.q) qs.set('q', q.q);
  for (const key of LISTS) if (q[key].length > 0) qs.set(key, q[key].join(','));
  if (q.train !== 'any') qs.set('train', q.train);
  if (q.source !== 'all') qs.set('source', q.source);
  if (q.page && q.muscles.length === 0) qs.set('page', String(q.page));
  const s = qs.toString();
  return s ? `${EXERCISES_BASE}?${s}` : EXERCISES_BASE;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (raw: string | string[] | undefined) => ((Array.isArray(raw) ? raw[0] : raw) ?? '').trim();
const many = (raw: string | string[] | undefined) =>
  one(raw).split(',').map(v => v.trim()).filter(Boolean).slice(0, 20);

const SOURCES: ExerciseSource[] = ['all', 'incline', 'mine', 'draft'];

export function parseQuery(sp: Raw): LibraryQuery {
  const n = Number.parseInt(one(sp.page), 10);
  const source = SOURCES.includes(one(sp.source) as ExerciseSource) ? (one(sp.source) as ExerciseSource) : 'all';
  const muscles = many(sp.muscles);
  const legacy = one(sp.muscle);
  if (legacy && !muscles.includes(legacy)) muscles.push(legacy);
  return {
    muscles,
    group: one(sp.group),
    q: one(sp.q).slice(0, 100),
    train: TRAIN_WITH.some(t => t.value === one(sp.train)) ? (one(sp.train) as TrainWith) : 'any',
    body: many(sp.body), also: many(sp.also),
    kit: one(sp.view) === 'equipment' ? many(sp.ekey) : many(sp.kit),
    pattern: many(sp.pattern), level: many(sp.level), counted: many(sp.counted), type: many(sp.type),
    source, page: Number.isFinite(n) && n > 0 ? n : 0,
  };
}

/**
 * The muscles in force: the ones the address names that the library has (a typo or a retired muscle drops out
 * rather than listing nothing), or an older address's body part read as its biggest muscle.
 */
export function resolveMuscles(q: LibraryQuery, meta: LibraryMeta): string[] {
  const has = (t: string) => meta.muscles.some(m => m.target === t);
  const picked = q.muscles.filter(has);
  if (picked.length > 0 || !q.group) return picked;
  const top = [...meta.muscles].sort((a, b) => b.count - a.count).find(m => m.bodyPart === q.group);
  return top ? [top.target] : [];
}

export const EXERCISE_SOURCES: { value: ExerciseSource; label: string }[] = [
  { value: 'all', label: 'All exercises' },
  { value: 'incline', label: 'InclineYou exercises' },
  { value: 'mine', label: 'My exercises' },
  { value: 'draft', label: 'Draft' },
];
