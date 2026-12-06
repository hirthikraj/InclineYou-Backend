'use client';

/**
 * DONE, AND NOTHING LOGGED (5 Dec 2026) — `/sessions/:id` for a session marked done with no log.
 *
 * Mark done without a log is a fast, honest answer on a busy day: the session happened, it came off the pack. What
 * it leaves behind is a hole in the record — bests, the next session's *last time* and the next-time rule all read
 * sets, so this session is invisible to them. The page says exactly that and offers the one fix, logging what was
 * done after the fact (the console opens a done session's log; marking it done again is not needed). It is drawn in
 * the review and upcoming pages' language: figures, the plan as a table, the client and the notes on the right.
 *
 * Reopening is here too, quietly: it is the answer when *done* was the wrong button, and it gives the session back
 * to the pack, which the confirm says before it happens.
 */

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import type { SessionDetailData } from '@/lib/sessions/api';
import { reopenSession } from '@/lib/schedule/actions';
import { avatarToken, dayStamp, initials } from '@/lib/today/time';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { useToast } from '@/lib/toast/store';
import { Button } from '@/web-components/ui/Button';
import { ClientCard, PlanCard } from '@/components/sessions/SessionUpcoming';
import { SessionNotes } from '@/components/sessions/SessionReview';

const dayShort = (at: number) => dayStamp(at).replace(' · ', ' ');

function daysBetween(a: number, b: number): number {
  return Math.round(Math.abs(b - a) / 86_400_000);
}

const FREE: Record<string, string> = { trial: 'A trial session', complimentary: 'Complimentary' };

function Figures({ data }: { data: SessionDetailData }) {
  const up = data.upcoming;
  const plan = data.plan;
  const sets = plan?.exercises.reduce((n, r) => n + (r.targetSets ?? 0), 0) ?? 0;
  const pack = up?.pack;
  const charged = up?.chargedTo != null;
  const free = up?.billing ? FREE[up.billing] : undefined;
  const last = up?.lastSession;

  return (
    <div className="sxr-figs sxr-figs--4">
      {plan && (
        <div className="sxr-fig">
          <span className="sxr-fig__k">What was planned</span>
          <b className="sxr-fig__v tnum">{plan.exercises.length}<small> exercises · {sets} sets</small></b>
          <span className="sxr-fig__s">
            {[plan.dayLabel, plan.templateDay != null ? `day ${plan.templateDay}` : null, plan.week != null ? `of week ${plan.week}` : null]
              .filter(Boolean).join(' ')}
          </span>
        </div>
      )}
      <div className="sxr-fig">
        <span className="sxr-fig__k">Logged</span>
        <b className="sxr-fig__v tnum">0<small> sets</small></b>
        <span className="sxr-fig__s">Marked done without a log</span>
      </div>
      <div className="sxr-fig">
        <span className="sxr-fig__k">Pack</span>
        {free ? (
          <>
            <b className="sxr-fig__v">Not charged</b>
            <span className="sxr-fig__s">{free}</span>
          </>
        ) : charged ? (
          <>
            <b className="sxr-fig__v tnum">1<small> session taken</small></b>
            <span className="sxr-fig__s">
              {pack && pack.left != null && pack.total != null ? `${pack.left} of ${pack.total} left on ${pack.name}` : pack?.name ?? 'From the pack'}
            </span>
          </>
        ) : (
          <>
            <b className="sxr-fig__v">Not charged</b>
            <span className="sxr-fig__s">No pack paid for it</span>
          </>
        )}
      </div>
      <div className="sxr-fig">
        <span className="sxr-fig__k">Last logged session</span>
        {last ? (
          <>
            <b className="sxr-fig__v">{dayShort(last.at)}</b>
            <span className="sxr-fig__s">
              {daysBetween(last.at, data.session.scheduledAt)} days before this one ·{' '}
              <Link href={`/sessions/${last.sessionId}`}>open it</Link>
            </span>
          </>
        ) : (
          <>
            <b className="sxr-fig__v">None yet</b>
            <span className="sxr-fig__s">Nothing logged before this session</span>
          </>
        )}
      </div>
    </div>
  );
}

