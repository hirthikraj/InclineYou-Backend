'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/lib/toast/store';

import { stampDate } from '@/lib/log/log';
import type { ConsoleDataX } from '@/lib/sessionlog/api';
import {
  addExerciseRow, addSet, exerciseLibrary, exerciseSearch, patchExerciseRow, patchSet, removeSet,
  swapExercise, swapExerciseRow,
  type SwapScope,
} from '@/lib/sessionlog/actions';
import { UNDO_SECONDS } from '@/lib/sessionlog/result';
import {
  applyExercise, applySetAdded, applySetDeleted, applySetWrite, buildConsoleView, buildTimelines, totalsOf,
  type LogExerciseViewX as LogExerciseView, type LogSetRowX as LogSetRow, libraryIdOf } from '@/lib/sessionlog/select';
import type { EffortKind, LoadKind, LogWire, SetPatch, SetWire } from '@/lib/sessionlog/wire';
import { AddPanel, type AddScope } from './AddPanel';
import { LogHead, LogList, PhoneSheet, PlatesCard, RecentCard, RestCard, SetFocus, clock as clockOf, isBarbell, planLine as planLineOf } from './Focus';
import { ExerciseSheet } from './ExerciseSheet';
import { HistorySheet, RecordCard } from './RecordCard';
import { FinishLog } from './FinishLog';
import { FromClient } from './FromClient';
import { Info, Tick, Warn } from './Icons';
import { hasLoadBox, tickNeedsNumber } from './kindfields';
import { draftKey, readDraft, type Draft } from './SetGrid';
import { LOAD, saySet } from '@/lib/sessionlog/kinds';
import { SetPanel } from './SetPanel';
import { SwapModal } from './SwapModal';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { Why } from '@/web-components/ui/Why';
import { newId } from '@/lib/ids';

/**
 * THE WORKOUT CONSOLE — THE DESK HALF OF A FLOOR SCREEN.
 *
 * Nothing here replaces the phone at the squat rack. A trainer is not carrying a
 * laptop to a rack, and the 56px thumb targets in the app exist because the
 * thumb is sweaty, the phone is on a rack and nobody is looking at the screen.
 * What the desk adds is three things the phone cannot do, and this screen is
 * arranged around them:
 *
 *   · **The history beside the entry.** Twelve weeks of top sets while you type
 *     today's load. On a 390px screen that is a different screen.
 *   · **Catching up a session logged on paper.** Four clients between six and
 *     nine, a notebook, and half an hour at nine — a keyboard beats a stepper by
 *     an order of magnitude for twelve sets.
 *   · **Correcting the past.** `/clients/:id/exercises/:exerciseId?edit=` is
 *     where that lives, and it is the reason this console exists.
 *
 * And one thing it must NOT do: become the place logging happens. The five
 * columns, the Previous column, the tick, the per-exercise rest and the four
 * verdicts are all the phone's design, ported.
 *
 * ── A MODE, NOT A TAB ───────────────────────────────────────────────────────
 *
 * On the phone the log takes the whole screen: no tab bar, no drawer, because
 * mid-session there is nowhere else to be. A browser has its own chrome and the
 * rail is how a trainer gets to the next client, so the console keeps the rail
 * and earns the same focus a different way — the strip pins four figures at the
 * top, the accelerator bar pins the shortcuts at the bottom, and nothing in
 * between competes with the grid.
 *
 * ── WHAT IS IN THE URL, AND WHAT IS NOT ─────────────────────────────────────
 *
 * *A place gets a URL, a moment does not.* A session is a place; an open set
 * panel is a moment — but **the exercise in focus is a place**, because a
 * trainer with a half-typed row and an accidental reload should land back on it.
 * So `?ex=` is in the URL and the drafts are not, which is the honest split: a
 * half-typed row survives a scroll and does not survive leaving the session.
 *
 * `?plus=` used to be there too, holding every card added to today's grid that
 * had no set in it yet — not because a card is a place, but because
 * `workout_exercise` had no REST route and the URL was the only thing that could
 * hold one. It is a row on the server now, so it survives a reload on any
 * device rather than in one tab.
 *
 * ── AND THERE IS NO SYNC CHROME ANYWHERE ────────────────────────────────────
 *
 * Frame 6a draws an offline banner, a six-row waiting card and an amber ring on
 * a set this machine wrote. **None of it is built.** The web half is online-only
 * (`AGENTS.md`, 23 Aug 2026): a tick is a `POST` and it either happened or it
 * did not, so a ring meaning "on this computer" could never be true. A failed
 * write is reported in the row that failed, which is a stronger promise than a
 * pill in a corner.
 */

const REST_CHOICES = [30, 45, 60, 90, 120, 180];

/** A slot the trainer asked for that the plan did not. */
function withExtraSlots(view: LogExerciseView, extra: number): LogExerciseView {
  if (extra <= 0) return view;
  const sets = [...view.sets];
  const from = sets.length;
  for (let i = 1; i <= extra; i += 1) {
    const previous = sets[from - 1];
    sets.push({
      number: from + i,
      setId: null,
      previous: previous?.previous ?? null,
      previousLoad: previous?.previousLoad ?? null,
      previousReps: previous?.previousReps ?? null,
      load: '',
      reps: '',
      rpe: null,
      note: null,
      done: false,
      pr: false,
      /* A slot that exists only in this tab: no row behind it yet (`planSetId` null), so logging it
         ADDS a set, in the kinds the card is already counted in. */
      planSetId: null,
      loadKind: view.loadKind,
      effortKind: view.effortKind,
      planned: false,
      target: null,
      loadValue: null,
      effortValue: null,
      doneAt: null,
      said: '',
      targetSaid: '',
    });
  }
  return { ...view, sets, complete: false };
}

/**
 * A rest that is running.
 *
 * `endsAt` is wall-clock, not a decrementing counter, for the reason the phone
 * keeps it that way (`app/src/screens/main/log/LogScreen.tsx`): a browser
 * throttles `setInterval` in a background tab, and a trainer who switches to
 * WhatsApp for forty seconds must come back to a clock that spent them. A
 * counter would come back owing the time. This one is derived from the clock
 * every tick, so it is right on arrival rather than right eventually.
 */
interface Rest {
  exerciseId: string;
  /** What it started at — the bar's denominator. */
  total: number;
  /** Epoch ms. */
  endsAt: number;
  /**
   * It ran out, and the trainer has not answered it yet.
   *
   * The rest used to vanish at zero, which is what the phone does — and on a
   * phone that is right, because the phone is in your hand and you were
   * watching it. At a desk the trainer is looking at the client, and a clock
   * that deletes itself the moment it matters tells nobody anything. So zero
   * is a STATE, not an ending: the strip says the rest is over and which set
   * is up, and stays saying it until the next tick replaces it or the trainer
   * clears it.
   */
  over: boolean;
}

interface Deleted {
  exerciseId: string;
  setNumber: number;
  /** What the set held, in its own kinds — Undo writes exactly this back. */
  loadValue: number | null;
  effortValue: number | null;
  rpe: number | null;
  notes: string | null;
  /** A planned set is un-logged (the slot stays); an extra one is deleted (the row goes). Undo reverses whichever. */
  planned: boolean;
  planSetId: string | null;
  sxId: string;
  loadKind: LoadKind;
  effortKind: EffortKind;
  at: number;
}

