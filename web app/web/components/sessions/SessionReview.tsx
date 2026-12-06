'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import type { ClientNoteWire, GoalMeasureWire } from '@/lib/clients/client-api';
import { editMessage, retractMessage, shareRecap } from '@/lib/clients/message-actions';
import { applyNextWeek } from '@/lib/programs/actions';
import { saveSessionNote } from '@/lib/sessionlog/actions';
import { formatDuration } from '@/lib/sessionlog/kinds';
import type { ExerciseGroup, LoggedSet, PlannedRow, SessionDetailData } from '@/lib/sessions/api';
import {
  figuresOf, nextFigure, nextIsThisWeek, suggest, trendOf, worthALook, type Suggestion,
} from '@/lib/sessions/review';
import { avatarToken, initials } from '@/lib/today/time';
import { newId } from '@/lib/ids';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Switch } from '@/web-components/ui/Switch';
import { Tag } from '@/web-components/ui/Tag';

/**
 * A FINISHED SESSION — `/sessions/:id` once there is a log (5 Dec 2026, from the reference).
 *
 * Five figures across the top, then one card per movement read top to bottom: each set as a weight, a bar of reps
 * against the plan and an RPE, then the movement's *next time* — a suggestion by a stated rule (`lib/sessions/review`),
 * with a box to carry it into next week. The right column turns the picked boxes into one write to the client's plan,
 * lists what is worth a look, holds the client's pinned notes and goal, and the session's own note, which can be
 * shared to the portal as the session's recap.
 *
 * What the reference draws that this does not: a reason for a dropped rep (*check the left shoulder*) — the log does
 * not know why, so the page says only what happened; and a goal bar against bodyweight, which nothing on file holds.
 */

const kg = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

