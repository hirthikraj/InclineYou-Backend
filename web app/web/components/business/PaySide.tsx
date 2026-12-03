'use client';

import Link from 'next/link';
import { useState } from 'react';

import { NudgeButton } from '@/components/nudge/NudgeButton';
import type { RenewalItem } from '@/lib/business/overview';
import { rupees } from '@/lib/today/time';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';

/**
 * THE PAYMENTS PAGE'S RIGHT COLUMN (3 Dec 2026) — the money that is about to be asked for, and how it arrives.
 *
 * *Money coming up* is the Overview's renewals (`computeRenewals`, the same rule Today's *pack ending* uses), capped at
 * four with a way through to Packages. *How clients pay you* is the UPI ID every payment reminder carries and whether a
 * client may report paying part of a pack, both set on Payment setup.
 *
 * The dashed note says Razorpay autopay is coming — added at the owner's request (3 Dec 2026). Autopay is a post-launch
 * design (`release/autopay-design.html`), so the note promises it and says what to do until then; it is desktop-only.
 */
const SHOWN = 4;

function whenLeft(r: RenewalItem): string {
  if (r.reason === 'ending' && r.daysLeft !== null) {
    return r.daysLeft === 0 ? 'ends today' : `ends in ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'}`;
  }
  return r.sessionsLeft !== null ? `${r.sessionsLeft} session${r.sessionsLeft === 1 ? '' : 's'} left` : 'running out';
}

export function MoneyComingUp({ renewals, now }: { renewals: RenewalItem[] | null; now: number }) {
  if (!renewals) return null;
  const shown = renewals.slice(0, SHOWN);
  return (
    <section className="bov-card pay-side pay-side--up" aria-labelledby="pay-up-t">
      <div className="bov-card__hd">
        <div>
          <h2 className="bov-card__t" id="pay-up-t">Money coming up</h2>
          <p className="bov-card__sub">Packs about to run out. Ask before the last session.</p>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="bov-att__none">No pack runs out in the next week.</p>
      ) : (
        <ul className="pay-up">
          {shown.map((r) => (
            <li key={r.id} className="pay-up__r">
              <Avatar name={r.clientName} id={r.clientId} size="sm" />
              <div className="pay-up__who">
                <Link className="pay-owe__n" href={`/clients/${r.clientId}/payments`}>{r.clientName}</Link>
                <span className="pay-up__s" title={r.packName}>
                  <span className="pay-up__when">{whenLeft(r)}</span>
                  {r.paused ? ' · paused' : ''} · renewal {rupees(r.amount)}
                </span>
              </div>
              <NudgeButton clientId={r.clientId} clientName={r.clientName} template="renewal" now={now} label="Ask to renew" />
            </li>
          ))}
        </ul>
      )}
      {renewals.length > SHOWN && (
        <p className="pay-side__foot">
          <Link className="bov-link" href="/business/packages">All {renewals.length} on Packages →</Link>
        </p>
      )}
    </section>
  );
}

export function HowClientsPay({ payTo }: { payTo: { upi: string | null; partPayments: boolean } | null }) {
  const [copied, setCopied] = useState(false);
  if (!payTo) return null;

  const copy = async () => {
    if (!payTo.upi) return;
    try {
      await navigator.clipboard.writeText(payTo.upi);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* a refused clipboard leaves the ID on screen to select by hand */ }
  };

  return (
    <section className="bov-card pay-side pay-side--how" aria-labelledby="pay-how-t">
      <div className="bov-card__hd">
        <h2 className="bov-card__t" id="pay-how-t">How clients pay you</h2>
        <Link className="bov-link" href="/business/payment-setup">Change</Link>
      </div>
      <div className="pay-how">
        {payTo.upi ? (
          <div className="pay-upi">
            <div className="pay-upi__txt">
              <span className="pay-upi__k">Your UPI ID, added to <span className="pay-wide">every reminder</span><span className="pay-narrow">reminders</span></span>
              <code className="pay-upi__v">{payTo.upi}</code>
            </div>
            <Button variant="secondary" size="sm" onClick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy'}</Button>
            {/* The phone drops the card's head, so its *Change* comes down here. */}
            <Button variant="secondary" size="sm" className="pay-upi__setup" href="/business/payment-setup">Setup</Button>
          </div>
        ) : (
          <div className="pay-upi pay-upi--none">
            <div className="pay-upi__txt">
              <span className="pay-upi__k">No UPI ID yet</span>
              <span className="pay-upi__d">Add one and every payment reminder carries it, so a client can pay in a tap.</span>
            </div>
            <Button variant="secondary" size="sm" href="/business/payment-setup">Add</Button>
          </div>
        )}
        <p className="pay-how__l">
          Part payments: <b>{payTo.partPayments ? 'allowed' : 'not allowed'}</b>
          {payTo.partPayments ? ' — a client may report paying part of a pack.' : ' — a client reports a pack paid in full.'}
        </p>
        <p className="pay-how__note">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>
          </svg>
          <span><b>Razorpay autopay is coming.</b> Packs will renew and record themselves. Until then, record each payment here.</span>
        </p>
      </div>
    </section>
  );
}
