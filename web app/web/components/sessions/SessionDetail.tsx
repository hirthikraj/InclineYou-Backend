'use client';

import { Fragment, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { markDone, markNoShow, reopenSession } from '@/lib/schedule/actions';

import type {
  SessionDetailData,
  LastTime,
  PlannedRow,
  PlanView,
} from '@/lib/sessions/api';
import type { ClientNoteWire } from '@/lib/clients/client-api';
import { clockParts, dayStamp, dayLong, formatMinuteRange, avatarToken, initials } from '@/lib/today/time';
import { TopBar } from '@/components/shell/TopBar';
import { Glyph } from '@/components/shell/Icons';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Tag } from '@/web-components/ui/Tag';
import { KeyValueRow } from '@/web-components/ui/KeyValue';
import { Why } from '@/web-components/ui/Why';
import { SessionReview } from '@/components/sessions/SessionReview';
import { SessionUpcoming } from '@/components/sessions/SessionUpcoming';
import { SessionUnlogged } from '@/components/sessions/SessionUnlogged';

/**
 * ONE SESSION, READ RATHER THAN WRITTEN.
 *
 * `/sessions/:id/log` is where a session is *entered* — a grid, a keyboard model
 * and four verdicts. This is where one is *read*, and the two are different
 * screens because the questions are different. The console asks "what is the
 * next number"; this page asks "what happened here", weeks later, with the
 * client's file open in the next tab.
 *
 * ── THE SAME PAGE ON BOTH SIDES OF NOW ──────────────────────────────────────
 *
 * A session before it happens and a session after it happens are the same
 * object, so they are the same route and the same layout — the prescription, the
 * client, the notes. What changes is which half carries the weight:
 *
 *   · **Upcoming** — the plan IS the screen. Every exercise the program asks
 *     for, with its sets, reps, rest and target load, so a trainer walking in
 *     knows the session before they open the console.
 *   · **Past** — the log is the screen, and the plan sits beside it saying what
 *     was asked for. That is what turns "four exercises" into "four of the five
 *     planned, and the fifth was skipped".
 *
 * ── WHAT THE PLAN IS NOT ────────────────────────────────────────────────────
 *
 * It is not an authority over what happened. A trainer who swapped a movement on
 * the floor did the right thing, and a log that reads *unplanned* against it is
 * describing the swap, not complaining about it.
 */

const DONE = new Set(['done', 'completed']);
const NO_SHOW = new Set(['no_show', 'noshow']);
const CANCELLED = new Set(['cancelled', 'canceled']);

/* ─────────────────────────────────────────────────────── the status ── */

/**
 * THE STATE, AS A CHIP, BECAUSE IT WAS PROSE.
 *
 * `Upcoming` · `Done` · `No-show` · `Not marked` used to be the tail of the
 * subtitle — 13px of `--tx-ink-3` appended to a date, at the same weight as the
 * date. So the single most important fact on the page was drawn as its least
 * important one, which is Nielsen #1 read backwards.
 *
 * `/clients` already puts state in a chip (*At risk*, *Expiring*) and
 * `/clients/:id` already puts one beside the name (*Active*, *Floor*). This
 * screen was the outlier, and it is the outlier that most needed it: **Not
 * marked** is the one state on this page that costs money — a session that has
 * passed, that nobody closed, and that has therefore not come off anybody's
 * pack — and it was the quietest thing on the screen.
 *
 * The tone tokens are the set's own and carry the meaning rather than
 * decorating it: accent for a thing that is going to happen, `ok` for one that
 * did, `danger` for one that did not, `warn` for one nobody has answered for.
 */
type SessionState = 'upcoming' | 'done' | 'no_show' | 'cancelled' | 'unmarked';

const STATE_CHIP: Record<SessionState, { label: string; cls: string }> = {
  upcoming: { label: 'Upcoming', cls: 'tag--acc' },
  done: { label: 'Done', cls: 'tag--ok' },
  no_show: { label: 'No-show', cls: 'tag--danger' },
  cancelled: { label: 'Cancelled', cls: 'tag--info' },
  unmarked: { label: 'Not marked', cls: 'tag--warn' },
};

/**
 * `upcoming` is about the CLOCK, not the status: a `scheduled` booking whose
 * time has passed is a session that happened and was never closed, and calling
 * that upcoming would show the plan screen over the top of a log.
 */
function stateOf(data: SessionDetailData): SessionState {
  const { session } = data;
  if (DONE.has(session.status)) return 'done';
  if (NO_SHOW.has(session.status)) return 'no_show';
  /* Before the clock, like done and no-show (29 Nov 2026). Without it a cancelled session read *Upcoming* with
     *Log this session* until its time, then *Not marked* — the chip that means money nobody charged. */
  if (CANCELLED.has(session.status)) return 'cancelled';
  if (!session.hasLog && session.scheduledAt >= data.now) return 'upcoming';
  return 'unmarked';
}

