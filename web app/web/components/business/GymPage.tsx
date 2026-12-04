'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, useTransition } from 'react';

import {
  fixArrangement,
  fixPayout,
  loadGym,
  loadGymPage,
  recordPayout,
  removeArrangement,
  removePayout,
  setArrangement,
  type Written,
} from '@/lib/business/actions';
import type { GymPack, GymPageData, GymPayoutRow } from '@/lib/business/api';
import type { Arrangement, GymMoney, GymMonth, Payout } from '@/lib/business/types';
import { gymStatementMessage, gymStatementWhatsApp, type StatementMessageInput } from '@/lib/business/gym-statement';
import { gymStatementFilename, gymStatementPdfBlob } from '@/lib/business/gym-statement-pdf';
import { saveBlob } from '@/lib/reports/share';
import { WhatsApp } from '@/components/shell/Icons';
import { rupees } from '@/lib/today/time';
import { TopBar } from '@/components/shell/TopBar';
import { usePhone } from '@/lib/ui/phone';
import { ScreenSheet } from '@/web-components/ui/ScreenSheet';
import { Button } from '@/web-components/ui/Button';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { BizHeader } from './BizHeader';
import { PayoutPanel, TermsPanel } from './GymPanels';
import { GymPane, GymSetupCard } from './GymSetup';

/**
 * GYM SHARE — redrawn from the reference (4 Dec 2026).
 *
 * The page a trainer opens at a month's end: what the gym owes, the deal it was worked out under, how the running
 * month is going, every month since the terms began with one month's statement beside it, the payouts, and the gym's
 * packs with their split. It used to be a period view (a picker over four tiles, a table of months, a fact list); the
 * month list now IS the picker — a row opens that month's statement — so the page has no period control.
 *
 * ── WHAT THE REFERENCE SHOWS THAT THE PRODUCT DOES NOT DO ────────────────────
 *
 * The reference *closes* a month to lock its numbers. Nothing in the book locks: every figure here is worked out
 * live from the sessions marked and the payouts recorded, so a late *Mark done* moves a sent month. The page says
 * that (the statement's note) instead of drawing a Close button that saves nothing — the owner's *show the true
 * state* rule from Payment setup (4 Dec 2026). The banner's verb therefore opens the statement to send.
 *
 * ── WHERE EACH NUMBER COMES FROM ─────────────────────────────────────────────
 *
 * What is owed, the months and *Due for November* are the server's settlement (`settlement.months`: owed, received,
 * balance), never re-derived. Two things are worked out here, both by the server's own rules:
 *   · which month a payout went to — the server pours all payouts, oldest month first, into the months in order; the
 *     tag pours them the same way, and is drawn only when the payouts held add up to what the months received;
 *   · the deal's sentence and its example — the gym price list's split (`/v1/packs?owner=gym`).
 * The statement's packs table counts SALES in the month (`shares`); the share and the minimum count the money the
 * gym collected for you that month. The statement's foot says so, once.
 */
type Kind = 'minimum' | 'basic' | null;

const METHOD_LABEL: Record<NonNullable<Payout['method']>, string> = {
  upi: 'UPI',
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
};

const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function monthDate(key: string): Date {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, 1);
}
const longMonth = (key: string) => monthDate(key).toLocaleDateString('en-IN', { month: 'long' });
const longMonthYear = (key: string) => monthDate(key).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const shortMonth = (key: string) => monthDate(key).toLocaleDateString('en-IN', { month: 'short' });
const monthsBetween = (a: string, b: string) => {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
};
const dayLong = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The terms in a few words — the deal card's history. Only what the terms HOLD: a base and its months. The percentage
 * is the gym price list's split as it is today (`uniformPercent`), and nothing records what it was when older terms
 * ran, so a past row that said "60% of gym packs" would be stating a split the trainer may never have had (4 Dec 2026).
 */
function termsLine(a: Arrangement): string {
  if (a.baseKind === 'minimum') return `At least ${rupees(a.baseAmount)} a month`;
  if (a.baseKind === 'basic') return `Your share, plus ${rupees(a.baseAmount)} a month`;
  return 'Your share of gym packs only';
}

function spanLabel(a: Arrangement, running: boolean): string {
  if (running || !a.endsMonth) return `From ${shortMonth(a.startsMonth)}`;
  return a.startsMonth === a.endsMonth ? shortMonth(a.startsMonth) : `${shortMonth(a.startsMonth)}–${shortMonth(a.endsMonth)}`;
}

/** What the trainer keeps of a gym pack, in rupees. */
function yourPart(p: Pick<GymPack, 'amount' | 'trainerSharePercent' | 'trainerShareAmount'>): number {
  if (p.trainerSharePercent !== null) return Math.round((p.amount * p.trainerSharePercent) / 100);
  if (p.trainerShareAmount !== null) return Math.min(p.amount, p.trainerShareAmount);
  return p.amount;
}

/** One percentage when every live gym pack splits the same way; null when they differ, or are flat amounts. */
function uniformPercent(packs: GymPack[] | null): number | null {
  if (!packs || packs.length === 0) return null;
  const first = packs[0].trainerSharePercent;
  if (first === null) return null;
  return packs.every((p) => p.trainerSharePercent === first) ? Number(first) : null;
}

/** The terms covering a month, if any. */
function termsFor(key: string, arrangements: Arrangement[]): Arrangement | null {
  return arrangements.find((a) => key >= a.startsMonth && (a.endsMonth === null || key <= a.endsMonth)) ?? null;
}

type Part = { month: string; amount: number; full: boolean };

/**
 * Which months each payout paid, poured the server's way (`GymMoneyService.settlement`): every payout, oldest first,
 * into the months in order, each month taking up to what it owes and the running month taking whatever is left. Null
 * when the payouts held here do not add up to what the months received — then a tag would be a guess.
 */
