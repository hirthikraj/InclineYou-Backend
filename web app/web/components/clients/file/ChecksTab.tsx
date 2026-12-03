'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Check, Chevron, Plus } from '@/components/shell/Icons';
import { ScheduleSheet } from '@/components/clients/assessments/ScheduleSheet';
import type { ClientDetailWire } from '@/lib/clients/client-api';
import { endCycle, moveAssessment, sendAssessment, updateCycle } from '@/lib/assessments/actions';
import { assessmentHref } from '@/lib/assessments/address';
import { assessmentTag, type AssessmentWire, type ScheduleWire, type TemplateWire } from '@/lib/assessments/vocab';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { DateField } from '@/web-components/ui/DateField';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Message } from '@/web-components/ui/Message';
import { RowMenu, type RowMenuItem } from '@/web-components/ui/RowMenu';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Tag } from '@/web-components/ui/Tag';

import { DAY_MS, startOfDay } from '@/lib/today/time';

import { dateStr } from './shared';

/**
 * THE CLIENT FILE'S ASSESSMENTS — `/clients/:id/assessments` (3 Dec 2026, from the reference).
 *
 * Four bands, each answering what the one above leaves open:
 *
 * · **the review strip** — only when something came back and nobody has read it. Taken is not the end of an
 *   assessment; the client is waiting to hear what it said, so the oldest one is the button.
 * · **next assessment** beside **repeating checks** — the one thing to do next (start it, move it, send it), and
 *   the cycles that keep booking it.
 * · **results** — every one taken, newest first, with the review state on the row and a door into each.
 *
 * Progress is what the trainer recorded off the bar; this tab is what was measured and asked on a date. The
 * component and its class family were `Checks` / `.cfchk`; the rebuild is `.cfas` so the old rules cannot leak in.
 */

type Voice = { first: string; pos: string; obj: string };

