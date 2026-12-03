'use client';

/**
 * THE EXERCISE LIBRARY AS ONE SCREEN (3 Dec 2026) — the body map is a filter that stays beside the list.
 *
 * It replaces two tabs that kept sending the trainer to each other (`lib/exercises/tabs.ts` says how). What the
 * review of the first body-map screen found, and what answers each:
 *
 * - a ten-row preview beside the map, *See all* on another tab → the list is the page, the map a sticky rail;
 * - one muscle at a time → every tap adds a muscle and a second tap takes it off; the picks are chips over the map;
 * - secondary muscles ignored (bench press missing from Triceps) → *Also works these*, a second list of exercises
 *   that work a picked muscle as a secondary one, without the ones already listed;
 * - filters in three places → one toolbar (search in the picked muscles, kit, level) and one *Filters* sheet;
 * - counts that disagreed with the list → the map's counts are the server's under the same filters
 *   (`GET /v1/exercises/counts`), so *Quads 15* is what picking Quads lists;
 * - cardio at the foot of the page → a button under the figures, which tints the whole body, and its exercises
 *   grouped by what they need (no kit, a machine, a rope, something carried);
 * - alphabetical order → one muscle groups by movement (*Horizontal push · 26*, *Fly · 12*), several by muscle;
 * - the three ways to pick one muscle → the figure and one folded list of buttons, the keyboard's way in.
 */

import { useState, type ReactNode } from 'react';

import type { ExerciseCounts, ExerciseWire, ExercisesPage, LibraryMeta } from '@/lib/exercises/api';
import { CARDIO, MUSCLE_GROUPS, TRAIN_WITH, muscleLabel } from '@/lib/exercises/muscles';
import { libraryHref, type LibraryQuery } from '@/lib/exercises/tabs';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { CountBadge } from '@/web-components/ui/CountBadge';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Pager } from '@/web-components/ui/Pager';
import { SearchField } from '@/web-components/ui/SearchField';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Tag } from '@/web-components/ui/Tag';

import { BodyMap, shadeSteps } from './BodyMap';

const MAP_MUSCLES = MUSCLE_GROUPS.flatMap(g => g.targets);
import { ChevronRightIcon, FilterIcon, XIcon } from './ExerciseLibrary';
import { activeFilters, title } from './SearchFilters';

const LEVELS = [
  { value: '', label: 'All levels' },
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'expert', label: 'Expert' },
];
const LEVEL_STEP: Record<string, number> = { beginner: 1, intermediate: 2, expert: 3 };

/** Kit on every gym floor first, then the rest by name — the order a trainer scans a group in. */
const COMMON_KIT = ['barbell', 'dumbbell', 'cable', 'body weight', 'machine', 'smith machine', 'kettlebell', 'ez bar', 'resistance band'];
const kitRank = (e: string | null) => {
  const i = COMMON_KIT.indexOf((e ?? '').toLowerCase());
  return i === -1 ? COMMON_KIT.length : i;
};
const byKit = (a: ExerciseWire, b: ExerciseWire) => kitRank(a.equipment) - kitRank(b.equipment) || a.name.localeCompare(b.name);

type Order = 'grouped' | 'az';

/** The map's counts: live under the filters when the server has the route, else the whole library's. */
export function mapCounts(meta: LibraryMeta, counts: ExerciseCounts | null): Record<string, number> {
  if (counts) return counts.muscles;
  return Object.fromEntries(meta.muscles.map(m => [m.target, m.count]));
}

/* ──────────────────────────────────────────────────────────────────── the map ── */

/**
 * The figure with what is picked over it, cardio under it, and the muscle buttons folded beneath — drawn in the
 * desk's rail and in the phone's sheet alike.
 */
