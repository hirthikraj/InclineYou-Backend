'use client';

import { useState, type ReactNode } from 'react';

import { NudgeButton } from '@/components/nudge/NudgeButton';
import type { ClientFilePayload, ClientPackageWire } from '@/lib/clients/client-api';
import { currentPack, isLive } from '@/lib/clients/packs';
import { FREE_SESSIONS, hasConsent, packCountsForSetup, setupFor, type SetupStepKey } from '@/lib/clients/setup';
import { contactedLabel } from '@/lib/nudges/cooldown';
import { PACK_ENDING, PACK_EXPIRING_DAYS } from '@/lib/today/deck';
import { daysBetween, rupees } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { InviteButton } from '../InviteButton';
import { headerPackVerb } from './Header';
import { ResumeButton } from './ResumeButton';
import { WeekEditor } from './WeekEditor';
import { dateStr, isoDateStr, num, shortTime } from './shared';

/**
 * WHAT {NAME} NEEDS FROM YOU — the Overview's head (2 Dec 2026).
 *
 * The four quadrants each answered a question, and each put its own verb on its
 * own card: *Remind* on the pack, *Book* on the hero, *Set week* on Turning up,
 * the checklist above all of them. A trainer opening a lapsed client's file read
 * four cards to learn three jobs, in no order. This card is the jobs, in the
 * order that unblocks them — money first (nobody sells a pack to somebody who
 * has not paid for the last one), then the pack, then consent and the week, then
 * getting them on the calendar — and the cards under it are the evidence.
 *
 * Every line is read off real data and nothing is stored, the same contract as
 * the setup checklist it absorbs: the checklist's steps are the footer, and a
 * step that is still owed is one of the rows above it.
 *
 * ONE LIME. The first row's first verb is the screen's primary unless the
 * header's *Renew pack* / *Sell a pack* is showing, which is lime by the
 * owner's call; then the first verb is the ink plate. Every other verb is
 * secondary.
 */

type Tone = 'danger' | 'warn' | 'neutral';

interface Need {
  key: string;
  tone: Tone;
  title: ReactNode;
  why: ReactNode;
  /** `lead` is true on the first row only: its first verb takes the lime. */
  verbs: (lead: boolean) => ReactNode;
}

const LAPSED_DAYS = 14;

/** `his` / `her` from the client's own stated gender (V43), else the first name — never guessed from the name. */
function possessive(gender: string | null | undefined, first: string): string {
  if (gender === 'male') return 'his';
  if (gender === 'female') return 'her';
  return `${first}’s`;
}

/** The pack the card talks about: the live one, else the newest real pack still on the wire. */
export function packInView(packages: ClientPackageWire[]): ClientPackageWire | null {
  return (
    currentPack(packages) ??
    [...packages].filter((p) => !p.sessionId).sort((a, b) => b.createdAt - a.createdAt)[0] ??
    null
  );
}

const STEP_LABEL: Record<SetupStepKey, { todo: string; done: (n: number | null) => string }> = {
  consent: { todo: 'Consent', done: () => 'Consent given' },
  rhythm: { todo: 'Days a week', done: (n) => `${n} day${n === 1 ? '' : 's'} a week set` },
  plan: { todo: 'Plan', done: () => 'Plan assigned' },
  book: { todo: 'First booking', done: () => 'Session booked' },
  'demo-book': { todo: 'Demo booked', done: () => 'Demo booked' },
  'demo-run': { todo: 'Demo done', done: () => 'Demo done' },
  sell: { todo: 'Pack sold', done: () => 'Pack sold' },
};

