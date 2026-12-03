'use client';

import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import type { ClientDetailWire, GoalMeasureWire } from '@/lib/clients/client-api';
import { saveGoal } from '@/lib/clients/goal-actions';
import { hasConsent } from '@/lib/clients/setup';

import { dateStr, isoDateStr } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';

/**
 * THE GOAL, AT THE TOP OF THE PLAN TAB (3 Dec 2026, the reference).
 *
 * Every plan below it is a means and this is the end, so it is read first: the client's aim in their own words, why
 * it matters, when they hope to get there, and up to three measures with where they started, where they are and where
 * they are going. The START and NOW are assessment readings the server reads every time (V54) — a body is measured in
 * an assessment and nowhere else — so this card never asks for a number it could get wrong by being typed twice.
 *
 * Edited in place rather than in a sheet: four fields and three rows are a card's worth, and the plans they explain
 * stay in view while the trainer writes. Before the client has consented there is nothing to write (ConsentGate), so
 * the card says that instead of offering a form that would refuse.
 *
 * NEVER A TONE ON A BODY. A measure that has moved away from its target is drawn at the same weight as one moving
 * towards it — the bar simply shows less of the way — because a waist two centimetres up is a conversation, not a red
 * mark on somebody's file.
 */

type Choice = { key: string; label: string; unit: string; group: string };

