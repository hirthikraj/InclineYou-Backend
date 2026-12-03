'use client';

import Link from 'next/link';
import { useState } from 'react';

import type { LedgerFilter, LedgerRow, MoneySummary } from '@/lib/business/types';
import { monthLong } from '@/lib/money/compute';
import { periodTag, type Period } from '@/lib/money/period';
import { rupees } from '@/lib/today/time';
import { PaymentRowMenu } from '@/components/money/PaymentRowMenu';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { Segment as SegmentGroup, SegmentButton } from '@/web-components/ui/Segment';
import { AgeBar, type AgeSums } from './OwedList';

/**
 * THE PAYMENTS PAGE'S FIGURES AND ITS BOOK (redrawn from the reference, 3 Dec 2026; was `money/LedgerTab.tsx`).
 *
 * ── THE STRIP ────────────────────────────────────────────────────────────────
 *
 * Collected, billed, the gym's share (only for a trainer at a gym) and what is owed NOW, tinted because it is the one
 * figure on the strip that asks something of the trainer. The first three are the picked period's; the fourth belongs
 * to no period and says so in its label. The foot is the month before, in one line, with the way to the Overview.
 *
 * ── THE BOOK ─────────────────────────────────────────────────────────────────
 *
 * One page of `GET /v1/payments` (50 rows, a keyset cursor): every figure is the server's and every chip is a server-side
 * filter. The chips carry no counts: the ledger has no per-status count to ask for, and a count of the rows on screen
 * would be wrong the moment there was a second page. A payment is never edited; a mistake is fixed with a new row
 * (`PaymentRowMenu`), so the trail stays whole.
 */

const DOWN_ARROW = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v13"/><path d="M6.5 12.5 12 18l5.5-5.5"/>
  </svg>
);
const UP_ARROW = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19V6"/><path d="M6.5 11.5 12 6l5.5 5.5"/>
  </svg>
);
const EXPORT = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 19.5h15"/>
  </svg>
);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (ms: number) => { const d = new Date(ms); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };

function statusTag(status: LedgerRow['status']): { label: string; cls: string } {
  if (status === 'paid') return { label: 'Paid', cls: 'tag--ok' };
  if (status === 'pending') return { label: 'Pending', cls: 'tag--warn' };
  if (status === 'write_off') return { label: 'Written off', cls: '' };
  return { label: 'Refunded', cls: '' };
}

const METHOD: Record<string, string> = { upi: 'UPI', cash: 'Cash', bank_transfer: 'Bank transfer' };
/** *Gym front office* is not a method — the gym took it, so no method was recorded. */
function howLabel(row: LedgerRow): string {
  if (row.collectedBy === 'gym') return 'Gym front office';
  return row.method ? METHOD[row.method] ?? row.method : '—';
}

/** `December` for a month, `the last 3 months` for a span — the ledger's title and its empty line. */
export function periodName(p: Period): string {
  return p.kind === 'month' ? monthLong(p.year, p.month).split(' ')[0] : `the last ${p.months} months`;
}

/* ──────────────────────────────────────────────────────────────── the strip ── */

