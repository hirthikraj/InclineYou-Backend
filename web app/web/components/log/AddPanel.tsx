'use client';

import { useEffect, useMemo, useState } from 'react';

import { Plus } from './Icons';
import { InfoGlyph } from './Focus';
import { ExerciseInfoView } from '@/components/programs/ExerciseInfo';
import { readExercise } from '@/lib/exercises/read';
import { Check, Search } from '@/components/shell/Icons';
import { useDismiss } from '@/lib/ui/dismiss';
import { usePhone } from '@/lib/ui/phone';
import { ScreenSheet } from '@/web-components/ui/ScreenSheet';

export type AddScope = 'today' | 'program';

/**
 * FRAME 3a — THE RACK WAS BUSY.
 *
 * **Recents first**, because the answer to a busy rack is nearly always
 * something already done — and every recent row carries what was last
 * lifted on it, so the choice is made on numbers rather than on a name. That is
 * the difference between this and a search box over 1,324 rows.
 *
 * **Yours is a first-class chip.** A movement invented for one client's shoulder
 * is the one a trainer hunts for hardest, and Hevy buries it in the same
 * alphabetical list as the other four hundred.
 *
 * ── WHAT PRESSING A ROW ACTUALLY DOES, ON THIS HALF ─────────────────────────
 *
 * It writes a `workout_exercise` row — a real card, on the server, before a
 * single set is typed into it.
 *
 * It used not to. `workout_exercises` reached the server only inside the sync
 * envelope, so a card with no sets in it had nothing to be written to and rode
 * in the URL as `?plus=` until the first tick made it real. That was honest on
 * an online-only half — the card was a place to type and the type was the write
 * — and it was also lossy: the card existed in one browser tab and nowhere else,
 * so a trainer who added three exercises and reloaded lost all three.
 *
 * The route landed on 28 Aug 2026 and the card is written on the press. The
 * foot still says *today's log only, the program does not change* and still
 * means it literally — `source: 'unplanned'` is a tag on today's session and
 * touches no plan.
 */
