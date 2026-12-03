'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import type { SessionsData, SessionRow } from '@/lib/sessions/api';
import type { WorkoutTemplateSummaryWire } from '@/lib/workouts/api';
import { fetchWorkoutTemplate, fetchWorkoutTemplates, removeWorkoutTemplates } from '@/lib/workouts/actions';
import { fromWire, type Draft } from '@/lib/workouts/draft';
import { durationLabel } from '@/lib/workouts/estimate';
import { markDone, markNoShow } from '@/lib/schedule/actions';
import {
  parseDays,
  parseMode,
  parsePage,
  parseView,
  workoutsHref,
  workoutsTabs,
  WORKOUTS_PAGE_SIZE,
  type WorkoutsQuery,
  type WorkoutsView,
} from '@/lib/sessions/tabs';
import { TopBar } from '@/components/shell/TopBar';
import { PageTabs } from '@/components/shell/PageTabs';
import { PlusIcon, TrashIcon } from './Icons';
import { RowMenu, type RowMenuItem } from '@/web-components/ui/RowMenu';
import { useToast } from '@/lib/toast/store';
import { Button } from '@/web-components/ui/Button';
import { BulkBar } from '@/web-components/ui/BulkBar';
import { Modal, ModalHost } from '@/web-components/ui/Modal';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { SearchField } from '@/web-components/ui/SearchField';
import { Skeleton, SkeletonLine, SkeletonRow } from '@/web-components/ui/Skeleton';
import { CheckboxCell } from '@/web-components/ui/Checkbox';
import { WorkoutBuilder } from './workout/WorkoutBuilder';
import { SessionList, statusOf } from './SessionList';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

/* The three session tabs are `SessionList` (3 Dec 2026, from the reference); its header says what changed. */

/* ────────────────────────────────────────────────── the templates tab ── */

/**
 * THE WORKOUT-TEMPLATE SHELF — the fourth tab, which used to be an apology.
 *
 * It drew an empty state saying the model did not exist, and the header's
 * primary led here rather than to a builder "that would have nothing to save".
 * The model exists now (`/v1/workout-templates`), so both halves of that
 * sentence are gone: the primary opens the builder and this is the list it
 * saves onto.
 *
 * ── IT IS A TABLE, AND NOT A SHELF OF `ListRow`s ────────────────────────────
 *
 * It was the second: a name, with "~37 min · 5 movements · 16 sets · the heavy
 * press first" under it, on the argument that a blueprint is picked by NAME and
 * that the two facts deciding between two of them are a sentence rather than
 * four columns. What that left out is the STRIP ABOVE IT. This tab sits one
 * keystroke from *Completed*, *Scheduled* and *Missed*, which are `.wkrow`
 * tables with a sticky head — so switching tabs changed not just the rows but
 * what KIND of thing a list is.
 *
 * The two stamps settle it. *Created on* and *Updated on* are why the list is
 * scanned at all once there are thirty of them — *which of these have I touched
 * since the season changed* — and that is a question answered by running the eye
 * down one edge, which is exactly the test `Shelf.tsx` applies the other way.
 *
 * `TemplateRow` is the row; the selection lives here, as it does for
 * `WorkoutTable` above. THE RANGE LINE WENT THE SAME WAY as that table's: it
 * read *1 to 3 of 3* under three rows, which is three statements of the number
 * three. A shelf this short draws no pager either — `Pager` returns `null` at
 * one page, so the foot is simply not there until there is a second one.
 */
type TplSort = 'edited' | 'name' | 'long';
const TPL_SORTS: { key: TplSort; label: string }[] = [
  { key: 'edited', label: 'Recently edited' },
  { key: 'name', label: 'Name' },
  { key: 'long', label: 'Longest' },
];

