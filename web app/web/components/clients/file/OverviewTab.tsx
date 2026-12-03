import { Chevron } from '@/components/shell/Icons';
import { DAY_MS, daysBetween, formatMinute, rupees, startOfDay, startOfWeek } from '@/lib/today/time';
import { normaliseSlots, slotMinutes, type StandingSlot } from '@/lib/clients/booking';
import type { ClientFilePayload } from '@/lib/clients/client-api';
import type { ProgressView } from '@/lib/log/log';
import { isLive } from '@/lib/clients/packs';

import { FollowUps } from './FollowUps';
import { LeadCard } from './LeadCard';
import { NeedsCard, packInView } from './NeedsCard';
import { SetupCard } from './SetupCard';
import { EditWeekButton } from './WeekEditor';
import { dateStr, isoDateStr, num, shortTime } from './shared';
import { Card } from '@/web-components/ui/Card';
import { Meter } from '@/web-components/ui/Meter';
import { Tag } from '@/web-components/ui/Tag';

/**
 * OVERVIEW — THE ONE SCREEN A TRAINER READS BEFORE THEY WALK OVER.
 *
 * ── 2 DEC 2026: THE JOBS FIRST, THE EVIDENCE UNDER THEM ─────────────────────
 *
 * The four-quadrant version (19 Sep) answered four questions — when am I seeing
 * them, do they owe me, are they turning up, is it working — and put each
 * question's verb on its own card. That was right about the nouns and wrong
 * about the order: a lapsed client who owed ₹3,000 on a pack that ended with
 * seven sessions unused drew *Remind* on one card, *Book a session* in lime on
 * another and *Set week* on a third, and nothing said which came first.
 *
 * So the head of the screen is `NeedsCard` — *What {name} needs from you*, the
 * jobs in the order that unblocks them, each with its own verbs and the setup
 * checklist folded into its footer — and the cards under it carry no verbs of
 * their own beyond a door to their tab. They are the proof for the list:
 *
 * | | |
 * | --- | --- |
 * | **Last / current pack** | sessions as cells, the money as a bar, the due sentence |
 * | **Turning up** | days since the last session, sessions so far, the agreed week; this week's strip |
 * | **Strength so far** | the four movements with the most records, from → to and the gain |
 * | **Messages** | what was sent, and the one message worth drafting next |
 *
 * The next session lost its hero card: when one is booked it is the strip's
 * sentence and the list's empty state, which is where a trainer reads it — a
 * 44px clock for a session three days out was the loudest thing on a file that
 * had money owing.
 *
 * ── NOTHING ON THE MISSED DAY IS RED ────────────────────────────────────────
 *
 * The strip draws a miss as the quietest cell, as `WeekDots` always has (§1 of
 * the client spec). The one red figure is *days since the last session* on a
 * client with nothing booked — a job for the trainer, not a verdict on the
 * person, and the list above names the job.
 */

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LAPSED_DAYS = 14;

/**
 * ADHERENCE IS 30 DAYS — kept/spent, with a cancellation in neither half (it gave the slot back). Seven days on
 * a two-a-week client is a denominator of two, where one miss reads as 50%.
 */
function adherenceOver(
  sessions: ClientFilePayload['sessions'],
  now: number,
  days: number,
): { kept: number; spent: number } {
  const from = now - days * DAY_MS;
  const window = sessions.filter((s) => s.scheduledAt >= from && s.scheduledAt <= now);
  return {
    kept: window.filter((s) => s.status === 'done').length,
    spent: window.filter((s) => s.status === 'done' || s.status === 'no_show').length,
  };
}

type Cell = 'done' | 'booked' | 'usual' | 'miss' | 'rest';

/**
 * This week, one cell a day. Unlike `WeekDots` it tells a BOOKED day from a USUAL one with nothing on it — the
 * dashed cell is the reference's whole point: *his usual Mon · Wed · Fri, and nothing is booked on them*. Today,
 * booked and not yet logged, is `booked`, never `miss` — a session at six in the evening is not missed at nine.
 */
