'use client';

import { useEffect, useRef, useState } from 'react';

import type { LogExerciseViewX as LogExerciseView, LogSetRowX as LogSetRow } from '@/lib/sessionlog/select';
import { EFFORT, LOAD } from '@/lib/sessionlog/kinds';
import { effortHead, effortText, hasLoadBox, loadHead, loadText, parseEffort, parseLoad, stepEffort, stepLoad } from './kindfields';
import { HOW_HARD, Stepper } from './Focus';
import { suggestion, type Draft } from './SetGrid';
import { Trash } from './Icons';
import { useDismiss } from '@/lib/ui/dismiss';
import { usePhone } from '@/lib/ui/phone';
import { ScreenSheet } from '@/web-components/ui/ScreenSheet';
import { Button } from '@/web-components/ui/Button';
import { Tag } from '@/web-components/ui/Tag';

/**
 * FRAME 1b — ONE SET, IN FULL.
 *
 * RPE and a note: the two things the row has no width for on a phone and no
 * competitor asks for. They are what the trainer knows and the client's own app
 * never records — and the note is the one thing TrueCoach does better than
 * anybody, a comment on a single set, which it then puts in an inbox. This puts
 * it two lines under its own row in the table, read next week with the same set
 * in front of you.
 *
 * **A panel and not a modal**, which is `webapp.css`'s own rule for the two: the
 * row it is about stays on screen behind it, and a 26% scrim keeps the grid at
 * 6.4:1 rather than the 1.8:1 a modal scrim measured. A payment is decided while
 * looking at the payments list; a set is corrected while looking at the set.
 *
 * **Delete goes straight through.** §09: *undo after, never confirm before* —
 * a trainer logs twenty sets a session and twenty confirmations is a different
 * app. The undo lives in the console, for `UNDO_SECONDS`. The one place a
 * confirm survives on this screen is discarding a whole session, which is not
 * reversible.
 */