export function GoalCard({ client, choices }: { client: ClientDetailWire; choices: Choice[] }) {
  const first = client.name.split(' ')[0];
  const consented = hasConsent(client.membershipStatus);
  const goal = client.goal?.trim() || null;
  const detail = client.goalDetail;
  const [editing, setEditing] = useState(false);
  const label = `${first}’s goal`;

  if (editing) {
    return <GoalEditor client={client} choices={choices} label={label} onDone={() => setEditing(false)} />;
  }

  const setBy = detail?.setBy === 'client' ? first : 'you';
  const facts = [
    detail?.why ? (
      <span key="why">
        Why<span className="cfx-l"> it matters</span>: <b>{detail.why}</b>
      </span>
    ) : null,
    detail?.setOn ? (
      <span key="set" className="cfgoal__f--set">
        Set by {setBy} on {isoDateStr(detail.setOn)}
      </span>
    ) : null,
    detail?.targetOn ? (
      <span key="by">
        <span className="cfx-l">Aim to reach it by</span>
        <span className="cfx-s">By</span> {isoDateStr(detail.targetOn)}
      </span>
    ) : null,
  ].filter(Boolean);

  const measures = detail?.measures ?? [];

  return (
    <Card bare className="cfgoal">
      <div className="cfgoal__hd">
        <span className="cfgoal__ic" aria-hidden="true">
          <TargetIcon />
        </span>
        <div className="cfgoal__txt">
          <p className="cfgoal__k">{label}</p>
          {goal ? (
            <>
              <h2 className="cfgoal__t">{goal}</h2>
              {facts.length > 0 && <p className="cfgoal__m">{facts}</p>}
            </>
          ) : (
            <>
              <h2 className="cfgoal__t cfgoal__t--none">No goal written yet</h2>
              <p className="cfgoal__m">
                {consented
                  ? `Write it in ${first}’s own words, so every plan below has something to be measured against.`
                  : `It can be written once ${first} accepts your invite: a goal is part of their profile.`}
              </p>
            </>
          )}
        </div>
        {consented && (
          <Button
            variant={goal ? 'secondary' : 'primary'}
            size="sm"
            className={goal ? 'cfgoal__edit' : undefined}
            onClick={() => setEditing(true)}
          >
            {goal ? (
              <span>
                Edit<span className="cfx-l"> goal</span>
              </span>
            ) : (
              'Write the goal'
            )}
          </Button>
        )}
      </div>

      {goal && measures.length > 0 && (
        <ul className="cfgoal__ms" aria-label="What the goal is measured by">
          {measures.map((m) => (
            <MeasureCell key={m.key} m={m} />
          ))}
        </ul>
      )}

      {goal && (
        <p className="cfgoal__ft">
          {measures.length > 0
            ? `Every plan below should move ${first} towards this. Measures update from ${first}’s assessments.`
            : consented
              ? `Add up to three measures to see how far ${first} has come. They update from ${first}’s assessments.`
              : `Every plan below should move ${first} towards this.`}
        </p>
      )}
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────────── a measure ── */

/** `86 cm`, `120 seconds`, `12 out of 10` — the catalogue's unit after a trimmed figure. */
function fmt(v: number, unit: string): string {
  const n = trimNum(v);
  return unit ? `${n} ${unit}` : n;
}

function trimNum(v: number): string {
  return Number.isInteger(v) ? String(v) : (Math.round(v * 10) / 10).toFixed(1);
}

/**
 * How much of the way from start to target the newest reading has come, 0…1. Direction comes from the target: a
 * waist aimed lower and a plank aimed longer both fill as they approach it. Null when there is no way to measure —
 * no reading yet, or a start already at the target.
 */
function wayDone(m: GoalMeasureWire): number | null {
  if (!m.start || !m.now) return null;
  const span = m.target - m.start.value;
  if (span === 0) return 1;
  return Math.max(0, Math.min(1, (m.now.value - m.start.value) / span));
}

function MeasureCell({ m }: { m: GoalMeasureWire }) {
  const done = wayDone(m);
  const one = m.start && m.now && m.start.assessmentId === m.now.assessmentId;
  return (
    <li className="cfgoal__mc">
      <p className="cfgoal__mn">{m.label}</p>
      {/* THE PHONE'S LINE: three figures, no words — the reference's `86 → 83 → 78 cm`, the target in the accent's
          text form. The long line below says the same in words and is the one a screen reader gets. */}
      <p className="cfgoal__mvs" aria-hidden="true">
        {m.start && m.now ? (
          <>
            {trimNum(m.start.value)}
            {!one && (
              <>
                {' → '}
                <b>{trimNum(m.now.value)}</b>
              </>
            )}
            {' → '}
            <b className="cfgoal__tg">{fmt(m.target, m.unit)}</b>
          </>
        ) : (
          <>
            <span className="cfgoal__mq">no reading yet →</span> <b className="cfgoal__tg">{fmt(m.target, m.unit)}</b>
          </>
        )}
      </p>
      {m.start && m.now ? (
        <p className="cfgoal__mv cfgoal__mv--long">
          <span>
            Start <b>{fmt(m.start.value, m.unit)}</b>
          </span>
          <span aria-hidden="true">→</span>
          {!one && (
            <>
              <span>
                Now <b>{fmt(m.now.value, m.unit)}</b>
              </span>
              <span aria-hidden="true">→</span>
            </>
          )}
          <span>
            Target <b>{fmt(m.target, m.unit)}</b>
          </span>
          {one && <span className="cfgoal__mq">· no reading since it was set</span>}
        </p>
      ) : (
        <p className="cfgoal__mv cfgoal__mv--long">
          <span>
            Target <b>{fmt(m.target, m.unit)}</b>
          </span>
          <span className="cfgoal__mq">· no reading yet</span>
        </p>
      )}
      <span
        className="cfgoal__bar"
        role="img"
        aria-label={
          done === null
            ? 'The next assessment sets where it starts'
            : `${Math.round(done * 100)}% of the way, last read ${dateStr(m.now!.at)}`
        }
      >
        <span className="cfgoal__fill" style={{ inlineSize: `${Math.round((done ?? 0) * 100)}%` }} />
      </span>
    </li>
  );
}

/* ────────────────────────────────────────────────────────────── the editor ── */

type Row = { id: number; key: string; target: string };

function GoalEditor({
  client,
  choices,
  label,
  onDone,
}: {
  client: ClientDetailWire;
  choices: Choice[];
  label: string;
  onDone: () => void;
}) {
  const router = useRouter();
  const ids = useId();
  const first = client.name.split(' ')[0];
  const d = client.goalDetail;
  const [goal, setGoal] = useState(client.goal ?? '');
  const [why, setWhy] = useState(d?.why ?? '');
  const [targetOn, setTargetOn] = useState(d?.targetOn ?? '');
  const [rows, setRows] = useState<Row[]>(
    (d?.measures ?? []).map((m, i) => ({ id: i, key: m.key, target: String(m.target) })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const unitOf = (key: string) => choices.find((c) => c.key === key)?.unit ?? '';
  const taken = new Set(rows.map((r) => r.key));
  const groups = [...new Set(choices.map((c) => c.group))];
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  function addRow() {
    const next = choices.find((c) => !taken.has(c.key));
    if (!next) return;
    setRows((r) => [...r, { id: Date.now(), key: next.key, target: '' }]);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const targets: { key: string; target: number }[] = [];
    for (const r of rows) {
      const n = Number(r.target.replace(',', '.'));
      if (r.target.trim() === '' || !Number.isFinite(n)) {
        const name = choices.find((c) => c.key === r.key)?.label ?? 'a measure';
        setError(`Give ${name.toLowerCase()} a target, or remove it.`);
        return;
      }
      targets.push({ key: r.key, target: n });
    }
    start(async () => {
      const res = await saveGoal(client.id, client.version, {
        goal: goal.trim() || null,
        why: why.trim() || null,
        targetOn: targetOn || null,
        targets,
      });
      if (!res.ok) {
        setError(res.message ?? 'It did not save.');
        return;
      }
      onDone();
      router.refresh();
    });
  }

  const clearing = goal.trim() === '' && (client.goal ?? '').trim() !== '';

  return (
    <Card bare className="cfgoal cfgoal--edit">
      <form onSubmit={submit} className="cfgoal__form" aria-label={`Edit ${label}`}>
        <div className="cfgoal__hd">
          <span className="cfgoal__ic" aria-hidden="true">
            <TargetIcon />
          </span>
          <div className="cfgoal__txt">
            <p className="cfgoal__k">{label}</p>
            <h2 className="cfgoal__t">{client.goal ? 'Edit the goal' : 'Write the goal'}</h2>
          </div>
        </div>

        <div className="cfgoal__fields">
          <div className="fld cfgoal__wide">
            <label className="fld__l" htmlFor={`${ids}-g`}>
              The goal, in {first}’s own words
            </label>
            <textarea
              id={`${ids}-g`}
              className="ctl cfgoal__ta"
              rows={2}
              maxLength={1000}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Fit into my wedding lehenga by March"
              autoFocus
            />
          </div>
          <div className="fld">
            <label className="fld__l" htmlFor={`${ids}-w`}>
              Why it matters to them <span className="fld__opt">optional</span>
            </label>
            <input
              id={`${ids}-w`}
              className="ctl"
              maxLength={280}
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              disabled={goal.trim() === ''}
            />
          </div>
          <div className="fld">
            <label className="fld__l" htmlFor={`${ids}-d`}>
              Aim to reach it by <span className="fld__opt">optional</span>
            </label>
            <input
              id={`${ids}-d`}
              type="date"
              className="ctl ctl--num"
              min={today}
              value={targetOn}
              onChange={(e) => setTargetOn(e.target.value)}
              disabled={goal.trim() === ''}
            />
          </div>
        </div>

        <fieldset className="cfgoal__set" disabled={goal.trim() === ''}>
          <legend className="fld__l">
            Measures <span className="fld__opt">up to three, from their assessments</span>
          </legend>
          {rows.length > 0 && (
            <ul className="cfgoal__rows">
              {rows.map((r, i) => (
                <li key={r.id} className="cfgoal__row">
                  <label className="vh" htmlFor={`${ids}-m${r.id}`}>
                    Measure {i + 1}
                  </label>
                  <select
                    id={`${ids}-m${r.id}`}
                    className="ctl"
                    value={r.key}
                    onChange={(e) => setRows((all) => all.map((x) => (x.id === r.id ? { ...x, key: e.target.value } : x)))}
                  >
                    {groups.map((g) => (
                      <optgroup key={g} label={g}>
                        {choices
                          .filter((c) => c.group === g && (c.key === r.key || !taken.has(c.key)))
                          .map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.label}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                  <span className="cfgoal__aff">
                    <label className="vh" htmlFor={`${ids}-t${r.id}`}>
                      Target, in {unitOf(r.key) || 'points'}
                    </label>
                    <input
                      id={`${ids}-t${r.id}`}
                      className="ctl ctl--num"
                      inputMode="decimal"
                      placeholder="Target"
                      value={r.target}
                      onChange={(e) =>
                        setRows((all) => all.map((x) => (x.id === r.id ? { ...x, target: e.target.value } : x)))
                      }
                    />
                    {unitOf(r.key) && <span className="cfgoal__unit">{unitOf(r.key)}</span>}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {rows.length < 3 && choices.length > rows.length && (
            <Button variant="secondary" size="sm" onClick={addRow}>
              Add a measure
            </Button>
          )}
        </fieldset>

        <div className="cfgoal__acts">
          {error ? (
            <p className="cfgoal__err" role="alert">
              {error}
            </p>
          ) : clearing ? (
            <p className="cfgoal__note">Saving with no goal clears its why, date and measures.</p>
          ) : (
            <span />
          )}
          <Button variant="ghost" onClick={onDone} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={pending}>
            {pending ? 'Saving…' : clearing ? 'Clear the goal' : 'Save goal'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function TargetIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}