function buildStrip(sessions: ClientFilePayload['sessions'], agreed: Set<number>, now: number) {
  const monday = startOfWeek(now);
  const today = startOfDay(now);
  return Array.from({ length: 7 }, (_, i) => {
    const dayStart = monday + i * DAY_MS;
    const live = sessions.filter((s) => startOfDay(s.scheduledAt) === dayStart && s.status !== 'cancelled');
    let state: Cell;
    if (live.some((s) => s.status === 'done')) state = 'done';
    else if (live.some((s) => s.status === 'scheduled')) state = dayStart < today ? 'miss' : 'booked';
    else if (live.some((s) => s.status === 'no_show')) state = 'miss';
    else state = agreed.has(i + 1) ? 'usual' : 'rest';
    return { i, state, today: dayStart === today, past: dayStart < today };
  });
}

const CELL_WORD: Record<Cell, string> = {
  done: 'trained',
  booked: 'booked',
  usual: 'usual day, nothing booked',
  miss: 'no session',
  rest: 'rest day',
};

/** `Mon · Wed · Fri at 7:15 AM`, or the days alone when the times differ. */
export function usualDays(slots: StandingSlot[]): string | null {
  if (slots.length === 0) return null;
  const ordered = [...slots].sort((a, b) => a.weekday - b.weekday || slotMinutes(a.time) - slotMinutes(b.time));
  const days = [...new Set(ordered.map((s) => SHORT[s.weekday - 1]))].join(' · ');
  const times = new Set(ordered.map((s) => s.time));
  return times.size === 1 ? `${days} at ${formatMinute(slotMinutes(ordered[0].time))}` : days;
}

/** `10`, `2.5` — a gain as a trainer writes it, never `2.50`. */
function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