function voiceOf(name: string, client?: ClientDetailWire): Voice {
  const first = name.trim().split(/\s+/)[0] || 'They';
  /* Pronouns only from what the client's record says (V43), never from a name. */
  if (client?.gender === 'female') return { first, pos: 'her', obj: 'her' };
  if (client?.gender === 'male') return { first, pos: 'his', obj: 'him' };
  return { first, pos: 'their', obj: 'them' };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00`);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Whole days from today to `ms` — against the server's instant, never `Date.now()`. */
function daysFrom(ms: number, now: number): number {
  return Math.round((startOfDay(ms) - startOfDay(now)) / DAY_MS);
}

/** *Today*, *Tomorrow*, *in 12 days*, *18 days ago*. */
function relative(ms: number, now: number): string {
  const d = daysFrom(ms, now);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** The cadence as an adjective where English has one — *monthly check* — and nothing where it does not. */
function cadenceWord(days: number): string | null {
  if (days === 1) return 'daily';
  if (days === 7) return 'weekly';
  if (days === 14) return 'fortnightly';
  if (days >= 28 && days <= 31) return 'monthly';
  return null;
}

function everyPhrase(days: number): string {
  if (days === 1) return 'Every day';
  if (days === 7) return 'Every week';
  if (days % 7 === 0) return `Every ${days / 7} weeks`;
  return `Every ${days} days`;
}

/** *6 measurements and 1 question*, with an unasked block left out. */
function askedPhrase(r: AssessmentWire): string {
  const parts = [
    r.measurements.asked > 0 ? plural(r.measurements.asked, 'measurement', 'measurements') : null,
    r.questions.asked > 0 ? plural(r.questions.asked, 'question', 'questions') : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'Nothing asked yet';
}

/** *6 measurements · 1 answer* — what came back. */
function gotPhrase(r: AssessmentWire): string {
  const parts = [
    r.measurements.asked > 0 ? plural(r.measurements.got, 'measurement', 'measurements') : null,
    r.questions.asked > 0 ? plural(r.questions.got, 'answer', 'answers') : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Nothing asked';
}

/** `YYYY-MM-DD` this many months from `now`: the server's move window is three months either way. */
function monthsFrom(now: number, months: number): string {
  const d = new Date(now);
  d.setMonth(d.getMonth() + months);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const whenOf = (r: AssessmentWire) => r.completedAt ?? dayOf(r.dueOn);

export function ChecksTab({
  clientId,
  clientName,
  client,
  onPortal = false,
  rows,
  schedules,
  templates,
  now,
}: {
  clientId: string;
  clientName: string;
  /** For pronouns (`gender`) only. */
  client?: ClientDetailWire;
  /** Accepted or paused — whether an assessment can be sent to them. */
  onPortal?: boolean;
  now: number;
  /** `null` where the read failed — see `loadClientAssessments`. */
  rows: AssessmentWire[] | null;
  /** This client's cycles, live first. `null` where the read failed. */
  schedules: ScheduleWire[] | null;
  /** The trainer's forms, for *Add*. */
  templates: TemplateWire[] | null;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const who = voiceOf(clientName, client);

  if (rows === null) {
    return (
      <div className="cfas">
        {/* NOT AN EMPTY STATE: a failed read drawn as *nothing asked yet* invents a fact about somebody's coaching. */}
        <Message tone="warn">
          The assessments could not be loaded just now. Everything else on this file is up to date; try again in a
          moment.
        </Message>
      </div>
    );
  }

  const sheet = adding && templates && (
    <ScheduleSheet
      clients={[]}
      clientId={clientId}
      onPortal={onPortal}
      templates={templates}
      onClose={(booked) => {
        setAdding(false);
        if (booked) router.refresh();
      }}
    />
  );
  const add = () => setAdding(true);

  const live = (schedules ?? []).filter((c) => c.endedAt === null);
  if (rows.length === 0 && live.length === 0) {
    return (
      <div className="cfas">
        {sheet}
        <EmptyState
          kind="first-run"
          title="No assessments yet"
          body={`Take a set of measurements and questions with ${who.first} in a session, and it is kept here.`}
          action={
            <Button variant="primary" onClick={add} disabled={templates === null}>
              Schedule the first assessment
            </Button>
          }
        />
      </div>
    );
  }

  /* Which number in its cycle each one is — *3rd check* — counted over every row of that cycle by due date. */
  const nth = new Map<string, number>();
  const bySchedule = new Map<string, AssessmentWire[]>();
  for (const r of rows) {
    if (!r.scheduleId) continue;
    bySchedule.set(r.scheduleId, [...(bySchedule.get(r.scheduleId) ?? []), r]);
  }
  for (const list of bySchedule.values()) {
    list.slice().sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.createdAt - b.createdAt)
      .forEach((r, i) => nth.set(r.id, i + 1));
  }
  const cycleOf = new Map((schedules ?? []).map((c) => [c.id, c]));

  /* Owed: every state that is not done, soonest first — a missed one's date is its urgency. */
  const owed = rows.filter((r) => r.state !== 'done').sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const taken = rows.filter((r) => r.state === 'done').sort((a, b) => whenOf(b) - whenOf(a));
  const toReview = taken.filter((r) => r.reviewedAt == null);

  return (
    <div className="cfas">
      {sheet}
      {toReview.length > 0 && <ReviewStrip waiting={toReview} anyReviewed={taken.length > toReview.length} who={who} clientId={clientId} now={now} />}
      <div className="cfas__row">
        <NextCard
          next={owed[0] ?? null}
          more={owed.slice(1)}
          nth={nth}
          cycleOf={cycleOf}
          who={who}
          clientId={clientId}
          onPortal={onPortal}
          now={now}
          onAdd={add}
          canAdd={templates !== null}
        />
        <Cycles live={live} rows={rows} who={who} clientId={clientId} onPortal={onPortal} onAdd={add} canAdd={templates !== null} />
      </div>
      <Results taken={taken} nth={nth} cycleOf={cycleOf} who={who} clientId={clientId} now={now} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────── the review strip ── */

function ReviewStrip({
  waiting,
  anyReviewed,
  who,
  clientId,
  now,
}: {
  waiting: AssessmentWire[];
  anyReviewed: boolean;
  who: Voice;
  clientId: string;
  now: number;
}) {
  const oldest = waiting[waiting.length - 1];
  const at = whenOf(oldest);
  const n = waiting.length;
  return (
    <div className="cfas__strip" role="status">
      <svg className="cfas__strip-i" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M9 13h6M9 17h4" />
      </svg>
      <p>
        <b>{n === 1 ? '1 result is waiting for your review.' : `${n} results are waiting for your review.`}</b>{' '}
        {n === 1 ? 'It is' : 'The oldest is'} from {dateStr(at)} ({relative(at, now)}).
        {!anyReviewed && ` ${who.first} hasn't had feedback on ${who.pos} assessments yet.`}
      </p>
      <Button variant="secondary" size="sm" href={assessmentHref(oldest.id, 'summary', null, clientId)}>
        {n === 1 ? 'Review it' : 'Review oldest first'}
      </Button>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────── next assessment ── */

function NextCard({
  next,
  more,
  nth,
  cycleOf,
  who,
  clientId,
  onPortal,
  now,
  onAdd,
  canAdd,
}: {
  next: AssessmentWire | null;
  more: AssessmentWire[];
  nth: Map<string, number>;
  cycleOf: Map<string, ScheduleWire>;
  who: Voice;
  clientId: string;
  onPortal: boolean;
  now: number;
  onAdd: () => void;
  canAdd: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [moving, setMoving] = useState(false);
  const [date, setDate] = useState(next?.dueOn ?? '');
  const [error, setError] = useState<string | null>(null);

  if (!next) {
    return (
      <Card bare className="cfas__next">
        <div className="cfas__hd">
          <p className="cfas__k">Next assessment</p>
        </div>
        <div className="cfas__none">
          <p>Nothing booked. Schedule one to take with {who.first} or send to {who.obj}.</p>
          <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={onAdd} disabled={!canAdd}>
            Schedule one
          </Button>
        </div>
      </Card>
    );
  }

  const at = dayOf(next.dueOn);
  const d = new Date(at);
  const days = daysFrom(at, now);
  const tag = assessmentTag(next.state, next.sentAt, next.reviewedAt);
  const cycle = next.scheduleId ? cycleOf.get(next.scheduleId) : undefined;
  const n = nth.get(next.id);
  const word = cycle ? cadenceWord(cycle.intervalDays) : null;
  const which = cycle && n ? `${ordinal(n)} ${word ?? ''} check`.replace(/\s+/g, ' ') : 'One-off';
  const when = days < 0 ? `${cap(relative(at, now))}, not taken yet` : cap(relative(at, now));
  const sent = next.sentAt != null;
  const canSend = onPortal && !sent;

  function move() {
    if (!next) return;
    setError(null);
    start(async () => {
      const res = await moveAssessment(next.id, next.version, date, clientId);
      if (!res.ok) return setError(res.message ?? 'That did not save.');
      setMoving(false);
      router.refresh();
    });
  }
  function send() {
    if (!next) return;
    setError(null);
    start(async () => {
      const res = await sendAssessment(next.id, clientId);
      if (!res.ok) return setError(res.message ?? 'That did not send.');
      router.refresh();
    });
  }

  return (
    <Card bare className="cfas__next">
      <div className="cfas__hd">
        <p className="cfas__k">Next assessment</p>
        <Tag tone={tag.label === 'Booked' ? 'info' : tag.tone}>{tag.label}</Tag>
      </div>
      <div className="cfas__nb">
        <span className={days < 0 ? 'cfas__cal cfas__cal--past' : 'cfas__cal'} aria-hidden="true">
          <span className="cfas__cal-w">{WEEKDAYS[d.getDay()]}</span>
          <span className="cfas__cal-d">{d.getDate()}</span>
          <span className="cfas__cal-m">{MONTHS[d.getMonth()]}</span>
        </span>
        <div className="cfas__nt">
          <h3 className="cfas__nn">{next.name}</h3>
          <p className="cfas__meta">
            <span className="vh">Due {dateStr(at)}. </span>
            {when} · {askedPhrase(next)}<span className="cfx-l"> · {which}</span>
            {sent && ` · sent to ${who.obj} ${dateStr(next.sentAt as number)}`}
          </p>
        </div>
      </div>
      {error && <div className="cfas__err"><Message tone="err">{error}</Message></div>}
      {moving ? (
        <div className="cfas__move">
          <div className="fld">
            <label className="fld__l" htmlFor="cfas-move">New date</label>
            <DateField id="cfas-move" label="New date" value={date} min={monthsFrom(now, -3)} max={monthsFrom(now, 3)} onChange={setDate} />
          </div>
          <Button variant="primary" size="sm" disabled={busy || !date || date === next.dueOn} onClick={move}>
            Save date
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setMoving(false); setDate(next.dueOn); }}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="cfas__acts">
          <Button variant="ink" size="sm" href={`/clients/assessments/${next.id}/take`}>
            Start it now
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setMoving(true)}>
            Change date
          </Button>
          {canSend && (
            <Button variant="secondary" size="sm" disabled={busy} onClick={send}>
              <span className="cfx-l">{next.questions.asked > 0 ? `Send ${who.obj} the questions` : `Send it to ${who.obj}`}</span>
              <span className="cfx-s">{next.questions.asked > 0 ? 'Send questions' : 'Send it'}</span>
            </Button>
          )}
        </div>
      )}
      {more.length > 0 && (
        <div className="cfas__more">
          <span className="cfas__more-k">Also booked</span>
          <ul>
            {more.map((r) => (
              <li key={r.id}>
                <Link className="cfas__lk" href={assessmentHref(r.id, 'summary', null, clientId)}>
                  {r.name}
                </Link>{' '}
                <span className="cfas__more-d">{dateStr(dayOf(r.dueOn))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────── repeating checks ── */

function RepeatIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v4h-4" />
    </svg>
  );
}

function Cycles({
  live,
  rows,
  who,
  clientId,
  onPortal,
  onAdd,
  canAdd,
}: {
  live: ScheduleWire[];
  rows: AssessmentWire[];
  who: Voice;
  clientId: string;
  onPortal: boolean;
  onAdd: () => void;
  canAdd: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);

  function end(id: string) {
    setError(null);
    start(async () => {
      const res = await endCycle(id, clientId);
      setEnding(null);
      if (!res.ok) setError(res.message ?? 'That did not save.');
      else router.refresh();
    });
  }
  function toggleSend(c: ScheduleWire) {
    setError(null);
    start(async () => {
      const res = await updateCycle(c.id, c.version, { sendToClient: c.sendToClient === false }, clientId);
      if (!res.ok) setError(res.message ?? 'That did not save.');
      else router.refresh();
    });
  }

  /* A one-off this client already has, to name in the foot — the sentence is about this file, not a manual. */
  const oneOff = rows.find((r) => r.scheduleId === null);

  return (
    <Card bare className="cfas__cyc">
      <div className="cfas__hd">
        <h3 className="cfas__h">Repeating checks</h3>
        <Button variant="primary" size="sm" icon={<Plus size={14} />} aria-label="Add an assessment" onClick={onAdd} disabled={!canAdd}>
          Add
        </Button>
      </div>
      {error && <div className="cfas__err"><Message tone="err">{error}</Message></div>}
      {live.length === 0 ? (
        <p className="cfas__cyc-none">None yet. A repeating check books the next one by itself, every few weeks.</p>
      ) : (
        <ul className="cfas__cl">
          {live.map((c) => {
            const done = rows.filter((r) => r.scheduleId === c.id && r.state === 'done');
            const first = done.reduce<number | null>((m, r) => (m === null || whenOf(r) < m ? whenOf(r) : m), null);
            const items: RowMenuItem[] = [
              ...(onPortal && c.sendToClient !== undefined
                ? [{ key: 'send', label: `Send to ${who.obj} when due`, checked: c.sendToClient, onSelect: () => toggleSend(c) }]
                : []),
              ...(onPortal && c.sendToClient !== undefined ? [{ separator: true as const, key: 'sep' }] : []),
              { key: 'end', label: 'End this check', danger: true, onSelect: () => setEnding(c.id) },
            ];
            return (
              <li key={c.id} className="cfas__ci">
                <span className="cfas__ci-i"><RepeatIcon /></span>
                <span className="cfas__ci-t">
                  <b>{c.templateName}</b>
                  <span>
                    {everyPhrase(c.intervalDays)}<span className="cfx-l"> · next {dateStr(dayOf(c.nextDueOn))}</span>
                    {done.length > 0 && first !== null && ` · ${done.length} done since ${dateStr(first)}`}
                    {onPortal && c.sendToClient && ` · sent to ${who.obj}`}
                  </span>
                </span>
                <RowMenu label={`More for ${c.templateName}`} items={items} />
                {ending === c.id && (
                  <div className="cfas__end" role="group" aria-label={`End ${c.templateName}?`}>
                    <span>No more {c.templateName} will be booked. One already booked stays.</span>
                    <span className="cfas__end-b">
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEnding(null)} autoFocus>
                        Keep it
                      </Button>
                      <Button variant="danger" size="sm" disabled={busy} onClick={() => end(c.id)}>
                        End it
                      </Button>
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="cfas__foot">
        {oneOff ? `One-off checks like the ${oneOff.name} are added from Add, too.` : 'One-off checks are added from Add, too.'}
      </p>
    </Card>
  );
}

/* ──────────────────────────────────────────────────────────────────── results ── */

type Filter = 'all' | 'review' | 'reviewed';

function Results({
  taken,
  nth,
  cycleOf,
  who,
  clientId,
  now,
}: {
  taken: AssessmentWire[];
  nth: Map<string, number>;
  cycleOf: Map<string, ScheduleWire>;
  who: Voice;
  clientId: string;
  now: number;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const review = taken.filter((r) => r.reviewedAt == null);
  const shown = filter === 'all' ? taken : filter === 'review' ? review : taken.filter((r) => r.reviewedAt != null);

  /* COMPARE: the newest taken one against the first of its cycle, when that cycle has two or more back. */
  const latest = taken.find((r) => r.scheduleId !== null);
  const peers = latest ? taken.filter((r) => r.scheduleId === latest.scheduleId) : [];
  const earliest = peers[peers.length - 1];
  const cyc = latest?.scheduleId ? cycleOf.get(latest.scheduleId) : undefined;
  const word = cyc ? cadenceWord(cyc.intervalDays) : null;
  const compare = latest && earliest && peers.length >= 2
    ? { href: assessmentHref(latest.id, 'measurements', earliest.id, clientId) }
    : null;

  return (
    <Card bare className="cfas__res">
      <div className="cfas__hd cfas__hd--res">
        <div className="cfas__res-l">
          <h3 className="cfas__h">Results</h3>
          {taken.length > 0 && (
            <Segment label="Show results" mode="single">
              <SegmentButton mode="single" pressed={filter === 'all'} count={taken.length} onClick={() => setFilter('all')}>
                All
              </SegmentButton>
              <SegmentButton mode="single" pressed={filter === 'review'} count={review.length} onClick={() => setFilter('review')}>
                <span className="cfx-l">Needs review</span>
                <span className="cfx-s">To review</span>
              </SegmentButton>
              <SegmentButton mode="single" pressed={filter === 'reviewed'} count={taken.length - review.length} onClick={() => setFilter('reviewed')}>
                Reviewed
              </SegmentButton>
            </Segment>
          )}
        </div>
        {compare && (
          <Link className="cfas__lk cfas__cmp cfx-l" href={compare.href}>
            {word ? `Compare ${word} checks side by side` : `Compare ${latest?.name} results side by side`}
            <Chevron size={13} />
          </Link>
        )}
      </div>
      {taken.length === 0 ? (
        <p className="cfas__blank">Nothing taken yet. A result lands here the day {who.first}&rsquo;s first one is done.</p>
      ) : shown.length === 0 ? (
        <p className="cfas__blank">
          {filter === 'review' ? 'Every result has been reviewed.' : 'None reviewed yet.'}
        </p>
      ) : (
        <table className="cfas__tb">
          <caption className="vh">Assessments taken with {who.first}, newest first</caption>
          <thead>
            <tr>
              <th scope="col" className="cfas__c-d">Taken</th>
              <th scope="col">Assessment</th>
              <th scope="col" className="cfas__c-got">Completed</th>
              <th scope="col" className="cfas__c-rv">Your review</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const at = whenOf(r);
              const needs = r.reviewedAt == null;
              const cycle = r.scheduleId ? cycleOf.get(r.scheduleId) : undefined;
              const n = nth.get(r.id);
              const href = assessmentHref(r.id, 'summary', null, clientId);
              const kind = r.scheduleId ? `Repeating${n ? ` · ${ordinal(n)} check` : ''}${cycle ? '' : ' · ended'}` : 'One-off';
              return (
                <tr key={r.id} className={needs ? 'cfas__tr--due' : undefined}>
                  <th scope="row" className="cfas__c-d">
                    <span className="cfas__d">{dateStr(at)}</span>
                    <span className="cfas__sub">{cap(relative(at, now))}</span>
                  </th>
                  <td className="cfas__c-nm">
                    <Link className="cfas__nm" href={href}>{r.name}</Link>
                    <span className="cfas__sub cfx-l">{kind}</span>
                    {/* The phone drops the date column and says it here, in the reference's order. */}
                    <span className="cfas__sub cfx-s">{dateStr(at)} · {relative(at, now)} · {kind}</span>
                  </td>
                  <td className="cfas__c-got">
                    <span className="cfas__got"><Check size={13} /> {gotPhrase(r)}</span>
                  </td>
                  <td className="cfas__c-rv">
                    <span className="cfas__rv">
                      {needs ? (
                        <Tag tone="warn">Needs review</Tag>
                      ) : (
                        <span className="cfas__rvd">Reviewed {dateStr(r.reviewedAt as number)}</span>
                      )}
                      <Button variant="secondary" size="sm" href={href} aria-label={`${needs ? 'Review' : 'Open'} ${r.name}, ${dateStr(at)}`}>
                        {needs ? 'Review' : 'Open'}
                      </Button>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {taken.length > 0 && (
        <p className="cfas__foot cfx-l">
          Reviewing a result marks it seen. Open one to read every answer and set its measurements against an earlier
          one.
        </p>
      )}
      {/* THE PHONE'S COMPARE sits under the list it compares, where the thumb ends up; the header has no room for it. */}
      {compare && (
        <div className="cfas__footm cfx-s">
          <Link className="cfas__lk cfas__lk--acc" href={compare.href}>
            {word ? `Compare ${word} checks` : `Compare ${latest?.name} results`}
            <Chevron size={13} />
          </Link>
        </div>
      )}
    </Card>
  );
}