function relative(from: number, to: number): string {
  const days = Math.round(Math.abs(to - from) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 14) return `${days} day${days === 1 ? '' : 's'} ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

function restClock(seconds: number | null): string | null {
  return seconds == null || seconds <= 0 ? null : formatDuration(seconds);
}

/* ──────────────────────────────────────────────────────── the figures ── */

function Figures({ data }: { data: SessionDetailData }) {
  const f = figuresOf(data);
  if (!f) return null;
  const pct = f.reps ? Math.round((f.reps.hit / f.reps.planned) * 100) : null;
  const a = f.against;
  const total = a ? a.up + a.same + a.down : 0;

  return (
    <div className="sxr-figs">
      <div className="sxr-fig">
        <span className="sxr-fig__k">Sets done</span>
        <b className="sxr-fig__v tnum">
          {f.sets.done}
          {f.sets.planned != null && <small> of {f.sets.planned}</small>}
        </b>
        <span className="sxr-fig__s">
          {f.sets.planned == null ? 'No plan to measure against' : f.sets.allPlanned ? 'Every planned set finished' : 'Some planned sets not logged'}
        </span>
      </div>
      {f.reps && pct != null && (
        <div className="sxr-fig">
          <span className="sxr-fig__k">Reps hit</span>
          <b className="sxr-fig__v tnum">{pct}%</b>
          <span className="sxr-bar" aria-hidden="true">
            <i className="sxr-bar__ok" style={{ width: `${pct}%` }} />
            <i className="sxr-bar__warn" style={{ width: `${100 - pct}%` }} />
          </span>
          <span className="sxr-fig__s tnum">{f.reps.hit} of {f.reps.planned} planned reps</span>
        </div>
      )}
      <div className="sxr-fig">
        <span className="sxr-fig__k">Weight moved</span>
        <b className="sxr-fig__v tnum">{kg(f.volumeKg)}<small> kg</small></b>
        <span className="sxr-fig__s">{f.bodyweightLeftOut ? 'Bodyweight moves not counted' : 'Weight × reps, every set'}</span>
      </div>
      {f.effort && (
        <div className="sxr-fig">
          <span className="sxr-fig__k">Effort</span>
          <b className="sxr-fig__v tnum">{f.effort.avg.toFixed(1)}<small> avg RPE</small></b>
          <span className="sxr-fig__s">
            Hardest: {f.effort.hardest.exercise.toLowerCase()}, set {f.effort.hardest.set} at {f.effort.hardest.rpe}
          </span>
        </div>
      )}
      {a && (
        <div className="sxr-fig">
          <span className="sxr-fig__k">Against last time</span>
          <b className="sxr-fig__v tnum">
            {a.up} up<small> · {a.same} same · {a.down} down</small>
          </b>
          <span className="sxr-bar" aria-hidden="true">
            <i className="sxr-bar__ok" style={{ width: `${(a.up / total) * 100}%` }} />
            <i className="sxr-bar__same" style={{ width: `${(a.same / total) * 100}%` }} />
            <i className="sxr-bar__warn" style={{ width: `${(a.down / total) * 100}%` }} />
          </span>
          <span className="sxr-fig__s">Per exercise, against each one’s last outing</span>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────── one movement ── */

const BADGE: Record<string, { label: string; tone: 'pr' | 'neutral' }> = {
  heaviest: { label: 'Heaviest yet', tone: 'pr' },
  reps: { label: 'Most reps yet', tone: 'pr' },
  matched: { label: 'Matched best', tone: 'neutral' },
};

function rpeTone(rpe: number): string {
  if (rpe >= 8.5) return 'hard';
  if (rpe >= 7.5) return 'firm';
  return 'easy';
}

function SetLine({ set, target, targetLoad }: { set: LoggedSet; target: number | null; targetLoad: number | null }) {
  const short = target != null && set.reps != null && set.reps < target;
  const frac = target != null && set.reps != null ? Math.min(1, set.reps / target) : 1;
  const off = targetLoad != null && set.loadKg != null && set.loadKg !== targetLoad;
  const badge = set.best ? BADGE[set.best] : null;

  return (
    <>
      <li className="sxr-set" data-short={short ? '' : undefined}>
        <span className="sxr-set__n tnum">{set.setNumber}</span>
        {set.said !== undefined ? (
          <span className="sxr-set__said tnum">{set.said}</span>
        ) : (
          <>
            <span className="sxr-set__load tnum">
              {set.loadKg != null ? `${kg(set.loadKg)} kg` : 'Body'}
              {off && (
                <small className="sxr-set__off sxr-desk">
                  {(set.loadKg as number) < (targetLoad as number) ? '↓' : '↑'} plan {kg(targetLoad as number)}
                </small>
              )}
            </span>
            <span className="sxr-set__bar" aria-hidden="true">
              <i style={{ width: `${frac * 100}%` }} />
            </span>
            <span className="sxr-set__reps tnum">
              {set.reps ?? '—'}
              {short && <small> / {target}</small>}
              {/* On a phone the badge is a star beside the reps; its words are its name. */}
              {badge && badge.tone === 'pr' && (
                <span className="sxr-star sxr-ph" role="img" aria-label={badge.label} title={badge.label}>★</span>
              )}
            </span>
          </>
        )}
        <span className="sxr-set__rpe tnum">
          {set.rpe != null ? (
            <>
              <i className={`sxr-dot sxr-dot--${rpeTone(set.rpe)}`} aria-hidden="true" />
              <span className="sxr-desk">RPE </span>
              <span className="sr-only sxr-ph">RPE </span>
              {set.rpe}
            </>
          ) : null}
        </span>
        <span className="sxr-set__b">
          {badge ? (
            <Tag tone={badge.tone === 'pr' ? 'pr' : undefined} title="Against every earlier session">{badge.label}</Tag>
          ) : set.bestEver && set.said !== undefined ? (
            <Tag tone="pr">Best yet</Tag>
          ) : null}
        </span>
      </li>
      {set.notes && <li className="sxr-set__note">{set.notes}</li>}
    </>
  );
}

function NextTime({
  group,
  suggestion,
  nextWeek,
  picked,
  onPick,
}: {
  group: ExerciseGroup;
  suggestion: Suggestion | null;
  nextWeek: number | null;
  picked: boolean;
  onPick: (on: boolean) => void;
}) {
  if (!suggestion) {
    return (
      <div className="sxr-next">
        <span className="sxr-next__k">Next time</span>
        <p className="small ink3">
          {group.unplanned ? 'Added on the floor, so there is no target to measure against.' : 'No rep target in the plan to measure against.'}
        </p>
      </div>
    );
  }
  const next = group.next ?? null;
  const already = next != null && !nextIsThisWeek(group, next);
  const canPick = nextWeek != null && next != null && !already && suggestion.change != null;

  return (
    <div className="sxr-next">
      <span className="sxr-next__k">
        Next time <span className={`tag ${suggestion.kind === 'up' ? 'tag--ok' : ''}`}>{suggestion.chip}</span>
      </span>
      <div className="sxr-next__f">
        <b className="tnum">{suggestion.figure}</b>
        {canPick && (
          <label className="sxr-next__use" data-on={picked ? '' : undefined}>
            <input type="checkbox" className="check" checked={picked} onChange={(e) => onPick(e.target.checked)} />
            <span className="small"><span className="sxr-desk">Use in w</span><span className="sxr-ph">W</span>eek {nextWeek}</span>
          </label>
        )}
      </div>
      <p className="small sxr-next__r">{suggestion.reason}</p>
      {already ? (
        <p className="small ink3">Week {nextWeek} already asks {nextFigure(next)} — your plan, kept.</p>
      ) : canPick ? null : suggestion.change == null ? (
        <p className="small ink3">{nextWeek != null ? `Week ${nextWeek} stays as planned.` : 'Stays as planned.'}</p>
      ) : (
        <p className="small ink3">
          {nextWeek == null ? 'The plan has no next week to write this into.' : `Not on this day of week ${nextWeek}.`}
        </p>
      )}
    </div>
  );
}

function MovementCard({
  index,
  group,
  now,
  showNext,
  nextWeek,
  picked,
  onPick,
}: {
  index: number;
  group: ExerciseGroup;
  now: number;
  showNext: boolean;
  nextWeek: number | null;
  picked: boolean;
  onPick: (on: boolean) => void;
}) {
  const t = group.target;
  const trend = trendOf(group);
  const targetReps = t?.reps != null && !t.effortSaid ? t.reps : null;
  const targetLoad = t?.load != null && !t.loadSaid ? t.load : null;
  const planned = t
    ? [
        t.sets != null && (t.effortSaid ?? t.reps) != null ? `${t.sets} × ${t.effortSaid ?? t.reps}` : null,
        t.load != null ? `at ${t.loadSaid ?? `${kg(t.load)} kg`}` : null,
      ].filter(Boolean).join(' ')
    : '';
  const rest = restClock(t?.restSeconds ?? null);
  const sub = [group.muscleGroup, planned ? `planned ${planned}` : group.unplanned ? 'added on the floor' : null, rest ? `rest ${rest}` : null]
    .filter(Boolean)
    .join(' · ');
  const last = group.lastTime;
  /* The phone's one line: the plan and the volume, nothing it repeats elsewhere (the reference's `4 × 8 at 42.5 kg · 1,317.5 kg`). */
  const vol = group.volumeKg > 0 ? `${kg(group.volumeKg)} kg` : `${group.sets.length} set${group.sets.length === 1 ? '' : 's'}`;
  const phoneSub = [planned || (group.unplanned ? 'added on the floor' : null), vol].filter(Boolean).join(' · ');
  const off = targetLoad != null ? group.sets.filter((x) => x.loadKg != null && x.loadKg !== targetLoad).length : 0;
  const shortChip = trend ? (trend.kind === 'same' ? 'Same' : trend.label) : null;
  const lastSaid = last ? (last.said ?? (last.loadKg != null ? `${kg(last.loadKg)} kg × ${last.reps}` : `${last.reps} reps`)) : null;

  return (
    <article className="sxr-ex" data-next={showNext ? '' : undefined}>
      <header className="sxr-ex__hd">
        <span className="sxr-ex__n tnum">{index}</span>
        <div className="sxr-ex__t">
          <h3>{group.exerciseName}</h3>
          {sub && <span className="sxr-desk">{sub}</span>}
          {phoneSub && <span className="sxr-ph tnum">{phoneSub}</span>}
        </div>
        <div className="sxr-ex__m">
          {trend && (
            <span className={`tag ${trend.kind === 'up' ? 'tag--ok' : trend.kind === 'down' ? 'tag--warn' : ''}`}>
              <span className="sxr-desk">{trend.label}</span>
              <span className="sxr-ph">{shortChip}</span>
            </span>
          )}
          <span className="small ink3 tnum sxr-desk">
            {group.volumeKg > 0 ? `${kg(group.volumeKg)} kg` : `${group.sets.length} set${group.sets.length === 1 ? '' : 's'}`}
          </span>
        </div>
      </header>
      <div className="sxr-ex__b">
        <div className="sxr-ex__sets">
          <ul className="sxr-sets">
            {group.sets.map((s) => (
              <SetLine key={s.id} set={s} target={targetReps} targetLoad={targetLoad} />
            ))}
          </ul>
          <p className="sxr-ex__last small ink3">
            {off > 0 && targetLoad != null && (
              <span className="sxr-ph">{off} set{off === 1 ? '' : 's'} off the planned {kg(targetLoad)} kg · </span>
            )}
            {last
              ? <>Last time: <span className="tnum">{lastSaid}</span> · {relative(last.at, now)}</>
              : 'First time doing this one.'}
          </p>
        </div>
        {showNext && (
          <NextTime group={group} suggestion={suggest(group)} nextWeek={nextWeek} picked={picked} onPick={onPick} />
        )}
      </div>
    </article>
  );
}

function SkippedCard({ index, row }: { index: number; row: PlannedRow }) {
  return (
    <article className="sxr-ex sxr-ex--skip">
      <header className="sxr-ex__hd">
        <span className="sxr-ex__n tnum">{index}</span>
        <div className="sxr-ex__t">
          <h3>{row.exerciseName}</h3>
          <span>
            {[row.muscleGroup, row.targetSets != null && row.targetReps != null ? `planned ${row.targetSets} × ${row.targetReps}` : null]
              .filter(Boolean).join(' · ')}
          </span>
        </div>
        <div className="sxr-ex__m"><Tag>Not logged</Tag></div>
      </header>
    </article>
  );
}

/* ────────────────────────────────────────────────────── the side column ── */

function PlanNextWeek({
  data,
  picks,
  onDone,
}: {
  data: SessionDetailData;
  picks: { exerciseId: string; change: NonNullable<Suggestion['change']> }[];
  onDone: () => void;
}) {
  const router = useRouter();
  const nw = data.extras?.nextWeek;
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  if (!nw) return null;
  const day = data.plan?.dayLabel ?? 'this day';
  const n = picks.length;

  const apply = () => {
    setSaid(null);
    start(async () => {
      const r = await applyNextWeek({
        clientId: data.session.clientId,
        programId: nw.programId,
        week: nw.week,
        day: nw.day,
        changes: picks.map((p) => ({ exerciseId: p.exerciseId, ...p.change })),
      });
      if (!r.ok) {
        setSaid({ ok: false, text: r.message });
        return;
      }
      setSaid({ ok: true, text: `Week ${nw.week} updated: ${r.value.changed} change${r.value.changed === 1 ? '' : 's'}.` });
      onDone();
      router.refresh();
    });
  };

  return (
    <section className="sxr-plan">
      <h2>Plan week {nw.week} from this</h2>
      <p>
        {n === 0
          ? `Tick “Use in week ${nw.week}” on a movement to carry its next step into the plan.`
          : `${n} change${n === 1 ? '' : 's'} picked for week ${nw.week} · ${day}. The other exercises stay as planned.`}
      </p>
      <Button variant="primary" disabled={n === 0 || pending} loading={pending} onClick={apply}>
        {n === 0 ? `Nothing picked for week ${nw.week}` : `Add ${n} change${n === 1 ? '' : 's'} to week ${nw.week}`}
      </Button>
      {said && (
        <p className={`sxr-plan__said ${said.ok ? 'is-ok' : 'is-err'}`} role={said.ok ? 'status' : 'alert'}>
          {said.text}{' '}
          {said.ok && <Link href={`/clients/${data.session.clientId}/program/${nw.programId}`}>Open the plan</Link>}
        </p>
      )}
    </section>
  );
}

function WorthALook({ data }: { data: SessionDetailData }) {
  const looks = worthALook(data);
  if (looks.length === 0) return null;
  return (
    <Card title="Worth a look">
      <ul className="sxr-look">
        {looks.map((l, i) => (
          <li key={i}>
            <i className={`sxr-dot sxr-dot--${l.tone === 'ok' ? 'easy' : 'firm'}`} aria-hidden="true" />
            <span><b>{l.lead}</b> {l.rest}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function GoalMeasure({ m }: { m: GoalMeasureWire }) {
  const start = m.start?.value;
  const now = m.now?.value;
  if (start == null || now == null || start === m.target) return null;
  const frac = Math.max(0, Math.min(1, (now - start) / (m.target - start)));
  return (
    <div className="sxr-goal__m">
      <span className="sxr-goal__bar" aria-hidden="true"><i style={{ width: `${frac * 100}%` }} /></span>
      <span className="small ink3 tnum">
        {m.label}: {kg(now)} {m.unit} now · aiming for {kg(m.target)} {m.unit}
      </span>
    </div>
  );
}

function ClientCard({ data }: { data: SessionDetailData }) {
  const { session } = data;
  const pinned: ClientNoteWire[] = data.notes.filter((n) => n.pinned);
  const goal = data.extras?.goal ?? null;
  return (
    <Card>
      <div className="sxr-who sxr-ph">
        <h2 className="sxr-who__h">On {session.clientName.split(' ')[0]}</h2>
        <Link className="small" href={`/clients/${session.clientId}/information`}>All notes</Link>
      </div>
      <div className="sxr-who sxr-desk">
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
      {goal && (
        <div className="sxr-goal">
          <p><b>Goal:</b> {goal.text}</p>
          {goal.measures.map((m) => <GoalMeasure key={m.key} m={m} />)}
        </div>
      )}
      {pinned.length === 0 && !goal && <p className="small ink3">No pinned note and no goal on file.</p>}
    </Card>
  );
}

export function SessionNotes({ data }: { data: SessionDetailData }) {
  const router = useRouter();
  const ex = data.extras;
  const first = data.session.clientName.split(' ')[0];
  const [saved, setSaved] = useState(ex?.sessionNotes ?? '');
  const [text, setText] = useState(ex?.sessionNotes ?? '');
  const [recap, setRecap] = useState(ex?.recap ?? null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [recapId] = useState(() => newId());
  const dirty = text.trim() !== saved.trim();
  const shared = recap != null;
  const opened = recap?.readAt != null;

  const save = () => {
    setSaid(null);
    start(async () => {
      const r = await saveSessionNote(data.routeId, text);
      if (!r.ok) {
        setSaid({ ok: false, text: r.message });
        return;
      }
      setSaved(text);
      /* Shared and not yet opened: the portal's copy follows the note. Once opened, the words are what they read. */
      if (recap && !opened && text.trim()) {
        const e = await editMessage(data.session.clientId, recap.id, recap.version ?? '', text);
        if (!e.ok) {
          setSaid({ ok: false, text: `Saved here. The copy in ${first}’s portal did not change: ${e.message}` });
          return;
        }
        setSaid({ ok: true, text: `Saved, and updated in ${first}’s portal.` });
      } else {
        setSaid({ ok: true, text: opened ? `Saved here. ${first} already opened the shared copy, so it stays as they read it.` : 'Saved.' });
      }
      router.refresh();
    });
  };

  const toggle = (on: boolean) => {
    setSaid(null);
    start(async () => {
      if (on) {
        if (dirty) {
          const r = await saveSessionNote(data.routeId, text);
          if (!r.ok) {
            setSaid({ ok: false, text: r.message });
            return;
          }
          setSaved(text);
        }
        const r = await shareRecap(data.session.clientId, data.routeId, recapId, text);
        if (!r.ok) {
          setSaid({ ok: false, text: r.message ?? 'It did not go through.' });
          return;
        }
        setRecap({ id: recapId, body: text.trim(), readAt: null, version: null });
        setSaid({ ok: true, text: `Shared. ${first} sees it on this session in their portal.` });
      } else if (recap) {
        const r = await retractMessage(data.session.clientId, recap.id);
        if (!r.ok) {
          setSaid({ ok: false, text: r.message ?? 'It did not go through.' });
          return;
        }
        setRecap(null);
        setSaid({ ok: true, text: `Taken out of ${first}’s portal. Your note stays here.` });
      }
      router.refresh();
    });
  };

  const canShare = ex?.portalOn && (shared || text.trim().length > 0);

  return (
    <Card title={<><span className="sxr-desk">Your notes from this session</span><span className="sxr-ph">Your notes</span></>}>
      <textarea
        className="ctl sxr-notes"
        aria-label="Your notes from this session"
        rows={4}
        maxLength={1000}
        value={text}
        placeholder="What you noticed, what to change next time."
        disabled={pending}
        onChange={(e) => {
          setText(e.target.value);
          if (said) setSaid(null);
        }}
      />
      <div className="sxr-notes__row">
        <span className="small">Share with {first} in their portal</span>
        <Switch
          label={`Share with ${first} in their portal`}
          checked={shared}
          disabled={pending || !canShare}
          onChange={toggle}
        />
      </div>
      <p className="small ink3 sxr-notes__h">
        {!ex?.portalOn
          ? `${first} isn’t on the portal, so the note stays yours.`
          : shared
            ? `${opened ? `${first} has opened it.` : 'Shared, not opened yet.'} Turning this off takes it out of their portal.`
            : 'Private until you share it.'}
      </p>
      {/* A recap written somewhere else (the finish screen, the client file) says its own words: show them, so the
          switch is never "on" over a note that is not what the client reads. */}
      {recap && recap.body && recap.body.trim() !== text.trim() && (
        <blockquote className="sxr-notes__q small">
          <span>What {first} reads:</span> {recap.body}
        </blockquote>
      )}
      {(dirty || said) && (
        <div className="sxr-notes__act">
          {dirty && <Button size="sm" variant="secondary" onClick={save} disabled={pending} loading={pending}>Save note</Button>}
          {said && <span className={`small ${said.ok ? 'ok' : 'sxr-err'}`} role={said.ok ? 'status' : 'alert'}>{said.text}</span>}
        </div>
      )}
    </Card>
  );
}

/* ──────────────────────────────────────────────────────────── the page ── */

type Item = { kind: 'logged'; group: ExerciseGroup } | { kind: 'skipped'; row: PlannedRow };

function ordered(data: SessionDetailData): Item[] {
  const groups = data.workout?.exercises ?? [];
  const byId = new Map(groups.map((g) => [g.exerciseId, g]));
  const out: Item[] = [];
  const placed = new Set<string>();
  for (const row of data.plan?.exercises ?? []) {
    const g = byId.get(row.exerciseId);
    if (g) {
      out.push({ kind: 'logged', group: g });
      placed.add(row.exerciseId);
    } else out.push({ kind: 'skipped', row });
  }
  for (const g of groups) if (!placed.has(g.exerciseId)) out.push({ kind: 'logged', group: g });
  return out;
}

export function SessionReview({ data }: { data: SessionDetailData }) {
  const items = useMemo(() => ordered(data), [data]);
  const nextWeek = data.extras?.nextWeek?.week ?? null;
  const first = data.session.clientName.split(' ')[0];
  const [showNext, setShowNext] = useState(true);

  /* Picked by default: every suggestion that changes something and can be written into next week. */
  const candidates = useMemo(() => {
    const out: { exerciseId: string; change: NonNullable<Suggestion['change']> }[] = [];
    if (nextWeek == null) return out;
    for (const it of items) {
      if (it.kind !== 'logged' || !it.group.next) continue;
      const s = suggest(it.group);
      if (s?.change && nextIsThisWeek(it.group, it.group.next)) out.push({ exerciseId: it.group.exerciseId, change: s.change });
    }
    return out;
  }, [items, nextWeek]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(candidates.map((c) => c.exerciseId)));
  const picks = candidates.filter((c) => picked.has(c.exerciseId));

  const s = data.session;
  const done = s.status === 'done' || s.status === 'completed';
  const meta = [
    data.extras?.place,
    data.plan ? `${data.plan.programName}${data.plan.week != null ? `, week ${data.plan.week}` : ''}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <>
      {/* THE PHONE'S HEADER (5 Dec 2026, from the reference): the bar above says whose session and when; this card says
          who, where in the plan, the outcome, and the two ways out. The desk's `.ph` carries the same and is hidden there. */}
      <section className="sxr-me" aria-label="This session">
        <div className="sxr-me__r">
          <span className="av av--md" style={{ background: avatarToken(s.clientId) }}>{initials(s.clientName)}</span>
          <div className="sxr-me__t">
            {/* The page's heading on a phone, where the desk's `.ph` (and its h1) is hidden. */}
            <h1 className="sxr-me__n">{s.clientName}</h1>
            {meta && <span>{meta}</span>}
          </div>
          <span className={`tag ${done ? 'tag--ok' : 'tag--warn'}`}>{done ? '✓ Done' : 'Not marked'}</span>
        </div>
        <div className="sxr-me__b">
          <Button href={`/clients/${s.clientId}`} variant="secondary">Client file</Button>
          <Button href={`/sessions/${data.routeId}/log`} variant="secondary">{done ? 'Edit the log' : 'Open the log'}</Button>
        </div>
      </section>
      <Figures data={data} />
      <div className="sxr">
        <div className="sxr__main">
          <div className="sxr__hd">
            <h2>
              What {first} did <span className="small ink3">{items.length} exercise{items.length === 1 ? '' : 's'}</span>
            </h2>
            <Segment label="What each card shows" mode="single">
              <SegmentButton mode="single" pressed={showNext} onClick={() => setShowNext(true)}><span className="sxr-desk">With next time</span><span className="sxr-ph">Next time</span></SegmentButton>
              <SegmentButton mode="single" pressed={!showNext} onClick={() => setShowNext(false)}>Sets only</SegmentButton>
            </Segment>
          </div>
          {items.map((it, i) =>
            it.kind === 'logged' ? (
              <MovementCard
                key={it.group.exerciseId}
                index={i + 1}
                group={it.group}
                now={data.session.scheduledAt}
                showNext={showNext}
                nextWeek={nextWeek}
                picked={picked.has(it.group.exerciseId)}
                onPick={(on) =>
                  setPicked((prev) => {
                    const n = new Set(prev);
                    if (on) n.add(it.group.exerciseId);
                    else n.delete(it.group.exerciseId);
                    return n;
                  })
                }
              />
            ) : (
              <SkippedCard key={it.row.exerciseId} index={i + 1} row={it.row} />
            ),
          )}
          {showNext && (
            <p className="small ink3 sxr__rule">
              Next time follows a simple rule: short on every set eases the target to what they reached; short on one,
              or a set at RPE 8 or more, holds; every rep at RPE 7.5 or less adds 2.5 kg (1 kg under 10 kg), or a rep
              with no load. It is a starting point, not a coach — change anything in the plan.
            </p>
          )}
        </div>
        <aside className="sxr__side">
          {candidates.length > 0 && <PlanNextWeek data={data} picks={picks} onDone={() => setPicked(new Set())} />}
          <WorthALook data={data} />
          <ClientCard data={data} />
          <SessionNotes data={data} />
        </aside>
      </div>
      {done && (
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
      )}
    </>
  );
}

