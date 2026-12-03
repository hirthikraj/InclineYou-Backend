'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { loadLedgerPage, loadLedgerView, loadSummary } from '@/lib/business/actions';
import {
  ledgerFilterParams,
  ledgerWindow,
  summaryQuery,
  type LedgerFilter,
  type LedgerPage,
  type MoneySummary,
} from '@/lib/business/types';
import { currentMonth, periodProse, periodRange, periodTag, previousMonth, samePeriod, type Period } from '@/lib/money/period';
import { TopBar } from '@/components/shell/TopBar';
import { RecordPanel } from '@/components/money/RecordPanel';
import { Button } from '@/web-components/ui/Button';
import { ClaimsQueue } from './ClaimsQueue';
import { LONG_LATE, OwedList, ageSums } from './OwedList';
import { HowClientsPay, MoneyComingUp } from './PaySide';
import { PayStrip, PaymentsLedger, periodName } from './PaymentsLedger';
import type { PaymentsSide } from '@/lib/business/api';
import type { PaymentClaimWire } from '@/lib/claims/types';
import { BizHeader } from './BizHeader';
import { usePeriodScope } from './PeriodScope';

/**
 * TRANSACTIONS — the book itself, and the only page in Business that draws rows.
 *
 * ── IT HOLDS ONE PAGE, NOT THE BOOK ──────────────────────────────────────────
 *
 * It used to receive every payment and slice them in the browser. It receives the
 * first page of the current month from the server (`getLedgerStart`) and asks for
 * everything else: a new period or chip is a new view (first page, with the
 * count), Next and Previous walk the keyset cursors, and a write re-reads the page
 * the trainer is on. The period is state in a layout the server cannot see, which
 * is why these reads are server actions rather than props.
 *
 * ── PREVIOUS NEEDS A STACK, BECAUSE A KEYSET HAS NO OFFSET ───────────────────
 *
 * `nextCursor` says where the page AFTER this one starts and nothing says where
 * the one before did, so the cursor each visited page was fetched with is kept in
 * `cursors`. Going back is reading the earlier entry; there is no "page 7".
 *
 * ── AND THE EXPORT IS A DOWNLOAD, NOT A BIG PAGE ─────────────────────────────
 *
 * The CSV button navigates to `/api/payments/export` with the same window and
 * chip, and that route streams the backend's file. The browser never holds a
 * token and Next never holds the file: the old `size=5000` read into memory is
 * gone (contract R86).
 */

type View = {
  /** What this view was fetched for — period and chip — so a late answer can be recognised as stale. */
  key: string;
  summary: MoneySummary;
  page: LedgerPage;
  /** The cursor each visited page was fetched with; `cursors[0]` is always null. */
  cursors: (string | null)[];
  index: number;
};

const PAGE_SIZE = 50;