export function SetPanel({
  view,
  row,
  onSave,
  onDelete,
  onClose,
  busy,
  message,
  skipped = false,
  onSkip,
  onUnskip,
  onRemoveSlot,
  draft,
  clientFirst,
}: {
  view: LogExerciseView;
  row: LogSetRow;
  /** What the set card already holds for this set, so the panel opens on the same numbers. */
  draft?: Draft;
  clientFirst: string;
  onSave: (values: { load: number | null; effort: number | null; rpe: number | null; notes: string | null }) => void;
  onDelete: () => void;
  onClose: () => void;
  busy: boolean;
  message: string | null;
  /** Skipped in this tab (see `Console`'s *a skipped set*). */
  skipped?: boolean;
  onSkip?: () => void;
  onUnskip?: () => void;
  /** Given only for an extra slot nobody has logged. */
  onRemoveSlot?: () => void;
}) {
  /* The boxes open on what is logged — else on what the set card shows: typed, or offered (last time's numbers,
     else the plan's), so a note on a set still to do does not start from empty boxes. */
  const offeredEffort =
    suggestion(row, 'reps') ||
    (row.target?.effort != null && !EFFORT[row.effortKind].repetitions ? effortText(row.effortKind, row.target.effort) : '');
  const [load, setLoad] = useState(row.done ? loadText(row.loadValue) : draft?.load ?? suggestion(row, 'load'));
  const [reps, setReps] = useState(row.done ? effortText(row.effortKind, row.effortValue) : draft?.reps ?? offeredEffort);
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const loadBox = hasLoadBox(row.loadKind, row.effortKind);
  const [rpe, setRpe] = useState<number | null>(row.rpe ?? (draft?.rpe ? Number(draft.rpe) : null));
  const [note, setNote] = useState(row.note ?? '');
  const phone = usePhone();

  /* Not on a phone (21 Nov 2026): a focused field raises the keyboard over the RPE and the note —
     the two things the set number is tapped for — before the trainer has seen the sheet. */
  const first = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (phone) return;
    first.current?.querySelector('input')?.focus();
    // Once, on arrival; `phone` does not change while the panel is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Every way out goes through `dismiss` so the panel leaves the way it
     arrived — `lib/ui/dismiss.ts`. `onClose` is the unmount at the end of it. */
  const { closing, dismiss, dismissThen, ref: panelRef } = useDismiss<HTMLDivElement>(onClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dismiss]);

  const save = () => {
              // Each box is read as its own kind's number (`1:30` is a time, `70` a percentage); a box that
              // cannot be one is said in a sentence here and nothing is sent.
              const l = loadBox ? parseLoad(row.loadKind, load) : ({ ok: true, value: null } as const);
              const e = parseEffort(row.effortKind, reps);
              const bad = [l, e].find((p) => !p.ok);
              if (bad && !bad.ok) { setLocalMessage(bad.message); return; }
              setLocalMessage(null);
              onSave({
                load: l.ok ? l.value : null,
                effort: e.ok ? e.value : null,
                rpe,
                notes: note.trim() || null,
              });
  };

  const saveButton = (size?: 'sm') => (
    <Button variant="primary" size={size} disabled={busy} onClick={save}>
      {busy ? 'Saving…' : size ? 'Save' : 'Save the set'}
    </Button>
  );

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
  };
  const addNote = (words: string) =>
    setNote((held) => (held.trim() ? `${held.trim().replace(/[.,;]$/, '')}, ${words.toLowerCase()}` : words));
  const L = LOAD[row.loadKind];
  const E = EFFORT[row.effortKind];

  const body = (
    <>
          <p className="setp__last">
            {row.previous ? <>Last time: <b>{row.previous.replace(' kg', '')}</b></> : 'First time on this one'}
            {row.targetSaid ? <span> · plan {row.targetSaid}</span> : null}
          </p>
          <div className="lgx-steps setp__steps" data-one={!loadBox || undefined} ref={first}>
            {loadBox ? (
              <Stepper
                label={L.kilograms ? 'Weight · kg' : loadHead(row.loadKind)}
                value={load}
                offered={false}
                inputMode={L.inputMode}
                hint=""
                onKey={onKey}
                onChange={setLoad}
                onStep={(sign) => setLoad(stepLoad(row.loadKind, load, sign))}
              />
            ) : null}
            <Stepper
              label={E.repetitions ? 'Reps' : effortHead(row.effortKind) + (E.timer ? ' · m:ss' : E.unit ? ` · ${E.unit}` : '')}
              value={reps}
              offered={false}
              inputMode={E.timer ? 'text' : E.inputMode}
              hint=""
              onKey={onKey}
              onChange={setReps}
              onStep={(sign) => setReps(stepEffort(row.effortKind, reps, sign))}
            />
          </div>

          <p className="setp__k">Effort · RPE</p>
          <div className="setp__rpe" role="group" aria-label="Effort, RPE">
            {HOW_HARD.map((h) => (
              <button
                key={h.v}
                type="button"
                className="lgx-hard__b"
                aria-pressed={rpe === h.v}
                onClick={() => setRpe(rpe === h.v ? null : h.v)}
              >
                <b>{h.v}</b>
                {h.w ? <small>{h.w}</small> : null}
              </button>
            ))}
          </div>
          <p className="setp__h">Optional. How many more reps could {clientFirst} have done? 10 is none.</p>

          <p className="setp__k"><label htmlFor="set-note">Note on this set</label></p>
          <textarea
            id="set-note"
            className="setp__note"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="setp__chips" role="group" aria-label="Add to the note">
            {quickNotes(view.name).map((w) => (
              <button key={w} type="button" onClick={() => addNote(w)}>+ {w}</button>
            ))}
          </div>
          <p className="setp__h">Shows under this set next time you log {view.name.toLowerCase()}, right where you need it.</p>

          {localMessage ?? message ? (
            <p className="msg msg--err" style={{ marginTop: 14 }} role="alert">{localMessage ?? message}</p>
          ) : null}

          {/* ── WHAT CAN BE DONE TO THIS SET (21 Nov 2026) ────────────────────────
              It depends on what the set IS, and only one sentence is drawn:
              · logged → *Delete this set* (un-logs a planned set, deletes an extra one; Undo after);
              · planned, not done → *Skip this set* (this tab only: it stays not done on the server,
                the way an unticked set is in Strong or Hevy — and *Log set* moves past it);
              · skipped → *Undo the skip*;
              · an extra slot nobody logged → *Remove this slot*. */}
          <div className="setp__act">
            {row.done ? (
              <>
                <Button
                  variant="ghost"
                  style={{ color: 'var(--tx-danger)' }}
                  /* Delete closes the panel in `Console` the moment it is pressed,
                     so it leaves through the same wait as Cancel. Save does NOT —
                     it is async and can come back with a message and stay open, so
                     wrapping it would dismiss a panel that failed. */
                  onClick={() => dismissThen(onDelete)}
                  disabled={busy || !row.setId}
                >
                  <Trash /> Delete this set
                </Button>
                <p className="setp__h">No &ldquo;are you sure&rdquo;: you can undo it right after.</p>
              </>
            ) : onRemoveSlot ? (
              <>
                <Button variant="ghost" onClick={() => dismissThen(onRemoveSlot)}>
                  <Trash /> Remove this slot
                </Button>
                <p className="setp__h">
                  An extra set nobody has logged. Taking it back writes nothing.
                </p>
              </>
            ) : skipped ? (
              <>
                <Button variant="ghost" onClick={() => onUnskip && dismissThen(onUnskip)}>
                  Undo the skip
                </Button>
                <p className="setp__h">
                  It goes back to being the next set to log.
                </p>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => onSkip && dismissThen(onSkip)} disabled={!onSkip}>
                  Skip this set
                </Button>
                <p className="setp__h">
                  The client did not do it. It stays not done, and the next set comes up.
                </p>
              </>
            )}
          </div>
    </>
  );

  /* ── ON A PHONE, A SCREEN AND NOT A SIDE PANEL (21 Nov 2026, from a screenshot) ──
     A 380px panel on a 390px phone is a full screen pretending to be a side pane,
     with a foot of two buttons and a scroller inside the page's. The other phone
     editors' answer: `c-screensheet`, the back chevron as Cancel and *Save* in the
     header. Escape still closes (the listener above); `dismiss` waits for the
     sheet's slide-out as it waited for the panel's. */
  if (phone) {
    return (
      <ScreenSheet
        title={<>{view.name} · set {row.number}</>}
        backLabel="Cancel"
        onBack={dismiss}
        action={saveButton('sm')}
        closing={closing}
        surfaceRef={panelRef}
      >
        {row.pr ? <Tag tone="pr" className="setp__pr">Record</Tag> : null}
        {body}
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
        style={{ width: 400 }}
        role="dialog"
        aria-label={`${view.name}, set ${row.number}`}
      >
        <div className="panel__hd setp__hd">
          <span className="panel__t">{view.name} · set {row.number}</span>
          {row.pr ? <Tag tone="pr">Record</Tag> : null}
          <button type="button" className="setp__x" onClick={dismiss} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="panel__body">{body}</div>

        <div className="panel__foot setp__foot">
          <button type="button" className="setp__cancel" onClick={dismiss}>Cancel</button>
          <button type="button" className="setp__save" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save the set'}</button>
        </div>
      </div>
    </>
  );
}

/**
 * A few words a trainer writes on a set again and again, one tap each, added to the note (never replacing it). A
 * squat or a lunge gets the knee and depth ones; everything gets the general ones. Plain words, nothing scored.
 */
function quickNotes(name: string): string[] {
  const n = name.toLowerCase();
  const out: string[] = [];
  if (/squat|lunge|split|step.?up|leg press/.test(n)) out.push('Knees caving', 'Great depth');
  else if (/deadlift|rdl|good morning|hinge|row/.test(n)) out.push('Back rounding', 'Good hinge');
  else if (/press|bench|push/.test(n)) out.push('Elbows flared', 'Good lockout');
  if (/deadlift|row|pull|curl|carry|hang/.test(n)) out.push('Grip gave out');
  out.push('Slow on the way up', 'Felt easy', 'Felt heavy');
  return out.slice(0, 6);
}