/** *3d ago* near the present, a date past four weeks — the program shelf's stamp. */
function editedAgo(at: number, now: number): string {
  const days = Math.floor((now - at) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  if (days < 28) return `${Math.floor(days / 7)}w ago`;
  return new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function TemplateShelf({
  rows,
  total,
  busyId,
  filtered,
  onOpen,
  onNew,
  onClearSearch,
  now,
}: {
  rows: WorkoutTemplateSummaryWire[];
  /** The shelf's size before the search, for the empty state's wording. */
  total: number;
  /** The row whose read is in flight. A click with no answer for a round trip
   *  is a click a trainer makes twice. */
  busyId: string | null;
  /** Whether the search is narrowing — an empty list then means "no match". */
  filtered: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onClearSearch: () => void;
  /** The server's clock, for *Edited 3d ago*. */
  now: number;
}) {
  /* THIS TAB KEEPS ITS SELECTION AND THE OTHER THREE LOST THEIRS, and the
     difference is not that a template is less important — it is that a
     template is a BLUEPRINT NOBODY HAS DONE YET. Deleting one takes a plan off
     a shelf; deleting a session would take a fact out of a record. `WorkoutRow`
     carries that argument where the column used to be.

     Per LIST, and the caller keys this on the tab, so ticks cannot survive a
     switch onto a different set of rows. Derived against `rows` — which is the
     SEARCHED list — rather than read straight off the set, so a tick that the
     search box has hidden is in neither the count nor the delete; the ticks are
     remembered rather than cleared, so narrowing hides them and widening brings
     them back. `Shelf.tsx` argues both halves at length. */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [sort, setSort] = useState<TplSort>('edited');
  const [deleting, startDelete] = useTransition();
  const router = useRouter();
  const { show } = useToast();

  const pickedRows = useMemo(
    () => rows.filter(r => selected.has(r.id)),
    [rows, selected],
  );
  const picked = pickedRows.length;

  function toggle(id: string, next: boolean) {
    setSelected(prev => {
      const out = new Set(prev);
      if (next) out.add(id); else out.delete(id);
      return out;
    });
  }

  /* All of what is on screen, and off again if it already is. Rows the search
     has hidden are left exactly as they were. */
  function toggleAll() {
    setSelected(prev => {
      const out = new Set(prev);
      const all = rows.every(r => out.has(r.id));
      for (const r of rows) {
        if (all) out.delete(r.id);
        else out.add(r.id);
      }
      return out;
    });
  }

  /**
   * THE BULK DELETE. `Shelf.tsx`'s twin, and the toast wording is the one thing
   * that differs: a program blueprint's confirm can promise that everybody
   * already training on a copy keeps theirs, and this one cannot make the
   * matching promise about a week the template was dropped into — the copy is
   * poured into a draft and saved, so it is already somebody else's rows. What
   * it CAN say is exactly that, which is the sentence the dialog carries.
   */
  function confirmDelete() {
    const ids = pickedRows.map(r => r.id);
    startDelete(async () => {
      const result = await removeWorkoutTemplates(ids);
      setConfirming(false);
      setSelected(new Set());

      if (!result.ok) {
        show({ tone: 'danger', title: <>Could not delete</>, body: result.message });
        return;
      }

      const { deleted, failed } = result.value;
      if (failed.length > 0) {
        show({
          tone: 'danger',
          title: <>{deleted} deleted, {failed.length} could not be</>,
          /* One sentence and not a list: eight refusals are eight copies of
             the same sentence. */
          body: failed[0].message,
        });
      } else {
        /* No Undo, so not a receipt — the wire has no inverse. */
        show({
          tone: 'ok',
          title: <>{deleted} workout template{deleted === 1 ? '' : 's'} deleted</>,
          body: <>Any week one was already dropped into keeps its copy.</>,
        });
      }
      router.refresh();
    });
  }

  if (rows.length === 0) {
    return (
      <div className="pgt">
        <div className="pgt__body">
          <EmptyState
            kind={filtered ? 'filtered' : 'first-run'}
            title={filtered ? 'No workout templates match' : 'No workout templates yet'}
            body={
              filtered
                ? `Nothing among the ${total} on this shelf answers that. Try a shorter search.`
                : 'A workout template is one session written once — the movements, the sets and the targets — ready to drop into anybody’s week. Program blueprints live under Programs; this shelf is for the single session.'
            }
            action={
              filtered ? (
                <Button variant="secondary" onClick={onClearSearch}>Clear the search</Button>
              ) : (
                <Button variant="primary" onClick={onNew}>
                  <PlusIcon />
                  New workout template
                </Button>
              )
            }
          />
        </div>
      </div>
    );
  }

  /* THE SORT (3 Dec 2026, the program shelf's): what moved last, what it is called, and the longest session first —
     there is no use count on a workout template, so *Most used* has no twin here. */
  const sorted = [...rows].sort((x, y) =>
    sort === 'name' ? x.name.localeCompare(y.name)
      : sort === 'long' ? y.estimatedMinutes - x.estimatedMinutes || x.name.localeCompare(y.name)
        : y.updatedAt - x.updatedAt);

  return (
    /* THE PROGRAM SHELF'S CARD (3 Dec 2026): its count, the sort and *New template* over Template · Shape · Length
       and the row verbs — `.pgt--tpl` and `.tpl__*` are `Shelf.tsx`'s classes, so the two shelves of Fitness are
       drawn alike. The ticks and the bulk delete stay: a template is a blueprint nobody has done yet. */
    <div className="pgt pgt--tpl pgt--wtpl">
      <div className="pgt__hd">
        {picked > 0 ? (
          /* The bar takes the controls' place, so nothing under the pointer moves when a box is ticked. */
          <BulkBar
            className="pgt__bulk"
            count={picked}
            total={rows.length}
            noun="workout templates"
            one="workout template"
            onSelectAll={toggleAll}
            actions={
              <Button variant="danger" size="sm" icon={<TrashIcon size={13} />} onClick={() => setConfirming(true)}>
                Delete
              </Button>
            }
          />
        ) : (
          <>
            <p className="pgt__count">
              {rows.length} workout template{rows.length === 1 ? '' : 's'}
              {filtered && total !== rows.length ? ` of ${total}` : ''}
            </p>
            <div className="pgt__sort">
              <span className="pgt__sortk">Sort</span>
              <Segment label="Sort the list" mode="single">
                {TPL_SORTS.map(o => (
                  <SegmentButton mode="single" pressed={sort === o.key} key={o.key} onClick={() => setSort(o.key)}>
                    {o.label}
                  </SegmentButton>
                ))}
              </Segment>
              <Button variant="primary" size="sm" className="pgt__new" onClick={onNew}>
                <PlusIcon />
                New template
              </Button>
            </div>
          </>
        )}
      </div>

      <div className="pgt__body">
        <div className="tpl__hr" aria-hidden="true">
          <span />
          <span>Workout template</span>
          <span>Shape</span>
          <span>Length</span>
          <span />
        </div>
        <ul className="pgt__l tpl__l" role="list">
          {sorted.map(row => {
            const on = selected.has(row.id);
            const busy = busyId === row.id;
            const shape = `${row.exerciseCount} movement${row.exerciseCount === 1 ? '' : 's'} · ${row.setCount} set${row.setCount === 1 ? '' : 's'}`;
            const length = durationLabel(row.estimatedMinutes);
            return (
              <li key={row.id}>
                <div className={on ? 'tpl__r tpl__r--on' : 'tpl__r'}>
                  <span className="tpl__ck">
                    <CheckboxCell label={`Select ${row.name}`} checked={on} onChange={e => toggle(row.id, e.currentTarget.checked)} />
                  </span>
                  <span className="tpl__nm">
                    <span className="tpl__nl">
                      {/* The name opens the builder, stretched over the row; the box and the verbs sit above it. */}
                      <button type="button" className="tpl__n" onClick={() => onOpen(row.id)} aria-busy={busy || undefined}>
                        {row.name}
                      </button>
                    </span>
                    <span className="tpl__ed">
                      Edited {editedAgo(row.updatedAt, now)}
                      {row.notes ? ` · ${row.notes}` : ''}
                    </span>
                  </span>
                  {/* The phone's one line; the two columns stand down there. */}
                  <span className="tpl__pm">{shape} · {length}</span>
                  <span className="tpl__sh">{shape}</span>
                  <span className="tpl__use">{length}</span>
                  <span className="tpl__acts">
                    <Button variant="secondary" size="sm" className="tpl__edit" onClick={() => onOpen(row.id)} disabled={busy}>
                      {busy ? 'Opening…' : 'Edit'}
                    </Button>
                    <RowMenu
                      label={row.name}
                      className="tpl__more"
                      items={[
                        { key: 'open', label: 'Edit', onSelect: () => onOpen(row.id) },
                        { separator: true, key: 'sep' },
                        {
                          key: 'del',
                          label: 'Delete…',
                          danger: true,
                          onSelect: () => {
                            setSelected(new Set([row.id]));
                            setConfirming(true);
                          },
                        },
                      ]}
                    />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* THE CONFIRM. A delete with no inverse on the wire asks first — this
          product's standing rule for an irreversible write, and the dialog is
          the last place the count can be read back. */}
      {confirming && (
        <ModalHost onClose={() => (deleting ? undefined : setConfirming(false))}>
          <Modal
            title={
              picked === 1
                ? 'Delete this workout template?'
                : `Delete these ${picked} workout templates?`
            }
            width={460}
            cancel={{ label: 'Cancel', onClick: () => setConfirming(false) }}
            confirm={{
              label: deleting ? 'Deleting…' : 'Delete',
              danger: true,
              onClick: () => (deleting ? undefined : confirmDelete()),
            }}
          >
            {/* Named up to three, counted past it — a name each is a trainer
                checking they ticked the right row, eight names is a paragraph
                nobody reads and the list is still on the screen behind. */}
            <p className="small">
              {picked <= 3
                ? pickedRows.map(r => r.name).join(', ')
                : `${picked} workout templates`}{' '}
              will be removed from this shelf. This cannot be undone.
            </p>
            <p className="small mt3 ink3">
              Any week one was already dropped into keeps its copy — pouring a
              template into a program writes its own rows, and deleting the
              template never reaches them.
            </p>
          </Modal>
        </ModalHost>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────── main component ── */

const MODES: { label: string; mode: WorkoutsQuery['mode'] }[] = [
  { label: 'All', mode: undefined },
  { label: 'In person', mode: 'floor' },
  { label: 'Online', mode: 'remote' },
];

const EMPTY: Record<WorkoutsView, string> = {
  completed: 'No completed workouts yet. They appear here once a session is logged.',
  scheduled: 'Nothing booked. Add a session from the schedule.',
  /* Not "no missed workouts" — the bucket holds unmarked past slots too, and a
     trainer who reads an empty tab as "everybody turned up" when it really
     means "everything is marked" has been told the wrong thing. */
  missed: 'Nothing missed or unmarked. Every past session has been accounted for.',
  templates: '',
};

/**
 * WORKOUTS — the second page of **Fitness**, at `/programs/workouts`.
 *
 * ── IT IS `/sessions`, MOVED, AND THAT IS THE WHOLE POINT ────────────────────
 *
 * This screen existed and nothing in the chrome led to it. The five-destination
 * pass took *Sessions* off the rail on a correct argument — a session is a FLOW,
 * launched from Today or Schedule, not a place — and the LIST went with the row,
 * leaving a built screen reachable only from a breadcrumb on the console inside
 * it.
 *
 * The list is not a destination and it is not a flow either. It is a PAGE OF A
 * SECTION — *what my clients have actually done* sits beside *what I told them
 * to do*, which is what Fitness is. `/sessions` redirects here.
 *
 * ── IT IS DRAWN AS `/programs` IS DRAWN, DELIBERATELY ────────────────────────
 *
 * The header block, the `PageTabs` strip with the search ranged right on its
 * row, and the `.pgt` table below it are the shelf's, class for class. Two
 * pages of one section that answer the same shape of question — *which of
 * these* — drawn two ways is two screens a trainer has to learn.
 *
 * ── WHAT THE 18 SEP 2026 PASS CHANGED ───────────────────────────────────────
 *
 * Measured on the seeded book at 1536×695 before any of it: the Completed tab
 * put **361 rows into a 466px scroller — 16,981px of content, thirty-six
 * screens** — under a header whose count badge read **99+** and above a line
 * reading *1 to 361 of 361*. Five findings came out of that, each argued where
 * it landed rather than here:
 *
 * 1 · **The list is paged.** `lib/sessions/tabs.ts`, which also says why the
 *     page is in the address and the search is not.
 * 2 · **The day is a rule, not a column.** 52 days over 361 rows, so the Date
 *     column printed its value seven, eight and nine times running. `c-dayrule`
 *     draws the boundary; `WorkoutRow` lost the track.
 * 3 · **The workout cell is two lines and the second is the program.** It drew
 *     `dayLabel ?? programName`, which made `Upper A` the whole answer for 109
 *     of those rows and never said whose Upper A. The program was on the row
 *     and was being discarded.
 * 4 · **A past slot nobody has marked says `Unmarked`, not `Booked`.** Five of
 *     the twenty-seven rows on *Missed* wore a future-tense word in the calm
 *     blue kept for a commitment still ahead. `statusOf` above.
 * 5 · **That tab has verbs now** — `menuFor` below. It is the one tab on this
 *     screen that is a QUEUE rather than a record, and every item on its menu
 *     was a way to LEAVE it.
 *
 * ── AND THE TABS ARE LINKS ───────────────────────────────────────────────────
 *
 * `lib/sessions/tabs.ts` carries the argument. The short version: `?view=` was
 * a one-shot that named the tab to OPEN ON and was then stripped, so a reload
 * or a back press dropped a trainer back on *Completed*. It is the tab itself
 * now, and all four views still come out of the one `requireSessions()` the
 * page already made.
 *
 * ── AND A CLICK ON ONE DOES NOT ASK THE SERVER (18 Oct 2026) ─────────────────
 *
 * Measured through a logging proxy: every tab or page press re-ran the route,
 * which is four backend reads — sessions, the client summary, programs and the
 * template shelf — to redraw rows this component already held. The strip and
 * the pager are `shallow` now: the address moves through `history.pushState`
 * and the tab and page are read back off `useSearchParams`, so a press costs
 * nothing and Back, a reload and a shared link behave exactly as before. The
 * shelf is the one view the page does not bring (it is read only when the
 * address opens on it), so it is asked for once, here, the first time the tab
 * is shown.
 */
export function Workouts({
  data,
  templates: served,
}: {
  data: SessionsData;
  /** The workout-template shelf when the address opened on its tab, else `null`
   *  — the page reads it only for that tab. */
  templates: WorkoutTemplateSummaryWire[] | null;
}) {
  /* THE TAB AND THE PAGE ARE READ OFF THE ADDRESS HERE, not handed down, because
     a shallow press moves the address without a server render. */
  const params = useSearchParams();
  const view: WorkoutsView = parseView(params.get('view') ?? undefined);
  const query: WorkoutsQuery = useMemo(() => ({
    mode: parseMode(params.get('mode') ?? undefined),
    days: parseDays(params.get('days') ?? undefined),
    page: parsePage(params.get('page') ?? undefined),
  }), [params]);

  /* THE SHELF, WHEN THE PAGE DID NOT BRING IT. Fetched once, the first time the
     tab is shown, and dropped whenever the server sends a fresh page (a save, a
     delete, a mark) so the next visit to the tab reads it again rather than
     drawing a list from before the write. The ref keeps a second effect run
     (StrictMode, a quick re-render) from asking twice. */
  const [fetched, setFetched] = useState<WorkoutTemplateSummaryWire[] | null>(null);
  const [seenData, setSeenData] = useState(data);
  if (data !== seenData) {
    setSeenData(data);
    setFetched(null);
  }
  const templates = served ?? fetched;
  const asking = useRef(false);
  useEffect(() => {
    if (view !== 'templates' || templates !== null || asking.current) return;
    asking.current = true;
    void fetchWorkoutTemplates()
      .then(setFetched)
      .finally(() => { asking.current = false; });
  }, [view, templates]);

  const [search, setSearch] = useState('');
  const router = useRouter();
  const { show } = useToast();
  const [marking, setMarking] = useState<string | null>(null);
  const [, startMark] = useTransition();

  /* ── the builder ────────────────────────────────────────────────────────
     `null` is shut. `{}` is a new workout; `{id, draft}` is a saved one being
     edited. ONE piece of state and not three booleans, because the dialog is
     mounted by its presence — and a half-open state made of independent flags
     is how a dialog ends up drawn over nothing. */
  const [builder, setBuilder] = useState<
    { id?: string; draft?: Draft; version?: string } | null
  >(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [, startOpen] = useTransition();

  /* A SAVED WORKOUT IS FETCHED BEFORE THE DIALOG OPENS, not inside it. The
     builder takes a draft and holds it — an editor that mounts empty and fills
     in a moment later is one where the first keystroke can be lost, and it
     would need a loading state for a request that takes one round trip. */
  function openSaved(id: string) {
    setOpenError(null);
    setOpening(id);
    startOpen(async () => {
      const result = await fetchWorkoutTemplate(id);
      setOpening(null);
      if (!result.ok) {
        setOpenError(result.message);
        return;
      }
      setBuilder({ id, draft: fromWire(result.template, result.names), version: result.template.version });
    });
  }

  const counts = {
    completed: data.completed.length,
    scheduled: data.scheduled.length,
    missed: data.missed.length,
    /* Unknown until the shelf is read, and `workoutsTabs` draws no badge for
       `null` rather than a zero that would be false. */
    templates: templates?.length ?? null,
  };

  const bucket = useMemo(() => {
    /* Inside the memo, so the array identity is not a new dependency on every
       render — the three buckets are three filters over one fetch. */
    const rows =
      view === 'completed' ? data.completed
        : view === 'scheduled' ? data.scheduled
          : view === 'missed' ? data.missed
            : [];
    /* THE MODE IS IN THE ADDRESS (`?mode=`) — the reference's *All · In person · Online*, before the search. */
    const byMode = query.mode ? rows.filter(r => r.mode === query.mode) : rows;
    const q = search.trim().toLowerCase();
    if (!q) return byMode;
    /* THE PROGRAM IS SEARCHABLE NOW, BECAUSE IT IS DRAWN NOW. A trainer who can
       read *Hypertrophy Block 2* under a day label and cannot type it has been
       shown a fact the box pretends not to know. */
    return byMode.filter(r =>
      r.clientName.toLowerCase().includes(q) ||
      (r.dayLabel ?? '').toLowerCase().includes(q) ||
      (r.programName ?? '').toLowerCase().includes(q));
  }, [data, view, search, query.mode]);

  /* THE PAGE IS IN THE URL AND THE SEARCH IS NOT, so typing has to put the page
     back — otherwise a trainer on page 8 who types three letters is looking at
     page 8 of a four-page list, which is the "past the end" state arrived at by
     doing nothing wrong. `replace` and not `push`: eleven keystrokes must not be
     eleven back presses. `scroll:false` for the reason `Pager` passes it. */
  const page = query.page ?? 0;
  useEffect(() => {
    if (!search.trim() || !page) return;
    window.history.replaceState(null, '', workoutsHref(view, { ...query, page: 0 }));
  }, [search, page, query, view]);

  const pageRows = useMemo(
    () => bucket.slice(page * WORKOUTS_PAGE_SIZE, (page + 1) * WORKOUTS_PAGE_SIZE),
    [bucket, page],
  );

  /* THE SEARCH NARROWS THE TEMPLATES TOO. It is the same box on the same row
     above the same table, and a field that filters three of four tabs and
     silently ignores the fourth is a field that looks broken on the one tab
     where the trainer has thirty rows to get through. Name and note, because
     those are the two strings a template has. */
  const shelf = useMemo(() => {
    const rows = templates ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(t =>
      t.name.toLowerCase().includes(q) ||
      (t.notes ?? '').toLowerCase().includes(q));
  }, [templates, search]);

  const shown = view === 'templates' ? shelf.length : bucket.length;
  const searchTotal = counts[view] ?? 0;

  /**
   * THE ROW'S VERBS, AND WHY *MISSED* GETS TWO MORE.
   *
   * Every item was a destination: *Open the session*, *Log this workout*, *Open
   * the client file*. That is right for a RECORD — a logged session is a fact,
   * and what a trainer wants from a fact is to look at it — and it is wrong for
   * the one tab that is not one.
   *
   * An `unmarked` row is a past slot with a question still on it: *did they turn
   * up?* Nothing on this screen answered it, so answering it meant opening the
   * session or the diary, deciding there, and coming back — five times, on the
   * seeded book, for five rows sitting one under another.
   *
   * `markDone` and `markNoShow` already exist in `lib/schedule/actions.ts`, so
   * this adds no wire. The no-show is ONE PRESS AND IT TAKES A SESSION, which is
   * `SessionPanel`'s call on the diary, copied here deliberately: the server
   * settles the pack from what the session has already taken, so re-marking it
   * from the finish screen with the box clear puts the session back. A two-step
   * here would make the common case slower to serve the rare one — and this is
   * the faster of the two surfaces, because it is the one where five of them are
   * on the screen at once.
   *
   * They are SEPARATED from the three destinations and the no-show is `danger`,
   * so the item that moves money is not adjacent to the item that opens a page.
   */
  function menuFor(row: SessionRow): RowMenuItem[] {
    const status = statusOf(row, data.now);
    const items: RowMenuItem[] = [];

    if (status === 'unmarked') {
      const busy = marking === row.id;
      items.push(
        {
          key: 'done',
          label: busy ? 'Marking…' : 'Mark it done',
          disabled: busy,
          onSelect: () => mark(row, 'done'),
        },
        {
          key: 'noshow',
          label: 'No-show · −1 session',
          danger: true,
          disabled: busy,
          onSelect: () => mark(row, 'noshow'),
        },
        { separator: true, key: 'sep' },
      );
    }

    items.push({ key: 'open', label: 'Open the session', href: `/sessions/${row.id}` });
    /* No *see what they lifted* beside it — that is the session, which the first
       item and the name cell both already open. */
    if (status !== 'done') {
      items.push({ key: 'log', label: 'Log this workout', href: `/sessions/${row.id}/log` });
    }
    items.push({ key: 'client', label: 'Open the client file', href: `/clients/${row.clientId}` });
    return items;
  }

  function mark(row: SessionRow, kind: 'done' | 'noshow') {
    setMarking(row.id);
    startMark(async () => {
      const result = kind === 'done'
        ? await markDone(row.id)
        : await markNoShow({ id: row.id, costsASession: true });
      setMarking(null);

      if (!result.ok) {
        show({ tone: 'danger', title: <>Could not mark it</>, body: result.message });
        return;
      }
      /* THE PACK IS NAMED IN THE BODY BECAUSE THE PRESS MOVED IT. A toast that
         says only "done" after a write that changed a balance is a receipt with
         the figure left off — and the no-show's says where to change its mind,
         because one press is only safe if the way back is written down. */
      show({
        tone: 'ok',
        title: kind === 'done' ? <>Marked done</> : <>No-show recorded</>,
        body: kind === 'done'
          ? <>{row.clientName}&rsquo;s session is logged, and one is off their pack.</>
          : <>{row.clientName} &mdash; one session off their pack. Change it on the session&rsquo;s finish screen.</>,
      });
      router.refresh();
    });
  }

  return (
    <>
      <TopBar crumb="Fitness · Workouts" title="Workouts" />

      <main className={`main body--flush pg${view === 'templates' ? '' : ' pg--wsl'}`} id="main-content">
        <PageHeader
          className="ph--pglist ph--pgshelf ph--wsl"
          /* What the page is, not three counts: the tabs carry every count now (the reference). */
          title="Workouts"
          sub="Every session your clients train, across all programs"
          actions={
            <Button variant="primary" onClick={() => setBuilder({})}>
              <PlusIcon />
              New workout template
            </Button>
          }
        >
          <PageTabs label="Workouts view" current={view} tabs={workoutsTabs(view, counts)} shallow />
        </PageHeader>

        {/* THE TOOLBAR, under the tabs and over the list: the search, the mode (session tabs only — a template has
            no mode) and how much of the tab is on screen. */}
        <div className={`wsl__bar${view === 'templates' ? ' wsl__bar--tpl' : ''}`}>
          {view === 'templates' && (
            <p className="pgsh__what">One session written once — the movements, sets and targets — ready for any client&rsquo;s week.</p>
          )}
          <SearchField
            className="wsl__q"
            label={view === 'templates' ? 'Search workout templates' : 'Client, workout or program'}
            value={search}
            onChange={e => setSearch(e.target.value)}
            count={search.trim()
              ? { shown, total: searchTotal, noun: view === 'templates' ? 'templates' : 'workouts' }
              : undefined}
          />
          {view !== 'templates' && (
            <Segment label="Where the session happens" mode="single">
              {MODES.map(m => (
                <SegmentButton
                  key={m.label}
                  mode="single"
                  pressed={query.mode === m.mode}
                  onClick={() => window.history.pushState(null, '', workoutsHref(view, { ...query, mode: m.mode, page: 0 }))}
                >
                  {m.label}
                </SegmentButton>
              ))}
            </Segment>
          )}
          {view !== 'templates' && <span className="wsl__n">{pageRows.length} of {shown} shown</span>}
        </div>

        {view === 'templates' ? (
          <>
            {openError && (
              <p className="wkb__err" role="alert">
                {openError}
              </p>
            )}
            {templates === null ? (
              <div className="pgt">
                <Skeleton label="Loading your workout templates" className="pgt__body">
                  {[0, 1, 2, 3].map(i => (
                    <SkeletonRow key={i} height={56}>
                      <SkeletonLine width="38%" />
                    </SkeletonRow>
                  ))}
                </Skeleton>
              </div>
            ) : (
            <TemplateShelf
              /* Keyed on the tab — ticks that outlive the list they were made on name rows nobody sees. */
              key={view}
              rows={shelf}
              total={templates.length}
              busyId={opening}
              filtered={search.trim().length > 0}
              onOpen={openSaved}
              onNew={() => setBuilder({})}
              onClearSearch={() => setSearch('')}
              now={data.now}
            />
            )}
          </>
        ) : (
          <div className="wsl">
            <SessionList
              /* Keyed on the tab AND the page: every key changes at once on a page turn. */
              key={`${view}:${page}:${query.mode ?? ''}`}
              rows={pageRows}
              total={bucket.length}
              now={data.now}
              page={page}
              view={view}
              query={query}
              missed={data.missed}
              emptyText={EMPTY[view]}
              filtered={search.trim().length > 0 || query.mode != null}
              onClearFilters={() => {
                setSearch('');
                if (query.mode) window.history.pushState(null, '', workoutsHref(view, { ...query, mode: undefined, page: 0 }));
              }}
              menuFor={menuFor}
            />
          </div>
        )}

        {/* THE PHONE'S PRIMARY, AT THE FOOT — the same pinned bar the template shelf draws, where a thumb already is.
            The header's copy is `display:none` under 900px, so the verb is drawn once at each width. */}
        <div className="pg__shelffoot pg__wkfoot">
          <Button variant="secondary" size="lg" wide onClick={() => setBuilder({})}>
            <PlusIcon />
            New workout template
          </Button>
        </div>
      </main>

      {builder && (
        <WorkoutBuilder
          key={builder.id ?? 'new'}
          templateId={builder.id}
          version={builder.version}
          initial={builder.draft}
          onClose={() => setBuilder(null)}
          /* The shelf is the server's, so a save revalidates the route rather
             than pushing the new row into local state — two copies of one
             list is how a shelf and a table start disagreeing. */
          onSaved={() => setBuilder(null)}
        />
      )}
    </>
  );
}
