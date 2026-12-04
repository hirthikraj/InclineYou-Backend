'use client';

import Link from 'next/link';
import { useState } from 'react';

import { NudgeButton } from '@/components/nudge/NudgeButton';
import type { ReportsStart } from '@/lib/business/api';
import {
  driftList,
  emptiestPart,
  fullestPart,
  hourLabel,
  lowestPerSession,
  perSession,
  sourceLabel,
  weekGrid,
  WEEKDAY_PLURAL,
  WEEKDAY_SHORT,
  type DriftReason,
} from '@/lib/business/insights';
import { changePercent, windowStart, type PracticeReport } from '@/lib/business/report';
import { rupees, rupeesShort } from '@/lib/today/time';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Tag, type TagTone } from '@/web-components/ui/Tag';

/**
 * REPORTS — redrawn from the reference (4 Dec 2026): *how the business is doing, and what to do next*.
 *
 * Five figures, then **Worth doing this week** — up to three things the book says are worth an hour, each with the
 * one link that does it — then the cards, two to a row, each answering one question: money by month · money still
 * to come · keeping clients · where new clients come from · how full the week is · sessions kept and missed · who the
 * income comes from. The chips under the title jump to them.
 *
 * ── EVERY FIGURE IS THE BOOK'S ──────────────────────────────────────────────────────────────────────────────────
 *
 * The reference marked three of its cards *sample data*. None is here: each card reads the practice report (whose
 * 4 Dec fields carry the week, attendance, packs that ended, lead sources and every client) or the live reads beside
 * it, and a card whose facts the server did not send is not drawn. Two things the reference drew have no fact behind
 * them and are left out rather than imitated — a *late* cancel (no time of cancelling is stored, so cancels are
 * *cancelled by the client*, at any time) and *are clients getting results* (no store says whether a goal improved).
 *
 * ── WINDOWS ─────────────────────────────────────────────────────────────────────────────────────────────────────
 *
 * Money and clients run from the practice's first month (at most twelve back, at least six drawn); renewals and
 * attendance are the last 90 days; the week is the last four whole weeks. Each card says its own.
 */

export const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const first = (name: string) => name.split(/\s+/)[0] || name;

