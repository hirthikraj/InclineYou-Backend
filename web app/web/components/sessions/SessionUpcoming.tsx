'use client';

/**
 * A SESSION STILL TO COME (5 Dec 2026, from the reference) — what `/sessions/:id` is before the log opens.
 *
 * The plan IS the page, as it always was; what the reference added is that the plan can be changed for this session
 * only (V64 `session_target`, laid down onto the sets when the log opens, the program untouched), that a target below
 * what the client last lifted is asked about rather than silently kept, and a right column that walks the booking to
 * the session: booked, reminded, confirmed, there. Nothing on it sends: *Send a reminder* opens the trainer's own
 * WhatsApp with the message drafted, and *confirmed* is the trainer's mark, because nothing reads the reply.
 *
 * Against a backend before V64 (`prepAvailable` false) the steppers, the confirmation and the checklist are not
 * drawn — a write that would 404 is not offered.
 */

import { useState, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import type { ClientNoteWire } from '@/lib/clients/client-api';
import type { PlannedRow, SessionDetailData, UpcomingExtras } from '@/lib/sessions/api';
import {
  aheadOf, belowLastTime, isWarmup, loadFor, stepOf, versusLast,
} from '@/lib/sessions/upcoming';
import {
  addChecklistItem, confirmSession, removeChecklistItem, setSessionTarget, tickChecklistItem,
} from '@/lib/sessions/prep-actions';
import { cancelSession } from '@/lib/schedule/actions';
import { stampAnchor } from '@/lib/schedule/view';
import { avatarToken, clockParts, dayStamp, initials } from '@/lib/today/time';
import { newId } from '@/lib/ids';
import { useToast } from '@/lib/toast/store';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';

const kg = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Mon 7 Dec" */
const dayShort = (at: number) => dayStamp(at).replace(' · ', ' ');
/** "5 pm", "5:30 pm" */
function clockShort(at: number): string {
  const { time, meridiem } = clockParts(at);
  return `${time.endsWith(':00') ? time.slice(0, -3) : time} ${meridiem.toLowerCase()}`;
}
function clockFull(at: number): string {
  const { time, meridiem } = clockParts(at);
  return `${time} ${meridiem.toLowerCase()}`;
}

function restClock(seconds: number | null): string | null {
  if (seconds == null || seconds <= 0) return null;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function setsReps(row: PlannedRow): string | null {
  const effort = row.targetEffortSaid ?? (row.targetReps != null ? String(row.targetReps) : null);
  if (row.targetSets != null && effort != null) return `${row.targetSets} × ${effort}`;
  if (row.targetSets != null) return `${row.targetSets} set${row.targetSets === 1 ? '' : 's'}`;
  return effort;
}

function lastFigure(row: PlannedRow): string | null {
  const l = row.lastTime;
  if (!l) return null;
  if (l.said) return l.said;
  if (l.loadKg != null && l.reps != null) return `${kg(l.loadKg)} kg × ${l.reps}`;
  if (l.loadKg != null) return `${kg(l.loadKg)} kg`;
  if (l.reps != null) return `${l.reps} reps`;
  return `${l.setCount} sets`;
}

/* ───────────────────────────────────────────────────────── the figures ── */

export function Figures({ data, targets }: { data: SessionDetailData; targets: Record<string, number> }) {
  const a = aheadOf(data, targets);
  const { session } = data;
  const day = data.plan?.dayLabel?.toLowerCase();
  const total = a?.against ? a.against.up + a.against.same + a.against.down : 0;
  const spare = a?.minutes != null ? session.minutes - a.minutes : null;
  const fill = a?.minutes != null ? Math.min(100, (a.minutes / session.minutes) * 100) : 0;

  return (
    <div className="sxr-figs sxr-figs--4">
      {a && (
        <div className="sxr-fig">
          <span className="sxr-fig__k">The work</span>
          <b className="sxr-fig__v tnum">
            {a.exercises}<small> exercise{a.exercises === 1 ? '' : 's'} · {a.sets} sets</small>
          </b>
          <span className="sxr-fig__s">
            {[data.plan?.dayLabel, data.plan?.templateDay != null ? `day ${data.plan.templateDay}` : null,
              data.plan?.week != null ? `of week ${data.plan.week}` : null].filter(Boolean).join(' ').replace(/^(.)/, (c) => c.toUpperCase())}
          </span>
        </div>
      )}
      {a?.minutes != null && (
        <div className="sxr-fig">
          <span className="sxr-fig__k">Time it needs</span>
          <b className="sxr-fig__v tnum">~{a.minutes}<small> of {session.minutes} min</small></b>
          <span className="sxr-bar" aria-hidden="true">
            <i className={spare != null && spare < 0 ? 'sxr-bar__warn' : 'sxr-bar__ok'} style={{ width: `${fill}%` }} />
          </span>
          <span className="sxr-fig__s">
            {spare == null ? '' : spare > 0 ? `Fits, with ${spare} min to spare` : spare === 0 ? 'Fills the booking' : `Runs about ${-spare} min over`}
          </span>
        </div>
      )}
      {a?.against && (
        <div className="sxr-fig">
          <span className="sxr-fig__k">Against last time</span>
          <b className="sxr-fig__v tnum">
            {a.against.up} heavier<small> · {a.against.same} same · {a.against.down} lighter</small>
          </b>
          <span className="sxr-bar" aria-hidden="true">
            <i className="sxr-bar__ok" style={{ width: `${(a.against.up / total) * 100}%` }} />
            <i className="sxr-bar__same" style={{ width: `${(a.against.same / total) * 100}%` }} />
            <i className="sxr-bar__warn" style={{ width: `${(a.against.down / total) * 100}%` }} />
          </span>
          <span className="sxr-fig__s">
            {a.against.lastAt != null ? `Last ${day ? `${day} ` : ''}day: ${dayShort(a.against.lastAt)}` : 'Each movement against its last outing'}
          </span>
        </div>
      )}
      <div className="sxr-fig">
        <span className="sxr-fig__k">Where</span>
        <b className="sxr-fig__v">{session.mode === 'remote' ? 'Online' : 'In person'}</b>
        <span className="sxr-fig__s">{session.mode === 'remote' ? 'A video call' : data.upcoming?.place ?? 'On the floor'}</span>
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────── the plan ── */

function Stepper({
  row, value, planned, disabled, onChange,
}: {
  row: PlannedRow; value: number; planned: number | null; disabled: boolean; onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const step = stepOf(value);
  const commit = () => {
    if (draft == null) return;
    const n = Number(draft.replace(',', '.'));
    setDraft(null);
    if (Number.isFinite(n) && n >= 0 && n <= 1000 && n !== value) onChange(Math.round(n * 100) / 100);
  };
  const changed = planned != null && value !== planned;
  return (
    <span className="upx-step" data-changed={changed ? '' : undefined}>
      <button type="button" aria-label={`${row.exerciseName}: ${kg(step)} kg lighter`} disabled={disabled || value - step < 0}
        onClick={() => onChange(Math.max(0, Math.round((value - step) * 100) / 100))}>−</button>
      <label>
        <span className="sr-only">{row.exerciseName}, kilograms for this session</span>
        <input inputMode="decimal" className="tnum" value={draft ?? kg(value)} disabled={disabled}
          onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <i>kg</i>
      </label>
      <button type="button" aria-label={`${row.exerciseName}: ${kg(step)} kg heavier`} disabled={disabled}
        onClick={() => onChange(Math.round((value + step) * 100) / 100)}>+</button>
    </span>
  );
}

export function PlanCard({
  data, up, targets, setTarget, pending, title = 'The plan', estimate = true,
}: {
  data: SessionDetailData;
  up: UpcomingExtras | undefined;
  targets: Record<string, number>;
  setTarget: (row: PlannedRow, load: number | null) => void;
  pending: boolean;
  title?: string;
  /** The time-it-needs sentence; meaningless once the session is past. */
  estimate?: boolean;
}) {
  const plan = data.plan;
  if (!plan) {
    return (
      <Card title="The plan">
        <p className="small">
          No program is attached to this session, so there is nothing prescribed to show. The log will still take it —
          an unplanned session is a session.{' '}
          <Link href={`/clients/${data.session.clientId}/programs`}>{data.session.clientName.split(' ')[0]}&rsquo;s programs</Link>.
        </p>
      </Card>
    );
  }
  const first = data.session.clientName.split(' ')[0];
  const warm = plan.exercises.filter(isWarmup);
  const rows = plan.exercises.filter((r) => !isWarmup(r));
  const editable = Boolean(up?.prepAvailable);
  const lastAt = rows.reduce<number | null>((m, r) => (r.lastTime && (m == null || r.lastTime.at > m) ? r.lastTime.at : m), null);
  const minutes = aheadOf(data, targets)?.minutes;
  const sets = rows.reduce((n, r) => n + (r.targetSets ?? 0), 0);

  return (
    <section className="card upx-plan" aria-labelledby="upx-plan-h">
      <header className="upx-plan__hd">
        <h2 id="upx-plan-h" className="card__t">{title}</h2>
        <span className="small ink3 upx-plan__n">{rows.length} exercise{rows.length === 1 ? '' : 's'} · {sets} sets</span>
        <p className="small ink3">
          {editable
            ? 'Change a target for this session only. The program stays the same unless you change it there.'
            : `${plan.programName}${plan.week != null ? `, week ${plan.week}` : ''}`}
        </p>
      </header>

      {warm.length > 0 && (
        <div className="upx-warm">
          <span className="upx-warm__i" aria-hidden="true">W</span>
          <span><b>{warm[0].section}</b> · {warm.map((w) => w.exerciseName).join(', ')}</span>
          <span className="small ink3">not counted</span>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="small ink3 upx-plan__empty">
          This day has no exercises yet. <Link href={`/clients/${data.session.clientId}/program/${plan.programId}`}>Open the program</Link> to add them.
        </p>
      ) : (
        <table className="upx-tbl">
          <caption className="sr-only">The movements for this session, with what was done the last time each came up.</caption>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Order</span></th>
              <th scope="col">Exercise</th>
              <th scope="col" className="num">Sets × reps</th>
              <th scope="col">{editable ? 'Target for this session' : 'Target'}</th>
              <th scope="col">Last time{lastAt != null ? ` · ${dayShort(lastAt).split(' ').slice(1).join(' ')}` : ''}</th>
              <th scope="col" className="num">Rest</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const load = loadFor(row, targets);
              const vs = versusLast(row, load);
              const ask = editable ? belowLastTime(row, targets) : null;
              const changed = row.plannedFrom != null && targets[row.plannedFrom] !== undefined && targets[row.plannedFrom] !== row.targetLoad;
              return (
                <RowPair key={row.plannedFrom ?? row.exerciseId}>
                  <tr data-ask={ask ? '' : undefined}>
                    <td><span className="upx-n">{i + 1}</span></td>
                    <th scope="row" className="upx-ex">
                      <b>{row.exerciseName}</b>
                      {row.muscleGroup && <span className="upx-ex__m">{row.muscleGroup}</span>}
                      {/* The phone's card has no columns: the prescription and rest ride under the name. */}
                      <span className="upx-ex__ph">
                        {[row.muscleGroup ? row.muscleGroup[0].toUpperCase() + row.muscleGroup.slice(1) : null, setsReps(row),
                          restClock(row.restSeconds) ? `rest ${restClock(row.restSeconds)}` : null].filter(Boolean).join(' · ')}
                      </span>
                    </th>
                    <td className="num tnum upx-sr" data-l="Sets × reps">{setsReps(row) ?? <span className="ink3">—</span>}</td>
                    <td data-l="Target">
                      {editable && row.kgLoad && load != null && row.plannedFrom ? (
                        <>
                          <Stepper row={row} value={load} planned={row.targetLoad} disabled={pending}
                            onChange={(v) => setTarget(row, v === row.targetLoad ? null : v)} />
                          {changed && (
                            <button type="button" className="upx-reset small" onClick={() => setTarget(row, null)} disabled={pending}>
                              Program says {kg(row.targetLoad ?? 0)} kg · reset
                            </button>
                          )}
                        </>
                      ) : load != null && load > 0 ? (
                        <span className="tnum">{row.targetLoadSaid ?? `${kg(load)} kg`}</span>
                      ) : (
                        <span className="ink2">{row.kgLoad === false && row.targetLoad == null ? 'Bodyweight' : '—'}</span>
                      )}
                    </td>
                    <td data-l="Last time">
                      {row.lastTime ? (
                        <span className="upx-last">
                          <b className="tnum"><i className="upx-last__k">Last: </i>{lastFigure(row)}</b>
                          {vs && <span className={`tag upx-vs ${vs.kind === 'up' ? 'tag--ok' : vs.kind === 'down' ? 'tag--warn' : ''}`}>{vs.label}</span>}
                        </span>
                      ) : (
                        <span className="ink3">First time</span>
                      )}
                    </td>
                    <td className="num tnum" data-l="Rest">{restClock(row.restSeconds) ?? <span className="ink3">—</span>}</td>
                  </tr>
                  {ask && (
                    <tr className="upx-ask">
                      <td />
                      <td colSpan={5}>
                        <div className="upx-ask__b">
                          <p>
                            Planned {kg(ask.planned)} kg, but {first} did {kg(ask.last)} kg{ask.reps != null ? ` × ${ask.reps}` : ''} last
                            time. A deload, or a slip in the program?
                          </p>
                          <Button size="sm" variant="secondary" disabled={pending} onClick={() => setTarget(row, ask.last)}>
                            Use {kg(ask.last)} kg today
                          </Button>
                          <button type="button" className="upx-link small" disabled={pending} onClick={() => setTarget(row, ask.planned)}>
                            It&rsquo;s a deload<span className="sxr-desk">, keep it</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </RowPair>
              );
            })}
          </tbody>
        </table>
      )}

      <footer className="upx-plan__ft small ink3">
        <span>
          {estimate && minutes != null
            ? `About ${minutes} minutes: ${sets} sets at about 40 s each, the rests the plan sets, and a minute between movements${warm.length ? ', not counting the warm-up' : ''}.`
            : ''}
        </span>
        <Link href={`/clients/${data.session.clientId}/program/${plan.programId}`}>Edit in the program</Link>
      </footer>
    </section>
  );
}

function RowPair({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/* ──────────────────────────────────────────────────── before the day ── */

function BeforeCard({ data, up, phone = false }: { data: SessionDetailData; up: UpcomingExtras | undefined; phone?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [cancelling, setCancelling] = useState(false);
  const { session } = data;
  const first = session.clientName.split(' ')[0];
  const at = session.scheduledAt;
  const sameDay = new Date(at).toDateString() === new Date(data.now).toDateString();
  const confirmed = up?.confirmedAt ?? null;
  const reminded = up?.remindedAt ?? null;
  const booking = Boolean(session.bookingId);

  const mark = (yes: boolean) =>
    start(async () => {
      const r = await confirmSession(session.bookingId ?? data.routeId, yes);
      if (!r.ok) toast.show({ tone: 'danger', title: 'Not saved', body: r.message });
      router.refresh();
    });

  const cancel = (who: 'trainer' | 'client') =>
    start(async () => {
      const r = await cancelSession(session.bookingId ?? data.routeId, who);
      if (!r.ok) {
        toast.show({ tone: 'danger', title: 'Not cancelled', body: 'message' in r ? r.message : undefined });
        return;
      }
      toast.show({ variant: 'receipt', tone: 'ok', title: 'Session cancelled', body: `${first} is not told automatically.` });
      setCancelling(false);
      router.refresh();
    });

  const steps: { done: boolean; t: string; s: React.ReactNode }[] = [
    {
      done: true,
      t: 'Booked',
      s: up?.bookedAt != null ? `On your diary since ${dayShort(up.bookedAt)}` : `On your diary for ${dayShort(at)}, ${clockShort(at)}`,
    },
    {
      done: reminded != null,
      t: `Remind ${first}`,
      s: reminded != null
        ? `Reminder opened in WhatsApp ${dayShort(reminded)}, ${clockShort(reminded)}`
        : 'Today shows the button the day before',
    },
  ];
  if (up?.prepAvailable) {
    steps.push({
      done: confirmed != null,
      t: confirmed != null ? `${first} confirmed` : `${first} confirms`,
      s: confirmed != null ? (
        <>
          Marked {dayShort(confirmed)} ·{' '}
          <button type="button" className="upx-link" disabled={pending} onClick={() => mark(false)}>Undo</button>
        </>
      ) : (
        <>
          Mark it when they reply ·{' '}
          <button type="button" className="upx-link" disabled={pending} onClick={() => mark(true)}>Mark confirmed</button>
        </>
      ),
    });
  }
  steps.push({ done: false, t: 'Session', s: `${dayShort(at)}, ${clockFull(at)}` });

  const nextIdx = steps.findIndex((st) => !st.done);
  const short: Record<string, string> = { [`Remind ${first}`]: 'Reminder', [`${first} confirms`]: 'Confirms', [`${first} confirmed`]: 'Confirmed' };

  return (
    <Card
      title={sameDay ? `Before ${clockShort(at)}` : `Before ${WEEKDAY[new Date(at).getDay()]}`}
      className={phone ? 'upx-before upx-before--ph' : 'upx-before upx-before--desk'}
    >
      {phone ? (
        <>
          {/* THE PHONE'S WALK (from the mobile reference): the same four steps as one bar, done filled, the next lit. */}
          <ol className="upx-seg" aria-label="From booking to session">
            {steps.map((st, i) => (
              <li key={st.t} data-done={st.done ? '' : undefined} data-next={i === nextIdx ? '' : undefined}>
                <i aria-hidden="true" />
                <span>{short[st.t] ?? st.t}{st.done ? <span className="sr-only"> (done)</span> : null}</span>
              </li>
            ))}
          </ol>
          <p className="small ink3 upx-seg__s">
            {reminded != null ? `Reminder opened ${dayShort(reminded)}, ${clockShort(reminded)}.` : 'Not reminded yet.'}
            {up?.prepAvailable && (
              confirmed != null ? (
                <> {first} confirmed · <button type="button" className="upx-link" disabled={pending} onClick={() => mark(false)}>Undo</button></>
              ) : (
                <> <button type="button" className="upx-link" disabled={pending} onClick={() => mark(true)}>Mark confirmed</button> when they reply.</>
              )
            )}
          </p>
        </>
      ) : (
      <ol className="upx-steps">
        {steps.map((st) => (
          <li key={st.t} data-done={st.done ? '' : undefined}>
            <span className="upx-steps__d" aria-hidden="true">{st.done ? '✓' : ''}</span>
            <span className="upx-steps__t">
              <b>{st.t}</b>
              <span>{st.s}</span>
            </span>
            {st.done && <span className="sr-only">done</span>}
          </li>
        ))}
      </ol>
      )}
      <div className="upx-acts">
        <NudgeButton
          clientId={session.clientId}
          clientName={session.clientName}
          template="session_reminder"
          sessionId={session.bookingId ?? undefined}
          label={reminded != null ? 'Send another reminder' : 'Send a reminder'}
          className={`btn ${reminded != null ? 'btn--secondary' : 'btn--primary'} upx-acts__main`}
          showContactedNote={false}
        />
        {booking && (
          <>
            <Button href={`/schedule?view=day&d=${stampAnchor(at)}`} variant="secondary">Move it</Button>
            <Button variant="secondary" className="upx-danger" onClick={() => setCancelling((v) => !v)} disabled={pending}>{phone ? 'Cancel' : 'Cancel session'}</Button>
          </>
        )}
      </div>
      {cancelling && (
        <div className="upx-cancel" role="group" aria-label="Cancel this session">
          <p className="small">Who cancelled? Either way nothing is charged and {first} is not told automatically.</p>
          <div>
            <Button size="sm" variant="danger" disabled={pending} onClick={() => cancel('client')}>{first} cancelled</Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => cancel('trainer')}>I cancelled</Button>
            <button type="button" className="upx-link small" onClick={() => setCancelling(false)}>Keep it</button>
          </div>
        </div>
      )}
      <p className="small ink3 upx-foot" hidden={phone}>Nothing sends on its own. Reminders open your WhatsApp with the message ready.</p>
    </Card>
  );
}

/* ──────────────────────────────────────────────────────── the client ── */

export function ClientCard({ data, up, compact = false }: { data: SessionDetailData; up: UpcomingExtras | undefined; compact?: boolean }) {
  const { session } = data;
  const pinned: ClientNoteWire[] = data.notes.filter((n) => n.pinned);
  const plan = data.plan;
  const lastSame = plan?.exercises.reduce<{ at: number; sessionId?: string } | null>(
    (m, r) => (r.lastTime && (m == null || r.lastTime.at > m.at) ? { at: r.lastTime.at, sessionId: r.lastTime.sessionId } : m), null);
  const day = plan?.dayLabel?.toLowerCase();
  const pack = up?.pack;
  return (
    <Card className={compact ? 'upx-client upx-client--compact' : 'upx-client'}>
      <div className="sxr-who">
        <span className="av av--sm" style={{ background: avatarToken(session.clientId) }}>{initials(session.clientName)}</span>
        <Link className="sxr-who__n" href={`/clients/${session.clientId}`}>{session.clientName}</Link>
        <Link className="small" href={`/clients/${session.clientId}/information`}>All notes</Link>
      </div>
      {pinned.length > 0 && (
        <div className="sxr-pin">
          <span className="sxr-pin__k">Before every session</span>
          {pinned.map((n) => <p key={n.id}>{n.body}</p>)}
        </div>
      )}
      <dl className="upx-kv">
        {plan && (
          <div><dt>Program</dt><dd>{plan.programName}{plan.week != null ? ` · week ${plan.week}` : ''}</dd></div>
        )}
        {pack && (
          <div>
            <dt>Pack</dt>
            <dd>{pack.left != null && pack.total != null ? `${pack.left} of ${pack.total} sessions left` : pack.name}</dd>
          </div>
        )}
        {up?.lastSession && (
          <div>
            <dt>Last session</dt>
            <dd><Link href={`/sessions/${up.lastSession.sessionId}`}>{dayShort(up.lastSession.at)}</Link></dd>
          </div>
        )}
        {up?.goal && <div><dt>Goal</dt><dd>{up.goal}</dd></div>}
      </dl>
      {/* On a phone the header card carries the name and the pinned note, so this card ends on the way into the file. */}
      {compact && (
        <Link className="upx-file" href={`/clients/${session.clientId}`}>
          {session.clientName.split(' ')[0]}&rsquo;s file <span aria-hidden="true">›</span>
        </Link>
      )}
      {lastSame?.sessionId && lastSame.sessionId !== up?.lastSession?.sessionId && (
        <Link className="small upx-more" href={`/sessions/${lastSame.sessionId}`}>
          See their last {day ? `${day} ` : ''}session, {dayShort(lastSame.at).split(' ').slice(1).join(' ')}
        </Link>
      )}
    </Card>
  );
}

/* ─────────────────────────────────────────────────────── the checklist ── */

function Checklist({ data, up }: { data: SessionDetailData; up: UpcomingExtras }) {
  const router = useRouter();
  const toast = useToast();
  const sid = data.session.bookingId ?? data.routeId;
  const [items, setItems] = useState(up.checklist);
  const [text, setText] = useState('');
  const [, start] = useTransition();

  const fail = (message: string) => {
    toast.show({ tone: 'danger', title: 'Not saved', body: message });
    setItems(up.checklist);
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    const id = newId();
    setItems((xs) => [...xs, { id, body, doneAt: null }]);
    setText('');
    start(async () => {
      const r = await addChecklistItem(sid, id, body);
      if (!r.ok) fail(r.message);
      router.refresh();
    });
  };
  const tick = (id: string, done: boolean) => {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, doneAt: done ? Date.now() : null } : x)));
    start(async () => {
      const r = await tickChecklistItem(sid, id, done);
      if (!r.ok) fail(r.message);
    });
  };
  const remove = (id: string) => {
    setItems((xs) => xs.filter((x) => x.id !== id));
    start(async () => {
      const r = await removeChecklistItem(sid, id);
      if (!r.ok) fail(r.message);
    });
  };

  return (
    <section className="card upx-chk" aria-labelledby="upx-chk-h">
      <header className="upx-chk__hd">
        <h2 id="upx-chk-h" className="card__t">Your checklist<span className="sxr-desk"> for this session</span></h2>
        <span className="small ink3">Only you see this</span>
      </header>
      {items.length > 0 ? (
        <ul className="upx-chk__l">
          {items.map((it) => (
            <li key={it.id} data-done={it.doneAt != null ? '' : undefined}>
              <label>
                <input type="checkbox" checked={it.doneAt != null} onChange={(e) => tick(it.id, e.target.checked)} />
                <span>{it.body}</span>
              </label>
              <button type="button" className="upx-x" aria-label={`Remove “${it.body}”`} onClick={() => remove(it.id)}>×</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small ink3 upx-chk__e">Things to ask, check or film on the day. They stay with this session.</p>
      )}
      <form className="upx-chk__f" onSubmit={add}>
        <label className="sr-only" htmlFor="upx-chk-in">Add something to remember</label>
        <input id="upx-chk-in" maxLength={140} placeholder="Add something to remember"
          value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={!text.trim() || items.length >= 20}>Add</Button>
      </form>
    </section>
  );
}

/* ─────────────────────────────────────────────────── the phone's head ── */

/** Who, where in the plan, the confirmation, and the pinned note — the phone's replacement for the desk's header. */
function PhoneHead({ data }: { data: SessionDetailData }) {
  const s = data.session;
  const up = data.upcoming;
  const pinned = data.notes.filter((n) => n.pinned);
  const meta = [up?.place, data.plan ? `${data.plan.programName}${data.plan.week != null ? `, wk ${data.plan.week}` : ''}` : null]
    .filter(Boolean).join(' · ');
  return (
    <section className="sxr-me upx-me" aria-label="This session">
      <div className="sxr-me__r">
        <span className="av av--md" style={{ background: avatarToken(s.clientId) }}>{initials(s.clientName)}</span>
        <div className="sxr-me__t">
          {/* The page's heading on a phone, where the desk's `.ph` (and its h1) is hidden. */}
          <h1 className="sxr-me__n">{s.clientName}</h1>
          {meta && <span>{meta}</span>}
        </div>
        {up?.prepAvailable && (
          up.confirmedAt != null
            ? <span className="tag tag--ok">Confirmed</span>
            : <span className="tag tag--warn">Not confirmed</span>
        )}
      </div>
      {pinned.length > 0 && (
        <p className="upx-me__pin">
          <b>Before every session:</b> {pinned.map((n) => n.body).join(' ')}
        </p>
      )}
    </section>
  );
}

/* ────────────────────────────────────────────────────────────── page ── */

export function SessionUpcoming({ data }: { data: SessionDetailData }) {
  const router = useRouter();
  const toast = useToast();
  const up = data.upcoming;
  const [targets, setTargets] = useState<Record<string, number>>(up?.targets ?? {});
  const [pending, start] = useTransition();
  const sid = data.session.bookingId ?? data.routeId;

  const setTarget = (row: PlannedRow, load: number | null) => {
    if (!row.plannedFrom) return;
    const key = row.plannedFrom;
    const before = targets;
    setTargets((t) => {
      const next = { ...t };
      if (load == null) delete next[key];
      else next[key] = load;
      return next;
    });
    start(async () => {
      const r = await setSessionTarget(sid, key, load);
      if (!r.ok) {
        setTargets(before);
        toast.show({ tone: 'danger', title: 'Target not saved', body: r.message });
      }
      router.refresh();
    });
  };

  return (
    <div className="body">
      <PhoneHead data={data} />
      <BeforeCard data={data} up={up} phone />
      <Figures data={data} targets={targets} />
      <div className="sxr upx">
        <div className="sxr__main">
          <PlanCard data={data} up={up} targets={targets} setTarget={setTarget} pending={pending} />
          {up?.prepAvailable && <Checklist data={data} up={up} />}
          {data.session.notes && (
            <Card title="Session notes">
              <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{data.session.notes}</p>
            </Card>
          )}
        </div>
        <aside className="sxr__side">
          <BeforeCard data={data} up={up} />
          <ClientCard data={data} up={up} compact />
        </aside>
      </div>
      <div className="sxr-pbar">
        <Button href={`/sessions/${data.routeId}/log`} variant="secondary">Start logging</Button>
      </div>
    </div>
  );
}