export function MapPanel({
  meta,
  counts,
  picked,
  live,
  onToggle,
  onClear,
}: {
  meta: LibraryMeta;
  counts: Record<string, number>;
  picked: string[];
  /** Whether the counts follow the filters, so the legend can say which they are. */
  live: boolean;
  onToggle: (target: string) => void;
  onClear: () => void;
}) {
  const [shade, setShade] = useState(false);
  /* Over the muscles drawn on the body; cardio is the whole body, so it would only stretch the scale. */
  const steps = shade ? shadeSteps(counts, MAP_MUSCLES) : null;
  const known = new Set(meta.muscles.map(m => m.target));
  const cardioOn = picked.includes(CARDIO);
  const grouped = new Set(MUSCLE_GROUPS.flatMap(g => g.targets));
  const others = meta.muscles.filter(m => !grouped.has(m.target) && m.target !== CARDIO).map(m => m.target);
  const groups = [...MUSCLE_GROUPS, ...(others.length ? [{ label: 'Other', targets: others }] : [])];

  return (
    <div className="exf-map">
      <div className="exf-map__picked" aria-live="polite">
        {picked.length === 0 ? (
          <span className="exf-map__none">Tap muscles to filter · tap again to remove</span>
        ) : (
          <>
            {picked.map(t => (
              <button key={t} type="button" className="exf-pick" onClick={() => onToggle(t)} aria-label={`Remove ${muscleLabel(t)}`}>
                {muscleLabel(t)}
                <XIcon size={11} />
              </button>
            ))}
            <button type="button" className="exf-map__clear" onClick={onClear}>Clear</button>
          </>
        )}
      </div>

      <BodyMap picked={picked.filter(t => t !== CARDIO)} whole={cardioOn} counts={counts} steps={steps} onPick={t => known.has(t) && onToggle(t)} />

      {known.has(CARDIO) && (
        <button type="button" className="exf-cardio" aria-pressed={cardioOn} onClick={() => onToggle(CARDIO)}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 12h4l2-5 4 10 2-5h6" />
          </svg>
          Cardio <b>{counts[CARDIO] ?? 0}</b>
          <span>whole body</span>
        </button>
      )}

      <div className="exf-map__foot">
        <Segment label="Shade the map" mode="single">
          <SegmentButton mode="single" pressed={!shade} onClick={() => setShade(false)}>Plain</SegmentButton>
          <SegmentButton mode="single" pressed={shade} onClick={() => setShade(true)}>Show how many</SegmentButton>
        </Segment>
        {shade && (
          <span className="exf-map__legend">
            {steps && steps.legend.length > 0 ? (
              <>
                {steps.legend.map(l => (
                  <span key={l.tier}>
                    <i className={`exf-sw exf-sw--${l.tier}`} />
                    {l.lo === l.hi ? l.lo : `${l.lo}–${l.hi}`}
                  </span>
                ))}
                <span className="exf-map__unit">exercises</span>
              </>
            ) : (
              'Nothing fits these filters'
            )}
          </span>
        )}
      </div>

      <details className="exf-muscles">
        <summary>
          All muscles{live ? ', with what fits your filters' : ''}
          <ChevronRightIcon />
        </summary>
        {groups.map(g => {
          const ts = g.targets.filter(t => known.has(t));
          if (ts.length === 0) return null;
          return (
            <div key={g.label} className="exf-muscles__g" role="group" aria-label={g.label}>
              <h3>{g.label}</h3>
              <div>
                {ts.map(t => (
                  <button
                    key={t}
                    type="button"
                    className={`exf-chip${(counts[t] ?? 0) === 0 ? ' is-empty' : ''}`}
                    aria-pressed={picked.includes(t)}
                    onClick={() => onToggle(t)}
                  >
                    {muscleLabel(t)} <b>{counts[t] ?? 0}</b>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </details>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────── the screen ── */

export function ExerciseFinder({
  meta,
  query,
  muscles,
  main,
  also,
  counts,
  size,
  pending,
  draft,
  onSearch,
  onGo,
  onOpen,
  selectedId,
  onFilters,
  onMap,
}: {
  meta: LibraryMeta;
  query: LibraryQuery;
  muscles: string[];
  main: ExercisesPage;
  also: ExercisesPage | null;
  counts: ExerciseCounts | null;
  size: number;
  pending: boolean;
  draft: string;
  onSearch: (v: string) => void;
  onGo: (next: Partial<LibraryQuery>) => void;
  onOpen: (ex: ExerciseWire) => void;
  selectedId: string | null;
  onFilters: () => void;
  /** The phone's way to the map, which has no rail there. */
  onMap: () => void;
}) {
  const [order, setOrder] = useState<Order>('grouped');
  const live = mapCounts(meta, counts);
  const picked = muscles.length > 0;
  const toggle = (t: string) => onGo({ muscles: muscles.includes(t) ? muscles.filter(x => x !== t) : [...muscles, t], group: '' });
  const clear = () => onGo({ muscles: [], group: '' });

  /* The *Filters* count and chips leave the muscles out: they are the chips over the map. */
  const chips = activeFilters(meta, { ...query, muscles: [] }, next => onGo(next.kit ? { ...next, train: 'any' } : next));
  const level = query.level.length === 1 ? query.level[0] : '';
  const clearFilters = () =>
    onGo({ q: '', train: 'any', body: [], also: [], kit: [], pattern: [], level: [], counted: [], type: [], source: 'all' });
  const anyFilter = chips.length > 0 || query.q !== '' || query.train !== 'any';

  const mainIds = new Set(main.exercises.map(e => e.id));
  const alsoRows = (also?.exercises ?? []).filter(e => !mainIds.has(e.id)).sort(byKit);
  const names = muscles.map(muscleLabel).join(', ');

  return (
    <div className="exf">
      <aside className="exf__rail" aria-label="Body map">
        <MapPanel meta={meta} counts={live} picked={muscles} live={counts !== null} onToggle={toggle} onClear={clear} />
      </aside>

      <section className="exf__main" aria-label="Exercises" aria-busy={pending || undefined}>
        {/* ONE TOOLBAR, three lines at most on a phone: the search with Filters beside it; on a phone the way to the
            map and what is picked; and kit, level and order as one strip — it wraps on a desk and slides sideways on a
            phone, where five stacked rows of pills had pushed the list below the fold. */}
        <div className="exf__tools">
          <SearchField
            className="exf__q"
            label={picked ? `Search in ${names}` : 'Search by name or alternate name'}
            value={draft}
            onChange={e => onSearch(e.target.value)}
          />
          <Chip className="exf__filters" onClick={onFilters} aria-haspopup="dialog" aria-label={chips.length > 0 ? `Filters, ${chips.length} in force` : 'Filters'}>
            <FilterIcon />
            Filters
            <CountBadge n={chips.length} tone="acc" label={`${chips.length} ${chips.length === 1 ? 'filter' : 'filters'} in force`} />
          </Chip>
          {/* The phone has no rail: what is picked, and the way to the map, ride above the list. */}
          <div className="exf__phonebar">
            <button type="button" className="exf__mapbtn" onClick={onMap} aria-haspopup="dialog">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="4.5" r="2" /><path d="M12 7v7M7 10h10M12 14l-3 6M12 14l3 6" />
              </svg>
              Body map
            </button>
            {muscles.map(t => (
              <button key={t} type="button" className="exf-pick" onClick={() => toggle(t)} aria-label={`Remove ${muscleLabel(t)}`}>
                {muscleLabel(t)}
                <XIcon size={11} />
              </button>
            ))}
          </div>

          <div className="exf__segs">
            <Segment label="Training with" mode="single">
              {TRAIN_WITH.map(t => (
                <SegmentButton key={t.value} mode="single" pressed={query.kit.length === 0 && query.train === t.value} onClick={() => onGo({ train: t.value, kit: [] })}>
                  {t.label}
                </SegmentButton>
              ))}
            </Segment>
            <span className="exf__sep" aria-hidden="true" />
            <Segment label="Level" mode="single">
              {LEVELS.map(l => (
                <SegmentButton key={l.value} mode="single" pressed={level === l.value && (l.value !== '' || query.level.length === 0)} onClick={() => onGo({ level: l.value ? [l.value] : [] })}>
                  {l.label}
                </SegmentButton>
              ))}
            </Segment>
            {picked && (
              <Segment label="Order" mode="single">
                <SegmentButton mode="single" pressed={order === 'grouped'} onClick={() => setOrder('grouped')}>Grouped</SegmentButton>
                <SegmentButton mode="single" pressed={order === 'az'} onClick={() => setOrder('az')}>A–Z</SegmentButton>
              </Segment>
            )}
          </div>
        </div>

        {chips.length > 0 && (
          <div className="lib-chips" role="group" aria-label="Filters in force">
            {chips.map(c => (
              <button key={c.key} type="button" className="lib-chip" onClick={c.remove} aria-label={`Remove ${c.label}`}>
                {c.label}
                <XIcon size={11} />
              </button>
            ))}
            <button type="button" className="lib-chips__clear" onClick={clearFilters}>Clear all</button>
          </div>
        )}

        <h2 className="exf__sum" aria-live="polite">
          {main.total.toLocaleString()} exercise{main.total === 1 ? '' : 's'}
          <span>{picked ? ` · ${names}` : ` of ${meta.total.toLocaleString()} · tap the body to narrow`}</span>
        </h2>

        <div className="exf__list" style={{ opacity: pending ? 0.55 : 1 }}>
          {main.exercises.length === 0 ? (
            <EmptyState
              kind="filtered"
              title={picked ? `Nothing for ${names} with these filters` : 'No exercise matches all of that'}
              body={anyFilter ? 'Widen a filter or clear them. The counts on the map say what each muscle has under them.' : 'The library has nothing here.'}
              action={anyFilter ? <Button variant="secondary" onClick={clearFilters}>Clear the filters</Button> : undefined}
            />
          ) : picked ? (
            <>
              {main.total > main.exercises.length && (
                <p className="exf__cap" role="status">
                  Showing the first {main.exercises.length} of {main.total}. Add a filter to see the rest.
                </p>
              )}
              {order === 'az' ? (
                <Rows rows={[...main.exercises].sort((a, b) => a.name.localeCompare(b.name))} onOpen={onOpen} selectedId={selectedId} picked={muscles} />
              ) : (
                groupsOf(main.exercises, muscles, meta).map(g => (
                  <details key={g.key} className="exf-g" open>
                    <summary>
                      <span>{g.label}</span>
                      <b>{g.rows.length}</b>
                    </summary>
                    <Rows rows={g.rows} onOpen={onOpen} selectedId={selectedId} picked={muscles} />
                  </details>
                ))
              )}
            </>
          ) : (
            <>
              <Rows rows={main.exercises} onOpen={onOpen} selectedId={selectedId} picked={[]} />
              <Pager
                page={query.page}
                size={size}
                total={main.total}
                href={p => libraryHref({ ...query, muscles: [], page: p })}
                label="Library pages"
                noun="exercises"
              />
            </>
          )}

          {alsoRows.length > 0 && (
            <details className="exf-g exf-g--also">
              <summary>
                <span>
                  Also works {names}
                  <small>Exercises where it is a secondary muscle</small>
                </span>
                <b>{alsoRows.length}</b>
              </summary>
              <Rows rows={alsoRows} onOpen={onOpen} selectedId={selectedId} picked={muscles} also />
            </details>
          )}
        </div>
      </section>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────── the groups ── */

/** Cardio by what it needs, which is the first question on a gym floor or in a living room. */
function cardioKind(e: ExerciseWire, meta: LibraryMeta): { key: string; label: string; rank: number } {
  const kit = (e.equipment ?? '').toLowerCase();
  const category = meta.equipmentGroups.find(g => g.items.some(i => (i.value ?? i.name).toLowerCase() === kit))?.category ?? '';
  if (kit === '' || kit === 'body weight') return { key: 'none', label: 'No kit', rank: 0 };
  if (category === 'cardio machine' || category === 'machine' || kit.includes('machine')) return { key: 'machine', label: 'Machines', rank: 1 };
  if (kit.includes('rope')) return { key: 'rope', label: 'Ropes', rank: 2 };
  return { key: 'carried', label: 'Carried kit', rank: 3 };
}

function groupsOf(rows: ExerciseWire[], picked: string[], meta: LibraryMeta): { key: string; label: string; rows: ExerciseWire[] }[] {
  const out = new Map<string, { key: string; label: string; rank: number; rows: ExerciseWire[] }>();
  const add = (key: string, label: string, rank: number, e: ExerciseWire) => {
    const g = out.get(key) ?? { key, label, rank, rows: [] };
    g.rows.push(e);
    out.set(key, g);
  };
  if (picked.length === 1 && picked[0] === CARDIO) {
    for (const e of rows) {
      const k = cardioKind(e, meta);
      add(k.key, k.label, k.rank, e);
    }
  } else if (picked.length === 1) {
    /* One muscle: by movement, biggest first — *Horizontal push · 26* before *Pullover · 3*. */
    for (const e of rows) add(e.movementPattern ?? '', e.movementPattern ? title(e.movementPattern) : 'Other movements', 0, e);
  } else {
    /* Several: by muscle, in the order they were picked. */
    for (const e of rows) {
      const t = e.target ?? '';
      const i = picked.indexOf(t);
      add(t, muscleLabel(t), i === -1 ? picked.length : i, e);
    }
  }
  const groups = [...out.values()];
  for (const g of groups) g.rows.sort(byKit);
  return groups.sort((a, b) =>
    picked.length === 1 && picked[0] !== CARDIO
      ? (a.key === '' ? 1 : 0) - (b.key === '' ? 1 : 0) || b.rows.length - a.rows.length
      : a.rank - b.rank);
}

/* ────────────────────────────────────────────────────────────────── the rows ── */

function Rows({
  rows,
  onOpen,
  selectedId,
  picked,
  also = false,
}: {
  rows: ExerciseWire[];
  onOpen: (ex: ExerciseWire) => void;
  selectedId: string | null;
  picked: string[];
  /** In *Also works*: the row names its main muscle, since that is why it is listed apart. */
  also?: boolean;
}) {
  return (
    <ul className="exf-rows" role="list">
      {rows.map(ex => {
        const secondary = (ex.secondaryTargets ?? []).filter(t => !picked.includes(t));
        const note: ReactNode = also
          ? ex.target && <span className="exf-r__m">Main: {muscleLabel(ex.target)}</span>
          : picked.length !== 1 && ex.target && !picked.includes(ex.target)
            ? <span className="exf-r__m">{muscleLabel(ex.target)}</span>
            : secondary.length > 0 && <span className="exf-r__m">Also {secondary.slice(0, 3).map(muscleLabel).join(', ').toLowerCase()}</span>;
        return (
          <li key={ex.id}>
            <button type="button" className="exf-r" aria-current={selectedId === ex.id ? 'true' : undefined} onClick={() => onOpen(ex)}>
              <span className="exf-r__ic" aria-hidden="true"><KitIcon kit={ex.equipment ?? ''} /></span>
              <span className="exf-r__t">
                <b>
                  {ex.name}
                  {ex.isCustom && <> <Tag tone="acc">Yours</Tag></>}
                  {ex.status === 'draft' && <> <Tag tone="warn">Draft</Tag></>}
                </b>
                <small>
                  <span>{ex.equipment ? title(ex.equipment) : 'No kit named'}</span>
                  {ex.level && (
                    <span className="exf-r__lv">
                      <Bars n={LEVEL_STEP[ex.level] ?? 0} />
                      {title(ex.level)}
                    </span>
                  )}
                  {note}
                </small>
              </span>
              <ChevronRightIcon />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A level as three rising bars, the step filled; the word beside it says the same. */
function Bars({ n }: { n: number }) {
  return (
    <span className="exf-bars" aria-hidden="true">
      {[1, 2, 3].map(i => <i key={i} className={i <= n ? 'is-f' : undefined} />)}
    </span>
  );
}

const KIT_PATHS: Record<string, string> = {
  barbell: 'M2 12h20M5 8v8M8 6v12M16 6v12M19 8v8',
  dumbbell: 'M6 12h12M4 9v6M7 8v8M17 8v8M20 9v6',
  cable: 'M12 3v11M8 3h8M9 14h6l-1 6h-4z',
  body: 'M12 7v7M8 10h8M12 14l-3 6M12 14l3 6M12 2.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  kettlebell: 'M9 8a3 3 0 1 1 6 0M7 11a5 5 0 1 0 10 0l-1-3H8z',
  band: 'M5 5c4 4 10 10 14 14M19 5C15 9 9 15 5 19',
  rope: 'M4 18c3-8 5 4 8-4s5 4 8-4',
  smith: 'M4 3v18M20 3v18M2 10h20M7 8v4M17 8v4',
  machine: 'M4 4h16v16H4zM9 4v16M9 12h11',
  other: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M9 12h6',
};

export function KitIcon({ kit }: { kit: string }) {
  const k = kit.toLowerCase();
  const d =
    k.includes('smith') ? KIT_PATHS.smith
      : k.includes('barbell') || k.includes('ez bar') || k.includes('trap bar') ? KIT_PATHS.barbell
        : k.includes('dumbbell') ? KIT_PATHS.dumbbell
          : k.includes('cable') ? KIT_PATHS.cable
            : k.includes('body') ? KIT_PATHS.body
              : k.includes('kettlebell') ? KIT_PATHS.kettlebell
                : k.includes('band') ? KIT_PATHS.band
                  : k.includes('rope') ? KIT_PATHS.rope
                    : k.includes('machine') || k.includes('treadmill') || k.includes('bike') ? KIT_PATHS.machine
                      : KIT_PATHS.other;
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