/* ──────────────────────────────────────────────────── the clock, said ── */

/**
 * "in 3 days", "in 2 h", "3 weeks ago".
 *
 * A date alone does not answer the question a trainer asks of an upcoming
 * session, which is *how soon*; and on the `Last time` column below, the
 * distance IS the finding — the same 105 kg is a starting point one week later
 * and a question mark after two months.
 *
 * Rounded down and coarse on purpose. This is a sentence read at a glance, not
 * a countdown, and "in 3 days" that is really 3 days and 20 hours is the right
 * answer to the question actually being asked.
 */
function relativeDays(from: number, to: number): string {
  const ms = to - from;
  const ahead = ms >= 0;
  const abs = Math.abs(ms);
  const hours = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);

  let unit: string;
  if (hours < 1) unit = 'under an hour';
  else if (hours < 24) unit = `${hours} h`;
  else if (days < 14) unit = `${days} day${days === 1 ? '' : 's'}`;
  else if (days < 60) unit = `${Math.round(days / 7)} weeks`;
  else unit = `${Math.round(days / 30)} months`;

  if (unit === 'under an hour') return ahead ? 'in under an hour' : 'just now';
  return ahead ? `in ${unit}` : `${unit} ago`;
}

/* ─────────────────────────────────────────────────── inline icons ── */

function NoteIcon({ size = 13 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <path d="M5 4h11l3 3v13H5V4Z" />
      <path d="M8 10h8M8 14h5" />
    </Glyph>
  );
}

function PinIcon({ size = 12 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6Z" />
      <path d="M12 14v7" />
    </Glyph>
  );
}

function CheckIcon({ size = 14 }: { size?: number }) {
  return <Glyph size={size} d="M4.5 12.5l5 5 10-11" />;
}

/* `.sesh__go` and not an inline `marginLeft:'auto'`. AGENTS.md records inline
   layout as the cause of five separate bugs in this codebase, and a previous
   pass deleted two redundant `marginLeft:'auto'` for exactly this reason — an
   inline declaration outranks every selector, media queries included, so the
   phone cannot move it. */
function ChevronIcon({ size = 14 }: { size?: number }) {
  return (
    <span className="ink3 sesh__go">
      <Glyph size={size} d="M9 6l6 6-6 6" />
    </span>
  );
}

function PlanIcon({ size = 15 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </Glyph>
  );
}

/* ────────────────────────────────────────────────────────── the words ── */

/** "3 × 10", "3 sets", "10 reps", or null when the program named neither. */
function prescription(sets: number | null, reps: number | null): string | null {
  if (sets != null && reps != null) return `${sets} × ${reps}`;
  if (sets != null) return `${sets} set${sets === 1 ? '' : 's'}`;
  if (reps != null) return `${reps} rep${reps === 1 ? '' : 's'}`;
  return null;
}

/** `prescription`, with the effort in the plan's own words (`2 × 45 s`) when the plan's kinds are not reps. */
function prescriptionOf(sets: number | null, reps: number | null, effortSaid?: string | null): string | null {
  if (effortSaid == null) return prescription(sets, reps);
  return sets != null ? `${sets} × ${effortSaid}` : effortSaid;
}


/**
 * THE SAME NUMBER, IN ONE UNIT, BECAUSE A COLUMN IS COMPARED AND A SENTENCE IS
 * NOT.
 *
 * `restLabel` down a table column produced `3 min` · `2 min` · `90s` · `60s` ·
 * `45s` — five rows in two units, right-ranged in a tabular-numeric face. The
 * face lines the digits up and the unit then makes the alignment a lie: `90s`
 * sits under `2 min` and reads as the larger of the two. Every affordance the
 * column has for being scanned was working against the values in it.
 *
 * `m:ss` is one unit, always three or four characters, and sorts visually the
 * way it sorts numerically: 3:00 · 2:00 · 1:30 · 1:00 · 0:45.
 */
function restClock(seconds: number | null): string | null {
  if (seconds == null || seconds <= 0) return null;
  const min = Math.floor(seconds / 60);
  return `${min}:${String(seconds % 60).padStart(2, '0')}`;
}

function kg(value: number): string {
  return value.toLocaleString('en-IN');
}

/* ───────────────────────────────────────────── the trainer's own notes ── */

/**
 * "Left knee — no deep squats" is worth as much reading a session back as it is
 * standing in front of one, which is why it is on this page at all.
 *
 * Pinned notes come first and keep the pinned strip's own treatment, so the
 * trainer recognises them from the client file. The rest are capped: this is a
 * session page, and a client with forty notes has a notes tab for them.
 */
const LOOSE_NOTES_SHOWN = 4;