export function NeedsCard({ payload, now }: { payload: ClientFilePayload; now: number }) {
  const { client, packages, sessions } = payload;
  const [editingWeek, setEditingWeek] = useState(false);

  const id = client.id;
  const first = client.name.split(' ')[0];
  const his = possessive(client.gender, first);
  const paused = client.status === 'paused';
  const perWeek = client.schedule.sessionsPerWeek ?? null;
  const hasPlan = client.program !== null;
  /* One lime on the screen: the header's *Renew pack* when it shows, else this card's first verb. While the
     header holds it, the first verb is the ink plate — still the strongest thing in the list, not a second lime. */
  const headerLime = headerPackVerb(client, packages, now) !== null;
  const variant = (lead: boolean, i = 0) =>
    (lead && i === 0 ? (headerLime ? 'ink' : 'primary') : 'secondary') as 'primary' | 'secondary' | 'ink';

  const nextSession =
    sessions
      .filter((s) => s.scheduledAt > now && s.status === 'scheduled')
      .sort((a, b) => a.scheduledAt - b.scheduledAt)[0] ?? null;
  const lastDoneAt = client.stats.lastDoneAt;
  const sinceLast = lastDoneAt !== null ? daysBetween(lastDoneAt, now) : null;

  /* Money — the same sums the header and the pack card draw. */
  const owed = packages.reduce((s, p) => s + num(p.amountDue), 0);
  const oldestDue =
    packages
      .filter((p) => num(p.amountDue) > 0 && p.dueDate)
      .map((p) => p.dueDate as string)
      .sort()[0] ?? null;
  const daysLate = oldestDue && owed > 0 ? daysBetween(new Date(oldestDue).getTime(), now) : 0;
  const lastReminder = payload.nudges.find((n) => n.templateName === 'payment_reminder') ?? null;

  const pack = packInView(packages);
  const packLive = pack ? isLive(pack) : false;

  const needs: Need[] = [];

  /* ── 1 · MONEY THAT IS LATE (or due within the week) ───────────────────── */
  if (owed > 0 && oldestDue && (daysLate > 0 || daysLate >= -7)) {
    const late = daysLate > 0;
    needs.push({
      key: 'money',
      tone: late ? 'danger' : 'warn',
      title: late ? <>Collect {rupees(owed)}</> : <>{rupees(owed)} due {isoDateStr(oldestDue)}</>,
      why: (
        <>
          {late
            ? `Balance on ${his} ${packLive ? '' : 'last '}pack, due ${isoDateStr(oldestDue)}. ${daysLate} day${daysLate === 1 ? '' : 's'} late.`
            : `Balance on ${his} pack${daysLate === 0 ? ', due today' : ''}.`}
          {lastReminder && ` Your last reminder went ${contactedLabel(lastReminder.sentAt, now)}.`}
        </>
      ),
      verbs: (lead) => (
        <>
          <NudgeButton
            clientId={id}
            clientName={client.name}
            template="payment_reminder"
            label="Send reminder"
            className={`btn btn--sm btn--${variant(lead)}`}
            showContactedNote={false}
            now={now}
          />
          <Button href={`/clients/${id}/payments`} variant="secondary" size="sm">
            Record payment
          </Button>
        </>
      ),
    });
  }

  /* ── 2 · THE PACK ──────────────────────────────────────────────────────── */
  const isActive = client.status === 'active';
  if (pack && pack.basis === 'sessions' && pack.sessionsTotal !== null) {
    const total = pack.sessionsTotal;
    const left = pack.sessionsRemaining ?? 0;
    const daysToEnd = pack.endDate ? daysBetween(now, new Date(pack.endDate).getTime()) : null;
    if (!packLive && left > 0 && pack.status !== 'refunded' && pack.status !== 'cancelled') {
      needs.push({
        key: 'pack',
        tone: 'warn',
        title: <>Sort out {his} pack</>,
        why: `It ended ${pack.endDate ? isoDateStr(pack.endDate) : dateStr(pack.closedAt ?? now)} with ${left} of ${total} sessions unused. Extend it so ${first} can use them, or sell a new one.`,
        verbs: (lead) => (
          <>
            <Button href={`/clients/${id}/payments`} variant={variant(lead)} size="sm">
              Extend the pack
            </Button>
            <Button href={`/clients/${id}/payments?renew=1`} variant="secondary" size="sm">
              New pack
            </Button>
          </>
        ),
      });
    } else if (packLive && (left <= PACK_ENDING || (daysToEnd !== null && daysToEnd <= PACK_EXPIRING_DAYS))) {
      const empty = left <= 0;
      const byDate = left > PACK_ENDING;
      needs.push({
        key: 'pack',
        tone: empty ? 'danger' : 'warn',
        title: empty ? <>Renew {his} pack</> : byDate ? <>{his[0].toUpperCase() + his.slice(1)} pack ends soon</> : <>{his[0].toUpperCase() + his.slice(1)} pack is running out</>,
        why: empty
          ? `Nothing left on ${pack.name}. The next session has nothing to come off.`
          : byDate
            ? `It ends ${isoDateStr(pack.endDate as string)} with ${left} session${left === 1 ? '' : 's'} left. Extend it, or renew now.`
            : `${left} of ${total} session${total === 1 ? '' : 's'} left on ${pack.name}.`,
        verbs: (lead) => (
          <>
            <Button href={`/clients/${id}/payments?renew=1`} variant={variant(lead)} size="sm">
              Renew
            </Button>
            {byDate && (
              <Button href={`/clients/${id}/payments`} variant="secondary" size="sm">
                Extend
              </Button>
            )}
          </>
        ),
      });
    } else if (!packLive && left <= 0 && isActive) {
      needs.push({
        key: 'pack',
        tone: 'warn',
        title: <>Sell the next pack</>,
        why: `${his[0].toUpperCase() + his.slice(1)} last pack ended${pack.endDate ? ` ${isoDateStr(pack.endDate)}` : ''}. Nothing on the calendar is paid for.`,
        verbs: (lead) => (
          <Button href={`/clients/${id}/payments?renew=1`} variant={variant(lead)} size="sm">
            Renew
          </Button>
        ),
      });
    }
  } else if (!pack && isActive) {
    needs.push({
      key: 'pack',
      tone: 'neutral',
      title: <>Sell {first} a pack</>,
      why: 'Nothing on the calendar is paid for yet.',
      verbs: (lead) => (
        <Button href={`/clients/${id}/payments`} variant={variant(lead)} size="sm">
          Sell a pack
        </Button>
      ),
    });
  }

  /* ── 3 · CONSENT — the soft block the setup checklist always carried ───── */
  const archived = client.status === 'archived';
  if (!archived && !hasConsent(client.membershipStatus)) {
    const live = sessions.filter((s) => s.status !== 'cancelled');
    const delivered =
      client.stats.sessionsDone + live.filter((s) => s.status === 'scheduled' && s.startedAt !== null).length;
    const leftFree = Math.max(0, FREE_SESSIONS - delivered);
    const waiting =
      client.membershipStatus === 'invited'
        ? 'Invite sent, not accepted yet. '
        : client.membershipStatus === 'declined'
          ? 'They declined the last invite. '
          : '';
    needs.push({
      key: 'consent',
      tone: leftFree === 0 ? 'warn' : 'neutral',
      title: <>Get {first}’s consent</>,
      why:
        leftFree > 0
          ? `${waiting}${leftFree} of ${FREE_SESSIONS} sessions left before they must accept. Health details, profile and notes wait for it.`
          : `${waiting}The next session can’t be logged until they accept.`,
      verbs: (lead) => (
        <InviteButton
          clientId={id}
          clientName={client.name}
          phone={client.phone}
          label={client.membershipStatus === 'invited' ? 'Send again' : 'Send invite'}
          variant={variant(lead)}
        />
      ),
    });
  }

  /* ── 4 · THE WEEK — what plan and booking are both measured against ────── */
  if (isActive && !(perWeek && perWeek > 0)) {
    needs.push({
      key: 'rhythm',
      tone: 'neutral',
      title: <>Agree {his} days a week</>,
      why: 'Which plan fits, and what this week should hold, both depend on it.',
      verbs: (lead) => (
        <Button variant={variant(lead)} size="sm" onClick={() => setEditingWeek(true)}>
          Set days a week
        </Button>
      ),
    });
  }

  /* ── 5 · ON THE CALENDAR ───────────────────────────────────────────────── */
  if (paused) {
    const backAt = client.pausedUntil ? new Date(client.pausedUntil).getTime() : null;
    needs.push({
      key: 'resume',
      tone: backAt !== null && backAt < now ? 'warn' : 'neutral',
      title: <>Bring {first} back</>,
      why:
        backAt === null
          ? 'Paused with no return date. Set one when they tell you.'
          : backAt < now
            ? `They were due back ${isoDateStr(client.pausedUntil as string)}. Worth a message.`
            : `Paused until ${isoDateStr(client.pausedUntil as string)}. Nothing is booked while they are away.`,
      verbs: (lead) => <ResumeButton clientId={id} variant={variant(lead)} />,
    });
  } else if (isActive && !nextSession) {
    const bookVerb = (lead: boolean, i: number) => (
      <Button href={`/schedule?new=1&client=${id}`} variant={variant(lead, i)} size="sm">
        {perWeek && perWeek > 1 ? 'Book sessions' : 'Book a session'}
      </Button>
    );
    const planVerb = (lead: boolean) => (
      <Button href={`/programs/templates?client=${id}`} variant={variant(lead)} size="sm">
        Assign plan
      </Button>
    );
    const usual = perWeek ? ` ${his} usual ${perWeek} day${perWeek === 1 ? '' : 's'} a week` : ' the next session';
    if (sinceLast !== null && sinceLast >= LAPSED_DAYS) {
      needs.push({
        key: 'train',
        tone: 'neutral',
        title: <>Get {first} training again</>,
        why: `No session since ${dateStr(lastDoneAt as number)} (${sinceLast} days). ${hasPlan ? 'Book' : 'Assign a plan, then book'}${usual}.`,
        verbs: (lead) => (hasPlan ? bookVerb(lead, 0) : <>{planVerb(lead)}{bookVerb(lead, 1)}</>),
      });
    } else {
      needs.push({
        key: 'train',
        tone: 'neutral',
        title: lastDoneAt === null ? <>Book {his} first session</> : <>Book the next session</>,
        why:
          lastDoneAt === null
            ? `Nothing is on the calendar yet.${hasPlan ? '' : ' A plan can follow — you can pick exercises as you go.'}`
            : `Last session ${dateStr(lastDoneAt)}. Nothing is booked after it.`,
        verbs: (lead) => (hasPlan ? bookVerb(lead, 0) : <>{bookVerb(lead, 0)}{planVerb(false)}</>),
      });
    }
  } else if (isActive && nextSession && !hasPlan) {
    needs.push({
      key: 'plan',
      tone: 'neutral',
      title: <>Assign {his} plan</>,
      why: `The next session, ${dateStr(nextSession.scheduledAt)} at ${shortTime(nextSession.scheduledAt)}, has no plan to run. You can still pick exercises as you go.`,
      verbs: (lead) => (
        <Button href={`/programs/templates?client=${id}`} variant={variant(lead)} size="sm">
          Assign plan
        </Button>
      ),
    });
  }

  /* ── THE CHECKLIST, AS A FOOTER ────────────────────────────────────────── */
  const setup = setupFor({
    status: client.status,
    pausedAt: client.pausedAt,
    sessionsPerWeek: perWeek,
    hasPlan,
    nextSessionAt: client.stats.nextSessionAt,
    packLive: packages.some(packCountsForSetup),
    membership: client.membershipStatus,
  });
  const steps = setup && setup.kind === 'active' && setup.steps.length > 1 ? setup.steps : null;

  const nextLine = nextSession
    ? `Next session ${dateStr(nextSession.scheduledAt)} at ${shortTime(nextSession.scheduledAt)}${nextSession.workout ? ` · ${nextSession.workout.name}` : ''}.`
    : null;

  return (
    <>
      <Card as="section" className="cfneed" flush bare>
        <header className="cfneed__hd">
          <h2 className="cfneed__t">What {first} needs from you</h2>
          <span className="cfneed__s">
            {needs.length === 0
              ? 'Nothing right now.'
              : needs.length === 1
                ? 'One thing.'
                : 'In order. The first one unblocks the rest.'}
          </span>
        </header>

        {needs.length === 0 ? (
          <p className="cfneed__none">
            {nextLine ?? 'Nothing is booked, and nothing is owed.'} The pack, the money and the week are all in hand.
          </p>
        ) : (
          <ol className="cfneed__l">
            {needs.map((n, i) => (
              <li key={n.key} className="cfneed__r" data-tone={n.tone}>
                <span className="cfneed__mk" aria-hidden="true">{i + 1}</span>
                <span className="cfneed__txt">
                  <b>{n.title}</b>
                  <span>{n.why}</span>
                </span>
                <span className="cfneed__go">{n.verbs(i === 0)}</span>
              </li>
            ))}
          </ol>
        )}

        {steps && (
          <footer className="cfneed__ft">
            <span className="cfneed__ftk">
              Setup {steps.filter((s) => s.done).length} of {steps.length}:
            </span>
            <ul className="cfneed__steps" aria-label="Setup steps">
              {steps.map((s) => (
                <li key={s.key} data-done={s.done || undefined}>
                  {s.done ? (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
                  ) : (
                    <i aria-hidden="true" />
                  )}
                  {s.done ? STEP_LABEL[s.key].done(perWeek) : STEP_LABEL[s.key].todo}
                  <span className="vh">{s.done ? ' (done)' : ' (to do)'}</span>
                </li>
              ))}
            </ul>
          </footer>
        )}
      </Card>
      {editingWeek && <WeekEditor client={client} onClose={() => setEditingWeek(false)} />}
    </>
  );
}
