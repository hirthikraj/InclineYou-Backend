'use client';

import { useMemo, useState } from 'react';

import type { CertifiedShelfData } from '@/lib/programs/api';
import {
  applyFilter,
  describeFilter,
  emptyFilter,
  filterIsEmpty,
  rank,
  readRows,
  type CertifiedFilter,
} from '@/lib/programs/certified';
import { TopBar } from '@/components/shell/TopBar';
import { CertifiedCard } from './CertifiedCard';
import { FilterRail } from './FilterRail';
import { ShelfSwitch, TemplatesHeader } from './SectionHead';
import { useForClient, withClient } from '@/lib/programs/for-client';
import { PlusIcon, SearchIcon } from './Icons';
import { Button } from '@/web-components/ui/Button';
import { EmptyState } from '@/web-components/ui/EmptyState';

/**
 * `/programs/certified` — the catalogue a trainer copies from.
 *
 * The filter rail beside a card grid. Read-only: nothing on this screen edits a
 * certified program, and nothing on it assigns one, because a certified
 * blueprint has no owner a trainer can edit — *Copy* puts it on their own shelf first and the
 * copy is what gets assigned. `lib/programs/actions.ts` carries that argument.
 *
 * ── THE WHOLE CATALOGUE COMES DOWN ONCE ──────────────────────────────────────
 *
 * Five programs today and forty eventually, each one a name, a sentence and six
 * figures — a couple of hundred rows, which is the payload `GET /v1/payments`
 * is deliberately unwindowed for. So the filters run in the browser and a chip
 * press is instant rather than a round trip, and the query string stays out of
 * the URL: five filter groups is thirty-one URLs nobody will link to, and a
 * server round trip to un-tick *Remote* is the cost `/schedule` already refuses
 * to pay for its mode filters.
 *
 * The stated cost is the same one: a link cannot carry "certified, 3 days,
 * intermediate", and a reload drops the filters. The thing a trainer DOES link
 * to is one program, and that is a route.
 *
 * ── THE ORDER IS THE NAME, AND THE SHELF SAYS NOTHING ABOUT USE ─────────────
 *
 * It was most-used-first with a *Most used* badge on the leader and *Used by N*
 * on every card. All three came off on 18 Oct 2026: the shelf just shows the
 * templates, alphabetically, so the order is one a trainer can see without
 * being told. `certified.usedCount` still rides the wire.
 */
