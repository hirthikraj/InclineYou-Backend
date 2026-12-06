import { clientLabel } from '@/lib/clients/deleted';
import 'server-only';

import { api, ApiError, listAll, type ListEnvelope } from '@/lib/http/client';
import { currentMonth, previousMonth, type Period } from '@/lib/money/period';
import { computeRenewals, type RenewalItem } from './overview';
import { toSession, type SessionWire } from '@/lib/schedule/rows';
import { getIdentity } from '@/lib/profile/api';
import type { StoredGymPlace } from '@/lib/places/types';

import {
  ledgerFilterParams,
  ledgerWindow,
  summaryQuery,
  type LedgerFilter,
  type LedgerPage,
  type LedgerRow,
  type MoneySummary,
  type OverviewData,
  type PickableClient,
  type PickablePackage,
  type SummaryMonth,
  type Arrangement,
  type GymMoney,
  type GymMonth,
  type GymSettlement,
  type Payout,
  type Practice,
  gymQuery,
} from './types';

/**
 * EVERYTHING THE OVERVIEW AND THE LEDGER READ — api-contract v1.1 *Business*.
 *
 * ── WHAT THIS REPLACES ───────────────────────────────────────────────────────
 *
 * `lib/money/api.ts`'s `getMoney()`: four requests that pulled every client,
 * every package and every payment the trainer had ever recorded into the Next
 * server so `compute.ts` could add them up. That is the unbounded read Today
 * already dropped. Here each figure is the server's own — a month summary, a
 * keyset-paged ledger, a bounded activity feed — and the pages hold a screenful
 * rather than the book.
 *
 * `lib/money/api.ts` is NOT deleted: Packages, Reports and the client file's
 * Payments still read through it, and they move in their own passes.
 *
 * ── THE FAILURE RULE ─────────────────────────────────────────────────────────
 *
 * Same as Today's: anything that is not a 2xx becomes a {@link BusinessApiError}
 * carrying the status, so a guard can tell a signed-out browser (401, back to
 * sign-in) from an unreachable server (null) from a refusal. One read is allowed
 * to fail silently — the practice report behind *Where the money comes from* —
 * because losing it degrades one section, never the page.
 */
export class BusinessApiError extends Error {
  constructor(
    readonly status: number | null,
    /** The server's `code` and its sentence — the writes read them, the guards do not. */
    readonly code: string | null = null,
    readonly detail: string | null = null,
  ) {
    super(`inclineyou api ${status ?? 'unreachable'}`);
    this.name = 'BusinessApiError';
  }
}

async function get<T>(path: string): Promise<T> {
  return send<T>(path);
}

/**
 * One call to the backend, any verb. Reads use it through {@link get}; the gym
 * page's writes use it directly, which is why a refusal carries the server's code
 * and sentence: a write has a cause the trainer can act on ("the gym already has
 * terms from that month") and a bare status cannot say it.
 */
export async function send<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  try {
    return await api<T>(path, options);
  } catch (error) {
    if (error instanceof ApiError) {
      throw new BusinessApiError(error.status, error.problem.code ?? null, error.problem.detail ?? null);
    }
    throw error;
  }
}

/* ------------------------------------------------------------ wire shapes ──
 * Named after the Java records they come from, fields the pages ignore left out.
 * -------------------------------------------------------------------------- */

interface MeWire {
  name?: string | null;
  setupCompletedAt: number | null;
  gymName: string | null;
  workspace: { currency: string; timezone: string };
}

interface SummaryMonthWire {
  month: string; billed: string; collected: string; gymCut: string; yours: string;
  writtenOff: string; refunded: string; takeHome: string; packagesSold: number; paymentsCount: number;
}

interface SummaryWire {
  currency: string;
  months: SummaryMonthWire[];
  total: Omit<SummaryMonthWire, 'month'> & { trendPercent: number | null };
  now: { pending: string; overdue: string; clientsOwing: number; clientsOverdue: number };
}

interface LedgerRowWire {
  /** Null for a client who was deleted (erased) since: the row stays, the name does not. */
  id: string; clientId: string; packageId: string; clientName: string | null; packageName: string;
  amount: string; collectedBy: 'trainer' | 'gym'; method: LedgerRow['method']; status: LedgerRow['status'];
  reference: string | null; note: string | null; bookAt: number;
  paidAt?: number | null; version?: string;
  split: { gym: string; trainer: string } | null;
}

interface LedgerWire { items: LedgerRowWire[]; nextCursor: string | null; total?: number }

interface ActivityWire {
  kind: 'paid' | 'sold' | 'write_off' | 'refund';
  at: number; clientId: string; clientName: string | null; amount: string;
  method?: string | null; packageId: string; packageName: string;
}