export function AddPanel({
  recents,
  library,
  already,
  complete = true,
  search,
  hasProgram = false,
  message = null,
  onPick,
  onClose,
  clientFirst = 'this client',
}: {
  clientFirst?: string;
  recents: { exerciseId: string; name: string; meta: string; isCustom: boolean }[];
  library: { id: string; name: string; muscleGroup: string | null; isCustom: boolean }[];
  already: Set<string>;
  /** False until the whole library has arrived; until then typing also asks the server (typed-ahead). */
  complete?: boolean;
  search?: (q: string) => Promise<{ id: string; name: string; muscleGroup: string | null; isCustom: boolean }[]>;
  /** The session is from the client's own program, so an addition can go on it too. */
  hasProgram?: boolean;
  /** A failed add, in the trainer's words. */
  message?: string | null;
  /** Resolves true once the server has the card; false when it refused. */
  onPick: (exerciseId: string, scope: AddScope) => Promise<boolean> | void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'recent' | 'yours' | 'all' | string>('recent');
  /* PICK SEVERAL, THEN DONE (22 Nov 2026). A day with no plan is built here a
     movement at a time, and closing the panel on every press made six
     exercises six trips. A press now writes the card (as it always did) and the
     panel stays: the row turns to *Added*, the foot counts, and Done closes it
     on the first card added. A second press on an added row does nothing — the
     card is already written, and removing it is the card's own job. */
  const [picked, setPicked] = useState<string[]>([]);
  /* TODAY, OR THE PLAN TOO (24 Nov 2026) — the question a swap already asks. Today stays the
     default; a pick takes the choice standing when it is pressed, and its row says where it went. */
  const [scope, setScope] = useState<AddScope>('today');
  const [onPlan, setOnPlan] = useState<string[]>([]);
  const pick = (exerciseId: string) => {
    if (picked.includes(exerciseId)) return;
    setPicked((p) => [...p, exerciseId]);
    if (scope === 'program') setOnPlan((p) => [...p, exerciseId]);
    /* Marked at once so a double tap is a no-op, and taken back if the server refuses: a row
       said *Added* for an exercise that never reached the card (24 Nov 2026). */
    void Promise.resolve(onPick(exerciseId, scope)).then((ok) => {
      if (ok !== false) return;
      setPicked((p) => p.filter((id) => id !== exerciseId));
      setOnPlan((p) => p.filter((id) => id !== exerciseId));
    });
  };
  const addedMark = (id: string) => (picked.includes(id)
    ? <span className="addp__on"><Check size={13} />{onPlan.includes(id) ? 'On the plan' : 'Added'}</span>
    : <span className="addp__add"><Plus size={13} /> Add</span>);
  /* The ⓘ is its own button BESIDE the row's (a button cannot hold a button), and opens the movement's details in
     place of the list — the program library's pattern — with Add there too. */
  const [info, setInfo] = useState<{ id: string; name: string } | null>(null);
  /* Which exercise's details have ARRIVED. The foot's Add waits on the same read the view makes (`readExercise`
     shares one request), so the button turns on with the words rather than before them. */
  const [readyId, setReadyId] = useState<string | null>(null);
  useEffect(() => {
    if (!info) return;
    let live = true;
    void readExercise(info.id).then(() => { if (live) setReadyId(info.id); });
    return () => { live = false; };
  }, [info]);
  const infoReady = info !== null && readyId === info.id;
  const row = (id: string, name: string, meta: React.ReactNode, mono = false) => (
    <li key={id} className="addp__li">
      <button className="addp__row" type="button" aria-pressed={picked.includes(id)} onClick={() => pick(id)}>
        <span className="addp__t">
          <b>{name}</b>
          <span className={mono ? 'addp__m addp__m--mono' : 'addp__m'}>{meta}</span>
        </span>
        {addedMark(id)}
      </button>
      <button type="button" className="addp__info" onClick={() => setInfo({ id, name })} aria-label={`About ${name}`} title="About this exercise">
        <InfoGlyph />
      </button>
    </li>
  );
  const scopeEl = (
    <div className="addp__scope">
      <div className="addp__seg" role="radiogroup" aria-label="Where the exercise goes">
        <button type="button" role="radio" aria-checked={scope === 'today'} onClick={() => setScope('today')}>
          <b>Today only</b><small>The plan stays as it is</small>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={scope === 'program'}
          disabled={!hasProgram}
          onClick={() => setScope('program')}
          title={hasProgram ? undefined : 'This session is not from a program, so there is no plan to add it to.'}
        >
          <b>Today and the plan</b><small>{hasProgram ? 'From the next session on' : 'No program behind this one'}</small>
        </button>
      </div>
      {message ? <p className="msg msg--err" role="alert" style={{ marginTop: 8 }}>{message}</p> : null}
    </div>
  );

  /* `dismiss`, not `onClose`, on all three ways out. `lib/ui/dismiss.ts` has
     the argument: `onClose` unmounts this box, and a panel that is already gone
     has nothing left to animate away. */
  const { closing, dismiss, ref: panelRef } = useDismiss<HTMLDivElement>(onClose);
  const phone = usePhone();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dismiss]);

  const groups = useMemo(() => {
    /* The muscles the library has most of, not the first three alphabetically (abductors, abs, adductors). */
    const count = new Map<string, number>();
    for (const e of library) if (e.muscleGroup) count.set(e.muscleGroup, (count.get(e.muscleGroup) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([g]) => g);
  }, [library]);

  const mine = useMemo(() => library.filter((e) => e.isCustom), [library]);

  /* Typed-ahead, ONLY while the library is incomplete. With the whole library here the list above
     answers every query locally (and the chips and the count are over the same list); this is the
     fallback for the moment before it arrives, or if it never does. */
  const [remote, setRemote] = useState<typeof library>([]);
  useEffect(() => {
    const q = query.trim();
    if (complete || !search || q.length < 2) return;
    let off = false;
    const timer = setTimeout(() => { void search(q).then((rows) => { if (!off) setRemote(rows); }); }, 200);
    return () => { off = true; clearTimeout(timer); };
  }, [query, complete, search]);

  /* Searching is the fallback, not the front door — so it only takes over the
     list when there is something typed in it. */
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length >= 2) {
      /* A word that starts with what was typed first (*row* finds the rows before *crow pose*), then the rest. */
      const rank = (name: string) => {
        const n = name.toLowerCase();
        if (n.startsWith(q)) return 0;
        if (new RegExp(`\\b${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(n)) return 1;
        return 2;
      };
      const local = library
        .filter((e) => e.name.toLowerCase().includes(q))
        .map((e, i) => ({ e, r: rank(e.name), i }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map((x) => x.e);
      const seen = new Set(local.map((e) => e.id));
      const ahead = complete ? [] : remote;
      return [...local, ...ahead.filter((e) => !seen.has(e.id))].slice(0, 40);
    }
    if (filter === 'yours') return mine.slice(0, 40);
    if (filter === 'all') return library.slice(0, 40);
    if (filter !== 'recent') {
      return library.filter((e) => e.muscleGroup === filter).slice(0, 40);
    }
    return null;
  }, [query, filter, library, mine, remote, complete]);

  const recentRows = recents.filter((r) => !already.has(r.exerciseId) || picked.includes(r.exerciseId));

  const chip = (key: string, label: React.ReactNode, on: boolean, n?: number) => (
    <button key={key} type="button" className="addp__chip" aria-pressed={on} onClick={() => { setFilter(key); setQuery(''); }}>
      {label}{n ? <small>{n}</small> : null}
    </button>
  );
  const cap = (g: string) => g.charAt(0).toUpperCase() + g.slice(1);

  const infoBody = info ? (
    <div className="addp__view">
      <ExerciseInfoView
        exerciseId={info.id}
        fallbackName={info.name}
        onBack={() => setInfo(null)}
        backLabel="Back to the list"
      />
    </div>
  ) : null;

  const body = info ? infoBody : (
    <>
          <label className="addp__search">
            <Search size={16} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${library.length.toLocaleString('en-IN')} exercises`}
              aria-label="Search the exercise library"
            />
            {query ? <button type="button" className="addp__clear" onClick={() => setQuery('')} aria-label="Clear the search">×</button> : null}
          </label>

          <div className="addp__chips" role="group" aria-label="Filter the library">
            {chip('recent', 'Recent', filter === 'recent' && !query)}
            {mine.length ? chip('yours', 'Yours', filter === 'yours' && !query, mine.length) : null}
            {groups.map((g) => chip(g, cap(g), filter === g && !query))}
            {chip('all', 'All', filter === 'all' && !query)}
          </div>

          {results === null ? (
            <>
              <p className="addp__k">Done with {clientFirst} before</p>
              {recentRows.length ? (
                <ul className="addp__list">
                  {recentRows.map((r) => row(r.exerciseId, r.name, r.meta.replace(/^last:/, 'Last:'), true))}
                </ul>
              ) : (
                <p className="addp__empty">Nothing logged with {clientFirst} yet. Search, or pick from <b>Yours</b>.</p>
              )}

              {mine.length ? (
                <>
                  <p className="addp__k">Yours</p>
                  <ul className="addp__list">
                    {mine.slice(0, 6).map((e) => row(e.id, e.name, <>Your own{e.muscleGroup ? ` · ${cap(e.muscleGroup)}` : ''}</>))}
                  </ul>
                </>
              ) : null}
            </>
          ) : (
            <>
              <p className="addp__k">
                {query.trim().length >= 2 ? `${results.length === 40 ? '40+' : results.length} matching` : filter === 'yours' ? 'Yours' : filter === 'all' ? 'The library' : cap(filter)}
              </p>
              {results.length ? (
                <ul className="addp__list">
                  {results.map((e) => row(e.id, e.name, e.isCustom ? 'Your own' : e.muscleGroup ? cap(e.muscleGroup) : 'Library'))}
                </ul>
              ) : (
                <p className="addp__empty">Nothing in the library matches that.</p>
              )}
            </>
          )}
    </>
  );

  /* ── ON A PHONE, A SCREEN AND NOT A SIDE PANEL (21 Nov 2026, from a screenshot) ──
     A 420px panel on a 390px phone ran off the left edge — the title read *dd an
     exercise* — with a foot holding one sentence and Cancel. The console's other
     sheets' answer: `c-screensheet`, the back chevron as Cancel, and the sentence
     that was in the foot as a note at the top, where it is read before the pick. */
  if (phone) {
    return (
      <ScreenSheet
        title={picked.length ? `Added ${picked.length}` : 'Add an exercise'}
        backLabel={picked.length ? 'Done' : 'Cancel'}
        onBack={dismiss}
        closing={closing}
        surfaceRef={panelRef}
      >
        <div className="addp">{scopeEl}{body}</div>
      </ScreenSheet>
    );
  }

  return (
    <>
      <div
        className={`scrim scrim--soft${closing ? ' scrim--out' : ''}`}
        onClick={dismiss}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        className={`panel${closing ? ' panel--out' : ''}`}
        style={{ width: 440 }}
        role="dialog"
        aria-label="Add an exercise"
      >
        <div className="panel__hd setp__hd">
          <span className="panel__t">Add an exercise</span>
          {picked.length ? <span className="tag tag--ok">{picked.length} added</span> : null}
          <button type="button" className="setp__x" onClick={dismiss} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="panel__body addp">{body}</div>

        <div className="panel__foot addp__foot">
          {scopeEl}
          <div className="setp__foot">
            <button type="button" className="setp__cancel" onClick={dismiss}>{picked.length ? 'Close' : 'Cancel'}</button>
            {info ? (
              <button
                type="button"
                className="setp__save addp__footadd"
                data-ready={infoReady || undefined}
                disabled={!infoReady || picked.includes(info.id)}
                onClick={() => pick(info.id)}
              >
                {infoReady ? (
                  <span className="addp__footl">
                    {picked.includes(info.id) ? (onPlan.includes(info.id) ? 'Added · on the plan' : 'Added') : `Add ${info.name}`}
                  </span>
                ) : (
                  <i className="xi__bone addp__footsk" aria-label="Loading" />
                )}
              </button>
            ) : (
              <button type="button" className="setp__save" disabled={picked.length === 0} onClick={dismiss}>
                {picked.length ? `Done · ${picked.length} added` : 'Pick one or more'}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