export function CertifiedShelf({
  data,
  forClientName = null,
  mine = null,
  headline = null,
}: {
  data: CertifiedShelfData;
  forClientName?: string | null;
  /** The trainer's own templates (id and name), for the header's picker and counts; null when that read failed. */
  mine?: { id: string; name: string }[] | null;
  /** The section header's figures, off the clients' copies; null when that read failed. */
  headline?: { on: number; off: number } | null;
}) {
  const forClient = useForClient();
  const [filter, setFilter] = useState<CertifiedFilter>(emptyFilter);

  const rows = useMemo(() => readRows(data.certified), [data.certified]);
  const shown = useMemo(() => rank(applyFilter(rows, filter)), [rows, filter]);
  const mineCount = rows.filter(r => r.row.mine).length;

  return (
    <>
      {/* `title`, because the phone header defaults to the crumb's LAST segment, which here
          is the brand: the bar read *InclineYou* over a page of templates (21 Nov 2026).
          Workouts and Programs name themselves the same way. */}
      <TopBar crumb="Fitness · Templates · InclineYou" title="Programs" />

      <main className="main body--flush pg" id="main-content">
        {/* COMING FROM A CLIENT'S PLAN: the same band My templates draws, so the shelf pair says it once. */}
        {forClient && (
          <p className="pg__for" role="status">
            <span>
              Choosing a plan for {forClientName ?? 'a client'}. Copy one and it is ready to assign
              {forClientName ? ` to ${forClientName}` : ''}.
            </span>
            <Button href={`/clients/${forClient}/program`} variant="ghost" size="sm">
              Back to their plan
            </Button>
          </p>
        )}
        {/* The section's header and the shelf switch — the same components My templates draws (`SectionHead.tsx`). */}
        <TemplatesHeader
          headline={headline}
          /* No review claim until one is true (30 Nov 2026, F-9): none of these has been checked by a qualified trainer. */
          fallbackSub="Ready-made programs from InclineYou."
          templates={mine}
          forClient={forClient}
        />
        <ShelfSwitch
          current="certified"
          mineCount={mine?.length ?? null}
          certifiedCount={rows.length}
          what="Ready-made programs from InclineYou. Copy one and it’s yours to change; your edits don’t touch anyone else’s copy."
          query={filter.query}
          onQuery={(q) => setFilter({ ...filter, query: q })}
          forClient={forClient}
        />

        <div className="split">
          <FilterRail
            rows={rows}
            filter={filter}
            onChange={setFilter}
            mineCount={mineCount}
            /* For the phone sheet's foot only — it covers the grid it narrows,
               so it has to say what it did. Passed rather than recomputed
               there: this is the same list `.cert__count` prints from. */
            shownCount={shown.length}
          />

          <div className="split__r">
            <div className="cert__pane">
              {/* `aria-live="polite"`: ticking a chip re-renders the grid and a
                  screen reader is otherwise told nothing at all. */}
              <p className="cert__count" aria-live="polite">
                {shown.length === rows.length ? (
                  `${rows.length} template${rows.length === 1 ? '' : 's'}`
                ) : (
                  `${shown.length} of ${rows.length} · ${describeFilter(filter).join(' · ')}`
                )}
              </p>

              {shown.length === 0 ? (
                <NoMatch filter={filter} onClear={() => setFilter(emptyFilter())} />
              ) : (
                /* A list, so a screen reader can say "4 of 40" — which a bare
                   grid of divs does not. */
                <ul className="cert__grid" role="list">
                  {shown.map(({ row }) => (
                    <li key={row.id}>
                      <CertifiedCard row={row} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* THE PHONE'S FOOT (the reference): *New template* opens My templates with its dialog up (`?new=1`). */}
        <div className="cert__mfoot">
          <Button variant="secondary" href={withClient('/programs/templates?new=1', forClient)}>
            <PlusIcon />
            New template
          </Button>
        </div>
      </main>
    </>
  );
}

/**
 * THE TERM THAT FAILED, NAMED.
 *
 * The house rule, and the reason `describeFilter` exists: a no-results state
 * names the term rather than the word *results*. "No certified program is 5 days
 * a week and bodyweight only" is a sentence a trainer can act on; "0 results" is
 * one they decode by un-ticking chips one at a time.
 *
 * A search that matched nothing gets the exercise library offered, because a
 * trainer typing "kettlebell" is looking for a movement and kettlebell movements
 * do exist — one tab away.
 *
 * ── AND IT IS `EmptyState kind="filtered"`, WHICH IT WAS NOT ─────────────────
 *
 * It was hand-written `.pg__firstrun` markup — literally the FIRST-RUN class on
 * a FILTERED state, which is the exact confusion `ui/EmptyState.tsx` was written
 * to prevent and names in its first paragraph: *"A filtered list that says 'No
 * clients yet' tells a trainer with twenty-two clients that their book is empty.
 * It is the same six words and a completely different lie."* The class was the
 * lie here; the words were already right.
 *
 * The component also brings what the hand-written block had no way to have: the
 * `filtered` kind is a `role="status"` live region, so a trainer who ticks a
 * chip and empties the grid is TOLD the grid is empty. Before, the cards
 * silently vanished and a screen reader read on into nothing.
 */
function NoMatch({ filter, onClear }: { filter: CertifiedFilter; onClear: () => void }) {
  const terms = describeFilter(filter);
  const searched = filter.query.trim();

  return (
    <EmptyState
      kind="filtered"
      icon={<SearchIcon />}
      title={
        searched ? (
          <>
            Nothing certified matches <b>{searched}</b>
          </>
        ) : (
          <>No template is {terms.join(' and ')}</>
        )
      }
      body={
        searched
          ? 'The exercise library holds 1,324 movements and is the better place to look for one of those.'
          : 'Loosen a filter, or write the program yourself — the builder is two clicks away.'
      }
      action={
        <div className="tools">
          {!filterIsEmpty(filter) && (
            <Button variant="secondary" onClick={onClear}>
              Clear all filters
            </Button>
          )}
          {searched && (
            <Button href="/programs/exercises" variant="secondary">
              Search exercises instead
            </Button>
          )}
        </div>
      }
    />
  );
}
