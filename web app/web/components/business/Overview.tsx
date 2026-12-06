'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { loadSummary } from '@/lib/business/actions';
import {
  computeActions,
  computeConcentration,
  computePeakMonth,
  computeRenewals,
  trendBars,
  type ActionItem,
  type Concentration,
  type RenewalItem,
} from '@/lib/business/overview';
import { summaryQuery, type MoneySummary, type OverviewData } from '@/lib/business/types';
import { currentMonth, periodProse, periodRange, type Period } from '@/lib/money/period';
import { rupees, rupeesShort } from '@/lib/today/time';
import type { TrendBar } from '@/lib/money/compute';
import type { PaymentClaimWire } from '@/lib/claims/types';
import { TopBar } from '@/components/shell/TopBar';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { BizHeader } from './BizHeader';
import { ClaimsQueue } from './ClaimsQueue';
import { usePeriodScope } from './PeriodScope';

/**
 * OVERVIEW — Business's front page, redrawn from the reference on 3 Dec 2026.
 *
 * It is four cards on the canvas, in the order a trainer asks about their money:
 *
 * | Card | The question |
 * | --- | --- |
 * | Needs your attention | what have I not done (collect, renew, settle with the gym) |
 * | {Month} so far | what I billed, what came in, what I keep |
 * | Monthly take-home | is it going up, and when was it best |
 * | Top clients | who the income rests on |
 *
 * What it replaced: five headline tiles, a *Collect and renew* queue, a *What happened* feed, a *Running out* list and
 * two blocks of stats. The tiles each restated a figure a card now states once (overdue is the attention list's first
 * rows; *collected this month* is the middle cell; *gym owes you* is an attention row); *Running out* joined the attention
 * list, because a pack about to end is something to do and not something to read; and the feed went, because every line
 * of it is a row on Payments, one link away.
 *
 * The rule the old page was built to still holds: no figure is stated twice, and every list is capped with a way
 * through to the page that owns the full set. *To confirm* (V50) stays its own card above the rest: it is the one list
 * with writes of its own.
 */
export function Overview({ data, claims = null, gymOwes = null }: { data: OverviewData; claims?: PaymentClaimWire[] | null; gymOwes?: number | null }) {
  const { period } = usePeriodScope();

  /* The period is state in a layout, so the server rendered the CURRENT month and anything else is fetched here. Only the
     summary depends on the picker, so a change costs one request, and the old figures stay (dimmed) until it lands. */
  const wanted = summaryQuery(period);
  const [loaded, setLoaded] = useState<{ key: string; summary: MoneySummary }>(
    () => ({ key: summaryQuery(currentMonth(data.now)), summary: data.period }),
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (wanted === loaded.key) return;
    let cancelled = false;
    loadSummary(period).then((res) => {
      if (cancelled) return;
      if (res.ok) { setFailed(false); setLoaded({ key: wanted, summary: res.data }); }
      else setFailed(true);
    });
    return () => { cancelled = true; };
  }, [wanted, loaded.key, period]);

  /* The CURRENT month always reads the server's latest copy (29 Nov 2026, F-13). `loaded` is seeded once from
     `data.period`, so after a write on this page — confirming a claim — `router.refresh()` brought a new
     `data.period` that this state never saw: the headline tile (which reads `data.period`) said ₹94,600 while
     *Your take-home* beside it still said ₹88,600. Only a picked, other period lives in state. */
  const currentKey = summaryQuery(currentMonth(data.now));
  const summary = loaded.key === currentKey ? data.period : loaded.summary;
  const stale = wanted !== loaded.key && !failed;
  const running = periodRange(period, data.now).to > data.now;

  /* A client who says they've paid is asked about in *To confirm*, not chased here (V50). */
  const claimants = new Set((claims ?? []).map((c) => c.clientId));
  const actions = computeActions(data.packages, data.names, data.today, data.now)
    .items.filter((i) => !(i.kind === 'overdue' && claimants.has(i.clientId)));
  const renewals = computeRenewals(data.packages, data.names, data.today).items;

  const trend = trendBars(data.year);
  const peak = computePeakMonth(data.year);
  const concentration = data.topClients
    ? computeConcentration(data.topClients.rows, data.topClients.totalYours)
    : null;
  /* The first month money came in, of the twelve: the chart starts there and the top clients' window is named from it. */
  /* Null when money was already coming in at the start of the twelve: the window is then simply the last twelve months. */
  const firstAt = data.year.months.findIndex((m) => m.takeHome > 0 || m.collected > 0);
  const firstEarning = firstAt > 0 ? data.year.months[firstAt].month : null;

  const nothingAtAll = data.year.total.packagesSold === 0 && data.year.total.paymentsCount === 0
    && data.packages.length === 0;

  return (
    <>
      <TopBar crumb="Business" title="Business" />
      <main className="main" id="main-content">
        <BizHeader
          title="Business"
          subtitle={<>{capital(periodProse(period))}{running && period.kind === 'month' ? ' · month in progress' : ''}</>}
        />

        <div className="body bov" aria-busy={stale}>
          <ClaimsQueue claims={claims} now={data.now} />
          {nothingAtAll ? (
            <EmptyState
              icon={<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="8" width="18" height="11" rx="2"/><path d="M7 8V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2"/>
              </svg>}
              title="Nothing to show yet"
              body={<>This page fills itself in as you sell packages and record payments.
                Start with the price list, then record money as it changes hands.</>}
              action={<Button variant="primary" href="/business/packages" style={{ marginTop: 16 }}>
                Set up your packages
              </Button>}
              style={{ marginTop: 64 }}
            />
          ) : (
            <>
              <Attention actions={actions} renewals={renewals} gymOwes={gymOwes} now={data.now} />
              <PeriodFigures summary={summary} period={period} running={running} hasGym={data.hasGym} stale={stale} failed={failed} />
              <TakeHome trend={trend} peak={peak} hasGym={data.hasGym} firstEarning={firstEarning} />
              {concentration && concentration.top.length > 0 && (
                <TopClients concentration={concentration} firstEarning={firstEarning} />
              )}
            </>
          )}
        </div>
      </main>
    </>
  );
}

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `2026-08` → `August`. */
function monthName(ym: string): string {
  return MONTHS_LONG[Number(ym.slice(5, 7)) - 1] ?? ym;
}