export function OverviewTab({
  payload,
  now,
  progress = null,
}: {
  payload: ClientFilePayload;
  now: number;
  progress?: ProgressView | null;
}) {
  const { client, packages, sessions } = payload;
  const first = client.name.split(' ')[0];
  const prospect = (client.status ?? '').toLowerCase() === 'prospect';
  const paused = client.status === 'paused';

  /* ── the pack in view, and the money across every pack ────────────────── */
  const pack = packInView(packages);
  const packLive = pack ? isLive(pack) : false;
  /* Server-computed sums, never re-added from payments: summing rows on the page is how every paid-up client
     once showed as owing everything. The bar is THIS pack's money; the due sentence is every pack's, the same
     figure the header prints. */
  const billed = pack ? num(pack.amount) : 0;
  const paid = pack ? num(pack.amountPaid) : 0;
  const owed = packages.reduce((sum, p) => sum + num(p.amountDue), 0);
  const oldestDue =
    packages
      .filter((p) => num(p.amountDue) > 0 && p.dueDate)
      .map((p) => p.dueDate as string)
      .sort()[0] ?? null;
  const daysLate = oldestDue && owed > 0 ? daysBetween(new Date(oldestDue).getTime(), now) : 0;
  const overdue = daysLate > 0;

  const total = pack?.sessionsTotal ?? null;
  const left = pack?.sessionsRemaining ?? null;
  const used = total !== null && left !== null ? Math.max(0, total - left) : null;
  const perWeek = client.schedule.sessionsPerWeek ?? null;
  const weeksLeft = packLive && left !== null && left > 0 && perWeek ? Math.round(left / perWeek) : null;

  /* ── turning up ───────────────────────────────────────────────────────── */
  const nextSession =
    sessions
      .filter((s) => s.scheduledAt > now && s.status === 'scheduled')
      .sort((a, b) => a.scheduledAt - b.scheduledAt)[0] ?? null;
  const lastDoneAt = client.stats.lastDoneAt;
  const sinceLast = lastDoneAt !== null ? daysBetween(lastDoneAt, now) : null;
  const lapsed = !paused && !nextSession && sinceLast !== null && sinceLast >= LAPSED_DAYS;

  const slots = normaliseSlots(
    client.slots.map((sl) => ({ weekday: sl.weekday, time: sl.start, templateDay: sl.programDay })),
  );
  const agreed = new Set(slots.map((s) => s.weekday));
  const strip = buildStrip(sessions, agreed, now);
  const doneThisWeek = strip.filter((c) => c.state === 'done').length;
  const bookedThisWeek = strip.filter((c) => c.state === 'booked').length;
  const plannedThisWeek = Math.max(perWeek ?? agreed.size, doneThisWeek + bookedThisWeek);
  const usual = usualDays(slots);
  const month = adherenceOver(sessions, now, 30);

  /* ── records ──────────────────────────────────────────────────────────── */
  const top = progress
    ? [...progress.movements]
        .sort((a, b) => b.records - a.records || b.lastOn.localeCompare(a.lastOn) || a.name.localeCompare(b.name))
        .slice(0, 4)
    : [];
  const recordsStale = lastDoneAt !== null && sinceLast !== null && sinceLast >= LAPSED_DAYS;

  return (
    <div className="cfgrid cfgrid--ov">
      {/* ── 0 · THE JOBS ─ a prospect keeps the checklist and the lead: it IS their list. */}
      {prospect ? (
        <>
          <SetupCard payload={payload} />
          <LeadCard client={client} contacts={payload.leadContacts} packs={payload.priceList} now={now} />
        </>
      ) : (
        <NeedsCard payload={payload} now={now} />
      )}

      {/* ── 1 · THE PACK ─────────────────────────────────────────────────── */}
      {!(prospect && packages.length === 0) && (
        <Card className="cfov__pack">
          <Card.Head
            className="card__hd--wrap"
            title={!pack ? 'No pack yet' : packLive ? 'Current pack' : 'Last pack'}
          >
            {pack && !packLive && pack.endDate && <Tag>Ended {isoDateStr(pack.endDate)}</Tag>}
            {pack?.pausedAt && packLive && <Tag>Paused</Tag>}
            {overdue && <Tag tone="danger">{rupees(owed)} overdue</Tag>}
          </Card.Head>
          {pack ? (
            <Card.Body className="cfpk">
              <p className="cfpk__meta">
                {[
                  total !== null ? `${total} session${total === 1 ? '' : 's'}` : pack.name,
                  billed > 0 ? rupees(billed) : null,
                  pack.startDate && pack.endDate
                    ? `${isoDateStr(pack.startDate)} – ${isoDateStr(pack.endDate)}`
                    : pack.basis === 'period'
                      ? null
                      : 'open-ended',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>

              {total !== null && left !== null && used !== null && (
                <div className="cfpk__row">
                  <div className="cfpk__k">
                    <span>Sessions</span>
                    <span>
                      <b>{used} used</b>
                      {left > 0 && ` · ${left} ${packLive ? 'left' : 'expired unused'}`}
                    </span>
                  </div>
                  {total <= 40 ? (
                    <ol className="cfpk__cells" aria-label={`${used} of ${total} sessions used`}>
                      {Array.from({ length: total }, (_, i) => (
                        <li key={i} data-s={i < used ? 'used' : packLive ? 'left' : 'lost'} />
                      ))}
                    </ol>
                  ) : (
                    <Meter
                      label="Sessions used"
                      segments={[
                        { tone: 'data', value: used, label: 'used' },
                        { tone: 'dim', value: left, label: packLive ? 'left' : 'expired' },
                      ]}
                      total={total || 1}
                    />
                  )}
                </div>
              )}

              {billed > 0 && (
                <div className="cfpk__row">
                  <div className="cfpk__k">
                    <span>Paid</span>
                    <span>
                      <b>{rupees(paid)}</b> of {rupees(billed)}
                    </span>
                  </div>
                  <Meter
                    label="Collected against this pack"
                    segments={[
                      { tone: 'ok', value: paid, label: 'collected' },
                      { tone: 'dim', value: Math.max(0, billed - paid), label: 'outstanding' },
                    ]}
                    total={billed}
                  />
                </div>
              )}

              <p className={overdue ? 'cfpk__due cfpk__due--late' : 'cfpk__due'}>
                {owed <= 0
                  ? 'Paid in full.'
                  : !oldestDue
                    ? `${rupees(owed)} outstanding, with no due date set.`
                    : overdue
                      ? `${rupees(owed)} was due ${isoDateStr(oldestDue)}.`
                      : `${rupees(owed)} due ${isoDateStr(oldestDue)}.`}
                {weeksLeft !== null &&
                  ` About ${weeksLeft < 1 ? 'a week' : `${weeksLeft} week${weeksLeft === 1 ? '' : 's'}`} left at ${perWeek} a week.`}
              </p>
            </Card.Body>
          ) : (
            <Card.Body>
              <p className="small">{first} has no pack, so nothing on the calendar is paid for.</p>
            </Card.Body>
          )}
          <Card.Band>
            <a className="cfov__more" href={`/clients/${client.id}/payments`}>
              All payments <Chevron size={12} />
            </a>
          </Card.Band>
        </Card>
      )}

      {/* ── 2 · TURNING UP ───────────────────────────────────────────────── */}
      {!prospect && (
        <Card className="cfov__week">
          <Card.Head
            title="Turning up"
            actions={
              <a className="cfov__more" href={`/clients/${client.id}/sessions`}>
                All sessions <Chevron size={12} />
              </a>
            }
          />
          <Card.Body className="cftu">
            <dl className="cftu__figs">
              <div data-tone={lapsed ? 'danger' : undefined}>
                <dt>
                  {lastDoneAt === null ? 'logged so far' : `since last session, ${dateStr(lastDoneAt)}`}
                </dt>
                <dd>
                  {lastDoneAt === null ? (
                    <span className="cftu__word">No session yet</span>
                  ) : sinceLast === 0 ? (
                    <span className="cftu__word">Today</span>
                  ) : (
                    <>
                      {sinceLast} <small>day{sinceLast === 1 ? '' : 's'}</small>
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt>sessions since {dateStr(client.createdAt)}</dt>
                <dd>{client.stats.sessionsDone}</dd>
              </div>
              <div>
                <dt>{perWeek ? 'a week planned' : 'days a week'}</dt>
                <dd>{perWeek ? <>{perWeek}<small>×</small></> : <span className="cftu__word">Not set</span>}</dd>
              </div>
            </dl>

            <div className="cftu__wk">
              <div className="cftu__wkhd">
                <span>This week</span>
                <span>
                  {paused
                    ? 'Paused'
                    : `${doneThisWeek} of ${plannedThisWeek}${
                        bookedThisWeek > 0 ? ` · ${bookedThisWeek} booked` : plannedThisWeek > doneThisWeek ? ' · nothing booked' : ''
                      }`}
                </span>
              </div>
              <ol className="cftu__strip">
                {strip.map((c) => (
                  <li key={c.i} data-s={c.state} data-today={c.today || undefined}>
                    <span className="cftu__cell">
                      {c.state === 'done' && (
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
                      )}
                    </span>
                    <span className="cftu__d" aria-hidden="true">{LETTERS[c.i]}</span>
                    <span className="vh">
                      {NAMES[c.i]}{c.today ? ' (today)' : ''}: {CELL_WORD[c.state]}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="cftu__note">
                {nextSession
                  ? `Next: ${NAMES[(new Date(nextSession.scheduledAt).getDay() + 6) % 7]} ${dateStr(nextSession.scheduledAt)} at ${shortTime(nextSession.scheduledAt)}${nextSession.workout ? ` · ${nextSession.workout.name}` : ''}.`
                  : paused
                    ? 'Paused, so nothing is expected this week.'
                    : usual
                      ? `Dashed days are the usual ${usual}. Nothing is booked on them.`
                      : 'No usual days agreed, so every session is booked by hand.'}
                {month.spent > 0 && ` Kept ${month.kept} of ${month.spent} in the last 30 days.`}
              </p>
            </div>
          </Card.Body>
          <Card.Band className="cftu__band">
            <span className="small">{usual ? `Usual week: ${usual}` : perWeek ? `${perWeek} a week, no fixed days` : 'No usual week'}</span>
            <EditWeekButton client={client} />
          </Card.Band>
        </Card>
      )}

      {/* ── 3 · STRENGTH SO FAR ─ the lift, not the body: a body is measured in an assessment and nowhere else. */}
      {!(prospect && progress && top.length === 0) && (
        <Card className="cfov__rec">
          <Card.Head
            title="Strength so far"
            actions={
              <a className="cfov__more" href={`/clients/${client.id}/progress`}>
                All progress <Chevron size={12} />
              </a>
            }
          />
          {!progress ? (
            <Card.Body>
              <p className="small ink3">Records could not be loaded just now. Progress has the full history.</p>
            </Card.Body>
          ) : top.length === 0 ? (
            <Card.Body>
              <p className="small ink3">No sets logged yet. Personal bests appear here once a session has been logged.</p>
            </Card.Body>
          ) : (
            <Card.Body flush>
              <ol className="cfxr">
                {top.map((m) => {
                  const gain = m.from !== null && m.from !== m.to ? m.to - m.from : null;
                  return (
                    <li key={m.exerciseId} className="cfxr__r">
                      <span className="cfxr__n">
                        <b>{m.name}</b>
                        <span className="small ink3">
                          {m.records > 0 ? `${m.records} ${m.records === 1 ? 'record' : 'records'} · ` : ''}
                          last {isoDateStr(m.lastOn)}
                        </span>
                      </span>
                      {/* Small figures, not `Change`'s 17px: four rows of a list, read across as a column. The arrow is
                          hidden and the words supplied, so a reader hears "from 52.5 kg to 62.5 kg". A first reading
                          is the figure alone, never `40 → 40`. */}
                      <span className="cfxr__v">
                        {m.from !== null && m.from !== m.to ? (
                          <>
                            <span className="vh">from </span>
                            <span>{trim(m.from)} {m.unit}</span>
                            <span aria-hidden="true"> → </span>
                            <span className="vh"> to </span>
                          </>
                        ) : null}
                        <b>{trim(m.to)} {m.unit}</b>
                      </span>
                      <span className="cfxr__g">
                        {gain !== null ? `${gain > 0 ? '+' : '−'}${trim(Math.abs(gain))} ${m.unit}` : ''}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </Card.Body>
          )}
          {progress && progress.records > 0 && (
            <Card.Band>
              <span className="small">
                {progress.records} {progress.records === 1 ? 'record' : 'records'} across {progress.exerciseCount}{' '}
                {progress.exerciseCount === 1 ? 'movement' : 'movements'}.
                {recordsStale && ` All from before ${dateStr(lastDoneAt as number)}.`}
              </span>
            </Card.Band>
          )}
        </Card>
      )}

      {/* ── 4 · MESSAGES ─────────────────────────────────────────────────── */}
      <FollowUps
        clientId={client.id}
        clientName={client.name}
        entries={payload.nudges}
        now={now}
        owes={owed > 0}
        suggestion={
          owed > 0
            ? {
                template: 'payment_reminder',
                text: `A payment reminder for the ${rupees(owed)} balance.${
                  pack && !packLive && left !== null && left > 0
                    ? ` Bring up the ${left} unused session${left === 1 ? '' : 's'} when ${first} replies.`
                    : ''
                }`,
              }
            : lapsed
              ? {
                  template: 're_engagement',
                  text: `It has been ${sinceLast} days. A re-engagement message is the one for somebody who stopped.`,
                }
              : packLive && left !== null && left <= 2
                ? { template: 'renewal', text: 'A renewal message names the sessions left on the pack.' }
                : null
        }
      />
    </div>
  );
}