interface PackageWire {
  id: string; clientId: string; name: string; service: string;
  sessionsTotal: number | null; sessionsRemaining: number | null;
  amount: string; amountDue: string; dueDate: string | null; endDate: string | null;
  status: string; pausedAt: number | null; closedAt: number | null; createdAt: number;
  trainerSharePercent: string | null; trainerShareAmount: string | null;
}

interface ClientWire { id: string; name: string | null; status: string; clientType: string }

interface PracticeWire {
  months: { month: string; takeHome: string }[];
  headline: { takeHome: string };
  topClients: { clientId: string; clientName: string | null; sessions: number; collected: string; yours: string }[];
}

/* ----------------------------------------------------------------- parsing ── */

/** A decimal string to a number — the one place the conversion is made. */
function n(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const x = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
}

function maybeN(v: string | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

function month(m: SummaryMonthWire): SummaryMonth {
  return {
    month: m.month, billed: n(m.billed), collected: n(m.collected), gymCut: n(m.gymCut), yours: n(m.yours),
    writtenOff: n(m.writtenOff), refunded: n(m.refunded), takeHome: n(m.takeHome),
    packagesSold: m.packagesSold, paymentsCount: m.paymentsCount,
  };
}

function summary(w: SummaryWire): MoneySummary {
  const { month: _unused, ...total } = month({ ...w.total, month: '' });
  void _unused;
  return {
    currency: w.currency,
    months: w.months.map(month),
    total: { ...total, trendPercent: w.total.trendPercent ?? null },
    now: {
      pending: n(w.now.pending), overdue: n(w.now.overdue),
      clientsOwing: w.now.clientsOwing, clientsOverdue: w.now.clientsOverdue,
    },
  };
}

function ledgerRow(r: LedgerRowWire): LedgerRow {
  return {
    id: r.id, clientId: r.clientId, clientName: clientLabel(r.clientName), clientDeleted: r.clientName == null,
    packageId: r.packageId, packageName: r.packageName,
    amount: n(r.amount), collectedBy: r.collectedBy, method: r.method, status: r.status,
    reference: r.reference, note: r.note, bookAt: r.bookAt, paidAt: r.paidAt ?? null, version: String(r.version ?? ''),
    split: r.split ? { gym: n(r.split.gym), trainer: n(r.split.trainer) } : null,
  };
}

/* ------------------------------------------------------------------ reads ── */

export async function getSummary(period: Period): Promise<MoneySummary> {
  return summary(await get<SummaryWire>(`/v1/money/summary?${summaryQuery(period)}`));
}

/**
 * One page of the ledger. `includeTotal` is one indexed COUNT, asked for on the
 * first page of a view only — Next and Previous do not need to re-count.
 */
export async function getLedgerPage(input: {
  period: Period;
  now: number;
  filter: LedgerFilter;
  cursor?: string | null;
  includeTotal?: boolean;
  limit?: number;
}): Promise<LedgerPage> {
  const { from, to } = ledgerWindow(input.period, input.now);
  const q = new URLSearchParams({ from, to, limit: String(input.limit ?? 50), ...ledgerFilterParams(input.filter) });
  if (input.cursor) q.set('cursor', input.cursor);
  if (input.includeTotal) q.set('includeTotal', 'true');
  const w = await get<LedgerWire>(`/v1/payments?${q}`);
  return { rows: (w.items ?? []).map(ledgerRow), nextCursor: w.nextCursor ?? null, total: w.total ?? null };
}

/** The record panel's client list: people a payment can be recorded for. */
export async function listPickableClients(): Promise<PickableClient[]> {
  const rows = await listAll<ClientWire>('/v1/clients?view=summary');
  return rows
    .filter((c) => c.status === 'active' || c.status === 'invited')
    .map((c) => ({
      id: c.id,
      name: c.name ?? 'Unnamed',
      clientType: c.clientType === 'gym' ? 'gym' : 'independent',
    }));
}

/**
 * The packages a payment can be recorded against: a running pack, or a finished
 * one that still owes. `amountDue` and the share are the server's — the panel
 * shows the SELECTED package's split from here and never from a trainer-wide
 * percentage, because on a gym package the trainer's cut varies with the price.
 */
export async function listPickablePackages(clientId: string): Promise<PickablePackage[]> {
  const rows = await listAll<PackageWire>(`/v1/packages?clientId=${encodeURIComponent(clientId)}`);
  return rows
    .filter((p) => p.status === 'active' || n(p.amountDue) > 0)
    .map((p) => ({
      id: p.id, name: p.name, service: p.service,
      sessionsTotal: p.sessionsTotal, sessionsRemaining: p.sessionsRemaining,
      amount: n(p.amount), amountDue: n(p.amountDue), status: p.status,
      trainerSharePercent: maybeN(p.trainerSharePercent),
      trainerShareAmount: maybeN(p.trainerShareAmount),
    }));
}

/* --------------------------------------------------------------- overview ── */

function todayIn(timezone: string, now: number): string {
  try {
    // `en-CA` formats as yyyy-MM-dd, which is the shape the wire wants.
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(now));
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
}

export async function getOverview(): Promise<{ data: OverviewData; setupComplete: boolean }> {
  const now = Date.now();

  const [me, period, year, activity, packages, clients, practice] = await Promise.all([
    get<MeWire>('/v1/me'),
    getSummary(currentMonth(now)),
    get<SummaryWire>('/v1/money/summary?months=12').then(summary),
    get<ListEnvelope<ActivityWire>>('/v1/money/activity?limit=8'),
    listAll<PackageWire>('/v1/packages?scope=current', (p) => get<ListEnvelope<PackageWire>>(p)),
    listAll<ClientWire>('/v1/clients?view=summary&status=all', (p) => get<ListEnvelope<ClientWire>>(p)),
    // The one read allowed to fail silently: it feeds *Where the money comes from* and nothing else.
    get<PracticeWire>('/v1/reports/practice?months=12').catch((e) => {
      if (e instanceof BusinessApiError && (e.status === 401 || e.status === 403)) throw e;
      return null;
    }),
  ]);

  const names: Record<string, string> = {};
  for (const c of clients) names[c.id] = c.name ?? 'Unnamed';

  return {
    setupComplete: me.setupCompletedAt !== null,
    data: {
      now,
      today: todayIn(me.workspace.timezone, now),
      currency: me.workspace.currency,
      hasGym: me.gymName !== null || year.total.gymCut > 0,
      period,
      year,
      activity: (activity.items ?? []).map((a, i) => ({
        id: `${a.kind}:${a.packageId}:${a.at}:${i}`,
        kind: a.kind, at: a.at, clientId: a.clientId, clientName: clientLabel(a.clientName), clientDeleted: a.clientName == null,
        amount: n(a.amount), packageId: a.packageId, packageName: a.packageName,
      })),
      packages: packages.map((p) => ({
        id: p.id, clientId: p.clientId, name: p.name, service: p.service,
        sessionsTotal: p.sessionsTotal, sessionsRemaining: p.sessionsRemaining,
        amount: n(p.amount), amountDue: n(p.amountDue), dueDate: p.dueDate, endDate: p.endDate,
        status: p.status, pausedAt: p.pausedAt, closedAt: p.closedAt, createdAt: p.createdAt,
      })),
      names,
      topClients: practice
        ? {
            rows: practice.topClients.map((t) => ({
              clientId: t.clientId, name: clientLabel(t.clientName), deleted: t.clientName == null,
              yours: n(t.yours), sessions: t.sessions,
            })),
            totalYours: n(practice.headline.takeHome),
          }
        : null,
    },
  };
}

/**
 * WHO OWES YOU, BY HOW LATE (23 Nov 2026) — the Payments page's *Owed* card. One row per client with money left on any
 * pack: the total, the oldest due date, and which of the four ages it is (not due yet · 1–7 · 8–30 · 30+ days late). Off
 * the same `scope=current` packages *Needs you* reads, so the two can never disagree about who owes what. Gym clients'
 * money is the gym's to collect and is kept apart (`gym`), never chased with the trainer's UPI ID.
 */
export interface OwedClient {
  clientId: string;
  clientName: string;
  clientDeleted: boolean;
  total: number;
  /** yyyy-MM-dd of the oldest due date among the packs that owe; null when none has a due date. */
  oldestDue: string | null;
  /** Days past that date; 0 or less is not due yet. */
  daysLate: number;
  age: 'not-due' | 'late-7' | 'late-30' | 'late-more';
  gym: boolean;
  /** The packs the money is on, oldest due first — what the row says it is for. */
  packs: string[];
}

/**
 * THE PAYMENTS PAGE'S SIDE READS (3 Dec 2026) — who owes, whose pack is about to run out, and the gym's name. One pass
 * over the same `scope=current` packages *Needs you* and the Overview read, so the three can never disagree.
 */
export interface PaymentsSide {
  owed: OwedClient[];
  renewals: RenewalItem[];
  /** The trainer's gym, for *Gym's share · {month}*'s line; null when they train on their own. */
  gymName: string | null;
}

/** The month before this one's summary — the Payments strip's foot and the empty ledger's way back. */
export async function getLastMonthSummary(): Promise<MoneySummary> {
  return getSummary(previousMonth(currentMonth(Date.now())));
}

export async function getPaymentsSide(): Promise<PaymentsSide> {
  const now = Date.now();
  const [me, packages, clients] = await Promise.all([
    get<MeWire>('/v1/me'),
    listAll<PackageWire>('/v1/packages?scope=current', (p) => get<ListEnvelope<PackageWire>>(p)),
    listAll<ClientWire>('/v1/clients?view=summary&status=all', (p) => get<ListEnvelope<ClientWire>>(p)),
  ]);
  const today = todayIn(me.workspace.timezone, now);
  const names: Record<string, string> = {};
  const gymClient = new Set<string>();
  for (const c of clients) {
    names[c.id] = c.name ?? 'Unnamed';
    if (c.clientType === 'gym') gymClient.add(c.id);
  }
  const by = new Map<string, OwedClient & { dues: { name: string; due: string }[] }>();
  for (const p of packages) {
    const due = n(p.amountDue);
    if (due <= 0) continue;
    const gym = gymClient.has(p.clientId);
    const known = p.clientId in names;
    const row = by.get(p.clientId) ?? {
      clientId: p.clientId, clientName: known ? names[p.clientId] : clientLabel(null), clientDeleted: !known,
      total: 0, oldestDue: null, daysLate: 0, age: 'not-due' as const, gym, packs: [], dues: [],
    };
    row.total += due;
    row.dues.push({ name: p.name, due: p.dueDate ?? '9999-12-31' });
    if (p.dueDate && (row.oldestDue === null || p.dueDate < row.oldestDue)) row.oldestDue = p.dueDate;
    by.set(p.clientId, row);
  }
  const day = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  const owed = [...by.values()].map(({ dues, ...r }) => {
    const late = r.oldestDue ? Math.round((day(today) - day(r.oldestDue)) / 86_400_000) : 0;
    const age: OwedClient['age'] = late <= 0 ? 'not-due' : late <= 7 ? 'late-7' : late <= 30 ? 'late-30' : 'late-more';
    const packs = dues.sort((a, b) => a.due.localeCompare(b.due)).map((d) => d.name);
    return { ...r, daysLate: late, age, packs };
  });
  // Latest first, then the most owed: who to talk to first. Total-sorted so the list never reshuffles (trap 29).
  owed.sort((a, b) => b.daysLate - a.daysLate || b.total - a.total || a.clientId.localeCompare(b.clientId));

  const renewals = computeRenewals(packages.map((p) => ({
    id: p.id, clientId: p.clientId, name: p.name, service: p.service,
    sessionsTotal: p.sessionsTotal, sessionsRemaining: p.sessionsRemaining,
    amount: n(p.amount), amountDue: n(p.amountDue), dueDate: p.dueDate, endDate: p.endDate,
    status: p.status, pausedAt: p.pausedAt, closedAt: p.closedAt, createdAt: p.createdAt,
  })), names, today).items;

  return { owed, renewals, gymName: me.gymName };
}

/**
 * What the ledger page opens on: the current month, all rows, with the count.
 *
 * Two one-row reads ride along, both on indexes, for two things a page of THIS
 * month cannot know: whether the trainer has *ever* recorded a payment (an
 * empty month and a brand-new book need different words), and whether any
 * client pays through a gym's desk (the *Gym share* chip is a filter over
 * exactly those rows, so it should exist whenever there is something to filter —
 * not only when the profile happens to carry a gym name).
 */
export async function getLedgerStart(): Promise<{
  now: number;
  hasGym: boolean;
  /** Any payment at all, in any period. */
  hasAnyPayments: boolean;
  setupComplete: boolean;
  summary: MoneySummary;
  page: LedgerPage;
}> {
  const now = Date.now();
  const period = currentMonth(now);
  const [me, sum, page, anyRow, gymRow] = await Promise.all([
    get<MeWire>('/v1/me'),
    getSummary(period),
    getLedgerPage({ period, now, filter: null, includeTotal: true }),
    get<LedgerWire>('/v1/payments?limit=1'),
    get<LedgerWire>('/v1/payments?clientType=gym&limit=1'),
  ]);
  return {
    now,
    hasGym: me.gymName !== null || sum.total.gymCut > 0 || (gymRow.items ?? []).length > 0,
    hasAnyPayments: (anyRow.items ?? []).length > 0,
    setupComplete: me.setupCompletedAt !== null,
    summary: sum,
    page,
  };
}

/* ---------------------------------------------------------------- gym share ── */

interface GymWire {
  currency: string;
  gymName: string | null;
  stats: {
    floorBilled: string; floorSessions: number; gymCut: string; gymCutPercent: number;
    remoteBilled: string; remoteSessions: number; yours: string;
  };
  shares: {
    packId: string | null; packName: string;
    trainerSharePercent: number | null; trainerShareAmount: string | null;
    gymSharePercent: number | null; gymShareAmount: string | null;
    sold: number; billed: string; trainerTake: string; gymCut: string;
  }[];
  settlement: {
    arrangement: ArrangementWire | null;
    months: {
      month: string; soFar: boolean; clients: number; yourShare: string; owed: string;
      received: string; balance: string | null;
    }[];
    balanceDue: string;
    recentPayouts: PayoutWire[];
  } | null;
  /** 23 Nov 2026 — the statement; absent from an older backend. */
  statement?: {
    clientsCoached: number; sessionsDelivered: number; newSales: number; renewals: number;
    billedYouBrought: string; billedGymDesk: string; received: string;
  };
  lifetime?: { since: string | null; sales: number; billed: string; gymCut: string; yours: string; received: string };
}

export interface ArrangementWire {
  id: string; gymName: string; baseKind: 'minimum' | 'basic' | null; baseAmount: string;
  startsMonth: string; endsMonth: string | null; note: string | null; version: string;
}

export interface PayoutWire {
  id: string; amount: string; method: Payout['method']; reference: string | null;
  receivedAt: number; note: string | null;
}

export function parseArrangement(a: ArrangementWire): Arrangement {
  return {
    id: a.id, gymName: a.gymName, baseKind: a.baseKind, baseAmount: n(a.baseAmount),
    startsMonth: a.startsMonth, endsMonth: a.endsMonth, note: a.note, version: a.version,
  };
}

function payout(p: PayoutWire): Payout {
  return {
    id: p.id, amount: n(p.amount), method: p.method, reference: p.reference,
    receivedAt: p.receivedAt, note: p.note,
  };
}

function gymMoney(w: GymWire): GymMoney {
  const settlement: GymSettlement | null = w.settlement
    ? {
        arrangement: w.settlement.arrangement ? parseArrangement(w.settlement.arrangement) : null,
        months: w.settlement.months.map((m) => ({
          month: m.month, soFar: m.soFar, clients: m.clients, yourShare: n(m.yourShare),
          owed: n(m.owed), received: n(m.received), balance: m.balance === null ? null : n(m.balance),
        })),
        balanceDue: n(w.settlement.balanceDue),
        recentPayouts: w.settlement.recentPayouts.map(payout),
      }
    : null;
  return {
    currency: w.currency,
    gymName: w.gymName,
    stats: {
      floorBilled: n(w.stats.floorBilled), floorSessions: w.stats.floorSessions,
      gymCut: n(w.stats.gymCut), gymCutPercent: w.stats.gymCutPercent,
      remoteBilled: n(w.stats.remoteBilled), remoteSessions: w.stats.remoteSessions,
      yours: n(w.stats.yours),
    },
    shares: w.shares.map((s) => ({
      packId: s.packId, packName: s.packName,
      trainerSharePercent: s.trainerSharePercent, trainerShareAmount: maybeN(s.trainerShareAmount),
      gymSharePercent: s.gymSharePercent, gymShareAmount: maybeN(s.gymShareAmount),
      sold: s.sold, billed: n(s.billed), trainerTake: n(s.trainerTake), gymCut: n(s.gymCut),
    })),
    settlement,
    statement: w.statement
      ? {
          clientsCoached: w.statement.clientsCoached, sessionsDelivered: w.statement.sessionsDelivered,
          newSales: w.statement.newSales, renewals: w.statement.renewals,
          billedYouBrought: n(w.statement.billedYouBrought), billedGymDesk: n(w.statement.billedGymDesk),
          received: n(w.statement.received),
        }
      : null,
    lifetime: w.lifetime
      ? {
          since: w.lifetime.since, sales: w.lifetime.sales, billed: n(w.lifetime.billed), gymCut: n(w.lifetime.gymCut),
          yours: n(w.lifetime.yours), received: n(w.lifetime.received),
        }
      : null,
  };
}

export async function getGymMoney(period: Period, now: number): Promise<GymMoney> {
  return gymMoney(await get<GymWire>(`/v1/money/gym?${gymQuery(period, now)}`));
}

/* ----------------------------------------------------------- practice report ── */

interface PracticeFullWire {
  currency: string;
  months: {
    month: string; delivered: number; noShows: number; cancelled: number; activeClients: number;
    newClients: number; archived: number; billed: string; collected: string; takeHome: string; takeHomeGym?: string;
  }[];
  headline: {
    delivered: number; retentionPercent: number | null; busiestMonth: string | null;
    averageSessionsPerClientPerWeek: number | null; takeHome: string;
  };
  topClients: { clientId: string; clientName: string | null; sessions: number; collected: string; yours: string }[];
  week?: Practice['week'];
  attendance?: Practice['attendance'];
  packEndings?: Practice['packEndings'];
  sources?: { source: string | null; clients: number; trained: number; paying: number; earned: string }[];
  clients?: { clientId: string; clientName: string | null; gym: boolean; sessions: number; collected: string; yours: string }[];
}

export async function getPractice(months = 12): Promise<Practice> {
  const w = await get<PracticeFullWire>(`/v1/reports/practice?months=${months}`);
  return {
    currency: w.currency,
    months: w.months.map((m) => ({
      month: m.month, delivered: m.delivered, noShows: m.noShows, cancelled: m.cancelled,
      activeClients: m.activeClients, newClients: m.newClients, archived: m.archived,
      billed: n(m.billed), collected: n(m.collected), takeHome: n(m.takeHome), takeHomeGym: n(m.takeHomeGym),
    })),
    headline: {
      delivered: w.headline.delivered,
      retentionPercent: w.headline.retentionPercent ?? null,
      busiestMonth: w.headline.busiestMonth ?? null,
      averageSessionsPerClientPerWeek: w.headline.averageSessionsPerClientPerWeek ?? null,
      takeHome: n(w.headline.takeHome),
    },
    topClients: w.topClients.map((t) => ({
      clientId: t.clientId, name: clientLabel(t.clientName), deleted: t.clientName == null, sessions: t.sessions,
      collected: n(t.collected), yours: n(t.yours),
    })),
    week: w.week ?? null,
    attendance: w.attendance ?? null,
    packEndings: w.packEndings ?? null,
    sources: w.sources ? w.sources.map((x) => ({ ...x, earned: n(x.earned) })) : null,
    clients: w.clients
      ? w.clients.map((t) => ({
          clientId: t.clientId, name: clientLabel(t.clientName), deleted: t.clientName == null, gym: t.gym,
          sessions: t.sessions, collected: n(t.collected), yours: n(t.yours),
        }))
      : null,
  };
}

/**
 * WHAT THE REPORTS PAGE OPENS ON (4 Dec 2026, redrawn from the reference). The year (`/v1/reports/practice`), and
 * beside it the few live facts its cards quote rather than re-derive:
 *   · `owed` / `renewals` — the Payments page's own side read, so *who owes* and *whose pack is ending* say the same
 *     thing on both pages;
 *   · `clients` — the roster's figures (last session, missed in a row), for *Clients to talk to*;
 *   · `hours` — the working week, the ground *How full your week is* is drawn on (null when none is set);
 *   · `gym` — what the gym owes, from Gym share's settlement (null without a gym or terms).
 * Every side read but the year may fail on its own: its card goes quiet, the page still opens.
 */
export interface ReportClient {
  id: string; name: string; status: string; gym: boolean;
  lastDoneAt: number | null; nextSessionAt: number | null; missedStreak: number;
}

export interface ReportsStart {
  now: number;
  today: string;
  practice: Practice;
  owed: OwedClient[] | null;
  renewals: RenewalItem[] | null;
  clients: ReportClient[] | null;
  hours: { weekday: number; start: string; end: string }[] | null;
  gym: { name: string; balanceDue: number; unpaid: GymMonth[]; running: GymMonth | null } | null;
}

interface ReportClientWire {
  id: string; name: string | null; status: string; clientType: string;
  stats?: { lastDoneAt: number | null; nextSessionAt: number | null; missedStreak: number };
}

export async function getReportsStart(): Promise<ReportsStart & { setupComplete: boolean }> {
  const now = Date.now();
  const d = new Date(now);
  const thisKey = ym(d);
  // The same reach as Gym share (the server's 24 months), so *what the gym owes* is the same figure on both pages.
  const fromKey = ym(new Date(d.getFullYear(), d.getMonth() - 23, 1));
  const quiet = <T,>(p: Promise<T>): Promise<T | null> => p.catch((e) => {
    if (e instanceof BusinessApiError && (e.status === 401 || e.status === 403)) throw e;
    return null;
  });

  const [me, practice, side, clients, hours] = await Promise.all([
    get<MeWire>('/v1/me'),
    getPractice(12),
    quiet(getPaymentsSide()),
    quiet(listAll<ReportClientWire>('/v1/clients?view=summary&status=all', (p) => get<ListEnvelope<ReportClientWire>>(p))),
    quiet(get<ListEnvelope<{ weekday: number; start: string; end: string }>>('/v1/working-hours').then((w) => w.items ?? [])),
  ]);
  const gymMoneyRead = me.gymName ? await quiet(get<GymWire>(`/v1/money/gym?from=${fromKey}&to=${thisKey}`).then(gymMoney)) : null;
  const settlement = gymMoneyRead?.settlement ?? null;

  return {
    now,
    today: todayIn(me.workspace.timezone, now),
    setupComplete: me.setupCompletedAt !== null,
    practice,
    owed: side?.owed ?? null,
    renewals: side?.renewals ?? null,
    clients: clients
      ? clients.map((c) => ({
          id: c.id, name: c.name ?? 'Unnamed', status: c.status, gym: c.clientType === 'gym',
          lastDoneAt: c.stats?.lastDoneAt ?? null, nextSessionAt: c.stats?.nextSessionAt ?? null,
          missedStreak: c.stats?.missedStreak ?? 0,
        }))
      : null,
    hours: hours && hours.length > 0 ? hours : null,
    gym: settlement && me.gymName
      ? {
          name: me.gymName,
          balanceDue: settlement.balanceDue,
          unpaid: settlement.months.filter((m) => !m.soFar && (m.balance ?? 0) > 0),
          running: settlement.months.find((m) => m.soFar) ?? null,
        }
      : null,
  };
}

/**
 * PAYMENT SETUP'S LIVE PARTS (3 Dec 2026) — what the page quotes from the book rather than inventing:
 *   · `prices` — the price list's live amounts, the till's *Quick* amounts (what a client is most often charged);
 *   · `owing` — the client who owes most and longest (not a gym client: their money is the gym's), whose portal the
 *     preview draws; null when nobody owes, and the preview then uses the editor's obvious sample;
 *   · `renewal` — the first pack about to run out, for the Autopay card's one line.
 */
export interface PaySetupSide {
  prices: number[];
  owing: { name: string; total: number; pack: string | null; due: string | null } | null;
  renewal: { name: string; amount: number } | null;
  trainerName: string | null;
}

export async function getPaySetupSide(): Promise<PaySetupSide> {
  const [side, packs, me] = await Promise.all([
    getPaymentsSide(),
    get<ListEnvelope<{ amount: string; status: string; orderIndex: number }>>('/v1/packs').catch(() => ({ items: [] })),
    get<MeWire>('/v1/me'),
  ]);
  const prices = [...new Set(packs.items
    .filter((p) => p.status !== 'inactive')
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((p) => n(p.amount))
    .filter((a) => a > 0))].slice(0, 4);
  const o = side.owed.find((r) => !r.gym && !r.clientDeleted) ?? null;
  const r = side.renewals[0] ?? null;
  return {
    prices,
    owing: o ? { name: o.clientName, total: o.total, pack: o.packs[0] ?? null, due: o.oldestDue } : null,
    renewal: r ? { name: r.clientName, amount: r.amount } : null,
    trainerName: me.name ?? null,
  };
}

/* ------------------------------------------------------------ gym share page ── */

/**
 * THE GYM SHARE PAGE'S READS (4 Dec 2026, redrawn from the reference).
 *
 * The page is a month book, not a period view: the months since the terms began down the side, one month's statement
 * beside them, so it reads `/v1/money/gym` three ways at once —
 *   · `history`: every month the server will give (from the first terms' month, at most 24 back), for the month list,
 *     what is owed, and pouring the payouts into months the way the server does;
 *   · `month`: the month whose statement is open — on arrival the last closed one, the one to send;
 *   · `current`: the running month, for *December so far*.
 * Then everything the reference shows that `/v1/money/gym` does not carry: the terms' history (`/v1/gym-arrangements`),
 * every payout (`/v1/trainer-payouts`, the running terms' gym), the gym price list with how often each sold
 * (`/v1/packs?owner=gym&include=usage`), and the closed month's sessions still unmarked (the Schedule's own `late`
 * rule, over the gym's clients). The last three are optional: a failed read leaves its block quiet, never the page.
 */
export interface GymPack {
  id: string;
  name: string;
  sessions: number | null;
  amount: number;
  trainerSharePercent: number | null;
  trainerShareAmount: number | null;
  sold: number;
}

export interface GymPayoutRow extends Payout {
  version: string;
}

export interface GymUnmarked {
  count: number;
  /** `yyyy-MM-dd` of the first unmarked session, for the Schedule link. */
  firstDay: string | null;
}

export interface GymPageData {
  now: number;
  /** The gym on the profile — set, changed and turned off on this page only (4 Dec 2026). `name` is '' without one. */
  gym: { name: string; place: StoredGymPlace | null; mapLink: string };
  trainerName: string | null;
  /** yyyy-MM of the month the statement opens on. */
  monthKey: string;
  history: GymMoney;
  month: GymMoney;
  current: GymMoney;
  arrangements: Arrangement[];
  payouts: GymPayoutRow[] | null;
  packs: GymPack[] | null;
  unmarked: GymUnmarked | null;
}

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthPeriod = (key: string): Period => {
  const [y, m] = key.split('-').map(Number);
  return { kind: 'month', year: y, month: m };
};

interface PackRowWire {
  id: string; name: string; sessions: number | null; amount: string; owner: string; status: string; orderIndex: number;
  trainerSharePercent: number | string | null; trainerShareAmount: string | null; soldCount?: number;
}

interface PayoutListWire { items: (PayoutWire & { version: string })[] }

async function unmarkedIn(monthKey: string, now: number): Promise<GymUnmarked | null> {
  const [y, m] = monthKey.split('-').map(Number);
  const from = `${monthKey}-01`;
  const next = new Date(y, m, 1);
  const to = `${ym(next)}-01`;
  const [sessions, clients] = await Promise.all([
    get<ListEnvelope<SessionWire>>(`/v1/sessions?from=${from}&to=${to}`),
    listAll<ClientWire>('/v1/clients?view=summary&status=all', (p) => get<ListEnvelope<ClientWire>>(p)),
  ]);
  const gym = new Set(clients.filter((c) => c.clientType === 'gym').map((c) => c.id));
  const start = new Date(y, m - 1, 1).getTime();
  const late = (sessions.items ?? [])
    .filter((s) => gym.has(s.clientId) && s.scheduledAt >= start && s.scheduledAt < next.getTime())
    .map((s) => toSession(s, undefined, now))
    .filter((s) => s.late)
    .sort((a, b) => a.at - b.at);
  const first = late[0] ? new Date(late[0].at) : null;
  return {
    count: late.length,
    firstDay: first ? `${ym(first)}-${String(first.getDate()).padStart(2, '0')}` : null,
  };
}

export async function getGymPage(openMonth?: string): Promise<GymPageData & { setupComplete: boolean }> {
  const now = Date.now();
  const today = new Date(now);
  const thisKey = ym(today);
  const lastKey = ym(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const monthKey = openMonth && /^\d{4}-\d{2}$/.test(openMonth) && openMonth <= thisKey ? openMonth : lastKey;

  const [me, arrWire, identity] = await Promise.all([
    get<MeWire>('/v1/me'),
    get<ListEnvelope<ArrangementWire>>('/v1/gym-arrangements'),
    getIdentity().catch(() => null),
  ]);
  const arrangements = (arrWire.items ?? []).map(parseArrangement).sort((a, b) => a.startsMonth.localeCompare(b.startsMonth));

  /* From the first terms' month (so every month that owes is in the list and the payouts pour exactly), never more
     than the server's 24, and never later than the open month. */
  const floor = ym(new Date(today.getFullYear(), today.getMonth() - 23, 1));
  let from = arrangements[0]?.startsMonth ?? ym(new Date(today.getFullYear(), today.getMonth() - 5, 1));
  if (monthKey < from) from = monthKey;
  if (from < floor) from = floor;

  const [history, month, current, payouts, packs, unmarked] = await Promise.all([
    get<GymWire>(`/v1/money/gym?from=${from}&to=${thisKey}`).then(gymMoney),
    getGymMoney(monthPeriod(monthKey), now),
    monthKey === thisKey ? null : getGymMoney(monthPeriod(thisKey), now),
    get<PayoutListWire>('/v1/trainer-payouts?limit=200')
      .then((w) => (w.items ?? []).map((p) => ({ ...payout(p), version: p.version })))
      .catch(() => null),
    get<ListEnvelope<PackRowWire>>('/v1/packs?owner=gym&include=usage')
      .then((w) => (w.items ?? [])
        .filter((p) => p.owner === 'gym' && p.status !== 'inactive')
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((p) => ({
          id: p.id, name: p.name, sessions: p.sessions, amount: n(p.amount),
          trainerSharePercent: p.trainerSharePercent === null ? null : n(p.trainerSharePercent),
          trainerShareAmount: maybeN(p.trainerShareAmount), sold: p.soldCount ?? 0,
        })))
      .catch(() => null),
    monthKey < thisKey ? unmarkedIn(monthKey, now).catch(() => null) : Promise.resolve(null),
  ]);

  return {
    now,
    setupComplete: me.setupCompletedAt !== null,
    trainerName: me.name?.trim() || null,
    gym: identity
      ? { name: identity.gymName, place: identity.gymPlace, mapLink: identity.mapLink }
      : { name: me.gymName ?? '', place: null, mapLink: '' },
    monthKey,
    history,
    month,
    current: current ?? month,
    arrangements,
    payouts,
    packs,
    unmarked,
  };
}