/* ----------------------------------------------------------- needs your attention */

const SHOWN = 5;

type Row = {
  key: string;
  clientId: string;
  clientName: string;
  icon: 'money' | 'renew' | 'gym';
  title: string;
  /** The line under the title, after the client's name (which is drawn as a link to their file). */
  rest: string;
  act: React.ReactNode;
};

const KIND_WORD: Record<ActionItem['kind'], string> = { overdue: 'money owed', exhausted: 'pack used up', lapsed: 'pack ended' };

/**
 * One list of what is waiting on the trainer: money past its due date, packs that ended or are about to, and the gym's
 * balance. One row per CLIENT (24 Nov 2026, Today's rule): a client who owes money and whose pack ran out is one row,
 * led by the money, with the rest named under it. The rows arrive ranked (`computeActions` — the oldest debt first), and
 * the packs running out come after everything already late.
 */
function Attention({
  actions, renewals, gymOwes, now,
}: {
  actions: ActionItem[];
  renewals: RenewalItem[];
  gymOwes: number | null;
  now: number;
}) {
  const rows = useMemo(() => {
    const out: (Row & { extra: string[] })[] = [];
    const seen = new Map<string, Row & { extra: string[] }>();
    const add = (row: Row, kind: string) => {
      const had = seen.get(row.clientId);
      if (had) { had.extra.push(kind); return; }
      const r = { ...row, extra: [] as string[] };
      seen.set(row.clientId, r);
      out.push(r);
    };

    for (const a of actions) {
      const name = a.clientName;
      if (a.kind === 'overdue') {
        add({
          key: a.id, clientId: a.clientId, clientName: name, icon: 'money',
          title: `${rupees(a.amount ?? 0)} still to collect`,
          rest: a.detail,
          act: a.clientDeleted ? null : (
            <NudgeButton clientId={a.clientId} clientName={name} template="payment_reminder" label="Send reminder" now={now} />
          ),
        }, KIND_WORD.overdue);
      } else {
        add({
          key: a.id, clientId: a.clientId, clientName: name, icon: 'renew',
          title: a.kind === 'exhausted' ? 'Pack used up, not renewed' : 'Pack ended, not renewed',
          rest: a.detail,
          act: <NudgeButton clientId={a.clientId} clientName={name} template="renewal" label="Offer renewal" now={now} />,
        }, KIND_WORD[a.kind]);
      }
    }
    for (const r of renewals) {
      add({
        key: r.id, clientId: r.clientId, clientName: r.clientName, icon: 'renew',
        title: 'Pack up for renewal',
        rest: `${
          r.reason === 'ending'
            ? (r.daysLeft === 0 ? 'ends today' : `ends in ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'}`)
            : `${r.sessionsLeft} session${r.sessionsLeft === 1 ? '' : 's'} left`
        }${r.paused ? ' · paused' : ''} · ${r.packName}`,
        act: <NudgeButton clientId={r.clientId} clientName={r.clientName} template="renewal" label="Offer renewal" now={now} />,
      }, 'pack running out');
    }
    return out.map((r) => (r.extra.length > 0 ? { ...r, rest: `${r.rest} · also ${r.extra.join(', ')}` } : r));
  }, [actions, renewals, now]);

  const gymRow = gymOwes !== null && gymOwes > 0;
  const total = rows.length + (gymRow ? 1 : 0);
  const shown = rows.slice(0, gymRow ? SHOWN - 1 : SHOWN);

  return (
    <section className="bov-card" aria-labelledby="bov-att">
      <header className="bov-card__hd">
        <h2 className="bov-card__t" id="bov-att">Needs your attention</h2>
        {total > 0 && <span className="bov-count">{total}</span>}
        {rows.length > shown.length && (
          <Link className="bov-link" href="/business/payments">All {rows.length} <Arrow /></Link>
        )}
      </header>
      {total === 0 ? (
        <p className="bov-att__none">
          <Check />
          Nothing waiting. Nobody is overdue, no pack has run out, and none ends or runs low this week.
        </p>
      ) : (
        <ul className="bov-att">
          {gymRow && (
            <li className="bov-att__row">
              <AttIcon kind="gym" />
              <div className="bov-att__txt">
                <p className="bov-att__t">{rupees(gymOwes ?? 0)} the gym owes you</p>
                <p className="bov-att__s">Your share, as of the last closed month</p>
              </div>
              <Button variant="secondary" size="sm" href="/business/gym">Open statement</Button>
            </li>
          )}
          {shown.map((r) => (
            <li key={r.key} className="bov-att__row">
              <AttIcon kind={r.icon} />
              <div className="bov-att__txt">
                <p className="bov-att__t">{r.title}</p>
                <p className="bov-att__s">
                  {r.act === null ? r.clientName : <Link href={`/clients/${r.clientId}`}>{r.clientName}</Link>}
                  {' · '}{r.rest}
                </p>
              </div>
              {r.act}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AttIcon({ kind }: { kind: Row['icon'] }) {
  return (
    <span className={`bov-att__i bov-att__i--${kind}`} aria-hidden="true">
      {kind === 'money' ? '₹' : kind === 'gym' ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-6h6v6"/>
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>
        </svg>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ the period */

/**
 * Billed → collected → kept, left to right, for the picked period. *Kept* is drawn only with a gym: without one it is
 * the collected figure again, and a cell that only ever copies its neighbour is the thing this page refuses.
 */
function PeriodFigures({
  summary, period, running, hasGym, stale, failed,
}: {
  summary: MoneySummary;
  period: Period;
  running: boolean;
  hasGym: boolean;
  stale: boolean;
  failed: boolean;
}) {
  const t = summary.total;
  const rate = t.billed > 0 ? Math.min(100, Math.round((t.collected / t.billed) * 100)) : null;
  const outstanding = Math.max(0, t.billed - t.collected);
  /* Take-home is net of refunds (F-13), so the gym's part is what is left after both come off. */
  const gymPart = Math.max(0, t.collected - t.refunded - t.takeHome);
  const showKept = hasGym;
  const title = period.kind === 'month'
    ? `${MONTHS_LONG[period.month - 1]}${running ? ' so far' : ''}`
    : `The last ${period.months} months`;

  return (
    <section aria-labelledby="bov-period">
      <div className="bov-sec">
        <h2 className="bov-sec__t" id="bov-period">{title}</h2>
        <span className="bov-sec__n">{showKept ? 'From what you billed to what you keep' : 'From what you billed to what came in'}</span>
      </div>
      {failed && (
        <p className="msg msg--err" role="status" style={{ marginBottom: 10 }}>
          <span>That period did not load, so these figures are for the one before.</span>
        </p>
      )}
      <div className={`bov-fig${showKept ? ' bov-fig--3' : ''}`} style={{ opacity: stale ? 0.6 : 1 }}>
        <div className="bov-fig__c">
          <p className="bov-fig__k">Billed</p>
          <p className="bov-fig__v">{rupees(t.billed)}</p>
          <p className="bov-fig__d">{t.packagesSold} pack{t.packagesSold === 1 ? '' : 's'} sold</p>
        </div>
        <div className="bov-fig__c">
          <p className="bov-fig__k">Collected</p>
          <p className="bov-fig__v">
            {rupees(t.collected)}
            {rate !== null && <span className="bov-fig__pct">{rate}%</span>}
          </p>
          {rate !== null && (
            <span className="bov-meter" role="img" aria-label={`${rate}% of what was billed has come in`}>
              <i style={{ width: `${rate}%` }} />
            </span>
          )}
          <p className="bov-fig__d">
            {t.billed <= 0 ? `${t.paymentsCount} payment${t.paymentsCount === 1 ? '' : 's'}` : outstanding > 0 ? `${rupees(outstanding)} outstanding` : 'All of it is in'}
            {/* Collected is gross; a refund is money given back and its own figure (F-13), so it is said here. */}
            {t.refunded > 0 ? ` · ${rupees(t.refunded)} refunded` : null}
          </p>
        </div>
        {showKept && (
          <div className="bov-fig__c bov-fig__c--keep">
            <p className="bov-fig__k">Your take-home</p>
            <p className="bov-fig__v">{rupees(t.takeHome)}</p>
            <p className="bov-fig__d">
              {gymPart > 0 ? <>After the gym&#8217;s share of {rupees(gymPart)}</> : 'Nothing went to the gym'}
              {t.refunded > 0 ? <> and {rupees(t.refunded)} refunded</> : null}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- take-home chart */

/**
 * The last six months of take-home, starting at the first month money came in (a month before the trainer started is not
 * a month they earned nothing in — `trendBars` makes the same call for the average). The current month is the lime bar
 * and is labelled *so far*; the best whole month is the darker one; the dashed line is the average of whole months.
 * Best month is over twelve months, as before, so it is not merely the tallest bar in view.
 */
function TakeHome({
  trend, peak, hasGym, firstEarning,
}: {
  trend: ReturnType<typeof trendBars>;
  peak: ReturnType<typeof computePeakMonth>;
  hasGym: boolean;
  firstEarning: string | null;
}) {
  const start = trend.bars.findIndex((b) => b.amount > 0);
  const bars: TrendBar[] = start === -1 ? [] : trend.bars.slice(Math.min(start, trend.bars.length - 1));
  const whole = bars.filter((b) => !b.isCurrent);
  const avg = trend.averagePerMonth;
  const above = peak && avg > 0 ? Math.round(((peak.amount - avg) / avg) * 100) : null;
  const max = Math.max(...bars.map((b) => b.amount), avg, 1);
  const bestWhole = whole.reduce<TrendBar | null>((m, b) => (b.amount > 0 && (!m || b.amount > m.amount) ? b : m), null);
  const started = firstEarning ? monthName(firstEarning) : null;

  return (
    <section className="bov-card" aria-labelledby="bov-th">
      <div className="bov-th__hd">
        <div>
          <h2 className="bov-card__t" id="bov-th">Monthly take-home</h2>
          <p className="bov-card__sub">
            {hasGym ? 'Your share after the gym’s cut.' : 'What came in each month.'}
            {started && <> Tracking started in {started}.</>}
          </p>
        </div>
        <dl className="bov-th__stats">
          <div>
            <dt>Monthly average</dt>
            <dd className="bov-th__v">{avg > 0 ? rupees(avg) : '—'}</dd>
            <dd className="bov-th__d">
              {whole.length > 1 ? `${whole[0].label}–${whole[whole.length - 1].label}, full months only` : 'Full months only'}
            </dd>
          </div>
          <div>
            <dt>Best month</dt>
            <dd className="bov-th__v">{peak ? rupees(peak.amount) : '—'}</dd>
            <dd className="bov-th__d">
              {peak
                ? <>{MONTHS_LONG[MONTHS_SHORT.indexOf(peak.label.slice(0, 3))] ?? peak.label}
                    {peak.isCurrent ? ' · the one you are in' : above !== null && above > 0 ? ` · ${above}% above average` : ''}</>
                : 'Nothing in the last 12 months'}
            </dd>
          </div>
        </dl>
      </div>

      {bars.length === 0 ? (
        <p className="bov-att__none">Nothing has come in during the last six months.</p>
      ) : (
        <div className="bov-chart" role="img" aria-label={`Take-home by month: ${bars.map((b) => `${b.label}${b.isCurrent ? ' so far' : ''} ${rupees(b.amount)}`).join(', ')}`}>
          {avg > 0 && (
            <div className="bov-chart__avg" style={{ bottom: `${(avg / max) * 100}%` }}>
              <span>avg {rupeesShortish(avg)}</span>
            </div>
          )}
          {bars.map((b) => (
            <div
              key={`${b.year}-${b.month}`}
              className={`bov-chart__col${b.isCurrent ? ' is-now' : ''}${bestWhole && b === bestWhole ? ' is-best' : ''}`}
            >
              <span className="bov-chart__bar" style={{ height: `${b.amount > 0 ? Math.max(2, (b.amount / max) * 100) : 0}%` }}>
                <span className="bov-chart__val">{rupeesShortish(b.amount)}</span>
              </span>
            </div>
          ))}
          <div className="bov-chart__axis" aria-hidden="true">
            {bars.map((b) => (
              <span key={`${b.year}-${b.month}`} className={b.isCurrent ? 'is-now' : undefined}>
                {b.label}{b.isCurrent ? ' · so far' : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** `₹72.6k` — one decimal under a lakh, where `rupeesShort` rounds to `₹73k` and two bars a thousand apart read the same. */
function rupeesShortish(n: number): string {
  const a = Math.round(Math.abs(n));
  if (a >= 1_000 && a < 100_000) return `₹${(a / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return rupeesShort(a);
}

/* ----------------------------------------------------------------- top clients */

/**
 * Who the income rests on — the practice report's top five over its twelve months, named from the first month money came
 * in when that is inside them. The bar is each client's share drawn against the top client's, so the first bar is full
 * and the rest read as *how far behind*; the percentage beside it is the share of all income.
 */
function TopClients({ concentration, firstEarning }: { concentration: Concentration; firstEarning: string | null }) {
  const top = concentration.top;
  const lead = Math.max(...top.map((c) => c.share), 1);
  const spread = concentration.topThreeShare < 60;

  return (
    <section className="bov-card" aria-labelledby="bov-top">
      <header className="bov-card__hd">
        <h2 className="bov-card__t" id="bov-top">
          Top clients {firstEarning ? `since ${monthName(firstEarning)}` : 'over the last 12 months'}
        </h2>
        <Link className="bov-link" href="/business/reports#rpt-top">Full ranking <Arrow /></Link>
      </header>
      <div className="bov-top" role="table" aria-label="Top clients by income">
        <div className="bov-top__r bov-top__r--hd" role="row">
          <span role="columnheader" className="bov-top__who">Client</span>
          <span role="columnheader" className="bov-top__share">Share of income</span>
          <span role="columnheader" className="bov-top__paid">Paid</span>
        </div>
        {top.map((c, i) => (
          <div key={c.clientId} className="bov-top__r" role="row">
            <span role="cell" className="bov-top__who">
              <span className="bov-top__n">{i + 1}</span>
              <Avatar name={c.name} id={c.clientId} size="sm" />
              {c.deleted ? <span className="bov-top__name">{c.name}</span> : (
                <Link className="bov-top__name" href={`/clients/${c.clientId}`}>{c.name}</Link>
              )}
            </span>
            <span role="cell" className="bov-top__share">
              <span className="bov-top__bar" aria-hidden="true"><i style={{ width: `${(c.share / lead) * 100}%` }} /></span>
              <span className="bov-top__pct">{c.share}%</span>
            </span>
            <span role="cell" className="bov-top__paid">{rupees(c.yours)}</span>
          </div>
        ))}
      </div>
      <p className={`bov-top__foot${spread ? '' : ' is-heavy'}`}>
        {spread ? <Check /> : <Dot />}
        {spread
          ? `Your top 3 clients bring in ${concentration.topThreeShare}% of income, so no single client carries the business.`
          : `Your top 3 clients bring in ${concentration.topThreeShare}% of income — most of it rests on three people.`}
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------- glyphs */

function Arrow() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6"/>
    </svg>
  );
}

function Check() {
  return (
    <svg className="bov-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5"/>
    </svg>
  );
}

function Dot() {
  return <span className="bov-ic bov-ic--dot" aria-hidden="true" />;
}
