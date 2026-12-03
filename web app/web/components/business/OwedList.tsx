'use client';

import Link from 'next/link';

import { NudgeButton } from '@/components/nudge/NudgeButton';
import type { OwedClient } from '@/lib/business/api';
import type { PaymentClaimWire } from '@/lib/claims/types';
import { rupees } from '@/lib/today/time';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';

/**
 * WHO OWES YOU, OLDEST FIRST — the Payments page's first card (redrawn from the reference, 3 Dec 2026).
 *
 * One row per client with money left on a pack, the latest first. Above the rows, one bar says how the total splits by
 * lateness: more than two weeks late, late but under two weeks, and not due yet. Each row carries its verbs:
 *   · a client who has said *I've paid* is in *To confirm* above, so their row says so and offers no reminder — chasing
 *     somebody who has just said "paid" is the fastest way to annoy them;
 *   · a gym client's money is the gym's to collect — no reminder from the trainer's number, and *Mark paid* records that the
 *     gym has it;
 *   · everybody else: *Remind* (the payment reminder, drafted in the trainer's own WhatsApp — nothing sends by itself) and
 *     *Record payment*.
 *
 * There is no *Remind all*: each reminder is a WhatsApp chat the trainer opens and sends, one at a time, so a button that
 * claimed to remind four people at once would be a promise the product cannot keep.
 *
 * `owed === null` (the read failed) draws nothing rather than claiming nobody owes anything.
 */
export const LONG_LATE = 14;

type Band = 'long' | 'late' | 'due';
const band = (r: OwedClient): Band => (r.daysLate > LONG_LATE ? 'long' : r.daysLate > 0 ? 'late' : 'due');
export type AgeSums = Record<Band, number>;

/** How what is owed splits by lateness — the card's bar on a desktop, the phone's hero bar. */
export function ageSums(owed: OwedClient[]): AgeSums {
  const sums: AgeSums = { long: 0, late: 0, due: 0 };
  for (const r of owed) sums[band(r)] += r.total;
  return sums;
}

/** One track, a segment per band sized by the money in it, and its key. */
export function AgeBar({ sums, className = '' }: { sums: AgeSums; className?: string }) {
  return (
    <div className={`pay-age ${className}`}>
      <div className="pay-age__bar" role="img" aria-label={ageLabel(sums)}>
        {(['long', 'late', 'due'] as const).map((b) => sums[b] > 0 && (
          <i key={b} className={`pay-age__${b}`} style={{ flexGrow: sums[b] }} />
        ))}
      </div>
      <ul className="pay-age__key" aria-hidden="true">
        {sums.long > 0 && <li><i className="pay-age__long" />Over 2 weeks late <b>{rupees(sums.long)}</b></li>}
        {sums.late > 0 && <li><i className="pay-age__late" />Under 2 weeks late <b>{rupees(sums.late)}</b></li>}
        {sums.due > 0 && <li><i className="pay-age__due" />Not due yet <b>{rupees(sums.due)}</b></li>}
      </ul>
    </div>
  );
}

function fmtDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function forWhat(r: OwedClient): string {
  if (r.packs.length === 0) return 'Balance owed';
  const [first, ...rest] = r.packs;
  return rest.length === 0 ? `Balance on ${first}` : `${first} and ${rest.length} more`;
}

export function OwedList({ owed, claims, now, onRecord }: {
  owed: OwedClient[] | null;
  claims: PaymentClaimWire[] | null;
  now: number;
  onRecord: (clientId: string) => void;
}) {
  if (!owed) return null;

  const claimed = new Map<string, number>();
  for (const c of claims ?? []) claimed.set(c.clientId, (claimed.get(c.clientId) ?? 0) + Number(c.amount));
  const total = owed.reduce((s, r) => s + r.total, 0);
  const sums = ageSums(owed);
  const n = owed.length;

  return (
    <section className="bov-card pay-owe" id="owed" aria-labelledby="pay-owe-t">
      <div className="bov-card__hd">
        <div>
          <h2 className="bov-card__t" id="pay-owe-t">Who owes you</h2>
          <p className="bov-card__sub">
            {n === 0
              ? 'Nobody owes you anything right now'
              : <>{rupees(total)} from {n} client{n === 1 ? '' : 's'}, oldest first</>}
          </p>
        </div>
      </div>

      {n === 0 ? (
        <p className="bov-att__none">
          <svg className="bov-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>
          Every pack you sold is paid up.
        </p>
      ) : (
        <>
          {/* On a phone the bar moves up into the hero, beside the total it splits. */}
          <AgeBar sums={sums} className="pay-age--card" />

          <ul className="pay-owe__list">
            {owed.map((r) => {
              const b = band(r);
              const says = claimed.get(r.clientId);
              return (
                <li key={r.clientId} className={`pay-owe__r${b === 'long' ? ' is-long' : ''}`}>
                  <Avatar name={r.clientName} id={r.clientId} size="sm" />
                  <div className="pay-owe__who">
                    {r.clientDeleted
                      ? <span className="pay-owe__n">{r.clientName}</span>
                      : <Link className="pay-owe__n" href={`/clients/${r.clientId}/payments`}>{r.clientName}</Link>}
                    <span className="pay-owe__s">{forWhat(r)}{r.gym ? ' · the gym collects' : ''}</span>
                  </div>
                  <div className="pay-owe__amt">
                    <b>{rupees(r.total)}</b>
                    <span>{r.oldestDue ? `due ${fmtDay(r.oldestDue)}` : 'no due date'}</span>
                  </div>
                  <span className={`tag ${says ? 'tag--acc' : b === 'long' ? 'tag--danger' : b === 'late' ? 'tag--warn' : ''} pay-owe__tag`}>
                    {says
                      ? `Says paid ${rupees(says)}`
                      : b === 'due' ? 'Not due yet' : `${r.daysLate} day${r.daysLate === 1 ? '' : 's'} late`}
                  </span>
                  <div className="pay-owe__acts">
                    {says ? (
                      <Button variant="secondary" size="sm" href="#to-confirm">Confirm</Button>
                    ) : r.clientDeleted ? null : (
                      <>
                        {!r.gym && b !== 'due' && (
                          <NudgeButton clientId={r.clientId} clientName={r.clientName} template="payment_reminder" now={now} label="Remind" />
                        )}
                        <Button variant="secondary" size="sm" onClick={() => onRecord(r.clientId)}>
                          {r.gym ? 'Mark paid' : 'Record payment'}
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function ageLabel(s: AgeSums): string {
  const parts: string[] = [];
  if (s.long > 0) parts.push(`${rupees(s.long)} over two weeks late`);
  if (s.late > 0) parts.push(`${rupees(s.late)} under two weeks late`);
  if (s.due > 0) parts.push(`${rupees(s.due)} not due yet`);
  return parts.join(', ');
}
