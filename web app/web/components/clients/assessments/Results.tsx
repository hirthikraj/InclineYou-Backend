'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { markReviewed, saveEntry } from '@/lib/assessments/actions';
import type { ClientFacts } from '@/lib/assessments/api';
import { instantLabel } from '@/lib/assessments/day';
import { answerText, signed, trim, type AnswerWire, type AssessmentDetailWire } from '@/lib/assessments/detail';
import { sendMessage } from '@/lib/clients/message-actions';
import { MAX_MESSAGE } from '@/lib/clients/message-limits';
import { Button } from '@/web-components/ui/Button';
import { Card, CardBody, CardHead } from '@/web-components/ui/Card';
import { Message } from '@/web-components/ui/Message';
import { Textarea } from '@/web-components/ui/Textarea';

/**
 * A CHECK-IN THAT CAME BACK, READ ON ONE PAGE (3 Dec 2026, from the reference).
 *
 * What it was split into two tabs for is now one reading order: a summary line that says what moved since the first
 * check-in, every measurement across this client's check-ins in one table (this one, the one it is compared with and
 * the newest), the chart of whichever row is picked, the answers, and the trainer's review with an optional note.
 *
 * ── THE ONE COLOUR ──────────────────────────────────────────────────────────────────────────────────────────────────
 *
 * `detail.ts` opens with the rule: a waist going up is the plan working for one client and not for another, so a
 * change carries no tone of its own. The exception is the client's GOAL (V54): it names which way a measure should go,
 * so a change that went that way is green, and the footnote says so in words. Nothing is ever red — a change against
 * the goal is drawn plain, like every change on a measure the goal does not name.
 */

type Pron = { pos: string; Pos: string; obj: string };

/** From `client.gender` and nothing else; otherwise the first name. */
function pronounsOf(gender: string | null, first: string | null): Pron {
  if (gender === 'female') return { pos: 'her', Pos: 'Her', obj: 'her' };
  if (gender === 'male') return { pos: 'his', Pos: 'His', obj: 'him' };
  const name = first ?? 'the client';
  const pos = first ? `${first}’s` : 'the client’s';
  return { pos, Pos: pos.charAt(0).toUpperCase() + pos.slice(1), obj: name };
}

/** How a measure is named inside a sentence. */
const SHORT_NAME: Record<string, string> = {
  weight: 'Weight',
  body_fat: 'Body fat',
  waist: 'Waist',
  hip: 'Hips',
  chest: 'Chest',
  arm: 'Arm',
};
const shortName = (key: string, label: string) => SHORT_NAME[key] ?? label.split(',')[0];

/** `−0.7 kg`, `+1 cm`, `no change`. */
function change(d: number, unit: string): string {
  const s = signed(d);
  return s === 'no change' || !unit ? s : `${s} ${unit}`;
}

