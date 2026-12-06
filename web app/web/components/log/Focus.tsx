'use client';

/**
 * THE CONSOLE, FROM THE REFERENCE (5 Dec 2026) — one set in front of the trainer, everything else quiet.
 *
 * The grid this replaces drew every set of a movement as a row of boxes, and the one the trainer was about to log
 * looked like the other three. The reference turns it round: the set that is UP is a card with two big steppers and
 * one button, the sets already done are one green line each, and the ones still to come are dashed and say what
 * they will offer. Around it, the session's exercises on the left and, on the right, the three things a trainer looks
 * at between sets — the rest, the plates on the bar, and the last few times.
 *
 * Every write still goes through `Console`'s one door (`commit` → `saveSet`), so the rules that made the grid honest
 * hold here unchanged: an untouched set offers last time's numbers (else the plan's) and writes them only when
 * *Done* is pressed; a skip is this tab's and writes nothing; a correction never starts the rest.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';

import type { HistorySession } from '@/lib/log/log';
import type { LogExerciseViewX as LogExerciseView, LogSetRowX as LogSetRow } from '@/lib/sessionlog/select';
import { EFFORT, LOAD, saySet } from '@/lib/sessionlog/kinds';
import { avatarToken, initials } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { effortHead, effortText, hasLoadBox, loadHead, stepEffort, stepLoad } from './kindfields';
import { draftKey, fieldValue, readDraft, suggestion, type Draft } from './SetGrid';
import { Plus, Swap, Tick } from './Icons';

/* ─────────────────────────────────────────────────────────────── helpers ── */

const trim = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function hms(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** What a set offers or holds, in words by its own kinds: `57.5 kg × 10`, `45 s`, `BW × 12`. */
function offered(row: LogSetRow, draft: Draft | undefined): string {
  const read = readDraft(row, draft, true);
  return saySet({ loadKind: row.loadKind, effortKind: row.effortKind, loadValue: read.load, effortValue: read.effort });
}

/** `57.5 × 10` — the short form the reference uses beside a set, from the plan. */
function shortTarget(row: LogSetRow): string {
  const t = row.target;
  if (!t) return '';
  if (LOAD[row.loadKind].kilograms && t.load != null && t.effort != null && EFFORT[row.effortKind].repetitions) {
    return `${trim(t.load)} × ${trim(t.effort)}`;
  }
  return row.targetSaid;
}

/** The plan line under a movement's name: `4 × 10 at 57.5 kg`, `3 × 45 s`. */
export function planLine(view: LogExerciseView): string | null {
  const planned = view.sets.filter((s) => s.planned);
  if (!planned.length) return null;
  const first = planned[0];
  const t = first.target;
  if (!t) return `${planned.length} sets`;
  if (EFFORT[first.effortKind].repetitions && t.effort != null) {
    const at = LOAD[first.loadKind].kilograms && t.load != null ? ` at ${trim(t.load)} kg` : '';
    return `${planned.length} × ${trim(t.effort)}${at}`;
  }
  return `${planned.length} × ${first.targetSaid || 'set'}`;
}

/** The list's second line for a movement not yet started: `3 × 10`, `3 × 45 s`. */
function listLine(view: LogExerciseView): string {
  const line = planLine(view);
  if (!line) return view.sets.length ? `${view.sets.length} sets` : 'No sets yet';
  return line.replace(/ at .*$/, '');
}

/** A barbell movement in kilograms: the only one a plate split means anything for. */
export function isBarbell(equipment: string | null | undefined, name: string): boolean {
  return /barbell/i.test(equipment ?? '') || (!equipment && /\bbarbell\b/i.test(name));
}

const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
const BAR = 20;

/** Plates for one side of a 20 kg bar, largest first. Null when the load cannot be made from standard plates. */
export function plateSplit(load: number): number[] | null {
  if (load < BAR) return null;
  let side = Math.round(((load - BAR) / 2) * 100) / 100;
  const out: number[] = [];
  for (const p of PLATES) {
    while (side + 1e-9 >= p) {
      out.push(p);
      side = Math.round((side - p) * 100) / 100;
    }
  }
  return side > 0.001 ? null : out;
}

/** `60×10 · 57.5×10 × 3`: a session's sets, repeats folded. */
function foldSets(s: HistorySession): string {
  const words = s.sets.map((x) => x.said ?? (x.load === '—' ? `${x.reps} reps` : `${x.load}×${x.reps}`));
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    let j = i;
    while (j < words.length && words[j] === words[i]) j += 1;
    out.push(j - i > 1 ? `${words[i]} × ${j - i}` : words[i]);
    i = j;
  }
  return out.join(' · ');
}