function ClientNotes({
  clientId,
  clientName,
  notes,
}: {
  clientId: string;
  clientName: string;
  notes: ClientNoteWire[];
}) {
  if (notes.length === 0) return null;

  const pinned = notes.filter((n) => n.pinned);
  const loose = notes.filter((n) => !n.pinned);
  const shown = loose.slice(0, LOOSE_NOTES_SHOWN);

  return (
    <div className="card">
      <div className="card__hd">
        <NoteIcon size={15} />
        <h2 className="card__t" style={{ marginLeft: 8 }}>On this client</h2>
        <Link className="small" href={`/clients/${clientId}/information`} style={{ marginLeft: 'auto' }}>
          All notes
        </Link>
      </div>
      <div className="card__b">
        {pinned.length > 0 && (
          <div className="cfpin cfpin--stack" style={{ marginBottom: shown.length ? 12 : 0 }}>
            <p className="cfpin__k">
              <PinIcon size={12} />
              Before every session
            </p>
            <div className="cfpin__l">
              {pinned.map((note) => (
                <p key={note.id} className="cfpin__i">
                  <span style={{ flex: 1, minWidth: 0 }}>{note.body}</span>
                </p>
              ))}
            </div>
          </div>
        )}

        {shown.map((note) => (
          <p key={note.id} className="small" style={{ marginBottom: 8, whiteSpace: 'pre-wrap' }}>
            {note.body}
          </p>
        ))}

        {loose.length > shown.length && (
          <p className="small ink3">
            {loose.length - shown.length} more in{' '}
            <Link href={`/clients/${clientId}/information`}>
              {clientName.split(' ')[0]}&rsquo;s notes
            </Link>
            .
          </p>
        )}
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────── the prescription ── */

/**
 * What the program asked for, one row per movement.
 *
 * `done` turns the same table into the after-the-fact version: a tick against
 * every movement the log covered and a plain marker against the one it did not.
 * Two renderings of one table rather than two tables, because a trainer
 * comparing them across the day should not have to re-read a different layout.
 */
function PlanTable({
  plan,
  clientId,
  clientName,
  now,
  done,
}: {
  plan: PlanView;
  clientId: string;
  clientName: string;
  now: number;
  done: boolean;
}) {
  const skipped = done ? plan.exercises.filter((e) => e.loggedSets === 0).length : 0;

  /* ── A COLUMN THAT IS EMPTY IN EVERY ROW IS NOT A COLUMN ─────────────────
     `Target` is a program field, and almost no program in the set fills it in:
     on the session this pass was measured against it drew a dash six times out
     of six while holding 202px of a table that badly needed the room. It is
     drawn when a single row has a number in it and stood down when none does —
     which is the same call `ExerciseCard` already makes for `Load kg`, `Reps`
     and `RPE` one component up.

     `Last time` takes the space it was wasting. See `LastTime` in the api for
     why that is the column a trainer came to this page for. */
  const hasTarget = plan.exercises.some((e) => e.targetLoad != null);
  const hasHistory = plan.exercises.some((e) => e.lastTime != null);

  return (
    <div className="card">
      <div className="card__hd">
        <PlanIcon size={15} />
        <h2 className="card__t" style={{ marginLeft: 8 }}>
          {plan.dayLabel ?? plan.programName}
        </h2>
        <span className="small ink3" style={{ marginLeft: 'auto' }}>
          {plan.dayLabel ? `${plan.programName}` : 'Program'}
          {plan.week != null ? ` · Week ${plan.week}` : ''}
          {plan.templateDay != null ? ` · Day ${plan.templateDay}` : ''}
        </span>
      </div>
      <div className="card__b">
        {plan.exercises.length === 0 ? (
          <p className="small ink3">
            This program has no exercises against{' '}
            {plan.templateDay != null ? `day ${plan.templateDay}` : 'it'} yet.{' '}
            <Link href={`/clients/${clientId}/program`}>Open the program</Link> to add them.
          </p>
        ) : (
          <>
            <table className="sets sets--plan">
              <caption className="sr-only">
                {plan.dayLabel ?? plan.programName} — the movements prescribed for this session
                {hasHistory ? ', and what was done the last time each one came up' : ''}.
              </caption>
              <thead>
                <tr>
                  <th className="n" scope="col"><span className="sr-only">Order</span></th>
                  <th scope="col">Exercise</th>
                  <th className="num" scope="col">Sets × reps</th>
                  {hasTarget && <th className="num" scope="col">Target</th>}
                  <th className="num" scope="col">Last time</th>
                  <th className="num" scope="col">Rest</th>
                  {done && <th className="num" scope="col">Logged</th>}
                </tr>
              </thead>
              <tbody>
                {plan.exercises.map((row, i) => (
                  <PlanRow
                    key={row.exerciseId}
                    row={row}
                    index={i + 1}
                    now={now}
                    hasTarget={hasTarget}
                    done={done}
                  />
                ))}
              </tbody>
            </table>

            {!done && !hasHistory && (
              <p className="small ink3 sets__foot">
                Nothing here has been logged for {clientName.split(' ')[0]} before, so there is no
                last time to compare against yet.
              </p>
            )}

            {done && skipped > 0 && (
              <p className="small ink3 sets__foot">
                {skipped} of {plan.exercises.length} planned{' '}
                {skipped === 1 ? 'movement was' : 'movements were'} not logged. A skipped exercise
                is a decision the trainer made on the floor, and this page records it rather than
                grading it.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * `105 × 5` over `3 weeks ago`, or the absence of one.
 *
 * Two lines and not one, because they are two different readings: the numbers
 * are compared against the row they sit in, and the age qualifies how much that
 * comparison is worth. Stacked, the numbers stay on the column's own baseline
 * with every other figure in the table and the age reads as their footnote —
 * which is what it is.
 *
 * *First time* rather than a dash for a movement with no history. A dash says
 * "no data"; this says "watch this one", and the two are not the same
 * instruction to somebody about to load a bar.
 */
function LastTimeCell({ last, now }: { last: LastTime | null; now: number }) {
  if (!last) return <span className="ink3 sets__first">First time</span>;

  const load = last.loadKg != null ? `${kg(last.loadKg)} kg` : null;
  const figure =
    last.said ??
    (load && last.reps != null
      ? `${load} × ${last.reps}`
      : load ?? (last.reps != null ? `${last.reps} reps` : `${last.setCount} sets`));

  /* `(now, last.at)` and not the other way round. The helper reads `to - from`,
     so passing the past date as `from` makes the difference POSITIVE and the
     sentence comes out as *in 9 days* about a session that already happened. */
  return (
    <span className="sets__last">
      <b className="tnum">{figure}</b>
      <i>{relativeDays(now, last.at)}</i>
    </span>
  );
}

function PlanRow({
  row,
  index,
  now,
  hasTarget,
  done,
}: {
  row: PlannedRow;
  index: number;
  now: number;
  hasTarget: boolean;
  done: boolean;
}) {
  const target = prescriptionOf(row.targetSets, row.targetReps, row.targetEffortSaid);
  const rest = restClock(row.restSeconds);
  const missed = done && row.loggedSets === 0;

  /* `data-missed` rather than `opacity:.55` inline. The old rule dimmed the WHOLE
     row including the `not logged` marker that explains why it is dim, so the one
     cell carrying the finding was the hardest cell in the table to read. The
     stylesheet now tones the ink and leaves the marker alone.

     `data-l` on every value cell is `.pk__tbl`'s phone reflow, ported on that
     rule's own argument: below 620px the row stops being a table row and the
     column headings go with it, so each figure carries its own label into the
     block. `4 × 5` beside `3:00` beside `70 kg × 5` is three unlabelled strings
     otherwise, and the middle one is a time that could be either.

     The ordinal and the movement name take no `data-l` — they have classes of
     their own and they LEAD the block rather than sitting in it, which is the
     one place this differs from `.pk__tbl`'s `data-l=""` sentinel. */
  return (
    <tr data-missed={missed ? '' : undefined}>
      <td className="n">{index}</td>
      <th scope="row" className="sets__ex">
        {row.exerciseName}
        {row.muscleGroup && <span className="small ink3">{row.muscleGroup}</span>}
      </th>
      <td className="num" data-l="Sets × reps">
        {target ? <span className="tnum">{target}</span> : <span className="ink3">—</span>}
      </td>
      {hasTarget && (
        <td className="num" data-l="Target">
          {row.targetLoad != null ? (
            <span className="tnum">{row.targetLoadSaid ?? `${kg(row.targetLoad)} kg`}</span>
          ) : (
            <span className="ink3">—</span>
          )}
        </td>
      )}
      <td className="num" data-l="Last time">
        <LastTimeCell last={row.lastTime} now={now} />
      </td>
      <td className="num" data-l="Rest">
        {rest ? <span className="tnum">{rest}</span> : <span className="ink3">—</span>}
      </td>
      {done && (
        <td className="num" data-l="Logged">
          {row.loggedSets > 0 ? (
            <Tag tone="ok">
              <CheckIcon size={11} /> {row.loggedSets}
            </Tag>
          ) : (
            <span className="ink3">not logged</span>
          )}
        </td>
      )}
    </tr>
  );
}

/* ───────────────────────────────────────────────────── shared blocks ── */

function DetailsCard({ data }: { data: SessionDetailData }) {
  const { session } = data;
  const { time, meridiem } = clockParts(session.scheduledAt);
  const token = avatarToken(session.clientId);
  const booked = session.bookingId !== null;

  /* ── WHAT THIS CARD STOPPED SAYING ──────────────────────────────────────
     It used to list Date, Time, Duration, Type and Program — and the header
     above it already prints the date and the time, the strip already prints the
     duration and the type, and the plan card's own header already prints the
     program and its week. Five rows, five restatements, 258px, at the BOTTOM of
     the page: the last thing a trainer reached was the thing they had already
     read three times.

     What survives is what nothing else on the page says: who the client is, and
     the two facts about the booking that are only true of THIS session. `Date`
     stays because the card is the only place the long form appears and a
     session read months later wants the year; everything the strip covers is
     gone from here. */
  return (
    <div className="card">
      <div className="card__hd">
        <span className="av av--sm" style={{ background: token }}>
          {initials(session.clientName)}
        </span>
        <Link className="card__t" href={`/clients/${session.clientId}`} style={{ marginLeft: 10 }}>
          {session.clientName}
        </Link>
        <ChevronIcon size={14} />
      </div>
      <div className="card__b">
        <KeyValueRow k="Date">
          {dayLong(session.scheduledAt)}
          {booked ? `, ${time} ${meridiem}` : ''}
        </KeyValueRow>
        {!booked && (
          <KeyValueRow k="Booking" valueClassName="ink3">None — logged without one</KeyValueRow>
        )}
        {data.plan && (
          <KeyValueRow k="Program">
            {data.plan.programName}
            {data.plan.week != null ? ` · Week ${data.plan.week}` : ''}
          </KeyValueRow>
        )}
      </div>
    </div>
  );
}

function NotesCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="card">
      <div className="card__hd">
        <NoteIcon size={15} />
        <h2 className="card__t" style={{ marginLeft: 8 }}>{title}</h2>
      </div>
      <div className="card__b">
        <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{body}</p>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────── workout log view ── */

/**
 * DONE OR NO-SHOW, FROM THE PAGE THAT SAYS IT IS NOT MARKED (24 Nov 2026).
 *
 * The alarm named the one thing wrong and offered only a link to the console — a
 * trainer who knew Kavya came had to open a logging grid to say so. The two answers
 * Today's close-out and the Sessions tab already give are here too, with the same
 * actions and the same `−1` on the no-show.
 */
function MarkButtons({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'working' | string>('idle');
  /* `charge` only matters for a no-show. The free one (29 Nov 2026) is the late cancel a trainer forgives: it existed
     only in the schedule's panel, which a past session never opens, so from here a no-show could only cost a session. */
  const answer = async (came: boolean, charge = true) => {
    setState('working');
    const r = came ? await markDone(bookingId) : await markNoShow({ id: bookingId, costsASession: charge });
    if (!r.ok) {
      setState(r.message ?? 'That did not go through.');
      return;
    }
    router.refresh();
  };
  const busy = state === 'working';
  return (
    <div className="sesh__mark">
      <Button variant="primary" size="sm" loading={busy} disabled={busy} onClick={() => void answer(true)}>
        They came · Done
      </Button>
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => void answer(false)}>
        No-show · −1
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => void answer(false, false)}>
        No-show · no charge
      </Button>
      {state !== 'idle' && !busy && <p className="small sesh__markerr" role="alert">{state}</p>}
    </div>
  );
}

/**
 * TAKE BACK A CANCEL, A NO-SHOW OR A DONE (29 Nov 2026; no-show and done added the same evening, F-11). *Reopen* lived only on the receipt toast the cancel left behind, so once
 * it faded nothing in the product could undo a cancel — while the log console told the trainer to "put it back on the
 * diary first". The same `POST /v1/sessions/{id}/reopen` as that toast.
 */
function ReopenButton({ bookingId, label = 'Reopen · back on the diary' }: { bookingId: string; label?: string }) {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'working' | string>('idle');
  const reopen = async () => {
    setState('working');
    const r = await reopenSession(bookingId);
    if (!r.ok) {
      setState(r.message ?? 'That did not go through.');
      return;
    }
    router.refresh();
  };
  const busy = state === 'working';
  return (
    <div className="sesh__mark">
      <Button variant="primary" size="sm" loading={busy} disabled={busy} onClick={() => void reopen()}>
        {label}
      </Button>
      {state !== 'idle' && !busy && <p className="small sesh__markerr" role="alert">{state}</p>}
    </div>
  );
}

function WorkoutLogView({ data }: { data: SessionDetailData }) {
  const { session, workout, plan } = data;
  const isDone = DONE.has(session.status);
  const isNoShow = NO_SHOW.has(session.status);
  /* A booking whose time has passed and which nobody closed. The log may be
     full; the money side is not settled until somebody says so. */
  const isCancelled = CANCELLED.has(session.status);
  const unmarked = session.bookingId !== null && !isDone && !isNoShow && !isCancelled;


  /* A LOGGED SESSION IS THE REVIEW (5 Dec 2026): figures, one card per movement with its next time, and the column
     that turns those into next week. The strip and the two-abreast stack below stay for the sessions with no log. */
  if (workout) {
    return (
      <div className="body">
        {unmarked && (
          <Why heading="Not marked" tone="warn" className="sesh__alarm">
            <p>
              This session has passed and nobody said what happened, so it has not touched{' '}
              {session.clientName.split(' ')[0]}&rsquo;s pack. A pack moves on <i>done</i> or <i>no-show</i>, never on{' '}
              <i>booked</i> — and a log full of sets is not either of them.{' '}
              <Link href={`/sessions/${data.routeId}/finish`}><b>Close it out</b></Link>.
            </p>
            {session.bookingId && <MarkButtons bookingId={session.bookingId} />}
          </Why>
        )}
        <SessionReview data={data} />
        {/* Done charges the pack, and was final once its toast had gone (F-11). The log is kept. */}
        {isDone && session.bookingId && (
          <div style={{ marginTop: 16 }}>
            <p className="small ink3">Marked done by mistake? Reopen it — the charge goes back on the pack and the log is kept.</p>
            <ReopenButton bookingId={session.bookingId} label="Reopen · not done" />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="body">

      {/* ── THE SESSION IS LOGGED AND THE MONEY IS NOT SETTLED ──────────────
          The one state this page exists to make impossible to miss. A log full
          of sets says nothing about whether the session came off the client's
          pack, and a trainer scanning history has no other way to tell.

          Full width, ABOVE the two columns, and that is deliberate: this is the
          one thing on the page that is wrong and needs a person, and a callout
          inside a column is a callout somebody scrolls past. */}
      {isCancelled && (
        <Why heading="Cancelled" className="sesh__alarm">
          <p>
            This session was cancelled. It stays in the diary, cost {session.clientName.split(' ')[0]} nothing, and
            cannot be logged. If they trained after all, reopen it: it goes back on the diary as booked, and from
            there it can be logged and marked done.
          </p>
          {session.bookingId && <ReopenButton bookingId={session.bookingId} />}
        </Why>
      )}

      {unmarked && (
        <Why heading="Not marked" tone="warn" className="sesh__alarm">
          <p>
            This session has passed and nobody said what happened, so it has not touched{' '}
            {session.clientName.split(' ')[0]}&rsquo;s pack. A pack moves on <i>done</i> or{' '}
            <i>no-show</i>, never on <i>booked</i> — and a log full of sets is not either of them.{' '}
            {/* Frame 5b is built on the log: `getFinish` goes through `getConsole`
                and there is nothing to finish without one. A session nobody
                logged goes to the console instead, which offers to start one. */}
            <Link href={`/sessions/${data.routeId}/${workout ? 'finish' : 'log'}`}>
              <b>{workout ? 'Close it out' : 'Open the console'}</b>
            </Link>
            .
          </p>
          {session.bookingId && <MarkButtons bookingId={session.bookingId} />}
        </Why>
      )}

      {/* ── THE NO-SHOW, AND THE ONE THING WORTH DOING ABOUT IT ────────────
          This card used to state the fact and stop: *marked as a no-show, no
          workout was logged.* True, and a dead end — a trainer reading it has
          exactly one useful next move, which is to ask the client what happened,
          and until now that meant leaving the page to find their number.

          `missed_session`, not `check_in`: the difference is the whole reason
          there are two templates. `check_in` asks how the week is going, which
          is a question; this one names what happened and offers to move things
          around, without a reproach in it — because the commonest reason
          somebody misses a session is that their week went wrong, and a message
          that reads as a telling-off is how a recoverable client becomes a lost
          one. */}
      {/* The same two columns the upcoming view takes, and the log is what the
          main one carries. The side column is unchanged between the two states
          on purpose: a trainer moving between a session they are about to run
          and one they ran last week should find the client's notes in the same
          place both times. */}
      <div className="sesh sesh--log">
        <div className="sesh__main">
          {isNoShow && !workout && (
            <Card>
              <p className="small">
                This session was marked as a no-show. No workout was logged.
              </p>
              <div style={{ marginTop: 10 }}>
                <NudgeButton
                  clientId={session.clientId}
                  clientName={session.clientName}
                  template="missed_session"
                  className="btn btn--sm btn--secondary"
                />
              </div>
              {/* A mis-tapped no-show cost the client a session with no way back once its toast had gone: the
                  grid does not draw a no-show, and this page offered only *Check in* (F-11). Reopen reverses the
                  charge and puts the booking back as unmarked, where *No-show · no charge* is one tap. */}
              {session.bookingId && (
                <div style={{ marginTop: 12 }}>
                  <p className="small ink3">Marked by mistake, or want to waive it? Reopen it — the session goes back on {session.clientName.split(' ')[0]}&rsquo;s pack.</p>
                  <ReopenButton bookingId={session.bookingId} label="Reopen · take the no-show back" />
                </div>
              )}
            </Card>
          )}

          {isDone && (
            <Card>
              {!workout && <p className="small">Session marked done — no workout log was created.</p>}
              {/* Done charges the pack too, and was just as final once its toast had gone (F-11). The log is kept. */}
              {session.bookingId && (
                <div style={{ marginTop: workout ? 0 : 12 }}>
                  <p className="small ink3">Marked done by mistake? Reopen it — the charge goes back on the pack and the log is kept.</p>
                  <ReopenButton bookingId={session.bookingId} label="Reopen · not done" />
                </div>
              )}
            </Card>
          )}

          {/* ── ONE STACK, AND THE PLAN TABLE IS GONE FROM THIS VIEW ────────
              A logged session used to draw its movements TWICE: once as cards
              at the top, and again as a table at the foot whose columns were
              the same prescription plus the `Last time` figure the cards could
              not see. Everything that table uniquely said now lives on the card
              for the movement it says it about — the prescription in the spine,
              the history beside it, the skips as cards of their own — so what
              remained at the foot of the page was a second, differently-shaped
              rendering of the screen above it. That is the duplication that
              made this page unreadable: not too little information, the same
              information twice in two shapes.

              `PlanTable` is untouched and still carries the UPCOMING view,
              where it is the whole point of the screen — there are no logged
              sets to hang the prescription off, so the table IS the plan. */}
          {/* `.sesh__ex` and not the cards loose in `.sesh__main`: the stack
              runs two abreast on a wide window and the column also holds
              full-width things (the no-show card above), so the grid has to
              be a box around the cards rather than a rule on the column. See
              `.sesh__ex` in app.css for the measurements. */}
          {/* NOTHING LOGGED: THE PLAN, ONCE, AS A PLAN (24 Nov 2026). A no-show or an
              unmarked session with no log drew every movement as a "Not logged" card
              saying "a swap or a call made on the floor" — the explanation for a skipped
              movement in a session that HAPPENED, five times over one that did not. The
              upcoming view's table says what was planned in one block. */}
          {plan && (
            <PlanTable
              plan={plan}
              clientId={session.clientId}
              clientName={session.clientName}
              now={data.now}
              done={false}
            />
          )}
        </div>

        <div className="sesh__side">

          <ClientNotes
            clientId={session.clientId}
            clientName={session.clientName}
            notes={data.notes}
          />

          {session.notes && <NotesCard title="Session notes" body={session.notes} />}

          <DetailsCard data={data} />
        </div>
      </div>
    </div>
  );
}

/** "Mon 7 Dec, 5:00–6:00 pm" — the booking's own window, for a session still to come. */
function upcomingWhen(at: number, minutes: number): string {
  const d = new Date(at);
  const from = d.getHours() * 60 + d.getMinutes();
  return `${dayStamp(at).replace(' · ', ' ')}, ${formatMinuteRange(from, from + minutes).replace(/ (AM|PM)/g, (m) => m.toLowerCase())}`;
}

/* ─────────────────────────────────────────────────── main component ── */

export function SessionDetail({ data }: { data: SessionDetailData }) {
  const { session } = data;
  const { time, meridiem } = clockParts(session.scheduledAt);
  const stamp = dayStamp(session.scheduledAt);
  const state = stateOf(data);
  const chip = STATE_CHIP[state];
  const isUpcoming = state === 'upcoming';
  /* Marked done with no log (5 Dec 2026): its own view, `SessionUnlogged`. */
  const unlogged = state === 'done' && !session.hasLog;

  const crumbLabel = `${session.clientName} · ${stamp}`;
  const head = data.plan?.dayLabel ?? data.plan?.programName ?? null;

  return (
    <>
      {/* On a phone the bar names the session and is the way back to Workouts (the reference's ‹ Meera · Full body). */}
      <TopBar
        crumb="Sessions"
        title={`${session.clientName.split(' ')[0]}${head ? ` · ${head}` : ''}`}
        subtitle={`${stamp}${session.bookingId ? `, ${time} ${meridiem}` : ''} · ${relativeDays(data.now, session.scheduledAt)}`}
        titleHref="/programs/workouts"
        backLabel="Back to Workouts"
      />
      <main className="main">
        {/* `.ph--sesh` is the phone's header shape — the crumb and the two verbs
            on one row above the name, rather than three rows. See `.ph--sesh` in
            app.css; a class per screen is what stops one screen's answer becoming
            every screen's. */}
        <div className={`ph ph--sesh${(data.workout && !isUpcoming) || unlogged || isUpcoming ? ' ph--rev' : ''}`}>
          <div className="ph__row">
            <div className="sesh__id">
              <nav className="crumbs" aria-label="Breadcrumb">
                <Link href="/programs/workouts">Workouts</Link>
                <i aria-hidden="true">/</i>
                <b>{crumbLabel}</b>
              </nav>

              {/* The chip sits WITH the name and not under it. It is the answer
                  to the first question anybody opening this page has, and the
                  title is where the eye already is.

                  BESIDE the `h1` and not inside it. The first version nested the
                  chip in the heading, and the accessible name came out as
                  "Vikram Rao · Lower ADone" — the visual gap between a heading
                  and a chip is a margin, and a margin is not a word boundary.
                  The status is not part of what this page is called, so it is
                  not part of the heading; the flex row holds them together. */}
              <div className="sesh__title">
                <h1 className="ph__t">
                  {session.clientName}
                  {head && (
                    <span className="ink3" style={{ fontWeight: 600 }}>
                      {' '}&middot; {head}
                    </span>
                  )}
                </h1>
                {isUpcoming ? (
                  <>
                    <span className="tag tag--info">{relativeDays(data.now, session.scheduledAt).replace(/^in /, 'In ')}</span>
                    {data.upcoming?.prepAvailable && (
                      data.upcoming.confirmedAt != null
                        ? <span className="tag tag--ok">Confirmed</span>
                        : <span className="tag tag--warn">Not confirmed</span>
                    )}
                  </>
                ) : (
                  <>
                    <span className={`tag ${chip.cls}`}>{chip.label}</span>
                    {unlogged && <span className="tag tag--warn">Not logged</span>}
                  </>
                )}
              </div>

              {/* The clock, and how far away it is. A date alone does not answer
                  *how soon*, which is the question an upcoming session is opened
                  with — and on one already past, the distance is what tells a
                  trainer whether they are reading last week or last quarter. */}
              <p className="ph__sub">
                {isUpcoming && session.bookingId ? upcomingWhen(session.scheduledAt, session.minutes) : (
                  <>
                    {stamp}
                    {session.bookingId ? ` · ${time} ${meridiem}` : ''}
                  </>
                )}
                {data.extras?.place ? ` · ${data.extras.place}` : ''}
                {data.plan && (
                  <>
                    {' · '}
                    <Link className="sesh__prog" href={`/clients/${session.clientId}/program/${data.plan.programId}`}>
                      {data.plan.programName}
                      {data.plan.week != null ? `, week ${data.plan.week}` : ''}
                      {isUpcoming && data.plan.templateDay != null ? `, day ${data.plan.templateDay}` : ''}
                    </Link>
                  </>
                )}
                {session.bookingId && !isUpcoming && (
                  <span className="ink3"> · {relativeDays(data.now, session.scheduledAt)}</span>
                )}
              </p>
            </div>

            <div className="ph__acts">
              {/* *All sessions* used to stand here, one row under a breadcrumb
                  whose first link goes to the same place — two controls, one
                  destination, eight pixels apart. The breadcrumb is the one that
                  survives: it is where a back-out is looked for, and it costs no
                  space in the action row that the primary verb wanted. */}
              <Button
                href={`/clients/${session.clientId}`}
                variant="secondary"
                size="sm"
              >
                Client file
              </Button>
              {/* This page READS a session; the console WRITES one. Two screens
                  and not one, because the read is a record of what happened and
                  the write is a grid with a keyboard model — and the same id
                  addresses both, which is why `/sessions/:id/log` keys off the
                  booking wherever there is one. */}
              {/* Lime only where logging IS the next thing: a session still to come. A
                  finished one has no next step, a no-show's is the message to the
                  client, and an unmarked one's is *Done* in the alarm below. */}
              {/* Done with no log: the verb is the gap card's own primary, beside the reason for it. A cancelled session
                  cannot be logged (the server refuses); its way back is *Reopen*, below. */}
              {!unlogged && state !== 'cancelled' && (
                <Button
                  href={`/sessions/${data.routeId}/log`}
                  variant={isUpcoming ? 'primary' : 'secondary'}
                  size="sm"
                >
                  {session.hasLog ? (state === 'done' ? 'Edit the log' : 'Open the log') : isUpcoming ? 'Start logging' : 'Log this session'}
                </Button>
              )}
              {/* The post-session message, with the bests this session set in it (`{wins}`). Drafted by the server
                  from the trainer's own wording, opened in WhatsApp, never sent for them. Done sessions only: the
                  server refuses a summary of one that is not. */}
              {state === 'done' && (
                <NudgeButton
                  clientId={session.clientId}
                  clientName={session.clientName}
                  template="session_summary"
                  sessionId={session.bookingId ?? data.routeId}
                  label={`Send ${session.clientName.split(' ')[0]} a summary`}
                  className={`btn btn--sm ${unlogged ? 'btn--secondary' : 'btn--primary'}`}
                  showContactedNote={false}
                />
              )}
            </div>
          </div>
        </div>

        {isUpcoming ? <SessionUpcoming data={data} /> : unlogged ? <SessionUnlogged data={data} /> : <WorkoutLogView data={data} />}
      </main>
    </>
  );
}