function pour(months: GymMonth[], payouts: GymPayoutRow[] | null): Map<string, Part[]> | null {
  if (!payouts) return null;
  const received = months.reduce((s, m) => s + m.received, 0);
  const paid = payouts.reduce((s, p) => s + p.amount, 0);
  if (Math.abs(received - paid) > 0.5) return null;
  const out = new Map<string, Part[]>();
  const filled = months.map(() => 0);
  let i = 0;
  for (const p of [...payouts].sort((a, b) => a.receivedAt - b.receivedAt)) {
    let left = p.amount;
    const parts: Part[] = [];
    while (left > 0.005 && i < months.length) {
      const m = months[i];
      const room = m.soFar ? Infinity : m.owed - filled[i];
      const take = Math.min(left, room);
      if (take > 0.005) {
        filled[i] += take;
        parts.push({ month: m.month, amount: take, full: !m.soFar && filled[i] >= m.owed - 0.005 && take >= m.owed - 0.005 });
      }
      left -= take;
      if (m.soFar) break;
      if (filled[i] >= m.owed - 0.005) i += 1;
    }
    out.set(p.id, parts);
  }
  return out;
}

export function GymPage({ start }: { start: GymPageData }) {
  const [data, setData] = useState(start);
  const [sel, setSel] = useState<{ key: string; gym: GymMoney }>({ key: start.monthKey, gym: start.month });
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [monthFailed, setMonthFailed] = useState(false);
  const [tab, setTab] = useState<'paper' | 'wa'>('paper');
  const [pdf, setPdf] = useState<'idle' | 'working' | 'failed'>('idle');
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [form, setForm] = useState<
    | { kind: 'terms'; fixing: Arrangement | null }
    | { kind: 'payout'; editing: Payout | null }
    | { kind: 'gym' }
    | null
  >(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [allPayouts, setAllPayouts] = useState(false);
  /* On a phone the deal and a month's statement open as screens of their own (the reference, 4 Dec 2026). */
  const [sheet, setSheet] = useState<'deal' | 'stm' | null>(null);
  const phone = usePhone();
  const statementRef = useRef<HTMLElement>(null);
  const router = useRouter();

  const { history, current, arrangements, packs, payouts, now } = data;
  const settlement = history.settlement;
  const running = settlement?.arrangement ?? null;
  /* The gym is the PROFILE's (set on this page since 4 Dec 2026); the money's name is the fallback for old rows. */
  const hasGym = data.gym.name !== '';
  const gymName = hasGym ? data.gym.name : null;
  const name = gymName ?? 'the gym';
  const today = new Date(now);
  const thisKey = ymOf(today);
  const lastKey = ymOf(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const pct = uniformPercent(packs);
  const months = useMemo(() => settlement?.months ?? [], [settlement]);
  const byKey = useMemo(() => new Map(months.map((m) => [m.month, m])), [months]);
  const poured = useMemo(() => pour(months, payouts), [months, payouts]);

  const hadRecords = arrangements.length > 0 || (payouts?.length ?? 0) > 0 || (history.lifetime?.sales ?? 0) > 0;

  /* ── writes: a refusal stays in the open panel; a success closes it and re-reads the whole page ── */
  async function reload() {
    const res = await loadGymPage(sel.key);
    if (res.ok) {
      setData(res.data);
      setSel({ key: res.data.monthKey, gym: res.data.month });
    }
  }

  /* The gym changed: this page re-reads, and the shell re-reads too — the Business pane's row is muted without one. */
  async function gymSaved(text: string) {
    setForm(null);
    setMessage({ tone: 'ok', text });
    await reload();
    router.refresh();
  }

  function run<T>(work: () => Promise<Written<T>>, done: string) {
    setMessage(null);
    setPanelError(null);
    startTransition(async () => {
      const result = await work();
      if (result.ok) {
        setForm(null);
        setConfirming(null);
        setMessage({ tone: 'ok', text: done });
        await reload();
      } else if (form) {
        setPanelError(result.message);
      } else {
        setMessage({ tone: 'err', text: result.message });
      }
    });
  }

  function openForm(next: NonNullable<typeof form>) {
    setMessage(null);
    setPanelError(null);
    setForm(next);
  }

  async function pick(key: string) {
    if (key === sel.key || loadingKey) return;
    setLoadingKey(key);
    setMonthFailed(false);
    const [y, m] = key.split('-').map(Number);
    const res = await loadGym({ period: { kind: 'month', year: y, month: m }, now });
    setLoadingKey(null);
    if (res.ok) setSel({ key, gym: res.data });
    else setMonthFailed(true);
  }

  const downloadPdf = async () => {
    setPdf('working');
    const input = { gym: sel.gym, gymName: name, periodLabel: longMonthYear(sel.key), trainerName: data.trainerName, now: Date.now() };
    const blob = await gymStatementPdfBlob(input);
    if (!blob) { setPdf('failed'); return; }
    saveBlob(blob, gymStatementFilename(input));
    setPdf('idle');
  };

  /* A base can be fixed only while it has not started; after that the server answers ARRANGEMENT_STARTED. */
  const canFix = running !== null && running.startsMonth >= thisKey;

  const header = (
    <BizHeader
      className={hasGym ? 'gsh-ph' : undefined}
      title="Gym share"
      subtitle={!hasGym
        ? 'What you earn coaching at a gym, what it owes you, and the statement you send it each month.'
        : <>What you earn coaching at {name}, what they owe you, and the statement you send them each month.</>}
      showPeriod={false}
      primary={!hasGym ? undefined : (
        <span className="gsh-acts">
          {gymName && (
            <button type="button" className="gsh-chip" title={`${gymName} — change or turn off`} onClick={() => openForm({ kind: 'gym' })}>
              <i aria-hidden="true">{gymName.trim().charAt(0).toUpperCase()}</i>
              <span>{gymName}</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
            </button>
          )}
          {running ? (
            <Button variant="primary" disabled={pending} onClick={() => openForm({ kind: 'payout', editing: null })}>
              Record a payout
            </Button>
          ) : (
            <Button variant="primary" disabled={pending || gymName === null} onClick={() => openForm({ kind: 'terms', fixing: null })}>
              Set up pay terms
            </Button>
          )}
        </span>
      )}
    />
  );

  if (!hasGym) {
    return (
      <>
        <TopBar crumb="Business / Gym share" title="Gym share" />
        <main className="main" id="main-content">
          {header}
          <div className="body gsh">
            {message && (
              <p className="msg msg--ok" role="status"><span>{message.text}</span></p>
            )}
            <GymSetupCard hadRecords={hadRecords} onSaved={() => gymSaved('Gym share is on.')} />
          </div>
        </main>
      </>
    );
  }

  /* ── month end: the last closed month, while it is still owed ── */
  const last = byKey.get(lastKey) ?? null;
  const lastStatement = data.monthKey === lastKey ? data.month.statement : null;
  const showEnd = last !== null && last.balance !== null && last.balance > 0 && lastStatement !== null;
  const lastPacks = lastStatement ? lastStatement.newSales + lastStatement.renewals : 0;

  /* ── what the gym owes: every closed month with money left on it, oldest first ── */
  const unpaid = months.filter((m) => !m.soFar && (m.balance ?? 0) > 0);
  const oldest = unpaid[0] ?? null;
  const owe = settlement?.balanceDue ?? 0;
  const lateBy = oldest ? monthsBetween(oldest.month, thisKey) - 1 : 0;

  /* ── the running month ── */
  const runningRow = byKey.get(thisKey) ?? null;
  const runningTerms = termsFor(thisKey, arrangements) ?? running;
  const runningShare = Math.max(0, runningRow?.yourShare ?? (current.stats.floorBilled - current.stats.gymCut));
  const runningSessions = current.statement?.sessionsDelivered ?? current.stats.floorSessions;
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const daysLeft = monthEnd.getDate() - today.getDate();

  /* ── the open statement ── */
  const selRow = byKey.get(sel.key) ?? null;
  const selTerms = termsFor(sel.key, arrangements);
  const earlier = months.filter((m) => m.month < sel.key && !m.soFar && (m.balance ?? 0) > 0);
  const earlierSum = earlier.reduce((s, m) => s + (m.balance ?? 0), 0);
  const sold = sel.gym.shares.filter((s) => s.sold > 0);
  const st = sel.gym.statement;
  const stPacks = st ? st.newSales + st.renewals : sold.reduce((s, r) => s + r.sold, 0);
  const stillMoving = sel.key >= lastKey;
  const message4: StatementMessageInput | null = st ? {
    gymName: name,
    periodLabel: longMonthYear(sel.key),
    statement: st,
    gymShare: sel.gym.stats.gymCut,
    yourShare: Math.max(0, sel.gym.stats.floorBilled - sel.gym.stats.gymCut),
    stillOwed: settlement ? settlement.balanceDue : null,
  } : null;

  const shownPayouts = payouts ? (allPayouts ? payouts : payouts.slice(0, 5)) : [];
  const payoutTotal = payouts?.reduce((s, p) => s + p.amount, 0) ?? 0;

  /* The deal's example: the first live gym pack with a price. */
  const example = packs?.find((p) => p.amount > 0) ?? null;

  /* ── pieces drawn twice: in the desktop's cards, and in the phone's sheets ── */
  const dealTools = (
    <>
      {running && (
        <span className="gsh-card__tools">
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => openForm({ kind: 'terms', fixing: null })}>
            Change terms
          </Button>
          <RowMenu
            label="More for these terms"
            items={[
              ...(canFix ? [{ label: 'Fix these terms', onSelect: () => openForm({ kind: 'terms', fixing: running }), disabled: pending }] : []),
              { label: 'Delete terms…', onSelect: () => setConfirming(running.id), danger: true, disabled: pending },
            ]}
          />
        </span>
      )}
    </>
  );

  const dealInner = (
    <>
      <p className="gsh-deal">
        You keep {pct !== null ? `${pct}%` : 'your part'} of every gym pack
        {running?.baseKind === 'minimum' && <>, and never less than {rupees(running.baseAmount)} a month</>}
        {running?.baseKind === 'basic' && <>, plus {rupees(running.baseAmount)} a month on top</>}.
        {!running && <> No pay terms yet.</>}
      </p>

      {running && confirming === running.id && (
        <div className="gsh-ask" role="group" aria-label="Delete these terms">
          <p>The months they covered fall back to your share only.</p>
          <span className="gsh-ask__b">
            <Button variant="danger" size="sm" disabled={pending} onClick={() => run(() => removeArrangement(running.id), 'Terms deleted.')}>
              Delete them
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>Keep</Button>
          </span>
        </div>
      )}

      {example && (
        <>
          <div className="gsh-split" aria-hidden="true">
            <span className="gsh-split__you" style={{ flexGrow: yourPart(example) || 0.0001 }}>You {rupees(yourPart(example))}</span>
            {example.amount - yourPart(example) > 0 && (
              <span className="gsh-split__gym" style={{ flexGrow: example.amount - yourPart(example) }}>Gym {rupees(example.amount - yourPart(example))}</span>
            )}
          </div>
          <p className="gsh-fine gsh-fine--tight">
            On a {rupees(example.amount)} pack{example.sessions ? ` of ${example.sessions} sessions` : ''}
            {example.sessions ? ` · ${rupees(Math.round(yourPart(example) / example.sessions))} a session to you` : ''}
          </p>
        </>
      )}

      {arrangements.length > 0 && (
        <ul className="gsh-hist">
          {arrangements.slice(-3).map((a) => {
            const isRunning = running?.id === a.id;
            return (
              <li key={a.id}>
                <span className="gsh-hist__when">{spanLabel(a, isRunning)}</span>
                <span className="gsh-hist__what">{termsLine(a)}</span>
                {isRunning && <span className="tag tag--ok gsh-hist__tag">Now</span>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  const stmTools = (
    <>
      <div className="gsh-seg" role="tablist" aria-label="Show the statement as">
        <button type="button" role="tab" aria-selected={tab === 'paper'} onClick={() => setTab('paper')}>Statement</button>
        <button type="button" role="tab" aria-selected={tab === 'wa'} onClick={() => setTab('wa')}>WhatsApp message</button>
      </div>
      <span className="gsh-stm__acts">
        {message4 && (
          <Button
            variant="secondary"
            size="sm"
            icon={<WhatsApp size={15} />}
            href={gymStatementWhatsApp(message4)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Send on WhatsApp
          </Button>
        )}
        <Button variant="secondary" size="sm" disabled={pdf === 'working' || loadingKey !== null} onClick={() => void downloadPdf()}>
          {pdf === 'working' ? 'Making the PDF…' : 'Download PDF'}
        </Button>
      </span>
    </>
  );

  const stmCanvas = (
    <div className="gsh-stm__canvas">
      {monthFailed && (
        <p className="msg msg--err" role="alert"><span>Could not load that month. Try it again.</span></p>
      )}
      {pdf === 'failed' && (
        <p className="msg msg--err" role="alert"><span>This browser could not make the PDF. Try again, or send the statement on WhatsApp.</span></p>
      )}

      {tab === 'wa' ? (
        <div className="gsh-wa">
          {message4 ? (
            <>
              <p className="gsh-wa__b">{gymStatementMessage(message4)}</p>
              <p className="gsh-wa__note">Opens in your WhatsApp to pick the chat. Nothing sends until you press send.</p>
            </>
          ) : (
            <p className="gsh-wa__note">No statement for {longMonth(sel.key)}.</p>
          )}
        </div>
      ) : (
        <article className="gsh-paper" aria-label={`Statement for ${name}, ${longMonthYear(sel.key)}`}>
          {stillMoving && (
            <p className="gsh-paper__draft">
              {selRow?.soFar
                ? <>{longMonth(sel.key)} is still running. These figures move until it closes.</>
                : <>Worked out from your book today. Marking a late session or recording a payout changes it.</>}
            </p>
          )}
          <header className="gsh-paper__hd">
            <div>
              <p className="gsh-paper__k">Trainer statement</p>
              <p className="gsh-paper__t">{longMonthYear(sel.key)}</p>
            </div>
            <div className="gsh-paper__who">
              <b>{data.trainerName ?? 'Your name'}</b>
              <span>to {name}</span>
              <span>As of {dayLong(now)}</span>
            </div>
          </header>

          <div className="gsh-paper__stats">
            <div><b>{st?.clientsCoached ?? '—'}</b><span>client{st?.clientsCoached === 1 ? '' : 's'} coached</span></div>
            <div><b>{st?.sessionsDelivered ?? sel.gym.stats.floorSessions}</b><span>sessions on the floor</span></div>
            <div><b>{stPacks}</b><span>gym pack{stPacks === 1 ? '' : 's'} sold</span></div>
          </div>

          <p className="gsh-paper__k gsh-paper__k--sec">Gym packs sold</p>
          {sold.length === 0 ? (
            <p className="gsh-paper__none">No gym pack sold in {longMonth(sel.key)}.</p>
          ) : (
            <div className="gsh-ptbl__wrap">
              <table className="gsh-ptbl">
                <thead>
                  <tr>
                    <th>Pack</th>
                    <th className="num">Sold</th>
                    <th className="num gsh-ptbl__opt">Billed</th>
                    <th className="num">Gym{pct !== null ? ` ${100 - pct}%` : ''}</th>
                    <th className="num">You{pct !== null ? ` ${pct}%` : ''}</th>
                  </tr>
                </thead>
                <tbody>
                  {sold.map((s) => (
                    <tr key={s.packId ?? 'custom'}>
                      <td>{s.packName}</td>
                      <td className="num">{s.sold}</td>
                      <td className="num gsh-ptbl__opt">{rupees(s.billed)}</td>
                      <td className="num">{rupees(s.gymCut)}</td>
                      <td className="num">{rupees(s.trainerTake)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <dl className="gsh-sum">
            {selRow ? (
              <>
                <div>
                  <dt>Your share{selRow.soFar ? ' so far' : ''}<small>Of what {name} collected for you in {longMonth(sel.key)}</small></dt>
                  <dd>{rupees(Math.max(0, selRow.yourShare))}</dd>
                </div>
                {!selRow.soFar && selTerms?.baseKind === 'minimum' && selRow.owed > Math.max(0, selRow.yourShare) && (
                  <div>
                    <dt>Top-up to the monthly minimum<small>Minimum {rupees(selTerms.baseAmount)} a month</small></dt>
                    <dd>+ {rupees(selRow.owed - Math.max(0, selRow.yourShare))}</dd>
                  </div>
                )}
                {!selRow.soFar && selTerms?.baseKind === 'basic' && (
                  <div>
                    <dt>Basic fee<small>{rupees(selTerms.baseAmount)} a month</small></dt>
                    <dd>+ {rupees(selTerms.baseAmount)}</dd>
                  </div>
                )}
                {selRow.soFar ? (
                  <div className="gsh-sum__note"><dt>Nothing is due until {longMonth(sel.key)} closes.</dt><dd /></div>
                ) : (
                  <>
                    <div className="gsh-sum__b"><dt>Due for {longMonth(sel.key)}</dt><dd>{rupees(selRow.owed)}</dd></div>
                    <div><dt>Paid towards {longMonth(sel.key)}</dt><dd>{selRow.received > 0 ? `− ${rupees(selRow.received)}` : rupees(0)}</dd></div>
                    {earlierSum > 0 && (
                      <div>
                        <dt>Still unpaid from earlier months
                          <small>{earlier.map((m) => `${longMonth(m.month)} ${rupees(m.balance ?? 0)}`).join(' · ')}</small>
                        </dt>
                        <dd>+ {rupees(earlierSum)}</dd>
                      </div>
                    )}
                    <div className="gsh-sum__tot">
                      <dt>Total to pay now</dt>
                      <dd>{rupees(Math.max(0, selRow.balance ?? 0) + earlierSum)}</dd>
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <div>
                  <dt>Your share<small>Of the gym packs sold in {longMonth(sel.key)}</small></dt>
                  <dd>{rupees(Math.max(0, sel.gym.stats.floorBilled - sel.gym.stats.gymCut))}</dd>
                </div>
                <div className="gsh-sum__note">
                  <dt>{settlement === null ? 'Set up pay terms to work out what is due.' : 'Before these pay terms began.'}</dt><dd />
                </div>
              </>
            )}
          </dl>

          <footer className="gsh-paper__ft">
            From {data.trainerName ? `${data.trainerName}’s` : 'your'} records in InclineYou: packs sold, sessions marked done
            and payouts received. A pack counts in the month it was sold; the share counts in the month {name} collected it.
          </footer>
        </article>
      )}
    </div>
  );

  return (
    <>
      <TopBar
        crumb="Business / Gym share"
        title="Gym share"
        subtitle={name}
        titleHref="/business"
        backLabel="Back to Business"
        phoneAction={
          <button type="button" className="gsh-pchip" aria-label={`${name}: change the gym or turn off Gym share`} onClick={() => openForm({ kind: 'gym' })}>
            {name.trim().charAt(0).toUpperCase()}
          </button>
        }
      />
      <main className="main" id="main-content">
        {header}

        <div className="body gsh">
          {message && (
            <p className={message.tone === 'err' ? 'msg msg--err' : 'msg msg--ok'} role={message.tone === 'err' ? 'alert' : 'status'}>
              <span>{message.text}</span>
            </p>
          )}

          {/* ── MONTH END ─────────────────────────────────────────────────────────── */}
          {showEnd && lastStatement && (
            <section className="gsh-end" aria-labelledby="gsh-end-t">
              <div className="gsh-end__id">
                <p className="gsh-end__k">Month end</p>
                <h2 className="gsh-end__t" id="gsh-end-t">
                  {longMonth(lastKey)} is over. Send {name} the statement.
                </h2>
              </div>
              <ul className="gsh-end__list">
                <li>
                  <Tick />
                  <span>
                    {plural(lastStatement.sessionsDelivered, 'session')} marked done for{' '}
                    {plural(lastStatement.clientsCoached, `${name} client`)}
                  </span>
                </li>
                <li>
                  <Tick />
                  <span>
                    {lastPacks === 0
                      ? 'No gym pack sold'
                      : <>{plural(lastPacks, 'gym pack')} sold{lastStatement.renewals > 0 ? `, ${lastStatement.renewals} of them renewed` : ''}</>}
                  </span>
                </li>
                {data.unmarked && data.unmarked.count > 0 ? (
                  <li className="is-warn">
                    <Warn />
                    <span>
                      {plural(data.unmarked.count, 'session')} in {longMonth(lastKey)} still not marked done or missed{' · '}
                      <Link href={`/schedule?view=week&d=${data.unmarked.firstDay ?? `${lastKey}-01`}`}>Review</Link>
                    </span>
                  </li>
                ) : data.unmarked ? (
                  <li><Tick /><span>Every {longMonth(lastKey)} session is marked</span></li>
                ) : null}
              </ul>
              <Button
                variant="primary"
                className="gsh-end__go"
                onClick={() => {
                  if (sel.key !== lastKey) void pick(lastKey);
                  setTab('paper');
                  if (phone) setSheet('stm');
                  else statementRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                Review the {longMonth(lastKey)} statement
              </Button>
            </section>
          )}

          {/* ── THE THREE CARDS ───────────────────────────────────────────────────── */}
          <div className="gsh-top">
            <section className="bov-card gsh-card" aria-labelledby="gsh-owe-t">
              <div className="gsh-card__in">
                <h2 className="gsh-k" id="gsh-owe-t">{gymName ?? 'The gym'} owes you</h2>
                {settlement === null ? (
                  <>
                    <p className="gsh-big gsh-big--quiet">—</p>
                    <p className="gsh-p">
                      Say once what {name} pays you — a minimum, a basic fee, or just your share — and this works out,
                      month by month, what it owes you.
                    </p>
                    <Button variant="secondary" size="sm" disabled={pending || gymName === null} onClick={() => openForm({ kind: 'terms', fixing: null })}>
                      Set up pay terms
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="gsh-big">{rupees(Math.max(0, owe))}</p>
                    {oldest ? (
                      <p className="gsh-late">
                        oldest is {longMonth(oldest.month)}{lateBy > 0 ? `, ${plural(lateBy, 'month')} late` : ', just closed'}
                      </p>
                    ) : (
                      <p className="gsh-p">{owe < 0 ? `Paid ${rupees(owe)} ahead.` : 'Nothing owed for the months that have closed.'}</p>
                    )}
                    {unpaid.length > 0 && (
                      <>
                        <div className="gsh-stack" role="img" aria-label={unpaid.map((m) => `${longMonth(m.month)} ${rupees(m.balance ?? 0)}`).join(', ')}>
                          {unpaid.map((m, i) => (
                            <i key={m.month} className={`gsh-stack__${Math.min(i, 2)}`} style={{ flexGrow: m.balance ?? 0 }} />
                          ))}
                        </div>
                        <ul className="gsh-key">
                          {unpaid.slice(0, 3).map((m, i) => {
                            const t = termsFor(m.month, arrangements);
                            const lifted = t?.baseKind === 'minimum' && m.owed > Math.max(0, m.yourShare);
                            return (
                              <li key={m.month}>
                                <i className={`gsh-stack__${Math.min(i, 2)}`} aria-hidden="true" />
                                <span>
                                  <b>{longMonth(m.month)}</b>
                                  {' · '}
                                  {m.received > 0
                                    ? `${rupees(m.received)} of ${rupees(m.owed)} paid`
                                    : lifted ? `minimum, your share was ${rupees(Math.max(0, m.yourShare))}` : `${rupees(m.owed)} due`}
                                </span>
                                <b className="gsh-key__v">{rupees(m.balance ?? 0)}</b>
                              </li>
                            );
                          })}
                          {unpaid.length > 3 && <li className="gsh-key__more">and {plural(unpaid.length - 3, 'earlier month')}</li>}
                        </ul>
                      </>
                    )}
                    <p className="gsh-fine">Counts closed months only. Payouts go to the oldest month first.</p>
                  </>
                )}
              </div>
            </section>

            <section className="bov-card gsh-card gsh-card--deal" aria-labelledby="gsh-deal-t">
              <div className="gsh-card__in">
                <div className="gsh-card__hd">
                  <h2 className="gsh-k" id="gsh-deal-t">Your deal with {name}</h2>
                  {dealTools}
                </div>
                {dealInner}
              </div>
            </section>

            <section className="bov-card gsh-card gsh-card--now" aria-labelledby="gsh-now-t">
              <div className="gsh-card__in">
                <h2 className="gsh-k" id="gsh-now-t">
                  {longMonth(thisKey)} so far · {daysLeft === 0 ? 'last day' : `${plural(daysLeft, 'day')} to go`}
                </h2>
                <div className="gsh-now">
                  <div>
                    <p className="gsh-num">{rupees(runningShare)}</p>
                    <p className="gsh-fine gsh-fine--tight">your {pct !== null ? `${pct}% ` : ''}share</p>
                  </div>
                  <div>
                    <p className="gsh-num">{runningSessions}</p>
                    <p className="gsh-fine gsh-fine--tight">
                      session{runningSessions === 1 ? '' : 's'}
                      {current.statement ? ` · ${plural(current.statement.clientsCoached, 'client')}` : ''}
                    </p>
                  </div>
                </div>
                {runningTerms?.baseKind === 'minimum' && runningTerms.baseAmount > 0 && (
                  <>
                    <div className="gsh-bar" aria-hidden="true">
                      <i style={{ width: `${Math.min(100, (runningShare / runningTerms.baseAmount) * 100)}%` }} />
                    </div>
                    <p className="gsh-ends">
                      <span>{rupees(runningShare)} share</span>
                      <span>{rupees(runningTerms.baseAmount)} minimum</span>
                    </p>
                  </>
                )}
                <p className="gsh-box">
                  {current.stats.floorBilled === 0 ? 'No gym packs sold yet. ' : ''}
                  {runningTerms?.baseKind === 'minimum'
                    ? (runningShare >= runningTerms.baseAmount
                        ? <>Your share is past the minimum, so {longMonth(thisKey)} pays your share.</>
                        : <>If nothing {current.stats.floorBilled === 0 ? '' : 'more '}sells, the minimum still gives you <b>{rupees(runningTerms.baseAmount)}</b> for {longMonth(thisKey)}.</>)
                    : runningTerms?.baseKind === 'basic'
                      ? <>The <b>{rupees(runningTerms.baseAmount)}</b> basic fee comes on top of your share.</>
                      : <>Your share is what {name} collects for you this month. It is owed once {longMonth(thisKey)} closes.</>}
                </p>
              </div>
            </section>
          </div>

          {/* ── THE PHONE'S PAIR: the deal and the running month, side by side; the deal opens as a screen ── */}
          <div className="gsh-duo">
            <button type="button" className="bov-card gsh-duo__c gsh-duo__c--btn" onClick={() => setSheet('deal')} aria-label={`Your deal with ${name}: see it or change the terms`}>
              <span className="gsh-k">Your deal</span>
              <b className="gsh-duo__n">{running ? (pct !== null ? `${pct}%` : 'Your part') : 'None yet'}</b>
              <span className="gsh-duo__p">
                {!running
                  ? 'Set up pay terms to work out what the gym owes you.'
                  : <>
                      of each gym pack
                      {running.baseKind === 'minimum' && <>, never less than <b>{rupees(running.baseAmount)}</b> a month</>}
                      {running.baseKind === 'basic' && <>, plus <b>{rupees(running.baseAmount)}</b> a month</>}
                    </>}
              </span>
              {example && (
                <span className="gsh-bar gsh-bar--acc gsh-duo__bar" aria-hidden="true">
                  <i style={{ width: `${example.amount > 0 ? Math.min(100, (yourPart(example) / example.amount) * 100) : 0}%` }} />
                </span>
              )}
            </button>
            <section className="bov-card gsh-duo__c" aria-label={`${longMonth(thisKey)} so far`}>
              <span className="gsh-k">{longMonth(thisKey)} so far</span>
              <b className="gsh-duo__n">{rupees(runningShare)}</b>
              <span className="gsh-duo__p">
                {plural(runningSessions, 'session')} · {current.stats.floorBilled === 0 ? 'no packs yet' : plural(current.statement ? current.statement.newSales + current.statement.renewals : 0, 'pack')}.
                {runningTerms?.baseKind === 'minimum' && runningShare < runningTerms.baseAmount && <> Minimum gives you {rupees(runningTerms.baseAmount)}.</>}
              </span>
              {runningTerms?.baseKind === 'minimum' && runningTerms.baseAmount > 0 && (
                <span className="gsh-bar gsh-bar--acc gsh-duo__bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(1.5, Math.min(100, (runningShare / runningTerms.baseAmount) * 100))}%` }} />
                </span>
              )}
            </section>
          </div>

          {/* ── MONTH BY MONTH + THE STATEMENT ───────────────────────────────────── */}
          <div className="gsh-mid">
            <section className="bov-card gsh-months" aria-labelledby="gsh-mo-t">
              <div className="bov-card__hd">
                <div>
                  <h2 className="bov-card__t" id="gsh-mo-t"><span className="gsh-dsk">Month by month</span><span className="gsh-mob">Statements</span></h2>
                  <p className="bov-card__sub"><span className="gsh-dsk">Pick a month to see its statement.</span><span className="gsh-mob">Tap a month to see and send it.</span></p>
                </div>
              </div>
              {months.length === 0 ? (
                <p className="bov-att__none">
                  {settlement === null ? 'Set up pay terms and every month since they began is listed here.' : 'No months yet.'}
                </p>
              ) : (
                <ul className="gsh-mo">
                  {[...months].reverse().map((m) => {
                    const t = termsFor(m.month, arrangements);
                    const share = Math.max(0, m.yourShare);
                    const tag = m.soFar
                      ? { tone: 'info', text: 'In progress' }
                      : (m.balance ?? 0) <= 0
                        ? { tone: 'ok', text: 'Paid' }
                        : m.received > 0
                          ? { tone: 'warn', text: 'Part paid' }
                          : m.month === lastKey
                            ? { tone: 'acc', text: 'To send' }
                            : { tone: 'warn', text: 'Unpaid' };
                    const fill = m.soFar
                      ? (t?.baseKind === 'minimum' && t.baseAmount > 0 ? share / t.baseAmount : 0)
                      : m.owed > 0 ? m.received / m.owed : 1;
                    const on = m.month === sel.key;
                    return (
                      <li key={m.month}>
                        <button
                          type="button"
                          className={`gsh-mo__r${on ? ' is-on' : ''}`}
                          aria-pressed={on}
                          aria-busy={loadingKey === m.month || undefined}
                          onClick={() => {
                            void pick(m.month);
                            if (phone) { setTab('paper'); setSheet('stm'); }
                          }}
                        >
                          <span className="gsh-mo__top">
                            <b>{longMonthYear(m.month)}</b>
                            <span className={`tag tag--${tag.tone}`}>{tag.text}</span>
                          </span>
                          <span className="gsh-mo__mid">
                            <span className={`gsh-bar gsh-bar--${tag.tone}`} aria-hidden="true">
                              <i style={{ width: `${Math.min(100, Math.max(0, fill * 100))}%` }} />
                            </span>
                            <span className="gsh-mo__amt">
                              {m.soFar
                                ? <>{rupees(share)} so far</>
                                : m.received === 0 && (m.balance ?? 0) > 0
                                  ? <>{rupees(m.owed)} due</>
                                  : <>{rupees(m.received)} / {rupees(m.owed)}</>}
                            </span>
                          </span>
                          <span className="gsh-mo__sub">
                            {m.soFar
                              ? `${plural(m.clients, 'client')} · closes ${monthEnd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                              : t?.baseKind === 'minimum' && m.owed > share
                                ? `Share ${rupees(share)} · minimum lifts it to ${rupees(m.owed)}`
                                : t?.baseKind === 'basic'
                                  ? `Share ${rupees(share)} + ${rupees(t.baseAmount)} basic fee`
                                  : `Share ${rupees(share)}`}
                          </span>
                          <svg className="gsh-mo__go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {history.lifetime?.since && (
                <p className="gsh-months__foot">
                  Since {longMonth(history.lifetime.since)}: {plural(history.lifetime.sales, 'gym pack')} · {rupees(history.lifetime.billed)} billed ·{' '}
                  {rupees(history.lifetime.yours)} <span className="gsh-dsk">your share · {rupees(history.lifetime.gymCut)} the gym&rsquo;s</span><span className="gsh-mob">yours</span>
                </p>
              )}
            </section>

            <section ref={statementRef} className="bov-card gsh-stm" aria-labelledby="gsh-stm-t" aria-busy={loadingKey !== null}>
              <div className="bov-card__hd gsh-stm__hd">
                <h2 className="bov-card__t" id="gsh-stm-t">{longMonthYear(sel.key)} statement</h2>
                {stmTools}
              </div>

              {stmCanvas}
            </section>
          </div>

          {/* ── PAYOUTS + PACKS ──────────────────────────────────────────────────── */}
          <div className="gsh-bot">
            <section className="bov-card" aria-labelledby="gsh-po-t">
              <div className="bov-card__hd">
                <h2 className="bov-card__t" id="gsh-po-t">Payouts<span className="gsh-dsk"> from {name}</span></h2>
                {payouts && payouts.length > 0 && (
                  <span className="gsh-hd-note">{plural(payouts.length, 'payout')} · {rupees(payoutTotal)}</span>
                )}
              </div>
              {payouts === null ? (
                <p className="bov-att__none">Could not load the payouts. Reload to try again.</p>
              ) : payouts.length === 0 ? (
                <p className="bov-att__none">
                  {running ? `Nothing recorded yet. When ${name} pays you, record it and what it owes moves at once.` : 'Set up pay terms first: a payout is kept against them.'}
                </p>
              ) : (
                <>
                  <ul className="gsh-po">
                    {shownPayouts.map((p) => {
                      const d = new Date(p.receivedAt);
                      const parts = poured?.get(p.id) ?? null;
                      return (
                        <li key={p.id} className="gsh-po__r">
                          <span className="gsh-po__d" aria-hidden="true">
                            <b>{d.getDate()}</b>
                            <span>{d.toLocaleDateString('en-IN', { month: 'short' })}</span>
                          </span>
                          <span className="gsh-po__main">
                            <b className="gsh-po__amt">{rupees(p.amount)}</b>
                            <span className="gsh-po__sub">
                              <span className="vh">{dayLong(p.receivedAt)} · </span>
                              {[p.method && METHOD_LABEL[p.method], p.reference, p.note && `“${p.note}”`].filter(Boolean).join(' · ') || 'No details'}
                            </span>
                          </span>
                          {parts && parts.length > 0 && (
                            <span className="gsh-po__tags">
                              {parts.map((x) => (
                                <span key={x.month} className={`tag ${x.full ? 'tag--ok' : 'tag--warn'}`}>
                                  {byKey.get(x.month)?.soFar
                                    ? `Ahead · ${rupees(x.amount)}`
                                    : x.full ? `${longMonth(x.month)} in full` : `${longMonth(x.month)} · ${rupees(x.amount)}`}
                                </span>
                              ))}
                            </span>
                          )}
                          {confirming === p.id ? (
                            <span className="gsh-po__ask">
                              <span>What {name} owes moves back.</span>
                              <Button variant="danger" size="sm" disabled={pending} onClick={() => run(() => removePayout(p.id), 'Payout deleted.')}>Delete it</Button>
                              <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>Keep</Button>
                            </span>
                          ) : (
                            <RowMenu
                              label={`More for the ${rupees(p.amount)} payout`}
                              items={[
                                { label: 'Edit payout', onSelect: () => openForm({ kind: 'payout', editing: p }), disabled: pending },
                                { label: 'Delete payout…', onSelect: () => setConfirming(p.id), danger: true, disabled: pending },
                              ]}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {payouts.length > 5 && (
                    <p className="gsh-card__foot">
                      <button type="button" className="bov-link gsh-linkbtn" onClick={() => setAllPayouts((v) => !v)}>
                        {allPayouts ? 'Show the latest five' : `Show all ${payouts.length}`}
                      </button>
                    </p>
                  )}
                </>
              )}
            </section>

            <section className="bov-card" aria-labelledby="gsh-pk-t">
              <div className="bov-card__hd">
                <h2 className="bov-card__t" id="gsh-pk-t">Gym packs and the split</h2>
                <Link className="bov-link" href="/business/packages?list=gym">Edit<span className="gsh-dsk"> gym packs</span></Link>
              </div>
              {packs === null ? (
                <p className="bov-att__none">Could not load the gym price list. Reload to try again.</p>
              ) : packs.length === 0 ? (
                <p className="bov-att__none">
                  No gym packs yet. Add what {name}&rsquo;s counter charges, with your part of each, on the{' '}
                  <Link href="/business/packages?list=gym">packages page</Link>.
                </p>
              ) : (
                <ul className="gsh-pk">
                  {packs.map((p) => {
                    const you = yourPart(p);
                    const gym = p.amount - you;
                    return (
                      <li key={p.id} className="gsh-pk__r">
                        <span className="gsh-pk__top">
                          <b>{p.name}</b>
                          <b className="gsh-pk__price">{rupees(p.amount)}</b>
                        </span>
                        <span className="gsh-pk__bar" aria-hidden="true">
                          <i className="gsh-pk__you" style={{ flexGrow: you || 0.0001 }} />
                          {gym > 0 && <i className="gsh-pk__gym" style={{ flexGrow: gym }} />}
                        </span>
                        <span className="gsh-pk__sub">
                          <span>
                            You <b>{rupees(you)}</b> · Gym <b>{rupees(gym)}</b>
                            {p.sessions ? <span className="gsh-dsk"> · {rupees(Math.round(you / p.sessions))} a session to you</span> : null}
                          </span>
                          <span className="gsh-pk__sold">{p.sold === 0 ? 'None sold yet' : `${p.sold} sold`}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="gsh-card__foot gsh-fine">
                A pack counts in the month it was sold.{' '}
                {running?.baseKind === 'minimum' ? 'The minimum tops up a month only after it closes.' : 'A month is owed once it closes.'}
              </p>
            </section>
          </div>

          {/* The phone's one verb, pinned above the tab bar (the desk's is in the header). */}
          <div className="gsh-foot">
            {running ? (
              <Button variant="secondary" disabled={pending} onClick={() => openForm({ kind: 'payout', editing: null })}>
                <span aria-hidden="true">+</span> Record a payout
              </Button>
            ) : (
              <Button variant="secondary" disabled={pending} onClick={() => openForm({ kind: 'terms', fixing: null })}>
                Set up pay terms
              </Button>
            )}
          </div>
        </div>
      </main>

      {phone && sheet === 'deal' && (
        <ScreenSheet className="gsh-sheet" title={`Your deal with ${name}`} backLabel="Back to Gym share" onBack={() => { setSheet(null); setConfirming(null); }}>
          <section className="bov-card gsh-card gsh-sheet__card">
            <div className="gsh-card__in">
              {running && <div className="gsh-sheet__tools">{dealTools}</div>}
              {dealInner}
            </div>
          </section>
        </ScreenSheet>
      )}
      {phone && sheet === 'stm' && (
        <ScreenSheet className="gsh-sheet" title={`${longMonthYear(sel.key)} statement`} backLabel="Back to Gym share" onBack={() => setSheet(null)}>
          <div className="gsh-stm gsh-stm--sheet" aria-busy={loadingKey !== null}>
            <div className="gsh-stm__hd">{stmTools}</div>
            {stmCanvas}
          </div>
        </ScreenSheet>
      )}

      {form?.kind === 'terms' && (
        <TermsPanel
          key={form.fixing?.id ?? 'new'}
          fixing={form.fixing}
          current={running}
          pct={pct}
          defaultMonth={thisKey}
          gym={name}
          pending={pending}
          error={panelError}
          onClose={() => { setForm(null); setPanelError(null); }}
          onSave={(v) =>
            form.fixing
              ? run(() => fixArrangement(form.fixing!.id, v.baseKind === form.fixing!.baseKind && v.baseAmount === form.fixing!.baseAmount
                  ? { note: v.note }
                  : { baseKind: v.baseKind as Kind, baseAmount: v.baseAmount, note: v.note }), 'Terms fixed.')
              : run(() => setArrangement({ id: v.id, baseKind: v.baseKind, baseAmount: v.baseAmount, startsMonth: v.startsMonth, note: v.note }),
                  settlement === null ? 'Pay terms saved.' : 'New terms saved.')
          }
        />
      )}
      {form?.kind === 'gym' && (
        <GymPane
          saved={data.gym}
          owed={Math.max(0, settlement?.balanceDue ?? 0)}
          terms={running !== null}
          onClose={() => setForm(null)}
          onSaved={gymSaved}
        />
      )}
      {form?.kind === 'payout' && (
        <PayoutPanel
          key={form.editing?.id ?? 'new'}
          editing={form.editing}
          now={now}
          gym={name}
          owing={unpaid.map((m) => ({ month: m.month, balance: m.balance ?? 0 }))}
          pending={pending}
          error={panelError}
          onClose={() => { setForm(null); setPanelError(null); }}
          onSave={(v, id) =>
            form.editing
              ? run(() => fixPayout(form.editing!.id, v), 'Payout corrected.')
              : run(() => recordPayout({ ...v, id }), 'Payout recorded.')
          }
        />
      )}
    </>
  );
}

function Tick() {
  return (
    <svg className="gsh-end__ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" opacity=".2" /><path d="m7.5 12.5 3 3 6-6.5" />
    </svg>
  );
}

function Warn() {
  return (
    <svg className="gsh-end__ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" opacity=".22" /><path d="M12 7.5v5.5" /><path d="M12 16.5h.01" />
    </svg>
  );
}