/* ──────────────────────────────────────────────────────────────── header ── */

export function LogHead({
  clientId,
  clientName,
  title,
  sub,
  saving,
  startedAt,
  endedAt,
  live,
  bookedMinutes,
  exercises,
  current,
  closeHref,
  finish,
}: {
  clientId: string;
  clientName: string;
  title: string;
  sub: React.ReactNode;
  saving: boolean;
  startedAt: number;
  endedAt: number | null;
  /** The log is open. The clock runs only within twelve hours of its start. */
  live: boolean;
  bookedMinutes: number | null;
  exercises: LogExerciseView[];
  current: string | null;
  closeHref: string;
  finish: React.ReactNode;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!live) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [live]);
  /* A log left open on an earlier day measures to nothing (`LogView.minutes`' rule) — but one opened today for an
     older booking, a catch-up, is on the floor now, so the clock reads from when the log was started. */
  const elapsed = endedAt ? endedAt - startedAt : live && now && now - startedAt < 12 * 3_600_000 ? now - startedAt : null;

  return (
    <header className="lgx-hd">
      <div className="lgx-hd__r">
        <Link href={closeHref} className="lgx-x" aria-label="Close the log">
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </Link>
        <span className="av av--md lgx-hd__av" style={{ background: avatarToken(clientId) }}>{initials(clientName)}</span>
        <div className="lgx-hd__t">
          <h1>
            <span className="lgx-hd__full">{title}</span>
            {/* No aria-hidden: CSS shows exactly one of the two, and a hidden span is already out of the accessibility tree.
                With it, a phone's heading had no name at all. */}
            <span className="lgx-hd__short">{title.replace(clientName, clientName.split(' ')[0])}</span>
          </h1>
          <p>
            <span className="lgx-hd__clockm tnum">{elapsed === null ? null : <>{hms(elapsed)} · </>}</span>
            <span className="lgx-hd__sub">{sub}</span>
            <span className="lgx-saved" data-saving={saving || undefined}>
              <i aria-hidden="true" /> {saving ? 'Saving…' : 'Saved'}
            </span>
          </p>
        </div>
        <div className="lgx-clock" role="timer" aria-label="Time on the floor">
          <b className="tnum">{elapsed === null ? '—' : hms(elapsed)}</b>
          <span>{elapsed === null ? 'left open' : bookedMinutes ? `of ${bookedMinutes} min booked` : 'on the floor'}</span>
        </div>
        <div className="lgx-hd__fin">{finish}</div>
      </div>
      {/* The phone draws a dash per SET, the one that is up outlined — a screen that is one set wide counts sets. */}
      <div className="lgx-seg lgx-seg--sets" aria-hidden="true">
        {exercises.flatMap((e) => {
          const up = e.exerciseId === current ? e.sets.find((x) => !x.done)?.number ?? null : null;
          return e.sets.map((x) => (
            <i key={`${e.exerciseId}:${x.number}`} data-done={x.done || undefined} data-on={x.number === up || undefined} />
          ));
        })}
      </div>
      <div className="lgx-seg lgx-seg--ex" aria-hidden="true">
        {exercises.map((e) => {
          const done = e.sets.filter((s) => s.done).length;
          const pct = e.sets.length ? Math.round((100 * done) / e.sets.length) : 0;
          return (
            <i key={e.exerciseId} data-on={e.exerciseId === current || undefined} data-full={pct === 100 || undefined}>
              <b style={{ width: `${pct}%` }} />
            </i>
          );
        })}
      </div>
    </header>
  );
}