export function PayStrip({ summary, period, hasGym, gymName, overLong, ages, before, stale }: {
  summary: MoneySummary;
  period: Period;
  hasGym: boolean;
  gymName: string | null;
  /** Of what is owed now, how much is more than two weeks late. Null when the owed read failed. */
  overLong: number | null;
  /** What is owed, by lateness — drawn in the owed cell on a phone, where it is the hero. */
  ages: AgeSums | null;
  /** The month before the picked one; null for a span, or when it could not be read. */
  before: { label: string; short: string; summary: MoneySummary } | null;
  stale: boolean;
}) {
  const t = summary.total;
  const tag = periodTag(period);
  const owe = summary.now.pending;
  const b = before?.summary.total;

  return (
    <section className={`pay-strip${owe > 0 ? ' pay-strip--owe' : ''}`} aria-label="This period's money" aria-busy={stale}>
      <div className={`pay-strip__cells${hasGym ? ' pay-strip__cells--4' : ''}`}>
        <div className="pay-strip__c">
          <p className="bov-fig__k">Collected<span className="pay-wide"> · {tag}</span></p>
          <p className="pay-strip__v">{rupees(t.collected)}</p>
          <p className="bov-fig__d">
            {t.paymentsCount === 0 ? 'Nothing recorded yet' : `${t.paymentsCount} payment${t.paymentsCount === 1 ? '' : 's'}`}
          </p>
        </div>
        <div className="pay-strip__c">
          <p className="bov-fig__k">Billed<span className="pay-wide"> · {tag}</span></p>
          <p className="pay-strip__v">{rupees(t.billed)}</p>
          <p className="bov-fig__d">
            {t.packagesSold === 0
              ? `No packs sold yet${period.kind === 'month' ? ' this month' : ''}`
              : `${t.packagesSold} pack${t.packagesSold === 1 ? '' : 's'} sold`}
          </p>
        </div>
        {hasGym && (
          <div className="pay-strip__c">
            <p className="bov-fig__k">Gym&rsquo;s share<span className="pay-wide"> · {tag}</span></p>
            <p className="pay-strip__v">{rupees(t.gymCut)}</p>
            <p className="bov-fig__d">{gymName ? `${gymName}’s cut` : 'The gym’s cut'} · you keep {rupees(t.takeHome)}</p>
          </div>
        )}
        <div className={`pay-strip__c${owe > 0 ? ' pay-strip__c--owe' : ''}`}>
          <p className="bov-fig__k">Owed to you now</p>
          <p className="pay-strip__v">{owe > 0 ? rupees(owe) : '—'}</p>
          <p className="bov-fig__d">
            {owe > 0
              ? <>{summary.now.clientsOwing} client{summary.now.clientsOwing === 1 ? '' : 's'}
                  {overLong !== null && overLong > 0 && <> · {rupees(overLong)} over 2 weeks late</>}</>
              : 'Everything billed is in'}
          </p>
          {owe > 0 && ages && <AgeBar sums={ages} className="pay-age--hero" />}
        </div>
      </div>
      <div className="pay-strip__foot">
        {before && b && (b.billed > 0 || b.collected > 0) ? (
          <p>
            <span className="pay-wide">
              <b>{before.label}:</b> billed {rupees(b.billed)} · collected {rupees(b.collected)}
              {hasGym && b.gymCut > 0 && <> · gym&rsquo;s cut {rupees(b.gymCut)}</>}
              {' '}· take-home {rupees(b.takeHome)}
            </span>
            <span className="pay-narrow">
              {before.short}: collected {rupees(b.collected)} · take-home {rupees(b.takeHome)}
            </span>
          </p>
        ) : <p />}
        <Link className="bov-link" href="/business">Business overview →</Link>
      </div>
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────── the ledger ── */

interface Props {
  rows: LedgerRow[];
  filter: LedgerFilter;
  onFilterChange: (f: LedgerFilter) => void;
  onExport: () => void;
  /** After a row action succeeds: the parent re-reads the page it is on. */
  onChanged: () => void;
  hasGym: boolean;
  period: Period;
  /** The month before, for the empty month's way back; null when there is none to offer. */
  before: { label: string; period: Period; collected: number } | null;
  onPeriod: (p: Period) => void;
  paging: {
    index: number;
    pageSize: number;
    total: number | null;
    hasNext: boolean;
    busy: boolean;
    onPrev: () => void;
    onNext: () => void;
  };
  loadError: string | null;
}

export function PaymentsLedger({
  rows, filter, onFilterChange, onExport, onChanged, hasGym, period, before, onPeriod, paging, loadError,
}: Props) {
  /* One message for the whole table. A menu action unmounts its own menu, so the confirmation cannot live in the menu. */
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const first = paging.index * paging.pageSize + 1;
  const last = paging.index * paging.pageSize + rows.length;
  const name = periodName(period);

  const chips: Array<{ key: LedgerFilter; label: string }> = [
    { key: null, label: 'All' },
    { key: 'collected', label: 'Collected' },
    { key: 'owed', label: 'Pending' },
    { key: 'writeoff', label: 'Written off' },
    ...(hasGym ? [{ key: 'gymshare' as const, label: 'Gym share' }] : []),
  ];

  return (
    <section className="bov-card pay-led" aria-labelledby="pay-led-t">
      <div className="bov-card__hd pay-led__hd">
        <h2 className="bov-card__t" id="pay-led-t">
          Every payment ·{' '}
          <span className="pay-wide">{name.charAt(0).toUpperCase() + name.slice(1)}</span>
          <span className="pay-narrow">{periodTag(period)}</span>
        </h2>
        <div className="pay-led__tools">
          <SegmentGroup label="Filter the payments" mode="single">
            {chips.map((c) => (
              <SegmentButton mode="single" pressed={filter === c.key} key={c.label} onClick={() => onFilterChange(c.key)}>
                {c.label}
              </SegmentButton>
            ))}
          </SegmentGroup>
        </div>
        <Button variant="secondary" size="sm" className="pay-led__export" onClick={onExport}>
          {EXPORT}
          <span className="pay-wide">Export CSV</span>
          <span className="pay-narrow">Export</span>
        </Button>
      </div>

      {(notice || error || loadError) && (
        <p className={error || loadError ? 'msg msg--err pay-led__msg' : 'msg msg--ok pay-led__msg'} role="status">
          <span>{error ?? loadError ?? notice}</span>
        </p>
      )}

      <div aria-busy={paging.busy}>
        <div className="tblwrap tblwrap--fit">
          <table className="tbl mny__tbl pay-led__tbl" style={{ opacity: paging.busy ? 0.6 : 1 }}>
            <thead>
              <tr>
                <th aria-sort="descending">Date</th>
                <th>Client</th>
                <th>How</th>
                <th className="num">Amount</th>
                <th>Status</th>
                <th><span className="vh">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr className="pay-led__none">
                  <td colSpan={6}>
                    {filter === null ? (
                      <div className="pay-led__empty">
                        <p className="pay-led__et">Nothing recorded in {name} yet</p>
                        <p className="pay-led__ed">Record a payment above, or from a row in <a href="#owed">Who owes you</a>. It shows here straight away.</p>
                        {before && (
                          <Button variant="secondary" size="sm" onClick={() => onPeriod(before.period)}>
                            See {before.label}{before.collected > 0 ? ` · ${rupees(before.collected)} collected` : ''}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="pay-led__empty">
                        <p className="pay-led__ed">No payments in {name} match this filter.</p>
                        <Button variant="secondary" size="sm" onClick={() => onFilterChange(null)}>Show all</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const { label: stLabel, cls: stCls } = statusTag(row.status);
                  const out = row.status === 'pending';
                  const off = row.status === 'write_off' || row.status === 'refund';
                  const who = (
                    <>
                      <Avatar name={row.clientName} id={row.clientId} size="sm" />
                      <b>{row.clientName}</b>
                    </>
                  );
                  return (
                    <tr key={row.id}>
                      <td className="mono" data-cell="meta">{fmtDate(row.bookAt)}</td>
                      <td data-cell="who">
                        {row.clientDeleted
                          ? <span className="who">{who}</span>
                          : <Link className="who" href={`/clients/${row.clientId}`}>{who}</Link>}
                      </td>
                      <td data-cell="meta">
                        {howLabel(row)}
                        <span className="pay-led__sub">
                          {row.packageName}
                          {row.split && ` · gym ${rupees(row.split.gym)} · you ${rupees(row.split.trainer)}`}
                        </span>
                        {row.note && <span className="pay-led__sub">{row.note}</span>}
                      </td>
                      <td className="num" data-cell="figure">
                        <span className={`dirn ${off ? 'dirn--off' : out ? 'dirn--out' : 'dirn--in'}`}>
                          {out ? UP_ARROW : DOWN_ARROW}
                          {rupees(row.amount)}
                        </span>
                      </td>
                      <td data-cell="state"><span className={`tag ${stCls}`}>{stLabel}</span></td>
                      <td className="mny__acts" data-cell="acts">
                        <PaymentRowMenu
                          paymentId={row.id}
                          clientId={row.clientId}
                          clientName={row.clientName}
                          clientDeleted={row.clientDeleted}
                          amount={row.amount}
                          status={row.status}
                          collectedBy={row.collectedBy}
                          reference={row.reference}
                          method={row.method}
                          note={row.note}
                          paidAt={row.paidAt}
                          version={row.version}
                          onNotice={(m) => { setError(null); setNotice(m); onChanged(); }}
                          onError={(m) => { setNotice(null); setError(m); }}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {(paging.index > 0 || paging.hasNext || rows.length > 0) && (
          <nav className="pager" aria-label="Payment pages">
            <span className="pager__n">
              {rows.length === 0 ? '0' : `${first}–${last}`}
              {paging.total !== null && <> of {paging.total}</>}
            </span>
            {/* No pager for one page: two disabled buttons beside *1–1 of 1* were furniture. */}
            {(paging.index > 0 || paging.hasNext) && (
              <>
                <Button variant="secondary" size="sm" onClick={paging.onPrev} disabled={paging.index === 0 || paging.busy}>Previous</Button>
                <Button variant="secondary" size="sm" onClick={paging.onNext} disabled={!paging.hasNext || paging.busy}>Next</Button>
              </>
            )}
          </nav>
        )}
      </div>
    </section>
  );
}