function andList(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export interface ResultsProps {
  data: AssessmentDetailWire;
  facts: ClientFacts;
  compareId: string | null;
  onCompare: (id: string | null) => void;
}

export function Results({ data, facts, compareId, onCompare }: ResultsProps) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const first = data.client?.name.split(' ')[0] ?? null;
  const p = pronounsOf(facts.gender, first);

  /* ── THE CHECK-INS, OLDEST FIRST, AND WHO PLAYS WHICH PART ── */
  const asc = useMemo(() => [...data.returned].sort((a, b) => a.at - b.at), [data.returned]);
  const idx = asc.findIndex((r) => r.id === data.id);
  const firstId = asc[0]?.id ?? null;
  const previousId = idx > 0 ? asc[idx - 1].id : null;
  const latestId = asc.length > 0 && asc[asc.length - 1].id !== data.id ? asc[asc.length - 1].id : null;
  const picked = compareId && compareId !== data.id && asc.some((r) => r.id === compareId) ? compareId : null;
  const target = picked ?? previousId;
  /* WHICH SWITCH IS LIT — from the address, so it survives a reload. *First* is lit whenever the first check-in was
     chosen, even when it is also the previous one (the two are then the same columns, and saying so beats a press
     that seems to do nothing); a date picked from the list lights neither. */
  const mode: 'previous' | 'first' | 'date' =
    picked && picked === firstId ? 'first' : !picked || picked === previousId ? 'previous' : 'date';
  const atOf = (id: string | null) => asc.find((r) => r.id === id)?.at ?? null;

  const series = useMemo(() => new Map(data.history.map((h) => [h.key, h.points])), [data.history]);
  const valueAt = (key: string, id: string) => series.get(key)?.find((pt) => pt.assessmentId === id)?.value ?? null;
  /** The reading before the one on check-in `id`, on any check-in. */
  const before = (key: string, id: string) => {
    const pts = series.get(key) ?? [];
    const i = pts.findIndex((pt) => pt.assessmentId === id);
    return i > 0 ? pts[i - 1] : null;
  };

  /* ── THE GOAL'S DIRECTION, PER MEASURE ── */
  const goalDir = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of facts.goal) {
      const from = g.from ?? series.get(g.key)?.[0]?.value ?? null;
      if (from === null) continue;
      const d = Math.sign(g.target - from);
      if (d !== 0) m.set(g.key, d);
    }
    return m;
  }, [facts.goal, series]);
  const good = (key: string, d: number | null) =>
    d !== null && Math.round(d * 10) !== 0 && goalDir.get(key) === Math.sign(d);

  /* ── THE SUMMARY: WHAT MOVED SINCE THE FIRST CHECK-IN ── */
  const lead = useMemo(() => {
    const goalKeys = facts.goal.map((g) => g.key);
    const pool = data.readings.filter((r) => (series.get(r.key)?.length ?? 0) >= 2);
    const named = [
      ...pool.filter((r) => goalKeys.includes(r.key)),
      ...pool.filter((r) => !goalKeys.includes(r.key) && r.charted),
    ].slice(0, 2);
    const moves = named
      .map((r) => {
        const pts = series.get(r.key) ?? [];
        const i = pts.findIndex((pt) => pt.assessmentId === data.id);
        if (i < 1) return null;
        const upTo = pts.slice(0, i + 1);
        const d = upTo[upTo.length - 1].value - upTo[0].value;
        const dir = Math.sign(Math.round(d * 10));
        const steady =
          upTo.length >= 3 && upTo.every((pt, j) => j === 0 || Math.sign(pt.value - upTo[j - 1].value) === dir);
        const later = pts.slice(i + 1);
        const held =
          later.length > 0 ? Math.sign(later[later.length - 1].value - upTo[upTo.length - 1].value) === dir : null;
        const prev = pts[i - 1];
        return {
          r,
          d,
          dir,
          steady,
          held,
          here: upTo[upTo.length - 1].value - prev.value,
          total: later.length > 0 ? later[later.length - 1].value - pts[0].value : null,
          lastAt: later.length > 0 ? later[later.length - 1].at : null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    let sentence: string;
    if (moves.length === 0) {
      sentence =
        idx > 0
          ? 'Nothing in this check-in was measured before it, so there is nothing to compare yet. The next one shows how each moves.'
          : 'The first readings on record. The next check-in shows how each one moves.';
    } else {
      const names = moves.map((m, i) =>
        i === 0 ? shortName(m.r.key, m.r.label) : shortName(m.r.key, m.r.label).toLowerCase(),
      );
      const same = moves.every((m) => m.dir === moves[0].dir);
      const steady = moves.every((m) => m.steady);
      const verb = (dir: number) => (dir < 0 ? 'coming down' : dir > 0 ? 'going up' : 'holding level');
      if (same) {
        sentence =
          moves.length === 1
            ? `${names[0]} is ${verb(moves[0].dir)}${steady ? ' steadily' : ''}`
            : `${andList(names)} are both ${verb(moves[0].dir)}${steady ? ' steadily' : ''}`;
      } else {
        sentence = moves
          .map((m, i) =>
            m.dir === 0
              ? `${names[i]} is unchanged`
              : `${names[i]} is ${m.dir < 0 ? 'down' : 'up'} ${trim(Math.abs(m.d))}${m.r.unit ? ` ${m.r.unit}` : ''}`,
          )
          .join(' and ');
      }
      if (moves.every((m) => m.held === true && m.dir !== 0)) {
        sentence += same
          ? ', and the trend held after this check-in'
          : ', and both kept going that way after this check-in';
      }
      sentence += '.';
    }

    const fresh = data.readings.filter((r) => series.get(r.key)?.[0]?.assessmentId === data.id && idx > 0);
    return { moves, sentence, fresh };
  }, [data.readings, data.id, facts.goal, series, idx]);

  /* ── THE TABLE'S COLUMNS ── */
  const [all, setAll] = useState(false);
  const cols = useMemo(() => {
    const ids = all ? asc.map((r) => r.id) : [target, data.id, latestId].filter((x): x is string => !!x);
    return asc.filter((r) => ids.includes(r.id));
  }, [all, asc, target, data.id, latestId]);

  const [sel, setSel] = useState<string>(data.readings[0]?.key ?? '');
  const selected = data.readings.find((r) => r.key === sel) ?? data.readings[0] ?? null;

  /** One measure on one check-in: its reading, the change it shows, or the word that stands in for one. */
  function cellOf(
    key: string,
    id: string,
    firstHere: boolean,
  ): { v: number | null; d: number | null; note: string | null } {
    const v = valueAt(key, id);
    let d: number | null = null;
    let note: string | null = null;
    if (v !== null && id === data.id) {
      const tv = target ? valueAt(key, target) : null;
      if (tv !== null) d = v - tv;
      else if (firstHere) note = 'baseline';
    } else if (v !== null) {
      const b = before(key, id);
      /* The column this one is measured against is the baseline of that comparison, so it carries no change of its own. */
      if (b && id !== target) d = v - b.value;
    }
    return { v, d, note };
  }

  /* ── A ZERO THAT MAY BE A SKIP ── */
  const zeros = data.readings.filter((r) => r.value === 0);

  function notTaken(key: string) {
    setError(null);
    start(async () => {
      const readings = { ...data.entry.readings };
      delete readings[key];
      const res = await saveEntry(
        data.id,
        data.version,
        { readings, answers: data.entry.answers, complete: true },
        data.clientId,
      );
      if (!res.ok) return setError(res.message ?? 'That did not save.');
      router.refresh();
    });
  }

  /* ── THE REVIEW ── */
  const reviewed = data.reviewedAt != null;
  const onPortal = data.client?.onPortal === true;
  const [note, setNote] = useState('');
  const suggestions = lead.moves
    .filter((m) => Math.round(m.here * 10) !== 0)
    .map(
      (m) =>
        `${shortName(m.r.key, m.r.label)} is ${m.here < 0 ? 'down' : 'up'} ${trim(Math.abs(m.here))}${m.r.unit ? ` ${m.r.unit}` : ''}`,
    )
    .slice(0, 3);

  function review(next: boolean) {
    setError(null);
    start(async () => {
      const text = note.trim();
      if (next && text && data.clientId) {
        const sent = await sendMessage(data.clientId, crypto.randomUUID(), text, false);
        if (!sent.ok) return setError(sent.message ?? 'The note did not go. Nothing was marked.');
      }
      const res = await markReviewed(data.id, next, data.clientId);
      if (!res.ok) return setError(res.message ?? 'That did not save.');
      setNote('');
      router.refresh();
    });
  }

  const sinceKicker =
    idx > 0 && firstId
      ? `Since ${p.pos} first check-in on ${instantLabel(atOf(firstId) ?? 0)}`
      : `${p.Pos} first check-in`;
  const targetAt = atOf(target);
  const targetRole = target === firstId ? 'first' : target === previousId ? 'previous' : 'picked';

  return (
    <div className="asr">
      {error && (
        <Message tone="err" alert>
          {error}
        </Message>
      )}

      <section className="asr__lead card" aria-label="Summary">
        <p className="asr__kick">{sinceKicker}</p>
        <p className="asr__say">{lead.sentence}</p>
        {(lead.moves.length > 0 || lead.fresh.length > 0) && (
          <ul className="asr__chips">
            {lead.moves.map((m) => (
              <li key={m.r.key} className={good(m.r.key, m.here) ? 'asr__chip is-good' : 'asr__chip'}>
                {shortName(m.r.key, m.r.label)} {change(m.here, m.r.unit)} here
                {m.total !== null && m.lastAt !== null && (
                  <>
                    {' '}
                    · {change(m.total, m.r.unit)} by {instantLabel(m.lastAt)}
                  </>
                )}
              </li>
            ))}
            {lead.fresh.length > 0 && (
              <li className="asr__chip">
                First{' '}
                {andList(
                  lead.fresh.map((r, i) =>
                    i === 0 ? shortName(r.key, r.label).toLowerCase() : shortName(r.key, r.label).toLowerCase(),
                  ),
                )}{' '}
                {lead.fresh.length === 1 ? 'reading' : 'readings'}
              </li>
            )}
          </ul>
        )}
      </section>

      <div className="asr__cols">
        <div className="asr__main">
          {data.readings.length > 0 && (
            <Card className="asr__card asr__desk">
              <CardHead className="asr__hd" title={`Measurements across ${p.pos} check-ins`}>
                <p className="asr__sub">
                  {asc.length <= 1
                    ? `${p.Pos} first check-in, so there is nothing to compare it with yet.`
                    : cols.length === asc.length
                      ? `All ${asc.length} check-ins shown.`
                      : `${cols.length} of ${asc.length} check-ins shown.`}
                  {previousId && previousId === firstId && (
                    <>
                      {' '}
                      {p.Pos} previous and first check-in are the same one ({instantLabel(atOf(firstId) ?? 0)}).
                    </>
                  )}
                </p>
              </CardHead>
              {idx > 0 && (
                <div className="asr__cmp">
                  <span className="asr__cmpl">Compare this one with</span>
                  <span className="asr__seg" role="group" aria-label="Compare with">
                    <button type="button" aria-pressed={mode === 'previous'} onClick={() => onCompare(null)}>
                      Previous
                    </button>
                    <button type="button" aria-pressed={mode === 'first'} onClick={() => onCompare(firstId)}>
                      First
                    </button>
                  </span>
                  <select
                    className="ctl asr__pick"
                    aria-label="Compare with the check-in on a date"
                    value={mode === 'date' && picked ? picked : ''}
                    onChange={(e) => onCompare(e.target.value || null)}
                  >
                    <option value="">Pick a date…</option>
                    {asc
                      .filter((r) => r.id !== data.id)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {instantLabel(r.at)} · {r.name}
                        </option>
                      ))}
                  </select>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={cols.length === asc.length}
                    onClick={() => setAll(true)}
                  >
                    {cols.length === asc.length ? `All ${asc.length} shown` : `Show all ${asc.length}`}
                  </Button>
                </div>
              )}

              <div className="asr__tblw">
                <table className="asr__tbl">
                  {/* FIXED WIDTHS: the name column, one equal share per check-in, and the line. Sized to their
                      content, the columns re-spread whenever a header changed (*Compared* ↔ *First · Compared*), so
                      switching Previous / First looked like the columns moving. */}
                  <colgroup>
                    <col className="asr__cm" />
                    {cols.map((c) => (
                      <col key={c.id} />
                    ))}
                    <col className="asr__cs" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col" className="asr__mh">
                        Measurement
                      </th>
                      {cols.map((c) => {
                        const roles = [
                          c.id === firstId && c.id !== data.id ? 'first' : null,
                          c.id === target ? 'compared' : null,
                          c.id === data.id ? 'this one' : null,
                          c.id === latestId ? 'latest' : null,
                        ].filter(Boolean);
                        return (
                          <th key={c.id} scope="col" className={c.id === data.id ? 'asr__vh is-this' : 'asr__vh'}>
                            <span className="asr__vd">{instantLabel(c.at)}</span>
                            <span className="asr__vr">{roles.join(' · ')}</span>
                          </th>
                        );
                      })}
                      <th scope="col" className="asr__sh">
                        All readings
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.readings.map((r) => {
                      const pts = series.get(r.key) ?? [];
                      const isSel = selected?.key === r.key;
                      const firstHere = pts[0]?.assessmentId === data.id;
                      return (
                        <tr key={r.key} className={isSel ? 'is-sel' : undefined} onClick={() => setSel(r.key)}>
                          <th scope="row" className="asr__m">
                            <button
                              type="button"
                              className="asr__mb"
                              aria-pressed={isSel}
                              onClick={() => setSel(r.key)}
                            >
                              {r.label}
                            </button>
                            <span className="asr__mg">
                              {r.group}
                              {firstHere && idx > 0 ? ' · first reading here' : ''}
                            </span>
                          </th>
                          {cols.map((c) => {
                            const { v, d, note } = cellOf(r.key, c.id, firstHere);
                            return (
                              <td key={c.id} className={c.id === data.id ? 'asr__v is-this' : 'asr__v'}>
                                {v === null ? (
                                  <span className="asr__nm">Not measured</span>
                                ) : (
                                  <>
                                    <span className="asr__n">
                                      {trim(v)}
                                      {r.unit && <i> {r.unit}</i>}
                                    </span>
                                    {d !== null && (
                                      <span className={good(r.key, d) ? 'asr__d is-good' : 'asr__d'}>
                                        {change(d, r.unit)}
                                      </span>
                                    )}
                                    {note && <span className="asr__d">{note}</span>}
                                  </>
                                )}
                              </td>
                            );
                          })}
                          <td className="asr__s">
                            {pts.length >= 2 ? (
                              <Spark
                                values={pts.map((pt) => pt.value)}
                                mark={pts.findIndex((pt) => pt.assessmentId === data.id)}
                              />
                            ) : (
                              <span className="asr__nm" aria-label="One reading">
                                –
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {zeros.map((r) => (
                <div key={r.key} className="asr__zero">
                  <p>
                    <b>
                      {shortName(r.key, r.label)} shows 0{r.unit ? ` ${r.unit}` : ''}.
                    </b>{' '}
                    If it was skipped rather than tried, mark it as not taken so it doesn’t drag {p.pos} progress.
                  </p>
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => notTaken(r.key)}>
                    Mark as not taken
                  </Button>
                </div>
              ))}

              {idx > 0 && targetAt !== null && (
                <p className="asr__foot">
                  Under this check-in, the change is measured against {instantLabel(targetAt)}, {p.pos}{' '}
                  {targetRole === 'picked' ? 'picked' : targetRole} check-in. Other columns show the change from the
                  check-in before.
                  {goalDir.size > 0 && <> Green means it moved the way {p.pos} goal needs.</>}
                </p>
              )}
            </Card>
          )}

          {selected && <Chart data={data} keyName={selected.key} targetId={target} good={good} />}

          {/* ── THE PHONE'S MEASUREMENTS (3 Dec 2026, from the reference) ─────────────────────────────────────────
              A card per measure instead of a table a phone cannot hold: the name and its line, then a tile per
              check-in (the same columns the desk shows). Tapping a card charts it in place — the picked card
              opens with the line and four facts under its tiles. */}
          {data.readings.length > 0 && (
            <section className="asr__phone" aria-label="Measurements">
              <div className="asr__ph">
                <h2 className="asr__pht">Measurements</h2>
                <span className="asr__phn">
                  {asc.length <= 1
                    ? 'First check-in'
                    : cols.length === asc.length
                      ? `All ${asc.length} check-ins`
                      : `${cols.length} of ${asc.length} check-ins`}
                </span>
              </div>
              {idx > 0 && (
                <div className="asr__pcmp">
                  <span className="asr__seg asr__seg--ph" role="group" aria-label="Compare with">
                    <button type="button" aria-pressed={mode === 'previous'} onClick={() => onCompare(null)}>
                      vs Previous
                    </button>
                    <button type="button" aria-pressed={mode === 'first'} onClick={() => onCompare(firstId)}>
                      vs First
                    </button>
                  </span>
                  <select
                    className="ctl asr__pick"
                    aria-label="Compare with the check-in on a date"
                    value={mode === 'date' && picked ? picked : ''}
                    onChange={(e) => onCompare(e.target.value || null)}
                  >
                    <option value="">Date…</option>
                    {/* THE DATE ALONE on a phone: the closed box shows the picked option's text, and *16 Sep · Weekly
                        check-in* wrapped to three lines in a box 110px wide. The name comes back only where two
                        check-ins share a day, which is the one case the date cannot tell apart. */}
                    {asc
                      .filter((r) => r.id !== data.id)
                      .map((r, _, rest) => (
                        <option key={r.id} value={r.id}>
                          {instantLabel(r.at)}
                          {rest.filter((o) => instantLabel(o.at) === instantLabel(r.at)).length > 1 ? ` · ${r.name}` : ''}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              {idx > 0 && targetAt !== null && (
                <p className="asr__pnote">
                  Change under “this one” is against {instantLabel(targetAt)}, {p.pos}{' '}
                  {targetRole === 'picked' ? 'picked' : targetRole} check-in. Tap a measurement to chart it.
                  {goalDir.size > 0 && <> Green means it moved the way {p.pos} goal needs.</>}
                </p>
              )}
              <ul className="asr__mcards">
                {data.readings.map((r) => {
                  const pts = series.get(r.key) ?? [];
                  const isSel = selected?.key === r.key;
                  const firstHere = pts[0]?.assessmentId === data.id;
                  return (
                    <li key={r.key} className={isSel ? 'asr__mc is-sel' : 'asr__mc'}>
                      <button type="button" className="asr__mch" aria-expanded={isSel} onClick={() => setSel(r.key)}>
                        <span className="asr__mcn">
                          <b>{r.label}</b>
                          <span>
                            {r.group}
                            {firstHere && idx > 0 ? ' · first reading here' : ''}
                          </span>
                        </span>
                        {pts.length >= 2 ? (
                          <Spark
                            values={pts.map((pt) => pt.value)}
                            mark={pts.findIndex((pt) => pt.assessmentId === data.id)}
                          />
                        ) : (
                          <span className="asr__nm" aria-hidden="true">
                            –
                          </span>
                        )}
                      </button>
                      <div
                        className="asr__tiles"
                        style={{
                          gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))`,
                        }}
                      >
                        {cols.map((c) => {
                          const { v, d, note } = cellOf(r.key, c.id, firstHere);
                          const role = c.id === data.id ? 'this' : c.id === target ? 'vs' : null;
                          return (
                            <div key={c.id} className={c.id === data.id ? 'asr__tile is-this' : 'asr__tile'}>
                              <span className="asr__tk">
                                {instantLabel(c.at)}
                                {role && ` · ${role}`}
                              </span>
                              {v === null ? (
                                <span className="asr__nm">Not measured</span>
                              ) : (
                                <span className="asr__n">
                                  {trim(v)}
                                  {r.unit && <i> {r.unit}</i>}
                                </span>
                              )}
                              {d !== null && (
                                <span className={good(r.key, d) ? 'asr__d is-good' : 'asr__d'}>
                                  {change(d, r.unit)}
                                </span>
                              )}
                              {note && <span className="asr__d">{note}</span>}
                            </div>
                          );
                        })}
                      </div>
                      {isSel && (
                        <div className="asr__mcchart">
                          <ChartBody data={data} keyName={r.key} targetId={target} good={good} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {zeros.map((r) => (
                <div key={r.key} className="asr__pzero">
                  <p>
                    <b>
                      {shortName(r.key, r.label)} shows 0{r.unit ? ` ${r.unit}` : ''}.
                    </b>{' '}
                    If it was skipped, mark it as not taken.
                  </p>
                  <Button variant="secondary" disabled={busy} onClick={() => notTaken(r.key)}>
                    Mark as not taken
                  </Button>
                </div>
              ))}
            </section>
          )}
        </div>

        <div className="asr__side">
          {data.answers.length > 0 && (
            <Card className="asr__card">
              <CardHead title={`${p.Pos} answers`} />
              <ul className="asr__ans">
                {data.answers.map((a) => (
                  <li key={a.questionId}>
                    <p className="asr__q">{a.text}</p>
                    <Answer a={a} />
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="asr__card">
            <CardHead title="Your review" />
            <CardBody>
              {reviewed ? (
                <div className="asr__done">
                  <p>
                    Reviewed
                    {data.reviewedAt ? ` on ${instantLabel(data.reviewedAt)}` : ''}.
                  </p>
                  <Button variant="secondary" disabled={busy} onClick={() => review(false)}>
                    Mark as not reviewed
                  </Button>
                </div>
              ) : (
                <div className="asr__rv">
                  {onPortal ? (
                    <>
                      <Textarea
                        label={
                          <>
                            A note for {first ?? 'them'}{' '}
                            <span className="asr__opt">(optional, shows in {p.pos} portal)</span>
                          </>
                        }
                        rows={4}
                        maxLength={MAX_MESSAGE}
                        placeholder={
                          suggestions.length > 0
                            ? `e.g. ${suggestions[0]}. Keep it up.`
                            : 'e.g. Good check-in. Same plan next block.'
                        }
                        value={note}
                        disabled={busy}
                        onChange={(e) => setNote(e.target.value)}
                      />
                      {suggestions.length > 0 && (
                        <ul className="asr__sugg">
                          {suggestions.map((s) => (
                            <li key={s}>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setNote((n) => (n.trim() ? `${n.trim()} ${s}.` : `${s}.`))}
                              >
                                + {s}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  ) : (
                    <p className="asr__opt">
                      {first ?? 'This client'} hasn’t joined the portal, so a note has nowhere to go.
                    </p>
                  )}
                  <Button variant="primary" className="asr__mark" disabled={busy} onClick={() => review(true)}>
                    {busy ? 'Saving…' : note.trim() ? 'Send note and mark as reviewed' : 'Mark as reviewed'}
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      {/* THE PHONE'S ONE ACTION, pinned at the foot of the scroller while there is something to mark. */}
      {!reviewed && (
        <div className="asr__pfoot">
          <Button variant="primary" disabled={busy} onClick={() => review(true)}>
            {busy ? 'Saving…' : note.trim() ? 'Send note and mark as reviewed' : 'Mark as reviewed'}
          </Button>
        </div>
      )}
    </div>
  );
}

/** A rating is a number and a row of segments; every other answer is its words. */
function Answer({ a }: { a: AnswerWire }) {
  if (a.kind === 'rating' && a.rating != null) {
    const scale = a.scale ?? 10;
    return (
      <p className="asr__a asr__rate">
        <span>
          {a.rating} <i>/ {scale}</i>
        </span>
        <span className="asr__dots" aria-hidden="true">
          {Array.from({ length: scale }, (_, i) => (
            <b key={i} className={i < (a.rating ?? 0) ? 'on' : undefined} />
          ))}
        </span>
      </p>
    );
  }
  const said = answerText(a);
  return <p className={said === null ? 'asr__a asr__nm' : 'asr__a'}>{said ?? 'Not answered'}</p>;
}

/** Every reading of one measure as a small line, this check-in's point marked. */
function Spark({ values, mark }: { values: number[]; mark: number }) {
  const w = 44;
  const h = 18;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const y = (v: number) => (hi === lo ? h / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (h - 4));
  const x = (i: number) => (values.length === 1 ? w / 2 : 2 + (i / (values.length - 1)) * (w - 4));
  return (
    <svg className="asr__spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline
        points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      {mark >= 0 && <circle cx={x(mark)} cy={y(values[mark])} r="1.8" fill="currentColor" />}
    </svg>
  );
}

/** The picked row as a card on the desk: its name and count, then the line and the facts. */
function Chart(props: {
  data: AssessmentDetailWire;
  keyName: string;
  targetId: string | null;
  good: (key: string, d: number | null) => boolean;
}) {
  const r = props.data.readings.find((x) => x.key === props.keyName);
  const n = props.data.history.find((h) => h.key === props.keyName)?.points.length ?? 0;
  if (!r) return null;
  return (
    <Card className="asr__card asr__chart asr__desk">
      <CardHead title={r.label}>
        <span className="asr__chsub">
          {n} {n === 1 ? 'reading' : 'readings'}
          {r.unit ? ` · ${r.unit}` : ''}
        </span>
      </CardHead>
      <CardBody>
        <ChartBody {...props} />
      </CardBody>
    </Card>
  );
}

/** Its readings as points on a line, and four facts beside it (under it on a phone). */
function ChartBody({
  data,
  keyName,
  targetId,
  good,
}: {
  data: AssessmentDetailWire;
  keyName: string;
  targetId: string | null;
  good: (key: string, d: number | null) => boolean;
}) {
  const r = data.readings.find((x) => x.key === keyName);
  const pts = data.history.find((h) => h.key === keyName)?.points ?? [];
  if (!r) return null;
  const here = pts.findIndex((pt) => pt.assessmentId === data.id);
  const tv = targetId ? (pts.find((pt) => pt.assessmentId === targetId) ?? null) : null;
  const lo = pts.reduce((m, pt) => (m === null || pt.value < m.value ? pt : m), null as (typeof pts)[number] | null);
  const hi = pts.reduce((m, pt) => (m === null || pt.value > m.value ? pt : m), null as (typeof pts)[number] | null);
  const unit = r.unit ? ` ${r.unit}` : '';

  const W = 440;
  const H = 150;
  const pad = 10;
  const min = lo?.value ?? 0;
  const max = hi?.value ?? 0;
  const t0 = pts[0]?.at ?? 0;
  const t1 = pts[pts.length - 1]?.at ?? 1;
  const X = (at: number) => (t1 === t0 ? W / 2 : pad + ((at - t0) / (t1 - t0)) * (W - 2 * pad));
  const Y = (v: number) => (max === min ? H / 2 : pad + (1 - (v - min) / (max - min)) * (H - 2 * pad));

  return (
    <div className="asr__chg">
      <div className="asr__plot">
        {pts.length >= 2 ? (
          <>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${r.label} across ${pts.length} check-ins`}>
              {[0.25, 0.75].map((f) => (
                <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="asr__grid" />
              ))}
              <polyline
                className="asr__line"
                points={pts.map((pt) => `${X(pt.at)},${Y(pt.value)}`).join(' ')}
                fill="none"
              />
              {pts.map((pt, i) => (
                <circle
                  key={pt.assessmentId}
                  cx={X(pt.at)}
                  cy={Y(pt.value)}
                  r={i === here ? 6 : 3.5}
                  className={i === here ? 'asr__pt is-this' : 'asr__pt'}
                />
              ))}
            </svg>
            <div className="asr__xl">
              <span>
                {instantLabel(pts[0].at)} · {trim(pts[0].value)}
              </span>
              {here > 0 && here < pts.length - 1 && (
                <b>
                  {instantLabel(pts[here].at)} · {trim(pts[here].value)} (this one)
                </b>
              )}
              <span>
                {instantLabel(pts[pts.length - 1].at)} · {trim(pts[pts.length - 1].value)}
                {here === pts.length - 1 ? ' (this one)' : ''}
              </span>
            </div>
          </>
        ) : (
          <p className="asr__opt">One reading so far. The next check-in draws the line.</p>
        )}
      </div>
      <dl className="asr__facts">
        <div>
          <dt>This check-in</dt>
          <dd>
            {trim(r.value)}
            {unit}
          </dd>
        </div>
        {tv && (
          <div>
            <dt>Change from {instantLabel(tv.at)}</dt>
            <dd className={good(r.key, r.value - tv.value) ? 'is-good' : undefined}>
              {change(r.value - tv.value, r.unit)}
            </dd>
          </div>
        )}
        {lo && pts.length >= 2 && (
          <div>
            <dt>Lowest</dt>
            <dd>
              {trim(lo.value)}
              {unit} · {instantLabel(lo.at)}
            </dd>
          </div>
        )}
        {hi && pts.length >= 2 && (
          <div>
            <dt>Highest</dt>
            <dd>
              {trim(hi.value)}
              {unit} · {instantLabel(hi.at)}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}