function Gap({ data }: { data: SessionDetailData }) {
  const router = useRouter();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const { session } = data;
  const first = session.clientName.split(' ')[0];
  const charged = data.upcoming?.chargedTo != null;

  const reopen = () =>
    start(async () => {
      const r = await reopenSession(session.bookingId ?? data.routeId);
      if (!r.ok) {
        toast.show({ tone: 'danger', title: 'Not reopened', body: 'message' in r ? r.message : undefined });
        return;
      }
      toast.show({ variant: 'receipt', tone: 'ok', title: 'Session reopened', body: 'message' in r ? r.message : undefined });
      router.refresh();
    });

  return (
    <section className="card unl-gap" aria-labelledby="unl-gap-h">
      <div className="unl-gap__t">
        <h2 id="unl-gap-h">Nothing was logged for this session</h2>
        <p>
          It counts as delivered{charged ? <> and came off {first}&rsquo;s pack</> : null}. It does not reach {first}&rsquo;s
          progress: bests, the <i>last time</i> figures on the next session and the next-time suggestions all read the
          sets, so they skip this one until it is logged.
        </p>
      </div>
      <div className="unl-gap__a">
        {/* On a phone the header card above carries it, beside Client file. */}
        <Button href={`/sessions/${data.routeId}/log`} variant="primary" className="sxr-desk">Log what was done</Button>
        {session.bookingId && !asking && (
          <button type="button" className="upx-link upx-link--quiet small" onClick={() => setAsking(true)}>Wasn&rsquo;t done? Reopen it</button>
        )}
      </div>
      {asking && (
        <div className="unl-gap__c" role="group" aria-label="Reopen this session">
          <p className="small">
            Reopening takes it off <i>done</i>{charged ? <> and gives the session back to {first}&rsquo;s pack</> : null}. Then
            mark it a no-show or done again from the schedule.
          </p>
          <div>
            <Button size="sm" variant="secondary" disabled={pending} onClick={reopen}>Reopen it</Button>
            <button type="button" className="upx-link small" onClick={() => setAsking(false)}>Keep it done</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function SessionUnlogged({ data }: { data: SessionDetailData }) {
  const s = data.session;
  const first = s.clientName.split(' ')[0];
  const meta = [
    data.upcoming?.place,
    data.plan ? `${data.plan.programName}${data.plan.week != null ? `, week ${data.plan.week}` : ''}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="body">
      {/* THE PHONE'S HEADER, as the finished session's (`SessionReview`): who, where in the plan, the outcome, and the
          two ways on. The desk's `.ph` says the same and is hidden on a phone (`ph--rev`). */}
      <section className="sxr-me" aria-label="This session">
        <div className="sxr-me__r">
          <span className="av av--md" style={{ background: avatarToken(s.clientId) }}>{initials(s.clientName)}</span>
          <div className="sxr-me__t">
            {/* The page's heading on a phone, where the desk's `.ph` (and its h1) is hidden. */}
            <h1 className="sxr-me__n">{s.clientName}</h1>
            {meta && <span>{meta}</span>}
          </div>
          <span className="sxr-me__tags">
            <span className="tag tag--ok">✓ Done</span>
            <span className="tag tag--warn">Not logged</span>
          </span>
        </div>
        <div className="sxr-me__b">
          <Button href={`/clients/${s.clientId}`} variant="secondary">Client file</Button>
          <Button href={`/sessions/${data.routeId}/log`} variant="primary">Log what was done</Button>
        </div>
      </section>
      <Figures data={data} />
      <div className="sxr upx">
        <div className="sxr__main">
          <Gap data={data} />
          <PlanCard data={data} up={undefined} targets={{}} setTarget={() => {}} pending={false} title="What was planned" estimate={false} />
        </div>
        <aside className="sxr__side">
          <SessionNotes data={data} />
          <ClientCard data={data} up={data.upcoming} />
        </aside>
      </div>
      <div className="sxr-pbar">
        <NudgeButton
          clientId={s.clientId}
          clientName={s.clientName}
          template="session_summary"
          sessionId={s.bookingId ?? data.routeId}
          label={`Send ${first} a summary`}
          className="btn btn--secondary"
          showContactedNote={false}
        />
      </div>
    </div>
  );
}