/** One set's row in the log, found by id — what an optimistic write snapshots and a failed one restores. */
function findSet(log: LogWire, id: string): SetWire | undefined {
  for (const e of log.exercises) {
    const hit = e.sets.find((s) => s.id === id);
    if (hit) return hit;
  }
  return undefined;
}

/** Swap one set row in place and take the totals from the sets — the same definitions the server's aggregate uses. */
function putSet(log: LogWire, id: string, next: SetWire): LogWire {
  const exercises = log.exercises.map((e) =>
    e.sets.some((s) => s.id === id) ? { ...e, sets: e.sets.map((s) => (s.id === id ? next : s)) } : e,
  );
  return { ...log, exercises, totals: totalsOf(exercises) };
}

export function Console({ data }: { data: ConsoleDataX }) {
  const params = useSearchParams();

  /* ── THE LOG LIVES IN THIS TAB, AND A WRITE UPDATES IT IN PLACE ───────────────────
     The page read the log once (`data.state`); every write below answers a small body
     — the row, the totals — and is merged into this copy, and the view is rebuilt from
     it by the same adapter that built the first one. Nothing here re-reads the page
     after a write: a tap is one request, and the screen does not wait for a second.

     `logRef` is the copy a write reads, and `update` is the only thing that changes it,
     synchronously — so two answers arriving out of order each merge into the LATEST log
     rather than into the one their request started from, which is what makes a fast
     second tap safe. The state beside it is only what React renders. */
  const sessionId = data.routeId;
  const logRef = useRef<LogWire>(data.state.log);
  const [log, setLogState] = useState<LogWire>(data.state.log);
  const update = useCallback((fn: (l: LogWire) => LogWire) => {
    const next = fn(logRef.current);
    logRef.current = next;
    setLogState(next);
  }, []);
  /* A rest chosen this session, for a card whose planned sets are all done: the server changes the
     rest of the sets still to do, and there are none, so the strip would keep saying the old one. */
  const [restLocal, setRestLocal] = useState<Record<string, number>>({});

  const history = data.state.history;
  const ctx = data.state.ctx;
  const view = useMemo(() => buildConsoleView(log, history, ctx) ?? data.view, [log, history, ctx, data.view]);
  const timelines = useMemo(() => buildTimelines(log, history, ctx), [log, history, ctx]);
  /* ── A CARD IS A SESSION ROW, NOT A LIBRARY EXERCISE (21 Nov 2026) ───────────
     A session can hold the same movement twice — a plank mid-session and another
     added at the end — and this screen keyed every card by the LIBRARY id: the chip
     rail's React key, `?ex=`, the drafts, the extra slots, the rest. Two planks were
     one card (React warned of a duplicate key, and tapping the second opened the
     first). So inside the console `exerciseId` is the card's own `session_exercise`
     id, which is what every identity use here already meant, and `libraryId` keeps
     the movement for the uses that genuinely mean the movement: its history, its
     records, the swap's *from*, and the add panel's *already on the card*. */
  const exercises = useMemo(
    () =>
      view.exercises.map((e) => {
        const card = e.sxId || e.exerciseId;
        return {
          ...e,
          ...(restLocal[card] ? { restSeconds: restLocal[card] } : {}),
          exerciseId: card,
          // The old model's key for a SECOND card of a movement is `<id>~<position>` (`cardKeyOf`).
          libraryId: libraryIdOf(e.exerciseId),
        };
      }),
    [view.exercises, restLocal],
  );

  /* `?ex=` names a card; an address written before 21 Nov names the movement, and still opens its first card. */
  const asked = params.get('ex');
  const current =
    (asked && (exercises.find((e) => e.exerciseId === asked) ?? exercises.find((e) => e.libraryId === asked))?.exerciseId) ||
    (exercises.find((e) => !e.complete)?.exerciseId ?? exercises[0]?.exerciseId ?? null);

  const open = exercises.find((e) => e.exerciseId === current) ?? null;

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  /* The same keys, readable synchronously: a second Enter or tap on a set whose write is still in
     flight is ignored rather than queued, so a set is never written twice or answered out of order. */
  const inflight = useRef<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<Record<string, number>>({});
  /* ── A SKIPPED SET (21 Nov 2026) ───────────────────────────────────────────
     A set the client did not do, said so by the trainer. Kept in THIS TAB only, the
     way Strong and Hevy treat an unticked set: nothing is written, the set stays
     *not done* on the server (which is exactly what a skip is there), and a reload
     simply shows it as not done again. What it changes is the screen: the one-press
     *Log set* moves past it, and a movement whose remaining sets are all logged or
     skipped counts as finished for the move to the next one. Keyed like a draft. */
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  /** Sets of a card still to do: not logged and not skipped (one set may be left out — the one just logged). */
  const openCount = useCallback(
    (e: LogExerciseView, except: number | null = null, held: Set<string> = skipped) =>
      e.sets.filter((x) => !x.done && x.number !== except && !held.has(draftKey(e.exerciseId, x.number))).length,
    [skipped],
  );
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const [restFor, setRestFor] = useState<string | null>(null);
  const [rest, setRunningRest] = useState<Rest | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [panelMessage, setPanelMessage] = useState<string | null>(null);
  const [swapping, setSwapping] = useState(false);
  /* The add and swap panels search the WHOLE library (their chips and their count are over it), so it is
     fetched once, here, after the console is up — never by the page. Until it arrives they hold the first
     page and ask the server as the trainer types. */
  const [library, setLibrary] = useState(data.library);
  const [libraryComplete, setLibraryComplete] = useState(false);
  const searchLibrary = useCallback(async (q: string) => {
    const res = await exerciseSearch(q);
    return res.ok ? res.data : [];
  }, []);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const { show } = useToast();

  /* ── THE SCREEN STAYS ON (21 Nov 2026) ───────────────────────────────────
     A trainer puts the phone down between sets, and a phone that sleeps in the
     ninety seconds of a rest is a passcode before every set. The Screen Wake Lock
     API, only while the log is open, asked again when the tab comes back (the
     browser drops the lock whenever the page is hidden). Where it is not
     supported, or refused, nothing happens and nothing is said. */
  useEffect(() => {
    if (view.endedAt) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const ask = async () => {
      try {
        const next = (await navigator.wakeLock?.request('screen')) ?? null;
        if (alive) lock = next;
        else void next?.release();
      } catch {
        /* refused (battery saver, permissions) — the phone sleeps as it always did */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    void ask();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, [view.endedAt]);

  /* ── the rest clock ─────────────────────────────────────────────────────
     One interval, and only while a rest is actually running — an idle console
     with twelve tabs behind it does not get a heartbeat it has no use for.

     It ticks at 250ms rather than 1000 and reads `Date.now()` each time, which
     is two things: a `+15` shows in the digits at once instead of up to a
     second later, and a tab that was throttled catches up on its first tick
     back rather than counting the missed seconds out one by one. */
  useEffect(() => {
    if (!rest || rest.over) return;
    const tick = () => {
      const left = Math.max(0, Math.round((rest.endsAt - Date.now()) / 1000));
      setRemaining(left);
      // Zero flips the state, which re-runs this effect and lets it return
      // early — so the interval stops the moment there is nothing to count.
      if (left === 0) {
        /* Rest over, felt as well as seen: the trainer is watching the client, not the phone. */
        navigator.vibrate?.([180, 90, 180]);
        setRunningRest((r) => (r && !r.over ? { ...r, over: true } : r));
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [rest]);

  /**
   * Rest starts on the tick, and only on a tick that logged something new.
   *
   * Editing set 2 at nine in the evening — the catch-up case this console
   * exists for — must not start a 90-second clock for a set that was lifted
   * three hours ago. `commit` calls this only where `logSet` ran, never where
   * `updateSet` did.
   *
   * An exercise with no rest set starts nothing, and the strip goes on saying
   * so. That is the phone's rule (`LogScreen.tsx` · `startRest`) and the honest
   * one: the trainer has not told us how long, and 60 seconds is a guess we
   * would then have to defend.
   */
  const startRest = useCallback((exercise: LogExerciseView | undefined) => {
    if (!exercise?.restSeconds) return;
    setRemaining(exercise.restSeconds);
    setRunningRest({
      exerciseId: exercise.exerciseId,
      total: exercise.restSeconds,
      endsAt: Date.now() + exercise.restSeconds * 1000,
      over: false,
    });
  }, []);

  /**
   * −15 / +15, which is the control the rest clock is actually used with.
   *
   * The seconds move the end, not a counter, so the arithmetic stays in one
   * unit. Taking it below now is a skip and is allowed to be: the trainer
   * pressed −15 twice because the client is already back under the bar.
   */
  const adjustRest = useCallback((delta: number) => {
    setRunningRest((r) => {
      if (!r) return r;
      /* Asking for more once it is over means fifteen seconds from NOW. The
         end is already in the past and going further into it while the note
         sits on screen, so adding to it would buy a few seconds or none
         depending on how long the trainer took to press. */
      const endsAt = (r.over ? Date.now() : r.endsAt) + delta * 1000;
      const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      setRemaining(left);
      return { ...r, endsAt, over: left === 0 };
    });
  }, []);

  /* ── the URL, written in one place ─────────────────────────────────────── */
  const go = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      const query = next.toString();
      /* `replaceState`, not `router.replace`: moving focus or opening a panel is not a reason to ask
         the server for the page again, and the log is already here. Next folds the call into
         `useSearchParams`, so everything that reads the URL still sees it. */
      window.history.replaceState(null, '', `/sessions/${data.routeId}/log${query ? `?${query}` : ''}`);
    },
    [params, data.routeId],
  );

  const mark = (key: string, on: boolean) => {
    if (on) inflight.current.add(key);
    else inflight.current.delete(key);
    setBusy((held) => {
      const next = new Set(held);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const say = (key: string, message: string | null) =>
    setErrors((held) => {
      const next = { ...held };
      if (message) next[key] = message;
      else delete next[key];
      return next;
    });

  /* ── one set ───────────────────────────────────────────────────────────── */

  /** The totals, from the sets — the definitions the server's aggregate uses — after a row was merged in. */
  const settle = (l: LogWire): LogWire => ({ ...l, totals: totalsOf(l.exercises) });

  /**
   * THE ONE PLACE A SET IS WRITTEN. A tick, Enter in a field and the panel's Save all end here.
   *
   * Which route it is follows what the slot IS, not what the trainer did:
   *   · a row that is already logged → a CORRECTION, `PATCH {values}`, `done_at` untouched;
   *   · a planned slot not yet logged → `PATCH {done: true, values}` — the values being what is typed
   *     or what the field offers (last time's numbers); with neither, NOTHING is written and the row
   *     says 'Put a number in the row before ticking it.' exactly as the original console did;
   *   · a slot with no row behind it (an extra one) → `POST …/sets`, in the kinds the card is in.
   *
   * The row is changed in place first and put back if the server says no, so the tick is as quick
   * as the screen has ever drawn it and a refusal still leaves nothing half-written on it.
   */
  const saveSet = useCallback(
    async (
      exerciseId: string,
      row: LogSetRow,
      input: { load: number | null; effort: number | null; rpe: number | null; notes?: string | null },
    ): Promise<
      | { ok: true; logged: boolean }
      | { ok: false; message: string; needsValue?: boolean }
    > => {
      const exercise = exercises.find((e) => e.exerciseId === exerciseId);
      if (!exercise) return { ok: false, message: 'That exercise is no longer on today’s card. Reload the session.' };
      const hasLoad = hasLoadBox(row.loadKind, row.effortKind);
      const nothing = input.load === null && input.effort === null;
      const NOTHING = 'Put a number in the row before ticking it.';

      if (row.planSetId) {
        const id = row.planSetId;
        const before = findSet(logRef.current, id);
        if (!before) return { ok: false, message: 'That set is no longer there. Reload the session.' };
        const wasDone = before.doneAt !== null;
        // The old console's rule, kept: a planned slot with nothing typed and no last-time numbers to
        // take is NOT written — the plan's own target is never silently logged by a tick.
        if (tickNeedsNumber(wasDone, { load: input.load, effort: input.effort })) return { ok: false, message: NOTHING };

        const body: SetPatch = {};
        if (wasDone) {
          if (hasLoad) body.loadValue = input.load;
          body.effortValue = input.effort;
          body.rpe = input.rpe;
        } else {
          body.done = true;
          if (input.load !== null) body.loadValue = input.load;
          if (input.effort !== null) body.effortValue = input.effort;
          if (input.rpe !== null) body.rpe = input.rpe;
        }
        if (input.notes !== undefined) body.notes = input.notes;

        update((l) =>
          putSet(l, id, {
            ...before,
            doneAt: wasDone ? before.doneAt : Date.now(),
            loadValue: wasDone ? (hasLoad ? input.load : before.loadValue) : input.load,
            effortValue: wasDone ? input.effort : input.effort,
            rpe: wasDone ? input.rpe : input.rpe,
            notes: input.notes !== undefined ? input.notes : before.notes,
          }),
        );
        const res = await patchSet(sessionId, id, body);
        if (!res.ok) {
          update((l) => putSet(l, id, before));
          return { ok: false, message: res.message, needsValue: res.needsValue };
        }
        update((l) => settle(applySetWrite(l, res.data)));
        return { ok: true, logged: !wasDone };
      }

      // No row behind this slot: it is an extra set.
      if (nothing) return { ok: false, message: NOTHING };
      const res = await addSet(sessionId, exercise.sxId, {
        id: newId(),
        ...(input.load !== null && hasLoad ? { loadValue: input.load } : {}),
        ...(input.effort !== null ? { effortValue: input.effort } : {}),
        ...(input.rpe !== null ? { rpe: input.rpe } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        done: true,
        loadKind: row.loadKind,
        effortKind: row.effortKind,
      });
      if (!res.ok) return { ok: false, message: res.message };
      update((l) => settle(applySetAdded(l, exercise.sxId, res.data)));
      // The slot this tab had imagined is a real row now, so it stops being counted as an extra one.
      setExtra((held) => ({ ...held, [exerciseId]: Math.max(0, (held[exerciseId] ?? 0) - 1) }));
      return { ok: true, logged: true };
    },
    [exercises, sessionId, update],
  );

  /* ── ON TO THE NEXT MOVEMENT (21 Nov 2026) ─────────────────────────────────
     A movement's last open set was just logged (or skipped): the card moves to the
     next one with a set still to do, and a toast says where it went with *Stay* to
     come back. The rest keeps running across the move. */
  const moveOn = useCallback(
    (exercise: LogExerciseView, held: Set<string> = skipped) => {
      const after = exercises.find((e) => e.exerciseId !== exercise.exerciseId && openCount(e, null, held) > 0);
      if (!after) return;
      go({ ex: after.exerciseId, set: null });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      show({
        tone: 'ok',
        variant: 'receipt',
        title: <>Next · {after.name}</>,
        body: <>{exercise.name} done.</>,
        action: { label: 'Stay', onClick: () => go({ ex: exercise.exerciseId, set: null }) },
      });
    },
    [skipped, exercises, openCount, go, show],
  );

  /* ── TAKING A MOVEMENT OUT OF TODAY (24 Nov 2026) ─────────────────────────
     An exercise added by mistake had no way off the card. The route always had it (`removed`
     hides the row; its sets stay and leave the totals), and the view kept removed rows "so the
     console can offer Undo" — the button was the missing half. Today's log only: the plan is
     never touched from here, and Undo puts the card back exactly as it was. */
  const removeCard = useCallback(
    (exerciseId: string) => {
      const card = exercises.find((e) => e.exerciseId === exerciseId);
      if (!card?.sxId) return;
      const sxId = card.sxId;
      void (async () => {
        const result = await patchExerciseRow(sessionId, sxId, { removed: true });
        if (!result.ok) {
          show({ tone: 'danger', title: <>{card.name} is still here</>, body: <>{result.message ?? 'That did not go through.'}</> });
          return;
        }
        update((l) => applyExercise(l, result.data));
        const after = exercises.find((e) => e.exerciseId !== exerciseId);
        go({ ex: after ? after.exerciseId : null, set: null });
        show({
          tone: 'neutral',
          variant: 'receipt',
          /* Ten seconds, not a receipt's five: a whole movement left the card, and a trainer
             mid-set may look up a beat late. */
          duration: 10_000,
          title: <>{card.name} removed</>,
          body: <>Taken out of today&rsquo;s log.{card.unplanned ? '' : ' The plan is unchanged.'}</>,
          action: {
            label: 'Undo',
            onClick: () => {
              void (async () => {
                const back = await patchExerciseRow(sessionId, sxId, { removed: false });
                if (!back.ok) return;
                update((l) => applyExercise(l, back.data));
                go({ ex: exerciseId, set: null });
              })();
            },
          },
        });
      })();
    },
    [exercises, sessionId, update, go, show],
  );

  const commit = useCallback(
    (exerciseId: string, row: LogSetRow, values: Draft) => {
      const key = draftKey(exerciseId, row.number);
      if (inflight.current.has(key)) return;
      const exercise = exercises.find((e) => e.exerciseId === exerciseId);
      const read = readDraft(row, values, true);

      // A box that is not that kind's number is said in the row, and nothing is sent.
      if (read.error) {
        say(key, read.error);
        return;
      }

      say(key, null);
      mark(key, true);
      void (async () => {
        const result = await saveSet(exerciseId, row, { load: read.load, effort: read.effort, rpe: read.rpe });
        mark(key, false);
        if (!result.ok) {
          /* A set with nothing to copy and nothing typed is not an error to read out: the panel opens
             so the numbers can be entered (R41's other half). */
          if (result.needsValue) {
            go({ ex: exerciseId, set: String(row.number) });
            return;
          }
          say(key, result.message);
          return;
        }
        setDrafts((held) => {
          const next = { ...held };
          delete next[key];
          return next;
        });
        /* A new set was logged, so the rest begins — not on an edit to one that already was. */
        if (result.logged) startRest(exercise);

        /* ── ON TO THE NEXT MOVEMENT (21 Nov 2026) ─────────────────────────
           The last open set of a movement was just logged: the card moves to the
           next one still to do, and a toast says where it went with *Stay* to come
           back. Only on a NEW set (a correction to a done one moves nothing), and
           not while the trainer has added extra slots here — they are still
           working this movement. The rest keeps running across the move. */
        if (result.logged && exercise && openCount(exercise, row.number) === 0 && !(extra[exerciseId] > 0)) {
          moveOn(exercise);
        }
      })();
    },
    [exercises, saveSet, go, startRest, extra, openCount, moveOn],
  );

  /* ── skip, un-skip, and an extra slot taken back ─────────────────────────── */
  const skip = useCallback(
    (exerciseId: string, row: LogSetRow) => {
      const key = draftKey(exerciseId, row.number);
      const next = new Set(skipped);
      next.add(key);
      setSkipped(next);
      const exercise = exercises.find((e) => e.exerciseId === exerciseId);
      show({
        tone: 'neutral',
        variant: 'receipt',
        title: <>Set {row.number} skipped</>,
        body: <>{exercise?.name ?? 'This set'} · it stays not done.</>,
        action: { label: 'Undo', onClick: () => setSkipped((held) => { const n = new Set(held); n.delete(key); return n; }) },
      });
      if (exercise && openCount(exercise, null, next) === 0 && !(extra[exerciseId] > 0)) moveOn(exercise, next);
    },
    [skipped, exercises, show, openCount, extra, moveOn],
  );
  const unskip = useCallback((exerciseId: string, n: number) => {
    setSkipped((held) => {
      const next = new Set(held);
      next.delete(draftKey(exerciseId, n));
      return next;
    });
  }, []);
  const removeSlot = useCallback((exerciseId: string) => {
    setExtra((held) => ({ ...held, [exerciseId]: Math.max(0, (held[exerciseId] ?? 0) - 1) }));
  }, []);

  const remove = useCallback(
    (exerciseId: string, row: LogSetRow) => {
      if (!row.setId || !row.planSetId) return;
      const key = draftKey(exerciseId, row.number);
      if (inflight.current.has(key)) return;
      const id = row.planSetId;
      const before = findSet(logRef.current, id);
      mark(key, true);
      void (async () => {
        let failure: string | null = null;
        if (row.planned) {
          /* A planned set is SKIPPED, never deleted: the values clear and the row stays, so
             "3 of 4 planned sets" is still true afterwards (R43). */
          if (before) update((l) => putSet(l, id, { ...before, doneAt: null, loadValue: null, effortValue: null, rpe: null }));
          const res = await patchSet(sessionId, id, { done: false });
          if (res.ok) update((l) => settle(applySetWrite(l, res.data)));
          else {
            if (before) update((l) => putSet(l, id, before));
            failure = res.message;
          }
        } else {
          // An extra set is deleted, and the grid gives its slot up.
          const res = await removeSet(sessionId, id);
          if (res.ok) update((l) => settle(applySetDeleted(l, id, res.data)));
          else failure = res.message;
        }
        mark(key, false);
        if (failure !== null) {
          say(key, failure);
          return;
        }
        // Un-ticking takes the rest with it. The set that started the clock
        // no longer exists, so neither does the reason to be counting.
        setRunningRest((r) => (r?.exerciseId === exerciseId ? null : r));
        // Undo after, never confirm before. The row is already gone from the
        // server; Undo writes it back rather than cancelling anything.
        setDeleted({
          exerciseId,
          setNumber: row.number,
          loadValue: before?.loadValue ?? row.loadValue,
          effortValue: before?.effortValue ?? row.effortValue,
          rpe: before?.rpe ?? row.rpe,
          notes: before?.notes ?? row.note,
          planned: row.planned,
          planSetId: id,
          sxId: exercises.find((e) => e.exerciseId === exerciseId)?.sxId ?? '',
          loadKind: row.loadKind,
          effortKind: row.effortKind,
          at: Date.now(),
        });
        clearTimeout(undoTimer.current);
        undoTimer.current = setTimeout(() => setDeleted(null), UNDO_SECONDS * 1000);
      })();
    },
    [exercises, sessionId, update],
  );

  const undo = useCallback(() => {
    if (!deleted) return;
    const held = deleted;
    setDeleted(null);
    clearTimeout(undoTimer.current);
    void (async () => {
      const values: SetPatch = {
        ...(held.loadValue !== null ? { loadValue: held.loadValue } : {}),
        ...(held.effortValue !== null ? { effortValue: held.effortValue } : {}),
        ...(held.rpe !== null ? { rpe: held.rpe } : {}),
        ...(held.notes ? { notes: held.notes } : {}),
      };
      if (held.planned && held.planSetId) {
        const res = await patchSet(sessionId, held.planSetId, { done: true, ...values });
        if (res.ok) update((l) => settle(applySetWrite(l, res.data)));
      } else {
        const res = await addSet(sessionId, held.sxId, {
          id: newId(), ...values, done: true, loadKind: held.loadKind, effortKind: held.effortKind,
        });
        if (res.ok) update((l) => settle(applySetAdded(l, held.sxId, res.data)));
      }
    })();
  }, [deleted, sessionId, update]);

  /* ⌘Z is undo and nothing else — NN/g's do-not-override rule, and the only
     thing on this screen with anything to undo is the delete. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && deleted) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleted, undo]);

  /* ── panels ────────────────────────────────────────────────────────────── */

  const setNumber = Number(params.get('set') ?? '');
  const panelRow =
    open && Number.isFinite(setNumber)
      ? withExtraSlots(open, extra[open.exerciseId] ?? 0).sets.find((s) => s.number === setNumber) ?? null
      : null;

  const addOpen = params.get('add') === '1';
  const swapFor = params.get('swap');
  const swapView = exercises.find((e) => e.exerciseId === swapFor) ?? null;
  /*
   * NOT ON MOUNT ANY MORE (6 Nov 2026): only once a panel that needs it opens.
   *
   * Next runs a page's server actions one at a time, and the full library is
   * several sequential pages of `/v1/exercises`. Fetched on mount, it sat in
   * front of the first set the trainer saved on every console open — the one
   * write this screen exists to make fast. Most sessions never open Add or
   * Swap, so most never pay for it now; the ones that do get the first page
   * and live search until it lands, exactly as before.
   */
  const libraryAsked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    // Set on every mount: React's development double-mount runs the cleanup once
    // and mounts again, and a flag only cleared would stay false for good.
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const libraryWanted = addOpen || swapView !== null;
  useEffect(() => {
    if (!libraryWanted || libraryAsked.current) return;
    libraryAsked.current = true;
    /* Not cancelled when the panel closes — only when the console goes. A panel
       shut while the pages arrive still gets the whole library on its next open. */
    void exerciseLibrary().then((res) => {
      if (!mounted.current) return;
      if (!res.ok || res.data.length === 0) {
        libraryAsked.current = false; // let the next open try again
        return;
      }
      setLibrary(res.data);
      setLibraryComplete(true);
    });
  }, [libraryWanted]);

  /* `?hist=` is the exercise whose history is open as a sheet. In the URL for
     the same reason `?set=`, `?add=` and `?swap=` are: it is one of this
     screen's four panels, and this screen keeps its panels addressable. It
     carries the exercise id rather than a `1` because the sheet names an
     exercise and `?ex=` can change under it. */
  const histFor = params.get('hist');
  const histView = exercises.find((e) => e.exerciseId === histFor) ?? null;
  /* `?info=` — the ⓘ beside a movement's name, addressable like the other panels. */
  const infoFor = params.get('info');
  const infoView = exercises.find((e) => e.exerciseId === infoFor) ?? null;

  /**
   * Frame 3a's pick — a real row, written the moment it is picked.
   *
   * Ordered last, which is where an exercise added mid-session belongs: the trainer reached for it
   * after everything already on the card. `?ex=` moves focus to it at once, because that is a place
   * and places get URLs; the card itself arrives when the server's answer is merged in, which is a
   * moment, not a navigation.
   */
  /* The panel stays open while several are picked (22 Nov 2026), so each pick
     takes the next position itself rather than reading `exercises`, which has
     not caught up with the cards still in flight. The first card added is where
     *Done* lands. */
  const addedThisOpen = useRef<{ base: number; ids: string[] } | null>(null);
  const pickAdded = useCallback((exerciseId: string, scope: AddScope = 'today') => {
    if (!addedThisOpen.current) {
      addedThisOpen.current = { base: exercises.reduce((max, e) => Math.max(max, e.orderIndex), -1) + 1, ids: [] };
    }
    const batch = addedThisOpen.current;
    const position = batch.base + batch.ids.length;
    /* The new row's id is minted here, and it IS the new card's id — so `?ex=` can name it before
       the server answers, even when the same movement is already on the card. */
    const rowId = newId();
    batch.ids.push(rowId);
    /* `scope` is sent only for the plan: a today-only add is the request it always was, so it
       works against any build of the server. The panel waits on the answer before saying *Added*. */
    return (async () => {
      const result = await addExerciseRow(sessionId, {
        id: rowId, exerciseId, position, ...(scope === 'program' ? { scope } : {}),
      });
      if (result.ok) {
        say('add', null);
        update((l) => applyExercise(l, result.data));
        return true;
      }
      // It was silent: a failed add simply never produced its card.
      batch.ids = batch.ids.filter((id) => id !== rowId);
      say('add', result.message ?? 'That exercise was not added. Try again.');
      return false;
    })();
  }, [exercises, sessionId, update]);
  const closeAdd = useCallback(() => {
    const first = addedThisOpen.current?.ids[0] ?? null;
    addedThisOpen.current = null;
    go(first ? { add: null, ex: first } : { add: null });
  }, [go]);

  /* ── the frame (5 Dec 2026, from the reference) ───────────────────────────
     The console takes the whole window: no rail, no top bar (`.app:has(.lgx)` in `app.css`).
     Mid-session there is nowhere else to be, which was always the phone's argument; the ✕
     is the way back to the session. */

  const sessionRow = log.session;
  const booked = sessionRow?.durationMinutes ?? null;
  const live = view.endedAt === null;
  const openWire = open ? log.exercises.find((e) => e.id === open.sxId) : undefined;
  const barbell = open ? isBarbell(openWire?.equipment, open.name) : false;
  const nextCard = open ? exercises.find((e) => openCount(e) > 0 && e.exerciseId !== open.exerciseId) ?? null : null;
  /* The set that is up, and what it would log: the plates and the rest's *Up next* both read it. */
  const upRow = open ? open.sets.find((s) => !s.done && !skipped.has(draftKey(open.exerciseId, s.number))) ?? null : null;
  const upRead = upRow ? readDraft(upRow, drafts[draftKey(open!.exerciseId, upRow.number)], true) : null;
  const upLoad = upRow && upRead && LOAD[upRow.loadKind].kilograms ? upRead.load : null;
  const upSaid = upRow && upRead
    ? `set ${upRow.number} · ${saySet({ loadKind: upRow.loadKind, effortKind: upRow.effortKind, loadValue: upRead.load, effortValue: upRead.effort })}`
    : nextCard ? `${nextCard.name}` : null;
  /* ── THE PHONE (5 Dec 2026, from the reference) ── one exercise at a time with ‹ ›, and three sheets: the list,
     the plates and the rest. A moment, not a place, so not in the URL. */
  const [sheet, setSheet] = useState<'list' | 'plates' | 'rest' | null>(null);
  const openIndex = open ? exercises.findIndex((e) => e.exerciseId === open.exerciseId) : -1;
  const prevCard = openIndex > 0 ? exercises[openIndex - 1] : null;
  const nextInList = openIndex >= 0 && openIndex < exercises.length - 1 ? exercises[openIndex + 1] : null;

  /* A HEADS-UP THE HISTORY CAN RAISE: the same movement a day or two before this session. A fact and a choice, never
     a rule — the trainer knows whether yesterday was heavy. */
  const recentNote = (() => {
    if (!open) return null;
    const before = (timelines[open.libraryId] ?? []).filter((s) => !s.today && s.workoutId !== view.workoutId && s.date < view.sessionDate);
    const last = before.reduce<typeof before[number] | null>((m, s) => (!m || s.date > m.date ? s : m), null);
    if (!last) return null;
    const days = Math.round((Date.parse(`${view.sessionDate}T00:00:00Z`) - Date.parse(`${last.date}T00:00:00Z`)) / 86_400_000);
    if (days < 1 || days > 2) return null;
    const first = view.clientName.split(' ')[0];
    return `${first} did ${open.name.toLowerCase()} ${days === 1 ? 'yesterday' : 'two days ago'} too (${last.label}). Go by how it feels today, or swap it out.`;
  })();

  const sub = [
    stampDate(view.sessionDate),
    view.plan ? view.plan.replace(/^[^·]*·\s*/, '') || view.plan : null,
  ].filter(Boolean).join(' · ');
  const pack = data.pack ? (
    <>
      Pack: <b>{data.pack.remaining} of {data.pack.total}</b> left.{' '}
      {sessionRow?.status === 'done'
        ? sessionRow.charge ? 'This session is already off it.' : 'This session did not come off it.'
        : 'One comes off when the session is marked done.'}
    </>
  ) : null;

  return (
    <>
      <main className="main lgx" id="main-content">
        <LogHead
          clientId={view.clientId}
          clientName={view.clientName}
          title={`${view.clientName}${view.planHead ? ` · ${view.planHead}` : ''}`}
          sub={<>{sub}{view.endedAt ? ' · logged, closed' : ''}</>}
          saving={busy.size > 0}
          startedAt={view.startedAt}
          endedAt={view.endedAt}
          live={live}
          bookedMinutes={booked}
          exercises={exercises}
          current={current}
          closeHref={`/sessions/${data.routeId}`}
          finish={
            <FinishLog
              routeId={data.routeId}
              workoutId={view.workoutId}
              label="Finish"
              ready={view.setsPlanned > 0 && view.setsLogged >= view.setsPlanned}
            />
          }
        />

        <div className="body lgx-body">
          {deleted ? (
            <div className="bulk bulk--done lgx-undo" role="status">
              <Tick />
              Set {deleted.setNumber} deleted.
              <span className="bulk__acts">
                <Button variant="secondary" size="sm" onClick={undo}>
                  Undo
                </Button>
              </span>
            </div>
          ) : null}

          <FromClient session={log.session} name={view.clientName} />

          {view.emptyPlan ? (
            <EmptyPlan data={data} view={view} onAdd={() => go({ add: '1' })} />
          ) : (
            <div className="lgx-grid">
              <LogList
                exercises={exercises}
                current={current}
                setsLogged={view.setsLogged}
                setsPlanned={view.setsPlanned}
                volumeKg={view.volumeKg}
                skipped={skipped}
                onOpen={(exerciseId) => go({ ex: exerciseId, set: null })}
                onAdd={() => go({ add: '1' })}
                pack={pack}
              />

              {open ? (
                <SetFocus
                  view={withExtraSlots(open, extra[open.exerciseId] ?? 0)}
                  barbell={barbell}
                  drafts={drafts}
                  onDraft={(key, patch) => setDrafts((held) => ({ ...held, [key]: { ...held[key], ...patch } }))}
                  busy={busy}
                  errors={errors}
                  skipped={skipped}
                  next={nextCard ? { name: nextCard.name, onOpen: () => go({ ex: nextCard.exerciseId, set: null }) } : null}
                  nav={{
                    index: openIndex + 1,
                    total: exercises.length,
                    onPrev: prevCard ? () => go({ ex: prevCard.exerciseId, set: null }) : null,
                    onNext: nextInList ? () => go({ ex: nextInList.exerciseId, set: null }) : null,
                    onList: () => setSheet('list'),
                  }}
                  note={recentNote}
                  onPlates={barbell && upLoad != null ? () => setSheet('plates') : undefined}
                  handlers={{
                    commit,
                    openSet: (exerciseId, n) => go({ ex: exerciseId, set: String(n) }),
                    openSwap: (exerciseId) => go({ ex: exerciseId, swap: exerciseId }),
                    openHistory: (exerciseId) => go({ ex: exerciseId, hist: exerciseId }),
                    openInfo: (exerciseId) => go({ info: exerciseId }),
                    addSlot: (exerciseId) => setExtra((held) => ({ ...held, [exerciseId]: (held[exerciseId] ?? 0) + 1 })),
                    changeRest: (exerciseId) => setRestFor(exerciseId),
                    removeExercise: removeCard,
                    skip,
                    unskip,
                    removeSlot,
                  }}
                />
              ) : (
                <section className="lgx-main">
                  <p className="small">Pick an exercise on the left, or add one.</p>
                </section>
              )}

              <aside className="lgx-side" aria-label="Rest and history">
                <RestCard
                  rest={rest ? { total: rest.total, remaining, over: rest.over } : null}
                  restSeconds={open?.restSeconds ?? null}
                  upNext={upSaid}
                  onAdjust={adjustRest}
                  onGo={() => setRunningRest(null)}
                  onChange={() => open && setRestFor(open.exerciseId)}
                />
                {view.records.length ? <RecordCard card={view.records[0]} /> : null}
                {barbell && upLoad != null ? <PlatesCard load={upLoad} /> : null}
                {open ? (
                  <RecentCard
                    name={open.name}
                    href={`/clients/${view.clientId}/exercises/${open.libraryId}`}
                    /* Not this session: a catch-up logged days after its booking is not `today`, and would be its own history. */
                    sessions={(timelines[open.libraryId] ?? []).filter((s) => !s.today && s.workoutId !== view.workoutId)}
                    todayVolume={open.volumeKg}
                  />
                ) : null}
                {view.records.length > 1 ? (
                  <p className="small">
                    <Link href={`/sessions/${data.routeId}/bests`}>{view.records.length} records today</Link>{' '}
                    — {view.records.filter((r) => r.announced).length} worth sending.
                  </p>
                ) : null}
              </aside>
            </div>
          )}
        </div>

        {/* THE PHONE'S FOOT: what is up, the rest (a running one counts down here, and a tap opens it), and on. */}
        {open && !view.emptyPlan ? (
          <div className="lgx-pbar">
            <span className="lgx-pbar__t">{upSaid ? <>Up next: {upSaid}</> : 'All sets of this one are in'}</span>
            <button
              type="button"
              className="lgx-pbar__rest"
              data-state={rest ? (rest.over ? 'over' : 'run') : undefined}
              style={rest && !rest.over && rest.total ? { ['--p' as string]: `${Math.round((100 * remaining) / rest.total)}%` } : undefined}
              onClick={() => (rest ? setSheet('rest') : open.restSeconds ? startRest(open) : setRestFor(open.exerciseId))}
            >
              {rest ? (rest.over ? 'Rest over' : <>Rest <b className="tnum">{clockOf(remaining)}</b></>) : open.restSeconds ? <>Rest {clockOf(open.restSeconds)}</> : 'Set a rest'}
            </button>
            <button
              type="button"
              className="lgx-pbar__next"
              disabled={!nextCard && !nextInList}
              onClick={() => { const to = nextCard ?? nextInList; if (to) go({ ex: to.exerciseId, set: null }); }}
            >
              Next <span aria-hidden="true">›</span>
            </button>
          </div>
        ) : null}
      </main>

      {sheet === 'list' ? (
        <PhoneSheet label="Today's exercises" onClose={() => setSheet(null)}>
          <LogList
            exercises={exercises}
            current={current}
            setsLogged={view.setsLogged}
            setsPlanned={view.setsPlanned}
            volumeKg={view.volumeKg}
            skipped={skipped}
            onOpen={(exerciseId) => { setSheet(null); go({ ex: exerciseId, set: null }); }}
            onAdd={() => { setSheet(null); go({ add: '1' }); }}
            pack={pack}
          />
        </PhoneSheet>
      ) : null}
      {sheet === 'plates' && upLoad != null ? (
        <PhoneSheet label={`Plates for ${upLoad} kg`} onClose={() => setSheet(null)}>
          <PlatesCard load={upLoad} />
        </PhoneSheet>
      ) : null}
      {sheet === 'rest' && rest ? (
        <PhoneSheet label="Rest" onClose={() => setSheet(null)}>
          <RestCard
            rest={{ total: rest.total, remaining, over: rest.over }}
            restSeconds={open?.restSeconds ?? null}
            upNext={upSaid}
            onAdjust={adjustRest}
            onGo={() => { setRunningRest(null); setSheet(null); }}
            onChange={() => open && setRestFor(open.exerciseId)}
          />
        </PhoneSheet>
      ) : null}

      {panelRow && open ? (
        <SetPanel
          view={open}
          row={panelRow}
          draft={drafts[draftKey(open.exerciseId, panelRow.number)]}
          clientFirst={view.clientName.split(' ')[0]}
          busy={busy.has(draftKey(open.exerciseId, panelRow.number))}
          skipped={skipped.has(draftKey(open.exerciseId, panelRow.number))}
          onSkip={() => { skip(open.exerciseId, panelRow); go({ set: null }); }}
          onUnskip={() => { unskip(open.exerciseId, panelRow.number); go({ set: null }); }}
          onRemoveSlot={
            !panelRow.done && !panelRow.planSetId
              ? () => { removeSlot(open.exerciseId); go({ set: null }); }
              : undefined
          }
          message={panelMessage}
          onClose={() => { setPanelMessage(null); go({ set: null }); }}
          onDelete={() => { remove(open.exerciseId, panelRow); go({ set: null }); }}
          onSave={(values) => {
            const key = draftKey(open.exerciseId, panelRow.number);
            if (inflight.current.has(key)) return;
            setPanelMessage(null);
            mark(key, true);
            void (async () => {
              const result = await saveSet(open.exerciseId, panelRow, {
                load: values.load,
                effort: values.effort,
                rpe: values.rpe,
                notes: values.notes,
              });
              mark(key, false);
              if (!result.ok) {
                setPanelMessage(result.message);
                return;
              }
              go({ set: null });
            })();
          }}
        />
      ) : null}

      {infoView ? (
        <ExerciseSheet
          view={infoView}
          libraryId={infoView.libraryId}
          clientId={view.clientId}
          clientFirst={view.clientName.split(' ')[0]}
          plan={[planLineOf(infoView), infoView.restSeconds ? `rest ${clockOf(infoView.restSeconds)}` : null].filter(Boolean).join(' · ') || null}
          onClose={() => go({ info: null })}
        />
      ) : null}

      {histView ? (
        <HistorySheet
          name={histView.name}
          clientId={view.clientId}
          exerciseId={histView.libraryId}
          /* `!s.today` for the same reason the third column filters it: today's
             sets are the table behind the sheet, and a session that prints its
             own rows back at itself is an echo rather than a comparison. */
          sessions={(timelines[histView.libraryId] ?? []).filter((s) => !s.today)}
          card={view.records.find((r) => r.exerciseId === histView.libraryId) ?? null}
          onClose={() => go({ hist: null })}
        />
      ) : null}

      {addOpen ? (
        <AddPanel
          clientFirst={view.clientName.split(' ')[0]}
          recents={data.recents}
          library={library}
          complete={libraryComplete}
          search={searchLibrary}
          /* Every added card is in `exercises` now that it is a row, so the
             second list `?plus=` used to contribute has nothing left in it. */
          already={new Set(exercises.map((e) => e.libraryId))}
          onPick={pickAdded}
          hasProgram={data.programId !== null}
          message={errors.add ?? null}
          onClose={() => { say('add', null); closeAdd(); }}
        />
      ) : null}

      {swapView ? (
        <SwapModal
          fromName={swapView.name}
          library={library}
          complete={libraryComplete}
          search={searchLibrary}
          hasProgram={data.programId !== null}
          hasTemplate={data.templateId !== null}
          programWeeksLeft={data.programWeeksLeft}
          busy={swapping}
          message={errors.swap ?? null}
          onClose={() => { say('swap', null); go({ swap: null }); }}
          onSwap={(toExerciseId, scope: SwapScope) => {
            setSwapping(true);
            void (async () => {
              let failure: string | null = null;
              if (scope === 'template') {
                /* The template is not today's log, and the new swap route has no scope for it, so it is
                   the Programs routes' edit — as it was: today's card is untouched. */
                const result = await swapExercise({
                  routeId: sessionId,
                  scope,
                  fromExerciseId: swapView.libraryId,
                  toExerciseId,
                  programId: data.programId,
                  templateId: data.templateId,
                  workoutId: view.workoutId,
                  card: null,
                  sxId: swapView.sxId,
                });
                if (!result.ok) failure = result.message;
              } else {
                /* Today and the plan go through the one swap route: the replacement takes the original's
                   place and targets (or its plan alternative's, when it is one), and `scope: program` also
                   swaps the client's plan from the next session on. */
                const alternative = swapView.alternatives.find((a) => a.exerciseId === toExerciseId);
                const result = await swapExerciseRow(sessionId, swapView.sxId, {
                  toExerciseId,
                  planRowId: alternative?.planRowId ?? null,
                  reason: 'unavailable',
                  scope,
                });
                if (result.ok) update((l) => applyExercise(l, result.data));
                else failure = result.message;
              }
              setSwapping(false);
              if (failure !== null) {
                say('swap', failure);
                return;
              }
              say('swap', null);
              /* The row keeps its id through a swap (only its movement changes), so the card does too. */
              go({ swap: null, ex: swapView.exerciseId });
            })();
          }}
        />
      ) : null}

      {restFor ? (
        <RestModal
          name={exercises.find((e) => e.exerciseId === restFor)?.name ?? 'this exercise'}
          seconds={exercises.find((e) => e.exerciseId === restFor)?.restSeconds ?? null}
          onClose={() => setRestFor(null)}
          onPick={(seconds) => {
            const exerciseId = restFor;
            const card = exercises.find((e) => e.exerciseId === exerciseId);
            setRestFor(null);
            if (!exerciseId || !card) return;
            void (async () => {
              /* On the plan → the plan, and it is still 90 seconds next Tuesday. Off the plan → today's
                 card only. Two different answers, not a fallback. */
              const result = await patchExerciseRow(sessionId, card.sxId, {
                restSeconds: seconds,
                onPlan: !card.unplanned && data.programId !== null,
              });
              if (!result.ok) return;
              update((l) => applyExercise(l, result.data));
              setRestLocal((held) => ({ ...held, [exerciseId]: seconds }));
            })();
          }}
        />
      ) : null}
    </>
  );
}

/**
 * FRAME 6b — NOTHING PLANNED, AND NOTHING ADDED.
 *
 * No live program, so nothing to seed from — and **that is a starting point
 * rather than an error**, because logging is allowed to happen before
 * programming exists. The likeliest first screen a new trainer ever sees.
 *
 * The offer is the **last whole session they did**, not a template: the commonest
 * thing a trainer wants on a day with no plan is *last time again*, and every
 * logger in the teardown makes them build it out of a routine instead. And
 * nothing here auto-progresses it — §09: the app never puts a number in a row
 * that nobody lifted. Repeating brings the exercises and the slots; the loads
 * arrive in the Previous column, where they belong.
 */
function EmptyPlan({
  data,
  view,
  onAdd,
}: {
  data: ConsoleDataX;
  view: ConsoleDataX['view'];
  onAdd: () => void;
}) {
  return (
    <div className="wk2 wk2--pick" style={{ marginTop: 12, maxWidth: 1080 }}>
      <div>
        <div
          className="empty"
          style={{ minHeight: 0, padding: '34px 0 26px', alignItems: 'flex-start', textAlign: 'left' }}
        >
          <span className="empty__ic"><Info size={20} /></span>
          <p className="empty__t">Nothing planned, and nothing added</p>
          <p className="empty__b" style={{ maxWidth: '48ch' }}>
            {view.clientName.split(' ')[0]} has no live program, so there is no plan to seed this log
            from. Logging is allowed to happen <b className="ink">before programming exists</b> — so
            this is a starting point, not an error.
          </p>
        </div>

        <div className="lgl">
          {data.repeatHref && view.repeat ? (
            <Link className="lrow" href={data.repeatHref}>
              <span className="lrow__m" style={{ flex: 1 }}>
                <span className="lrow__t">{view.repeat.label}</span>
                <span className="lrow__s">{view.repeat.meta}</span>
              </span>
              <span className="btn btn--primary btn--sm">Open it</span>
            </Link>
          ) : null}
          <button className="lrow" type="button" onClick={onAdd}>
            <span className="lrow__m" style={{ flex: 1 }}>
              <span className="lrow__t">Add an exercise</span>
              <span className="lrow__s">recents first, with what was last lifted</span>
            </span>
          </button>
          <Link className="lrow" href={`/clients/${view.clientId}/programs`}>
            <span className="lrow__m" style={{ flex: 1 }}>
              <span className="lrow__t">Assign a program</span>
              <span className="lrow__s">and this log seeds itself next time</span>
            </span>
          </Link>
        </div>

        {view.quiet ? (
          <div className="msg msg--warn" style={{ marginTop: 14 }}>
            <Warn />
            <span>
              <b>{view.quiet}</b>
            </span>
          </div>
        ) : null}
      </div>

      <div>
        <Why heading="Repeat last time">
          <p>
            On a day with no plan, <b>last time again</b> brings back the exercises from their last
            session. It doesn&rsquo;t fill in any weights: last time&rsquo;s numbers show in the{' '}
            <b>Previous</b> column for you to beat.
          </p>
        </Why>
      </div>
    </div>
  );
}

/**
 * Rest, changed.
 *
 * A modal rather than a panel because it is a one-field form and `webapp.css`
 * says that is what the centre of the screen is for. Chips rather than a
 * stepper: six numbers cover every rest a trainer actually sets, and the one
 * they do not is a program edit rather than a mid-session one.
 */
function RestModal({
  name,
  seconds,
  onPick,
  onClose,
}: {
  name: string;
  seconds: number | null;
  onPick: (seconds: number) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className="scrim scrim--top" onClick={onClose} aria-hidden="true" />
      <div className="modal" role="dialog" aria-modal="true" aria-label={`Rest after a ${name} set`}>
        <div className="modal__hd">
          <p className="modal__t">Rest after a {name.toLowerCase()} set</p>
        </div>
        <div className="modal__body">
          {/* The second and third sentences went on 21 Sep 2026. *90 seconds
              after a bench set and 20 after a curl is one trainer, not two
              preferences* and *every app that made rest a single global number
              made it a number people turn off* are the argument for building
              it this way, addressed to a reviewer — and this dialog is opened
              mid-session by somebody who wants to press a number. What is left
              is the one line that tells them what they are about to change. */}
          <p style={{ margin: 0 }}>
            Rest is set per exercise, so changing it here changes it for{' '}
            <b className="ink">{name.toLowerCase()}</b> and nothing else.
          </p>
          <div className="wk" style={{ marginTop: 14 }}>
            {REST_CHOICES.map((s) => (
              <Chip
                pressed={seconds === s}
                key={s}
                onClick={() => onPick(s)}
              >
                {s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}
              </Chip>
            ))}
          </div>
          <p className="small" style={{ marginTop: 10 }}>
            It is saved on the program row, so it is there next Tuesday too.
          </p>
        </div>
        <div className="modal__foot">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </>
  );
}