export function Transactions({
  start,
  recordFor = null,
  initialFilter = null,
  claims = null,
  side = null,
  before = null,
  payTo = null,
}: {
  start: { now: number; hasGym: boolean; hasAnyPayments: boolean; summary: MoneySummary; page: LedgerPage };
  /**
   * `?record=<clientId>` opens the panel with that client already chosen — *Sell a
   * pack* / *Renew the pack* on a client's file, and the tab bar's +.
   */
  recordFor?: string | null;
  /** Which chip is pressed on arrival: `/business?tab=owed` and `?tab=writeoffs` redirect here with `?filter=`. */
  initialFilter?: LedgerFilter;
  /** V50 · the open "I've paid" reports — drawn above the ledger; null (read failed) or empty draws nothing. */
  claims?: PaymentClaimWire[] | null;
  /** Who owes, whose pack runs out, and the gym's name — the cards above the ledger. Null when the read failed. */
  side?: PaymentsSide | null;
  /** The summary of the month before the current one: the strip's foot and the empty ledger's way back. */
  before?: MoneySummary | null;
  /** The UPI ID and the part-payment rule, from Payment setup. */
  payTo?: { upi: string | null; partPayments: boolean } | null;
}) {
  const { period, setPeriod, now } = usePeriodScope();

  const [filter, setFilter] = useState<LedgerFilter>(initialFilter);
  const key = `${summaryQuery(period)}|${filter ?? ''}`;

  const [view, setView] = useState<View>(() => ({
    key: `${summaryQuery(currentMonth(start.now))}|`,
    summary: start.summary,
    page: start.page,
    cursors: [null],
    index: 0,
  }));
  /* Paging is a press, so it is set from the handler; a new period or chip is the
     key moving ahead of the view, so it is DERIVED — an effect that set it would
     render twice to say what the two keys already say. */
  const [paging, setPaging] = useState(false);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const busy = paging || (key !== view.key && failedKey !== key);
  const [loadError, setLoadError] = useState<string | null>(null);
  /* The key the screen is on NOW, so an answer for an earlier one can be recognised
     as stale and dropped. Written after render, never during it. */
  const latest = useRef(key);
  useEffect(() => { latest.current = key; }, [key]);

  /* A new period or chip: the first page again, with its count. The server
     rendered the current month with no chip, so on arrival there is nothing to
     fetch unless a `?filter=` seeded a chip. */
  useEffect(() => {
    if (key === view.key) return;
    let cancelled = false;
    loadLedgerView({ period, now, filter }).then((res) => {
      if (cancelled || latest.current !== key) return;
      if (!res.ok) { setFailedKey(key); setLoadError(res.message); return; }
      setLoadError(null);
      setView({ key, summary: res.data.summary, page: res.data.page, cursors: [null], index: 0 });
    });
    return () => { cancelled = true; };
  }, [key, view.key, period, now, filter]);

  const go = useCallback(async (to: number, cursors: (string | null)[]) => {
    const asked = latest.current;
    setPaging(true);
    const res = await loadLedgerPage({ period, now, filter, cursor: cursors[to] });
    if (latest.current !== asked) return;
    setPaging(false);
    if (!res.ok) { setLoadError(res.message); return; }
    setLoadError(null);
    // The count belongs to the view, not the page, so it is carried across.
    setView((v) => ({ ...v, page: { ...res.data, total: v.page.total }, cursors, index: to }));
  }, [period, now, filter]);

  const next = () => {
    if (!view.page.nextCursor) return;
    void go(view.index + 1, [...view.cursors.slice(0, view.index + 1), view.page.nextCursor]);
  };
  const pagePrev = () => {
    if (view.index > 0) void go(view.index - 1, view.cursors);
  };

  /* After a write: the page the trainer is on, the tiles AND THE COUNT, re-read. A row
     that just stopped matching its chip (a pending one marked paid under *Pending*)
     falls out of the page, which is the right answer and not a glitch. The count is
     re-asked for here and nowhere else: carried over from before the write it read
     "1–1 of 0" for the first payment of a month, and a deleted row left it too high. */
  const reload = useCallback(async () => {
    const asked = latest.current;
    const [page, summary] = await Promise.all([
      loadLedgerPage({ period, now, filter, cursor: view.cursors[view.index], includeTotal: true }),
      loadSummary(period),
    ]);
    if (latest.current !== asked || !page.ok || !summary.ok) return;
    setView((v) => ({ ...v, summary: summary.data, page: page.data }));
  }, [period, now, filter, view.cursors, view.index]);

  const [recordPanelOpen, setRecordPanelOpen] = useState(recordFor !== null);
  /* Which client the panel opens on: `?record=` on arrival, or the *Owed* row that was pressed. */
  const [recordClient, setRecordClient] = useState<string | null>(recordFor);

  /* ARRIVING HERE FROM HERE. The initialiser above runs once per mount, which is
     enough for a client's file and NOT enough for the tab bar's + — pressing it on
     this page is a soft navigation inside the same segment, so this component
     stays mounted. The parameter is then STRIPPED, so a second press is a real
     navigation rather than one to an identical URL. Render-time adjustment, not an
     effect, so nothing paints the shut panel for a frame first. */
  const [recordSeen, setRecordSeen] = useState(recordFor);
  if (recordFor !== recordSeen) {
    setRecordSeen(recordFor);
    if (recordFor !== null) setRecordPanelOpen(true);
  }
  const router = useRouter();
  useEffect(() => {
    if (recordFor !== null) router.replace('/business/payments', { scroll: false });
  }, [recordFor, router]);

  /* THE MONTH BEFORE the picked one: the strip's foot and the empty ledger's *See November*. The server read it for the
     current month; any other month asks once, and a span has none. */
  const prev: Period | null = period.kind === 'month' ? previousMonth(period) : null;
  const firstPrev = previousMonth(currentMonth(start.now));
  const [beforeView, setBeforeView] = useState<{ of: Period; summary: MoneySummary } | null>(
    () => (before ? { of: firstPrev, summary: before } : null),
  );
  const prevKey = prev ? summaryQuery(prev) : null;
  const haveKey = beforeView ? summaryQuery(beforeView.of) : null;
  useEffect(() => {
    if (!prev || prevKey === haveKey) return;
    let cancelled = false;
    loadSummary(prev).then((res) => { if (!cancelled && res.ok) setBeforeView({ of: prev, summary: res.data }); });
    return () => { cancelled = true; };
    // `prev` is rebuilt every render; its key is what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevKey, haveKey]);
  const beforeNow = prev && beforeView && samePeriod(beforeView.of, prev) ? beforeView : null;
  const beforeLabel = prev && prev.kind === 'month'
    ? (samePeriod(currentMonth(start.now), period) ? 'Last month' : periodName(prev).replace(/^./, (c) => c.toUpperCase()))
    : '';

  const handleExport = () => {
    const { from, to } = ledgerWindow(period, now);
    const q = new URLSearchParams({ from, to, ...ledgerFilterParams(filter) });
    /* A download, not a navigation: the route answers `Content-Disposition:
       attachment`, so the page stays where it is. An anchor with `download` says so
       to the browser and keeps it off Next's router, which this URL is not a page of. */
    const a = document.createElement('a');
    a.href = `/api/payments/export?${q}`;
    a.download = '';
    a.click();
  };

  const running = periodRange(period, now).to > now;
  const daysIn = new Date(now).getDate();
  const owed = side?.owed ?? null;
  const overLong = owed ? owed.filter((r) => r.daysLate > LONG_LATE).reduce((s, r) => s + r.total, 0) : null;
  const openRecord = (id: string | null) => { setRecordClient(id); setRecordPanelOpen(true); };

  return (
    <>
      <TopBar crumb="Business / Payments" title="Business" />
      <main className="main" id="main-content">
        <BizHeader
          title="Payments"
          subtitle={<>
            {periodProse(period).replace(/^./, (c) => c.toUpperCase())}
            {running && period.kind === 'month' && <> · {daysIn} day{daysIn === 1 ? '' : 's'} in</>}
            <span className="pay-sub__how"> · recorded by hand, as money changes hands</span>
          </>}
          setup
          primary={
            <Button variant="primary" className="biz__record" onClick={() => openRecord(null)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14"/>
              </svg>
              Record a payment
            </Button>
          }
        />

        <div className="body bov pay">
          <PayStrip
            summary={view.summary}
            period={period}
            hasGym={start.hasGym}
            gymName={side?.gymName ?? null}
            overLong={overLong}
            ages={owed ? ageSums(owed) : null}
            before={beforeNow && prev ? { label: beforeLabel, short: periodTag(prev), summary: beforeNow.summary } : null}
            stale={busy}
          />
          <ClaimsQueue claims={claims} now={now} onChanged={() => { void reload(); }} />
          <div className="pay-grid">
            <OwedList owed={owed} claims={claims} now={now} onRecord={(id) => openRecord(id)} />
            {side && (
              <div className="pay-grid__side">
                <MoneyComingUp renewals={side.renewals} now={now} />
                <HowClientsPay payTo={payTo} />
              </div>
            )}
          </div>
          <PaymentsLedger
            rows={view.page.rows}
            filter={filter}
            onFilterChange={setFilter}
            onExport={handleExport}
            onChanged={() => { void reload(); }}
            hasGym={start.hasGym}
            period={period}
            before={prev && beforeNow ? { label: periodName(prev).replace(/^./, (c) => c.toUpperCase()), period: prev, collected: beforeNow.summary.total.collected } : null}
            onPeriod={setPeriod}
            paging={{
              index: view.index,
              pageSize: PAGE_SIZE,
              total: view.page.total,
              hasNext: view.page.nextCursor !== null,
              busy,
              onPrev: pagePrev,
              onNext: next,
            }}
            loadError={loadError}
          />
          {/* The phone's one primary, held at the foot of the scroll above the tab bar (the header's is hidden there). */}
          <div className="pay-foot">
            <Button variant="secondary" size="lg" wide onClick={() => openRecord(null)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14"/>
              </svg>
              Record a payment
            </Button>
          </div>
        </div>
      </main>

      {recordPanelOpen && (
        <RecordPanel
          initialClientId={recordClient}
          onClose={() => { setRecordPanelOpen(false); setRecordClient(recordFor); }}
          onRecorded={() => { void reload(); }}
        />
      )}
    </>
  );
}