/* ───────────────────────────────────────────────────────── the exercises ── */

export function LogList({
  exercises,
  current,
  setsLogged,
  setsPlanned,
  volumeKg,
  skipped,
  onOpen,
  onAdd,
  pack,
}: {
  exercises: LogExerciseView[];
  current: string | null;
  setsLogged: number;
  setsPlanned: number;
  volumeKg: number;
  skipped: Set<string>;
  onOpen: (exerciseId: string) => void;
  onAdd: () => void;
  pack: React.ReactNode;
}) {
  return (
    <aside className="lgx-list" aria-label="Today's exercises">
      <p className="lgx-list__k" data-testid="set-summary">
        <b className="tnum">{setsLogged}</b> of {setsPlanned} sets
        {volumeKg > 0 ? <> · {volumeKg.toLocaleString('en-IN')} kg moved</> : null}
      </p>
      <ol className="lgx-list__l">
        {exercises.map((e) => {
          const done = e.sets.filter((s) => s.done).length;
          return (
            <li key={e.exerciseId}>
              <button
                type="button"
                className="lgx-li"
                aria-current={e.exerciseId === current ? 'step' : undefined}
                data-complete={e.complete || undefined}
                onClick={() => onOpen(e.exerciseId)}
              >
                <b>{e.name}</b>
                <span className="lgx-li__m">
                  <span className="lgx-dash" aria-hidden="true">
                    {e.sets.map((s) => (
                      <i
                        key={s.number}
                        data-done={s.done || undefined}
                        data-skip={(!s.done && skipped.has(draftKey(e.exerciseId, s.number))) || undefined}
                      />
                    ))}
                  </span>
                  <span className="tnum">
                    {e.complete ? 'Done' : done > 0 ? `${done} of ${e.sets.length} done` : listLine(e)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className="lgx-add" onClick={onAdd}>
        <span aria-hidden="true"><Plus size={13} /></span> Add an exercise
      </button>
      {pack ? <p className="lgx-list__ft">{pack}</p> : null}
    </aside>
  );
}

/* ─────────────────────────────────────────────────────── the set in focus ── */

export const HOW_HARD: { v: number; w?: string }[] = [{ v: 6, w: 'easy' }, { v: 7 }, { v: 8, w: 'hard' }, { v: 9 }, { v: 10, w: 'max' }];

export interface FocusHandlers {
  commit: (exerciseId: string, row: LogSetRow, values: Draft) => void;
  openSet: (exerciseId: string, n: number) => void;
  openSwap: (exerciseId: string) => void;
  openHistory: (exerciseId: string) => void;
  openInfo: (exerciseId: string) => void;
  addSlot: (exerciseId: string) => void;
  changeRest: (exerciseId: string) => void;
  removeExercise: (exerciseId: string) => void;
  skip: (exerciseId: string, row: LogSetRow) => void;
  unskip: (exerciseId: string, n: number) => void;
  removeSlot: (exerciseId: string) => void;
}

export function SetFocus({
  view,
  barbell,
  drafts,
  onDraft,
  busy,
  errors,
  skipped,
  next,
  handlers,
  nav,
  note,
  onPlates,
}: {
  /** The phone's exercise switcher: ‹ · *Exercise 1 of 6, tap for the list* · ›. */
  nav?: { index: number; total: number; onPrev: (() => void) | null; onNext: (() => void) | null; onList: () => void };
  /** A heads-up the history raises about today (the same movement a day or two ago). */
  note?: string | null;
  onPlates?: () => void;
  view: LogExerciseView;
  barbell: boolean;
  drafts: Record<string, Draft>;
  onDraft: (key: string, patch: Draft) => void;
  busy: Set<string>;
  errors: Record<string, string>;
  skipped: Set<string>;
  next: { name: string; onOpen: () => void } | null;
  handlers: FocusHandlers;
}) {
  const id = view.exerciseId;
  const isSkipped = (n: number) => skipped.has(draftKey(id, n));
  /* Which open set is up: the trainer's pick when it is still open, else the first one still to do. */
  /* Keyed by the card, so moving to another movement forgets it without an effect. */
  const [picked, setPicked] = useState<{ card: string; n: number } | null>(null);
  const open = view.sets.filter((s) => !s.done && !isSkipped(s.number));
  const active = open.find((s) => picked?.card === id && s.number === picked.n) ?? open[0] ?? null;

  const plan = planLine(view);

  return (
    <section className="lgx-main" aria-labelledby="lgx-ex">
      {nav ? (
        <div className="lgx-pick">
          <button type="button" className="lgx-pick__s" onClick={nav.onPrev ?? undefined} disabled={!nav.onPrev} aria-label="Previous exercise">‹</button>
          <button type="button" className="lgx-pick__m" onClick={nav.onList} aria-haspopup="dialog">
            <span>Exercise {nav.index} of {nav.total} · tap for the list</span>
            <b>{view.name}</b>
            <i aria-hidden="true">▾</i>
          </button>
          <button type="button" className="lgx-pick__s" onClick={nav.onNext ?? undefined} disabled={!nav.onNext} aria-label="Next exercise">›</button>
        </div>
      ) : null}
      <div className="lgx-ex">
        <div className="lgx-ex__t">
          <h2 id="lgx-ex">
            {view.name}
            <button type="button" className="lgx-info" onClick={() => handlers.openInfo(id)} aria-label={`About ${view.name}`} title="About this exercise">
              <InfoGlyph />
            </button>
          </h2>
          <p>
            {plan ? <>Plan: <b>{plan}</b></> : view.unplanned ? 'Added today' : 'No plan for this one'}
            {view.restSeconds ? <> · rest {clock(view.restSeconds)}</> : null}
            {view.swappedFrom ? <> · swapped from {view.swappedFrom}</> : null}
          </p>
        </div>
        <div className="lgx-ex__a">
          <Button variant="secondary" onClick={() => handlers.openSwap(id)}>
            <Swap /> Swap
          </Button>
          <RowMenu
            label={view.name}
            items={[
              { key: 'info', label: 'About this exercise', onSelect: () => handlers.openInfo(id) },
              { key: 'hist', label: 'Last sessions & PR', onSelect: () => handlers.openHistory(id) },
              { key: 'rest', label: 'Change the rest', onSelect: () => handlers.changeRest(id) },
              { key: 'remove', label: 'Remove from today', danger: true, onSelect: () => handlers.removeExercise(id) },
            ]}
          />
        </div>
      </div>

      {view.notes ? <p className="lgx-note">{view.notes}</p> : null}
      {note ? <p className="lgx-heads" role="note">{note}</p> : null}

      <ol className="lgx-sets">
        {view.sets.map((row) => {
          const key = draftKey(id, row.number);
          if (row.done) {
            const extras = [row.rpe != null ? `RPE ${trim(row.rpe)}` : null, row.note].filter(Boolean).join(' · ');
            return (
              <li key={row.number} data-set={row.number} data-state="done">
                <div className="lgx-done" data-pr={row.pr || undefined}>
                  <span className="lgx-done__n" aria-hidden="true"><Tick size={13} /></span>
                  <span className="lgx-done__k">Set {row.number}</span>
                  <b className="lgx-done__v">{row.said || offered(row, undefined)}</b>
                  {row.pr ? <span className="tag tag--ok">Best</span> : null}
                  {extras ? <span className="lgx-done__x">{extras}</span> : null}
                  <button type="button" className="lgx-link" onClick={() => handlers.openSet(id, row.number)}>
                    Edit<span className="sr-only"> set {row.number}</span>
                  </button>
                </div>
                {row.rpe == null && !row.note ? (
                  <button type="button" className="lgx-rpe" onClick={() => handlers.openSet(id, row.number)}>
                    <NoteGlyph /> + RPE and a note
                  </button>
                ) : null}
              </li>
            );
          }
          if (isSkipped(row.number)) {
            return (
              <li key={row.number} data-set={row.number} data-state="skipped">
                <div className="lgx-pend lgx-pend--skip">
                  <span className="lgx-pend__n">{row.number}</span>
                  <span>Skipped · stays not done</span>
                  <button type="button" className="lgx-link" onClick={() => handlers.unskip(id, row.number)}>Undo</button>
                </div>
              </li>
            );
          }
          if (active && row.number === active.number) {
            return (
              <li key={row.number} data-set={row.number} data-state="active">
                <ActiveSet
                  view={view}
                  row={row}
                  total={view.sets.length}
                  barbell={barbell}
                  draft={drafts[key]}
                  onDraft={(patch) => onDraft(key, patch)}
                  busy={busy.has(key)}
                  error={errors[key] ?? null}
                  onDone={(values) => handlers.commit(id, row, values)}
                  onSkip={() => handlers.skip(id, row)}
                  onMore={() => handlers.openSet(id, row.number)}
                  onRemoveSlot={!row.planSetId ? () => handlers.removeSlot(id) : undefined}
                  onPlates={onPlates}
                />
              </li>
            );
          }
          return (
            <li key={row.number} data-set={row.number} data-state="pending">
              <button type="button" className="lgx-pend" onClick={() => setPicked({ card: id, n: row.number })}>
                <span className="lgx-pend__n">{row.number}</span>
                <span className="lgx-pend__v">{offered(row, drafts[key]) || row.targetSaid || 'Nothing planned'}</span>
                <span className="lgx-pend__t">{row.previous ? `last ${row.previous.replace(' kg', '')}` : shortTarget(row)}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="lgx-foot">
        <button type="button" className="lgx-addset" onClick={() => handlers.addSlot(id)}>
          <Plus size={13} /> Add a set
        </button>
        {next ? (
          <Button variant="secondary" onClick={next.onOpen}>
            Next: {next.name} <span aria-hidden="true">→</span>
          </Button>
        ) : null}
      </div>
    </section>
  );
}

export function InfoGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r=".6" fill="currentColor" />
    </svg>
  );
}

function NoteGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h6" />
    </svg>
  );
}

function ActiveSet({
  view,
  row,
  total,
  barbell,
  draft,
  onDraft,
  busy,
  error,
  onDone,
  onSkip,
  onMore,
  onRemoveSlot,
  onPlates,
}: {
  /** The phone's *Plates?* — the plates card is a sheet there. */
  onPlates?: () => void;
  view: LogExerciseView;
  row: LogSetRow;
  total: number;
  barbell: boolean;
  draft: Draft | undefined;
  onDraft: (patch: Draft) => void;
  busy: boolean;
  error: string | null;
  /** What the boxes show, typed or offered — exactly what is written. */
  onDone: (values: Draft) => void;
  onSkip: () => void;
  onMore: () => void;
  onRemoveSlot?: () => void;
}) {
  const hasLoad = hasLoadBox(row.loadKind, row.effortKind);
  const loadShown = fieldValue(row, draft, 'load') || suggestion(row, 'load');
  /* A hold or a carry has no last-time number the box can take, so it offers the plan's — written only on *Done*. */
  const effortShown =
    fieldValue(row, draft, 'reps') || suggestion(row, 'reps') ||
    (row.target?.effort != null && !EFFORT[row.effortKind].repetitions ? effortText(row.effortKind, row.target.effort) : '');
  const rpe = draft?.rpe !== undefined ? draft.rpe : row.rpe != null ? String(row.rpe) : '';
  const L = LOAD[row.loadKind];
  const E = EFFORT[row.effortKind];
  const step = L.step;
  const loadHint: React.ReactNode = L.kilograms ? (
    <>± {trim(step)} kg{barbell ? <span className="lgx-step__plate"> · {trim(step / 2)} kg plate each side</span> : null}</>
  ) : L.unit ? `± ${trim(step)} ${L.unit}` : `± ${trim(step)}`;
  const target = row.target?.effort != null ? (E.timer ? clock(row.target.effort) : trim(row.target.effort)) : view.targetReps != null && E.repetitions ? String(view.targetReps) : null;
  const effortLabel = E.repetitions ? 'Reps' : effortHead(row.effortKind) + (E.timer ? ' · m:ss' : E.unit ? ` · ${E.unit}` : '');
  const loadLabel = L.kilograms ? 'Weight · kg' : loadHead(row.loadKind);

  const done = () =>
    onDone({ ...draft, ...(hasLoad && loadShown ? { load: loadShown } : {}), ...(effortShown ? { reps: effortShown } : {}) });
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      done();
    }
  };

  return (
    <div className="lgx-on" aria-busy={busy || undefined}>
      <div className="lgx-on__hd">
        <span className="lgx-on__n">{row.number}</span>
        <b>Set {row.number} of {total}</b>
        {!row.planned ? <span className="tag">Extra</span> : null}
        <span className="lgx-on__last">
          {row.previous ? <><span className="lgx-on__lastk">Last time:</span><span className="lgx-on__lastp">last</span> <b>{row.previous.replace(' kg', '')}</b></> : 'First time on this one'}
        </span>
      </div>

      <div className="lgx-steps" data-one={!hasLoad || undefined}>
        {hasLoad ? (
          <Stepper
            label={loadLabel}
            value={loadShown}
            offered={fieldValue(row, draft, 'load') === ''}
            inputMode={L.inputMode}
            hint={loadHint}
            onKey={onKey}
            onChange={(v) => onDraft({ load: v })}
            onStep={(sign) => onDraft({ load: stepLoad(row.loadKind, loadShown, sign) })}
            side={barbell && onPlates ? <button type="button" className="lgx-plateq" onClick={onPlates}>Plates?</button> : null}
          />
        ) : null}
        <Stepper
          label={effortLabel}
          value={effortShown}
          offered={fieldValue(row, draft, 'reps') === ''}
          inputMode={E.timer ? 'text' : E.inputMode}
          hint={target ? `target ${target}` : row.loadKind === 'bodyweight' ? 'bodyweight' : ' '}
          onKey={onKey}
          onChange={(v) => onDraft({ reps: v })}
          onStep={(sign) => onDraft({ reps: stepEffort(row.effortKind, effortShown, sign) })}
          sub={target ? <> · target {target}</> : null}
        />
      </div>

      <div className="lgx-hard" role="group" aria-label="How hard was it, RPE">
        <span className="lgx-hard__k">How hard? <small>optional</small></span>
        {HOW_HARD.map((h) => (
          <button
            key={h.v}
            type="button"
            className="lgx-hard__b"
            aria-pressed={rpe === String(h.v)}
            onClick={() => onDraft({ rpe: rpe === String(h.v) ? '' : String(h.v) })}
          >
            <b>{h.v}</b>
            {h.w ? <small>{h.w}</small> : null}
          </button>
        ))}
        <button type="button" className="lgx-link lgx-hard__more" onClick={onMore}>Note</button>
      </div>

      {error ? <p className="lgx-err" role="alert">{error}</p> : null}

      <div className="lgx-on__a">
        <button type="button" className="lgx-go" onClick={done} disabled={busy}>
          <span className="lgx-go__i" aria-hidden="true"><Tick size={13} /></span>
          Done · set {row.number}
        </button>
        {onRemoveSlot ? (
          <button type="button" className="lgx-skip" onClick={onRemoveSlot}>Remove</button>
        ) : (
          <button type="button" className="lgx-skip" onClick={onSkip}>Skip</button>
        )}
      </div>
    </div>
  );
}

export function Stepper({
  label,
  value,
  offered,
  inputMode,
  hint,
  onChange,
  onStep,
  onKey,
  side,
  sub,
}: {
  label: string;
  value: string;
  /** The number shown is last time's (or the plan's), not typed: drawn quieter until it is touched. */
  offered: boolean;
  inputMode: 'decimal' | 'numeric' | 'text';
  hint: React.ReactNode;
  onChange: (v: string) => void;
  onStep: (sign: 1 | -1) => void;
  onKey: (e: React.KeyboardEvent) => void;
  /** Beside the label, on the right (the phone's *Plates?*). */
  side?: React.ReactNode;
  /** After the label on a phone, where the hint under the box is hidden: ` · target 10`. */
  sub?: React.ReactNode;
}) {
  return (
    <div className="lgx-step">
      <span className="lgx-step__hd">
        <span className="lgx-step__k">{label}{sub ? <small className="lgx-step__sub">{sub}</small> : null}</span>
        {side}
      </span>
      <span className="lgx-step__box">
        <button type="button" aria-label={`${label} down`} onClick={() => onStep(-1)}>−</button>
        <input
          className="tnum"
          value={value}
          inputMode={inputMode}
          data-offered={offered || undefined}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKey}
          onFocus={(e) => e.target.select()}
          aria-label={label}
        />
        <button type="button" aria-label={`${label} up`} onClick={() => onStep(1)}>+</button>
      </span>
      <span className="lgx-step__h">{hint}</span>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────── the rest ── */

export function RestCard({
  rest,
  restSeconds,
  upNext,
  onAdjust,
  onGo,
  onChange,
}: {
  rest: { total: number; remaining: number; over: boolean } | null;
  /** The movement in focus's rest, for the clock at rest. */
  restSeconds: number | null;
  upNext: string | null;
  onAdjust: (delta: number) => void;
  onGo: () => void;
  onChange: () => void;
}) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const frac = rest ? (rest.total > 0 ? Math.max(0, Math.min(1, rest.remaining / rest.total)) : 0) : 1;
  const state = rest ? (rest.over ? 'over' : 'run') : 'idle';
  return (
    <section className="lgx-rest" data-state={state} aria-label="Rest">
      <p className="lgx-rest__k" role="status">
        {state === 'run' ? 'Resting' : state === 'over' ? 'Rest over' : 'Rest'}
      </p>
      <div className="lgx-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r={R} className="lgx-ring__bg" />
          <circle cx="60" cy="60" r={R} className="lgx-ring__fg" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
        </svg>
        <div className="lgx-ring__t" role={rest ? 'timer' : undefined}>
          <b className="tnum">{rest ? clock(rest.remaining) : restSeconds ? clock(restSeconds) : '—'}</b>
          <span>{rest ? `of ${clock(rest.total)}` : restSeconds ? 'after each set' : 'no rest set'}</span>
        </div>
      </div>
      {rest ? (
        <div className="lgx-rest__a">
          <button type="button" onClick={() => onAdjust(-15)}>−15s</button>
          <button type="button" onClick={() => onAdjust(30)}>+30s</button>
          <button type="button" className="lgx-rest__go" onClick={onGo}>Go</button>
        </div>
      ) : (
        <div className="lgx-rest__a lgx-rest__a--idle">
          <button type="button" onClick={onChange}>{restSeconds ? 'Change the rest' : 'Set a rest'}</button>
        </div>
      )}
      <p className="lgx-rest__s">
        {rest ? (upNext ? <>Up next: {upNext}</> : 'That was the last set of this one.') : restSeconds ? 'Starts when a set is done' : 'Nothing will count down between sets'}
      </p>
    </section>
  );
}

/* ──────────────────────────────────────────────────────────── the plates ── */

const PLATE_TONE: Record<string, string> = { '25': 'r', '20': 'b', '15': 'y', '10': 'g', '5': 'w', '2.5': 'k', '1.25': 's' };

export function PlatesCard({ load }: { load: number }) {
  const split = plateSplit(load);
  return (
    <section className="lgx-card lgx-plates" aria-label={`Plates for ${trim(load)} kg`}>
      <div className="lgx-card__hd">
        <h3>Plates for {trim(load)} kg</h3>
        <span>{BAR} kg bar · each side</span>
      </div>
      {split === null ? (
        <p className="small">{load < BAR ? 'Lighter than the bar.' : 'Not a split standard plates make.'}</p>
      ) : split.length === 0 ? (
        <p className="small">The bar on its own.</p>
      ) : (
        <>
          <div className="lgx-bar" aria-hidden="true">
            <i className="lgx-bar__sleeve" />
            <i className="lgx-bar__collar" />
            {split.map((p, i) => (
              <i key={i} className="lgx-plate" data-t={PLATE_TONE[String(p)]} style={{ height: `${18 + (p / 25) * 34}px` }} />
            ))}
            <i className="lgx-bar__end" />
          </div>
          <p className="lgx-plates__s tnum">{split.map(trim).join(' + ')} each side</p>
        </>
      )}
    </section>
  );
}

/* ────────────────────────────────────────────────────────── the recent few ── */

export function RecentCard({
  name,
  href,
  sessions,
  todayVolume,
}: {
  name: string;
  href: string;
  /** Oldest last, as the timeline gives them; today's excluded. */
  sessions: HistorySession[];
  todayVolume: number;
}) {
  const shown = sessions.slice(0, 4);
  const bars = [...shown].reverse().map((s) => ({ k: s.workoutId, v: s.volumeKg, today: false }));
  bars.push({ k: 'today', v: todayVolume, today: true });
  const max = Math.max(1, ...bars.map((b) => b.v));
  return (
    <section className="lgx-card lgx-recent" aria-label={`${name}, recent`}>
      <div className="lgx-card__hd">
        <h3>{name}, recent</h3>
        <Link href={href}>All</Link>
      </div>
      {shown.length === 0 ? (
        <p className="small">Nothing before today. A first log is the number to beat.</p>
      ) : (
        <>
          {bars.some((b) => b.v > 0) ? <div className="lgx-bars" aria-hidden="true">
            {bars.map((b) => (
              <i key={b.k} data-today={b.today || undefined} style={{ height: `${Math.max(4, (b.v / max) * 100)}%` }} />
            ))}
          </div> : null}
          <ul className="lgx-recent__l">
            {shown.slice(0, 3).map((s) => (
              <li key={s.workoutId}>
                <span className="lgx-recent__d">
                  {s.label}
                  <span className="tnum">{s.volumeKg ? `${s.volumeKg.toLocaleString('en-IN')} kg` : ''}</span>
                </span>
                <span className="lgx-recent__s tnum">{foldSets(s)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/* ──────────────────────────────────────────────────── a sheet, on a phone ── */

/** A bottom sheet for the phone's list, plates and rest. Escape and the scrim close it. */
export function PhoneSheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="scrim scrim--top lgx-sheet__scrim" onClick={onClose} aria-hidden="true" />
      <div className="lgx-sheet" role="dialog" aria-modal="true" aria-label={label}>
        <div className="lgx-sheet__hd">
          <b>{label}</b>
          <button type="button" className="setp__x" onClick={onClose} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="lgx-sheet__b">{children}</div>
      </div>
    </>
  );
}