/** `₹72.6k` — one decimal under a lakh, so two bars a thousand apart do not read the same. */
function shortish(n: number): string {
  const a = Math.round(Math.abs(n));
  if (a >= 1_000 && a < 100_000) return `₹${(a / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return rupeesShort(a);
}

function growth(p: number): string {
  if (p >= 200) {
    const x = 1 + p / 100;
    return `${x >= 10 ? Math.round(x) : x.toFixed(1).replace(/\.0$/, '')}×`;
  }
  return `${p > 0 ? '+' : '−'}${Math.abs(p)}%`;
}

function Seg<T extends string>({ value, options, onChange, label }: {
  value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="rpx-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

function Card({ id, title, sub, aside, children, className }: {
  id?: string; title: string; sub?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  const t = id ? `${id}-t` : undefined;
  return (
    <section className={`bov-card rpx-card${className ? ` ${className}` : ''}`} id={id} aria-labelledby={t}>
      <div className="rpx-card__hd">
        <div className="rpx-card__ti">
          <h2 className="bov-card__t" id={t}>{title}</h2>
          {sub && <p className="bov-card__sub">{sub}</p>}
        </div>
        {aside}
      </div>
      <div className="rpx-card__bd">{children}</div>
    </section>
  );
}

const Note = ({ tone = 'ok', children }: { tone?: 'ok' | 'warn'; children: React.ReactNode }) => (
  <p className={`rpx-note rpx-note--${tone}`}>{children}</p>
);

export function ReportsBoard({ report, start }: { report: PracticeReport; start: ReportsStart }) {
  const { practice, now } = start;
  const [moneyView, setMoneyView] = useState<'take' | 'sessions'>('take');
  const [incomeView, setIncomeView] = useState<'most' | 'least'>('most');
  const [allClients, setAllClients] = useState(false);

  if (report.isEmpty) {
    return (
      <EmptyState
        title="Nothing to report yet"
        body="These figures are built out of delivered sessions and collected payments. Mark a session done or record a payment and the report fills in from there. Nothing here is typed in by hand, so there is nothing to set up."
        action={<Button href="/today" variant="primary" style={{ marginTop: 16 }}>Go to today</Button>}
        style={{ marginTop: 64 }}
      />
    );
  }

  /* The window opens at the first month with money or sessions in it, never narrower than six months. */
  const lo = windowStart(report);
  const months = report.months.slice(lo);
  const rows = practice.months.slice(lo);
  const sinceShort = MONTH_LONG[months[0].month - 1];
  const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);

  const h = report.headline;
  const ps = practice.clients ? perSession(practice.clients) : null;
  const cur = months[months.length - 1];
  const prev = months[months.length - 2];
  const activeCur = report.active[report.active.length - 1];
  const activePrev = report.active[report.active.length - 2];
  const net = sum(report.joined.slice(lo)) - sum(report.archived.slice(lo));
  const ends = practice.packEndings;
  const att = practice.attendance;
  const settled = att ? att.kept + att.noShows + att.clientCancelled : 0;

  const drift = driftList({ owed: start.owed, renewals: start.renewals, clients: start.clients, now });
  const low = practice.clients ? lowestPerSession(practice.clients, ps?.own ?? ps?.all ?? null) : null;
  const grid = practice.week ? weekGrid(practice.week, start.hours) : null;
  const spw = h.sessionsPerClientWeek && h.sessionsPerClientWeek >= 1 ? Math.round(h.sessionsPerClientWeek) : 2;
  const emptyPart = grid && start.hours ? emptiestPart(grid) : null;
  const fullPart = grid && start.hours ? fullestPart(grid) : null;
  const emptyPerWeek = grid && start.hours ? grid.emptyHours.length : 0;
  const moreClients = Math.floor(emptyPerWeek / spw);
  const owedOwn = (start.owed ?? []).filter((o) => !o.gym);
  const owedLate = owedOwn.filter((o) => o.daysLate > 0);

  /* ── worth doing this week ── */
  const todo: { key: string; title: string; body: string; href: string; cta: string }[] = [];
  const ending = start.renewals ?? [];
  if (ending.length > 0) {
    todo.push({
      key: 'ending',
      title: ending.length === 1 ? `${first(ending[0].clientName)}’s pack is ending soon` : `${ending.length} packs are ending soon`,
      body: 'Talk to each client before their last session. A renewal costs you nothing to win; a new client does.',
      href: '#rpx-keep', cta: ending.length === 1 ? 'See it' : 'See who',
    });
  }
  if (owedLate.length > 0) {
    const total = sum(owedLate.map((o) => o.total));
    todo.push({
      key: 'owed',
      title: `${rupees(total)} is late from ${plural(owedLate.length, 'client')}`,
      body: `The longest is ${first(owedLate[0].clientName)}, ${plural(owedLate[0].daysLate, 'day')} past due. A reminder carries your UPI ID.`,
      href: '/business/payments', cta: 'Open Payments',
    });
  }
  if (low && ps) {
    const avg = ps.own ?? ps.all ?? 0;
    todo.push({
      key: 'low',
      title: `${first(low.name)} earns you the least per session`,
      body: `${rupees(low.per)} a session against your ${rupees(avg)} average. Offer a bigger pack at renewal, or a small price rise.`,
      href: `/clients/${low.clientId}/payments`, cta: `Open ${first(low.name)}`,
    });
  }
  if (emptyPart && moreClients >= 1) {
    const word = emptyPart.part === 'mornings' ? 'morning' : emptyPart.part === 'afternoons' ? 'afternoon' : 'evening';
    todo.push({
      key: 'empty',
      title: `Your ${emptyPart.part} after ${hourLabel(emptyPart.from)} are empty`,
      body: `${plural(emptyPart.hours, 'working hour')} a week had nothing booked in the last four weeks: room for about ${plural(moreClients, 'more client')}. A ${word}-only pack at a lower price could fill them.`,
      href: '/business/packages', cta: 'Make a pack',
    });
  }

  /* ── money by month ── */
  const take = rows.map((r) => r.takeHome);
  const gymPart = rows.map((r) => r.takeHomeGym ?? 0);
  const sessionsSeries = rows.map((r) => r.delivered);
  const hasGymMoney = sum(gymPart) > 0;
  const series = moneyView === 'take' ? take : sessionsSeries;
  const max = Math.max(1, ...series);
  const whole = months.map((m, i) => ({ m, i })).filter(({ m }) => !m.isCurrent);
  const bestW = whole.reduce<{ m: typeof months[number]; i: number } | null>((b, x) => (b === null || series[x.i] > series[b.i] ? x : b), null);
  let moneyNote: React.ReactNode = null;
  if (bestW && series[bestW.i] > 0) {
    const before = bestW.i > 0 ? series[bestW.i - 1] : 0;
    const ch = changePercent(series[bestW.i], before);
    const joinedThen = rows[bestW.i]?.newClients ?? 0;
    moneyNote = moneyView === 'take'
      ? <>{MONTH_LONG[bestW.m.month - 1]} was your best month: {rupees(series[bestW.i])}{ch !== null && bestW.i > 0 ? `, ${growth(ch)} on ${MONTH_LONG[months[bestW.i - 1].month - 1]}` : ''}.{joinedThen > 0 ? ` ${plural(joinedThen, 'new client')} started that month.` : ''}</>
      : <>{MONTH_LONG[bestW.m.month - 1]} was your busiest month: {plural(series[bestW.i], 'session')} delivered{ch !== null && bestW.i > 0 ? `, ${growth(ch)} on ${MONTH_LONG[months[bestW.i - 1].month - 1]}` : ''}.</>;
  }

  /* ── money still to come ── */
  const owedTotal = sum(owedOwn.map((o) => o.total));
  const gym = start.gym;
  const gymDue = gym && gym.balanceDue > 0 ? gym.balanceDue : 0;
  const runningDue = gym?.running && gym.running.owed > 0 ? gym.running.owed : 0;
  const comes = owedTotal + gymDue + runningDue;
  const monthName = (key: string) => MONTH_LONG[Number(key.slice(5, 7)) - 1];

  /* ── income by client ── */
  const clients = practice.clients ?? practice.topClients.map((c) => ({ ...c, gym: false }));
  const income = sum(clients.map((c) => c.yours));
  const byMost = [...clients].sort((a, b) => b.yours - a.yours || b.sessions - a.sessions);
  const byLeast = clients.filter((c) => c.sessions > 0).sort((a, b) => a.yours / a.sessions - b.yours / b.sessions);
  const ranked = incomeView === 'most' ? byMost : byLeast;
  const shown = allClients ? ranked : ranked.slice(0, 8);
  const top3 = byMost.slice(0, 3);
  const top3Share = pct(sum(top3.map((c) => c.yours)), income);
  const wholeMonths = Math.max(1, months.filter((m) => !m.isCurrent).length);
  const topMonthly = top3.length ? Math.round(sum(top3.map((c) => c.yours)) / top3.length / wholeMonths) : 0;
  const paying = clients.filter((c) => c.yours > 0);
  const topYours = Math.max(1, ...clients.map((c) => c.yours));

  const chips = [
    { href: '#rpx-money', label: 'Money' },
    ends || start.clients ? { href: '#rpx-keep', label: 'Keeping clients' } : null,
    practice.sources ? { href: '#rpx-new', label: 'New clients' } : null,
    grid ? { href: '#rpx-week', label: 'Your week' } : null,
    att ? { href: '#rpx-att', label: 'Attendance' } : null,
    clients.length ? { href: '#rpx-income', label: 'Income by client' } : null,
  ].filter(Boolean) as { href: string; label: string }[];

  return (
    <div className="rpx">
      <nav className="rpx-jump" aria-label="Sections of this report">
        {chips.map((c) => <a key={c.href} href={c.href}>{c.label}</a>)}
      </nav>

      {/* ── the five figures ── */}
      <div className="rpx-stats">
        <div className="rpx-stat">
          <p className="rpx-stat__k">Take-home · last 3 months</p>
          <p className="rpx-stat__v">{rupees(h.earned)}</p>
          {(() => {
            const ch = changePercent(h.earned, h.earnedPrev);
            return ch === null
              ? <p className="rpx-stat__d">No comparable 3 months before</p>
              : <><p className={`rpx-stat__d${ch > 0 ? ' rpx-stat__d--up' : ''}`}>{growth(ch)} on the 3 months before</p><p className="rpx-stat__f">{rupees(h.earnedPrev)} before</p></>;
          })()}
        </div>
        {ps && ps.all !== null && (
          <div className="rpx-stat">
            <p className="rpx-stat__k">You earn per session</p>
            <p className="rpx-stat__v">{rupees(ps.all)}</p>
            <p className="rpx-stat__d">{ps.gym !== null && ps.own !== null ? `Own clients ${rupees(ps.own)} · gym ${rupees(ps.gym)}` : `Since ${sinceShort}`}</p>
            <p className="rpx-stat__f">Take-home ÷ {plural(ps.sessions, 'session')}</p>
          </div>
        )}
        <div className="rpx-stat">
          <p className="rpx-stat__k">Clients training</p>
          <p className="rpx-stat__v">{prev ? activePrev : activeCur}</p>
          <p className="rpx-stat__d">{prev ? `In ${MONTH_LONG[prev.month - 1]} · ${activeCur} so far in ${cur.label}` : 'So far this month'}</p>
          <p className="rpx-stat__f">{net === 0 ? `No net change since ${sinceShort}` : `${net > 0 ? '+' : '−'}${Math.abs(net)} net since ${sinceShort}`}</p>
        </div>
        {ends && (
          <div className="rpx-stat">
            <p className="rpx-stat__k">Packs renewed</p>
            <p className="rpx-stat__v">{ends.ended > 0 ? `${pct(ends.renewed, ends.ended)}%` : '—'}</p>
            <p className="rpx-stat__d">{ends.ended > 0 ? `${ends.renewed} of ${ends.ended} that ended` : 'No pack ended'}</p>
            <p className="rpx-stat__f">Last {ends.days} days</p>
          </div>
        )}
        {att && (
          <div className={`rpx-stat${settled > 0 && pct(att.kept, settled) < 70 ? ' rpx-stat--warn' : ''}`}>
            <p className="rpx-stat__k">Sessions kept</p>
            <p className="rpx-stat__v">{settled > 0 ? `${pct(att.kept, settled)}%` : '—'}</p>
            <p className="rpx-stat__d">{settled > 0 ? `${att.kept} of ${settled}` : 'Nothing has happened yet'}</p>
            <p className="rpx-stat__f">Last {att.days} days</p>
          </div>
        )}
      </div>

      {/* ── worth doing this week ── */}
      {todo.length > 0 && (
        <section className="rpx-todo" aria-labelledby="rpx-todo-t">
          <h2 className="rpx-todo__k" id="rpx-todo-t">Worth doing this week</h2>
          <ul className="rpx-todo__l">
            {todo.slice(0, 3).map((t) => (
              <li key={t.key} className="rpx-todo__c">
                <h3 className="rpx-todo__t">{t.title}</h3>
                <p className="rpx-todo__b">{t.body}</p>
                <Link className="rpx-todo__a" href={t.href}>{t.cta} →</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ── money ── */}
      <div className="rpx-row rpx-row--wide">
        <Card
          id="rpx-money"
          title="Money, month by month"
          sub={moneyView === 'take'
            ? `What landed in your account each month${hasGymMoney ? ', after the gym’s cut' : ''}.`
            : 'Sessions delivered each month, ticked in the diary or logged.'}
          aside={<Seg label="Show" value={moneyView} onChange={setMoneyView} options={[{ id: 'take', label: 'Take-home' }, { id: 'sessions', label: 'Sessions' }]} />}
        >
          <div className="rpx-bars" role="img" aria-label={months.map((m, i) => `${m.label}${m.isCurrent ? ' so far' : ''}: ${moneyView === 'take' ? rupees(series[i]) : series[i]}`).join(', ')}>
            {months.map((m, i) => {
              const v = series[i];
              const g = moneyView === 'take' ? Math.min(v, gymPart[i]) : 0;
              return (
                <div key={`${m.year}-${m.month}`} className={`rpx-bars__col${m.isCurrent ? ' is-now' : ''}`}>
                  <span className="rpx-bars__v">{v > 0 ? (moneyView === 'take' ? shortish(v) : v) : '–'}</span>
                  <span className="rpx-bars__bar" style={{ height: `${v > 0 ? Math.max(2, (v / max) * 100) : 0}%` }}>
                    {g > 0 && <i className="rpx-bars__gym" style={{ height: `${(g / v) * 100}%` }} />}
                  </span>
                  <span className="rpx-bars__x">{m.label}{m.isCurrent ? ' so far' : ''}</span>
                </div>
              );
            })}
          </div>
          <ul className="rpx-key">
            <li><i className="rpx-key__own" />{moneyView === 'take' ? (hasGymMoney ? 'Your own clients' : 'Take-home') : 'Sessions'}</li>
            {moneyView === 'take' && hasGymMoney && <li><i className="rpx-key__gym" />Paid through {gym?.name ?? 'the gym'}</li>}
            <li><i className="rpx-key__now" />Month so far</li>
          </ul>
          {moneyNote && <Note>{moneyNote}</Note>}
        </Card>

        <Card id="rpx-come" title="Money still to come" sub="Billed or owed, not in your account yet.">
          <ul className="rpx-due">
            <li className="rpx-due__r rpx-due__r--1">
              <div><b>Clients owe you</b><span>{owedOwn.length ? `Billed, not paid yet · ${plural(owedOwn.length, 'client')}` : 'Nobody owes you'}</span></div>
              <b className="rpx-due__v">{rupees(owedTotal)}</b>
            </li>
            {gym && (
              <li className="rpx-due__r rpx-due__r--2">
                <div><b>{gym.name} owes you</b><span>{gym.unpaid.length ? gym.unpaid.map((m) => monthName(m.month)).join(', ') : 'Nothing for the months that have closed'}</span></div>
                <b className="rpx-due__v">{rupees(gymDue)}</b>
              </li>
            )}
            {gym?.running && runningDue > 0 && (
              <li className="rpx-due__r rpx-due__r--3">
                <div><b>{monthName(gym.running.month)} so far</b><span>From {gym.name}, once the month closes</span></div>
                <b className="rpx-due__v">{rupees(runningDue)}</b>
              </li>
            )}
          </ul>
          <dl className="rpx-sum">
            <div className="rpx-sum__all"><dt>If it all comes in</dt><dd>{rupees(comes)}</dd></div>
            <div><dt>Billed since {sinceShort}</dt><dd>{rupees(sum(rows.map((r) => r.billed)))}</dd></div>
            <div><dt>Collected</dt><dd>{rupees(sum(rows.map((r) => r.collected)))}</dd></div>
            <div><dt>Your take-home</dt><dd>{rupees(sum(take))}</dd></div>
          </dl>
          <p className="rpx-foot"><Link className="bov-link" href="/business/payments">Payments ›</Link></p>
        </Card>
      </div>

      {/* ── keeping clients · where they come from ── */}
      <div className="rpx-row">
        <Card id="rpx-keep" title="Keeping clients" sub="A client who renews costs you nothing to win.">
          {ends && (
            <div className="rpx-ring">
              <div
                className="rpx-ring__d"
                role="img"
                aria-label={ends.ended > 0 ? `${pct(ends.renewed, ends.ended)}% renewed` : 'No pack ended'}
                style={{ '--a': `${ends.ended ? (ends.renewed / ends.ended) * 360 : 0}deg`, '--b': `${ends.ended ? ((ends.renewed + (ends.ended - ends.renewed - ends.left)) / ends.ended) * 360 : 0}deg` } as React.CSSProperties}
              >
                <span><b>{ends.ended > 0 ? `${pct(ends.renewed, ends.ended)}%` : '—'}</b>renewed</span>
              </div>
              <div className="rpx-ring__k">
                <p className="rpx-sub">{ends.ended > 0 ? `${plural(ends.ended, 'pack')} ended in the last ${ends.days} days` : `No pack ended in the last ${ends.days} days`}</p>
                <ul>
                  <li><i className="rpx-ring__1" />Renewed<b>{ends.renewed}</b></li>
                  <li><i className="rpx-ring__2" />Still deciding<b>{ends.ended - ends.renewed - ends.left}</b></li>
                  <li><i className="rpx-ring__3" />Left<b>{ends.left}</b></li>
                </ul>
              </div>
            </div>
          )}

          {start.clients && (
            <>
              <p className="rpx-sub">Clients to talk to before they drift</p>
              {drift.length === 0 ? (
                <p className="rpx-none">Nobody right now: no late money, nobody missing sessions or gone quiet, no pack about to end.</p>
              ) : (
                <ul className="rpx-drift">
                  {drift.slice(0, 5).map((d) => (
                    <li key={d.clientId} className="rpx-drift__r">
                      <Avatar name={d.name} id={d.clientId} size="sm" />
                      <div className="rpx-drift__who">
                        <Link href={`/clients/${d.clientId}`}>{d.name}</Link>
                        <span>{d.line}</span>
                      </div>
                      <Tag tone={DRIFT[d.reason].tone}>{DRIFT[d.reason].label}</Tag>
                      <NudgeButton clientId={d.clientId} clientName={d.name} template={d.template} now={now} label="Message" />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

        </Card>

        {practice.sources && (() => {
          const src = practice.sources;
          const added = sum(src.map((s) => s.clients));
          const trained = sum(src.map((s) => s.trained));
          const paid = sum(src.map((s) => s.paying));
          const recorded = src.filter((s) => s.source !== null);
          const best = [...recorded].sort((a, b) => b.paying - a.paying || b.earned - a.earned)[0];
          return (
            <Card id="rpx-new" title="Where new clients come from" sub={`Everyone you added since ${sinceShort}, prospects too, how far they got, and who came and went.`}>
              {added === 0 ? (
                <p className="rpx-none">Nobody was added since {sinceShort}.</p>
              ) : (
                <>
                  <ul className="rpx-funnel">
                    {[
                      { k: 'Added', v: added },
                      { k: 'Trained at least once', v: trained },
                      { k: 'Paid you', v: paid },
                    ].map((f, i) => (
                      <li key={f.k}>
                        <span className="rpx-funnel__k">{f.k}</span>
                        <span className="rpx-funnel__t"><i className={`rpx-funnel__${i + 1}`} style={{ width: `${Math.max(6, pct(f.v, added))}%` }}><b>{f.v}</b></i></span>
                        <span className="rpx-funnel__p">{pct(f.v, added)}%</span>
                      </li>
                    ))}
                  </ul>
                  <table className="rpx-tbl">
                    <thead><tr><th>Source</th><th className="num">Clients</th><th className="num">Trained</th><th className="num">Paid</th><th className="num">Earned</th></tr></thead>
                    <tbody>
                      {src.map((s) => (
                        <tr key={s.source ?? 'none'} className={s.source === null ? 'is-none' : undefined}>
                          <td>{sourceLabel(s.source)}</td>
                          <td className="num">{s.clients}</td>
                          <td className="num">{s.trained}</td>
                          <td className="num">{s.paying}</td>
                          <td className="num">{rupees(s.earned)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {best && best.paying > 0 ? (
                    <Note>{sourceLabel(best.source)} brings the most paying clients: {best.paying} of {best.clients} added paid you.</Note>
                  ) : recorded.length === 0 ? (
                    <Note tone="warn">None of these has a source recorded. Where a client came from is asked when you add them as a prospect, and kept on their Lead card.</Note>
                  ) : null}
                </>
              )}
              <p className="rpx-sub">Clients in and out</p>
              <div className="rpx-io" role="img" aria-label={months.map((m, i) => `${m.label}: ${report.active[lo + i]} trained, ${report.joined[lo + i]} joined, ${report.archived[lo + i]} archived`).join('; ')}>
                {months.map((m, i) => {
                  const v = report.active[lo + i];
                  const top = Math.max(1, ...report.active.slice(lo));
                  const j = report.joined[lo + i];
                  const a = report.archived[lo + i];
                  return (
                    <div key={`${m.year}-${m.month}`} className={`rpx-io__col${m.isCurrent ? ' is-now' : ''}`}>
                      <span className="rpx-io__v">{v}</span>
                      <span className="rpx-io__bar" style={{ height: `${v > 0 ? Math.max(4, (v / top) * 100) : 0}%` }} />
                      <span className="rpx-io__x">{m.label}</span>
                      <span className="rpx-io__f">{j === 0 && a === 0 ? '·' : <>{j > 0 && <b>+{j}</b>}{a > 0 && <em>−{a}</em>}</>}</span>
                    </div>
                  );
                })}
              </div>
              <p className="rpx-cap">
                Bars are clients who trained that month. Under them, joined and archived: {sum(report.joined.slice(lo))} joined,{' '}
                {sum(report.archived.slice(lo))} archived, {net >= 0 ? '+' : '−'}{Math.abs(net)} net.
              </p>
            </Card>
          );
        })()}
      </div>

      {/* ── the week · attendance ── */}
      <div className="rpx-row">
        {grid && (
          <Card id="rpx-week" title="How full your week is" sub={`Sessions booked in each hour${start.hours ? ' you work' : ''}, over the last ${grid.weeks} weeks.`}>
            <div className="rpx-week">
              <div className="rpx-heat" role="img" aria-label={`Booked hours by weekday over the last ${grid.weeks} weeks`}>
                <span />
                {grid.days.map((d) => <span key={d} className="rpx-heat__d">{WEEKDAY_SHORT[d - 1]}</span>)}
                {grid.hours.map((hr, k) => (
                  <Row key={hr} gap={k > 0 && hr - grid.hours[k - 1] > 1}>
                    <span className="rpx-heat__h">{hourLabel(hr)}</span>
                    {grid.days.map((d) => {
                      const c = grid.cell(d, hr);
                      const level = c.booked === 0 ? 0 : Math.max(1, Math.round((c.booked / grid.weeks) * 4));
                      const off = start.hours !== null && !c.working;
                      return (
                        <i
                          key={d}
                          className={`rpx-heat__c${off && c.booked === 0 ? ' is-off' : ` rpx-heat__c--${level}`}`}
                          title={`${WEEKDAY_SHORT[d - 1]} ${hourLabel(hr)}: ${off && c.booked === 0 ? 'not working' : c.booked === 0 ? 'nothing booked' : `booked ${c.booked} of ${grid.weeks} weeks`}`}
                        />
                      );
                    })}
                  </Row>
                ))}
              </div>
              {start.hours ? (
                <dl className="rpx-cap3">
                  <div><dt>{pct(grid.bookedHours, grid.workingHours)}%</dt><dd>of your {grid.workingHours} working hours a week are booked</dd></div>
                  <div><dt>{moreClients}</dt><dd>more client{moreClients === 1 ? '' : 's'} fit, at {spw} sessions a week</dd></div>
                  {ps?.all && moreClients > 0 && (
                    <div><dt>+{shortish(moreClients * spw * (52 / 12) * ps.all)}</dt><dd>a month, if they paid what a session earns you now</dd></div>
                  )}
                </dl>
              ) : (
                <p className="rpx-none">Set your working week and this shows how much of it is booked. <Link className="bov-link" href="/settings/profile/work">Work &amp; hours ›</Link></p>
              )}
            </div>
            <ul className="rpx-key">
              <li><i className="rpx-heat__c rpx-heat__c--0" />Empty</li>
              <li><i className="rpx-heat__c rpx-heat__c--1" /><i className="rpx-heat__c rpx-heat__c--2" /><i className="rpx-heat__c rpx-heat__c--3" /><i className="rpx-heat__c rpx-heat__c--4" />Booked every week</li>
              {start.hours && <li><i className="rpx-heat__c is-off" />Not working</li>}
            </ul>
            {(fullPart || emptyPart) && (
              <Note>
                {fullPart && <>{fullPart[0].toUpperCase() + fullPart.slice(1)} are nearly full. </>}
                {emptyPart && <>{emptyPart.part[0].toUpperCase() + emptyPart.part.slice(1)} after {hourLabel(emptyPart.from)} have {plural(emptyPart.hours, 'empty hour')} a week.</>}
              </Note>
            )}
          </Card>
        )}

        {att && (() => {
          const missed = att.byWeekday.map((d) => ({ d: d.weekday, n: d.noShows + d.clientCancelled }));
          const topMissed = Math.max(1, ...missed.map((m) => m.n));
          const worst = [...missed].sort((a, b) => b.n - a.n)[0];
          const missedAll = att.noShows + att.clientCancelled;
          return (
            <Card id="rpx-att" title="Sessions kept and missed" sub={`Last ${att.days} days · ${plural(settled, 'session')} that happened or the client cancelled.`}>
              {settled === 0 ? <p className="rpx-none">Nothing has happened in the last {att.days} days.</p> : (
                <>
                  <div className="rpx-strip" role="img" aria-label={`Kept ${att.kept}, no-show ${att.noShows}, cancelled by client ${att.clientCancelled}`}>
                    <i className="rpx-strip__1" style={{ flexGrow: att.kept }} />
                    <i className="rpx-strip__2" style={{ flexGrow: att.noShows }} />
                    <i className="rpx-strip__3" style={{ flexGrow: att.clientCancelled }} />
                  </div>
                  <div className="rpx-tiles">
                    <div><span><i className="rpx-strip__1" />Kept</span><b>{att.kept}</b><small>{pct(att.kept, settled)}%</small></div>
                    <div><span><i className="rpx-strip__2" />No-show</span><b>{att.noShows}</b><small>{pct(att.noShows, settled)}%</small></div>
                    <div><span><i className="rpx-strip__3" />Cancelled by client</span><b>{att.clientCancelled}</b><small>{pct(att.clientCancelled, settled)}%</small></div>
                  </div>
                  <p className="rpx-sub">Missed, by day</p>
                  <div className="rpx-miss" role="img" aria-label={missed.map((m) => `${WEEKDAY_SHORT[m.d - 1]} ${m.n}`).join(', ')}>
                    {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                      const m = missed.find((x) => x.d === d);
                      if (!m && !att.byWeekday.some((x) => x.weekday === d)) return null;
                      const n = m?.n ?? 0;
                      return (
                        <div key={d} className={`rpx-miss__col${worst && n === worst.n && n > 0 ? ' is-worst' : ''}`}>
                          <span className="rpx-miss__v">{n}</span>
                          <span className="rpx-miss__bar" style={{ height: `${n > 0 ? Math.max(6, (n / topMissed) * 100) : 0}%` }} />
                          <span className="rpx-miss__x">{WEEKDAY_SHORT[d - 1]}</span>
                        </div>
                      );
                    })}
                  </div>
                  {worst && worst.n > 0 && missedAll > 1 && (
                    <Note tone="warn">
                      {WEEKDAY_PLURAL[worst.d - 1]} lose the most: {worst.n} of the {missedAll} missed. A message the evening before is worth trying.
                    </Note>
                  )}
                </>
              )}
            </Card>
          );
        })()}
      </div>

      {/* ── income by client ── */}
      {clients.length > 0 && (
        <Card
          id="rpx-income"
          title="Who your income comes from"
          sub={top3.length >= 3 ? `Since ${sinceShort}. Your top 3 clients bring in ${top3Share}% of what you take home.` : `Since ${sinceShort}.`}
          aside={<Seg label="Order" value={incomeView} onChange={setIncomeView} options={[{ id: 'most', label: 'Most income' }, { id: 'least', label: 'Lowest per session' }]} />}
        >
          <div className="rpx-itiles">
            {top3.length >= 3 && (
              <div className="rpx-itile rpx-itile--warn">
                <span>Top 3 clients</span><b>{top3Share}%</b>
                <small>of take-home. Losing one would cost about {rupees(topMonthly)} a month.</small>
              </div>
            )}
            {ps && ps.own !== null && ps.gym !== null ? (
              <div className="rpx-itile">
                <span>Own clients vs gym clients</span><b>{rupees(ps.own)} vs {rupees(ps.gym)}</b>
                <small>a session to you{ps.gym > 0 && ps.own > ps.gym ? `. Own clients earn ${pct(ps.own - ps.gym, ps.gym)}% more.` : '.'}</small>
              </div>
            ) : ps?.all ? (
              <div className="rpx-itile">
                <span>A session earns you</span><b>{rupees(ps.all)}</b>
                <small>across {plural(ps.sessions, 'session')} since {sinceShort}.</small>
              </div>
            ) : null}
            <div className="rpx-itile">
              <span>Clients who paid</span><b>{paying.length}</b>
              <small>{paying.length ? `${rupees(Math.round(income / paying.length))} each to you, on average, since ${sinceShort}.` : `Nobody has paid since ${sinceShort}.`}</small>
            </div>
          </div>
          <div className="tblwrap">
            <table className="rpx-tbl rpx-tbl--income">
              <thead>
                <tr>
                  <th>Client</th><th className="rpx-tbl__share">Share</th><th className="num">Sessions</th>
                  <th className="num">They paid</th><th className="num">You kept</th><th className="num">Per session</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.clientId}>
                    <td>
                      {c.deleted ? <b>{c.name}</b> : <Link href={`/clients/${c.clientId}`}><b>{c.name}</b></Link>}
                      {c.gym && <span className="rpx-gymtag">gym</span>}
                    </td>
                    <td className="rpx-tbl__share">
                      <span className="rpx-share"><i><i style={{ width: `${(c.yours / topYours) * 100}%` }} /></i>{income > 0 ? `${Math.round((c.yours / income) * 100)}%` : '—'}</span>
                    </td>
                    <td className="num">{c.sessions}</td>
                    <td className="num">{rupees(c.collected)}</td>
                    <td className="num"><b>{rupees(c.yours)}</b></td>
                    <td className="num">{c.sessions > 0 ? rupees(Math.round(c.yours / c.sessions)) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ranked.length > 8 && (
            <p className="rpx-foot">
              <button type="button" className="bov-link rpx-more" onClick={() => setAllClients((v) => !v)}>
                {allClients ? 'Show fewer' : `Show all ${ranked.length}`}
              </button>
            </p>
          )}
        </Card>
      )}
    </div>
  );
}

const DRIFT: Record<DriftReason, { label: string; tone: TagTone }> = {
  money: { label: 'Money', tone: 'warn' },
  missing: { label: 'Missing', tone: 'warn' },
  quiet: { label: 'Gone quiet', tone: 'neutral' },
  ending: { label: 'Pack ending', tone: 'info' },
};

/** One hour's row of the grid; `display:contents`, so its cells sit in the grid's own columns. */
function Row({ gap, children }: { gap: boolean; children: React.ReactNode }) {
  return <div className={`rpx-heat__row${gap ? ' is-gap' : ''}`}>{children}</div>;
}
