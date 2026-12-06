/**
 * The roster — everything /clients shows, derived from server rows.
 *
 * A PORT of `app/src/clients/roster.ts`, with three adaptations for the web:
 *
 *   1 · `weeklySchedule` arrives as a parsed array, not a JSON string — the
 *       REST response already deserialised it.
 *   2 · `membershipStatus` arrives nullable, because a response from a backend
 *       older than 28 Aug 2026 does not carry it. Absent reads as available,
 *       which is the right way round: the band is a claim that a number cannot
 *       be reached, and a claim needs evidence.
 *   3 · `syncStatus` / `queued` do not exist — the web is online-only.
 *
 * Everything else — the band table, the weights, the thresholds, the phrasings
 * — is copied from the mobile file, because the point of `ATTENTION_BANDS` being
 * a shared export is that "needs attention" means the same thing on both halves.
 *
 * ── AND ONE LAYER THE MOBILE FILE DOES NOT HAVE YET · 27 Aug 2026 ────────────
 *
 * The derived STATUS TAG (`ClientTag`) and the tier the default sort runs on
 * (`attentionTier`) are this half's, on the product owner's instruction. Three
 * things about that, stated rather than left to be discovered:
 *
 *   · Nothing was re-weighted to do it. `attentionWeight`, the bands, the
 *     severities and every phrasing are untouched — the tier sits ABOVE the
 *     weight and the weight still orders rows inside it, so no row on this screen
 *     is worded or coloured differently from the same row on Today.
 *   · The tags are derived from what is already on the wire. No column, no
 *     endpoint, no field: `endDate` on `PackageResponse` and `no_show` on
 *     `SessionResponse` were both already there and simply unread here.
 *   · The phone's roster still sorts by weight alone and has no tags. `app/` is
 *     not edited from this half without being asked, so this is a known
 *     divergence and not a drift — whoever closes it moves both halves in one
 *     commit and deletes this block.
 */

import {
  MISSED_STREAK,
  PACK_ENDING,
  PACK_EXPIRING_DAYS,
  QUIET_DAYS,
  attentionSeverity,
  attentionWeight,
  missedLine,
  moneyBand,
  moneyLine,
  moneyMagnitude,
  packBand,
  packEndedLine,
  packExpiryLine,
  packLine,
  packStanding,
  quietLine,
  type AttentionBand,
} from '@/lib/today/deck';
import { DAY_MS, WEEKDAYS_LONG, daysBetween, isoWeekday, startOfDay } from '@/lib/today/time';
import { readMode, type DeliveryMode } from '@/lib/today/mode';
import type { ClientWire, PackageWire } from './api';
import { asGender, type Gender } from './gender';
import { followUpDue, followUpLine, followUpPhrase, followUpState, sourceLabel } from './lead';

/** Money is a decimal string on the wire. (Not imported from `./api`, which is server-only.) */
const num = (v: string | number | null | undefined): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/* ---------------------------------------------------------------- constants */

export const INVITE_STALE_DAYS = 3;
export const INDEX_RAIL_MIN = 40;

/**
 * The status-tag thresholds (27 Aug 2026). Four of the five reuse a deck
 * constant on purpose — the brief's numbers and the ladder's turned out to be
 * the same numbers, and a tag that said *Expiring* at a different count from the
 * row that says *Pack ends in 2 sessions* would be the same client described
 * twice:
 *
 *   Expiring  ≤ PACK_ENDING sessions  or  ≤ PACK_EXPIRING_DAYS days
 *   At risk   MISSED_STREAK in a row, MISSED_RECENT inside MISSED_WINDOW_DAYS,
 *             or silent past their own gap (never sooner than QUIET_DAYS)
 *   Lapsed    LAPSED_DAYS with nothing delivered
 *
 * `LAPSED_DAYS` is the one new number, and it is a boundary rather than a
 * threshold: past it a client is not "at risk" any more — being at risk implies
 * there is something left to save.
 */
export const LAPSED_DAYS = 30;

/**
 * "Missed 2+ sessions" read the other way — 2 no-shows inside the last month,
 * whether or not they were consecutive.
 *
 * The deck's `missed` band is a STREAK (`MISSED_STREAK` no-shows in a row over
 * settled sessions) and that stays exactly as it is: it writes the row's line,
 * and two screens on this half phrasing one client differently is the bug
 * `deck.ts`'s phrasing helpers exist to prevent. This is the TAG's rule only.
 * Two absences a fortnight apart with a delivered session between them is not a
 * streak and is a client drifting, which is what the tag has to catch.
 */
export const MISSED_RECENT = 2;
export const MISSED_WINDOW_DAYS = 30;

const EVENING_FROM = 16;
const NIGHT_FROM = 20;

const DEAD_PACKAGE = new Set(['cancelled', 'canceled', 'completed', 'expired', 'refunded']);

/* -------------------------------------------------------------------- types */

export type RosterStatus = 'active' | 'paused' | 'invited' | 'archived' | 'inactive' | 'prospect';
export type AttentionKind =
  | 'setup'
  | 'overdue'
  | 'quiet'
  | 'pack'
  | 'missed'
  | 'invite'
  | 'unavailable'
  /** V48 — a prospect's follow-up is today or has passed. */
  | 'follow-up';
export type Batch = 'morning' | 'evening' | 'night' | 'none';

/**
 * The tag on every row — DERIVED, never set by a trainer.
 *
 * That is the whole point of it: a status a trainer has to maintain is a status
 * that is wrong by the second week, and the six facts below are all already on
 * the wire. `paused` is the one exception and it is not really one — a trainer
 * pausing a client is them stating a fact, not maintaining a label, and it wins
 * over every derived tag because a paused client who has not trained for three
 * weeks is not drifting, they are paused.
 *
 * The tags are EXCLUSIVE and ordered — a client can be all of at-risk, expiring
 * and owing at once, and the row shows one tag. See `readTag`.
 */
export type ClientTag = 'at-risk' | 'expiring' | 'lapsed' | 'prospect' | 'paused' | 'active';

/** A tag, or `all`. The filters across the top of the screen are exactly these. */
export type Segment = 'all' | ClientTag;
export type SortKey = 'attention' | 'name' | 'recent' | 'left' | 'owed' | 'follow-up';

export interface RosterRow {
  id: string;
  name: string;
  phone?: string;
  status: RosterStatus;
  /** The derived tag. One per row, from `readTag`. */
  tag: ClientTag;
  mode: DeliveryMode;
  letter: string;
  line: string;
  severity?: 'alert' | 'critical';
  /** `packageId` on a `pack` row: the one Renew repeats (Today A3). */
  attention?: { kind: AttentionKind; action: string; weight: number; packageId?: string };
  setupStep?: 'schedule' | 'plan';
  /**
   * The pack the Sessions-left figure reads. `ended`: it ran past its end date and its sessions are lost (22 Nov 2026 —
   * it drew as a healthy green bar). `daysLeft`: to its end date, so a pack ending this week is flagged by DATE as well as
   * by count, the same `PACK_EXPIRING_DAYS` the tag and the line use.
   */
  pack?: { remaining: number; total?: number; ended?: boolean; daysLeft?: number | null };
  owed: number;
  /**
   * Money owed past `OVERDUE_DAYS` — the same `moneyBand` split Today uses.
   * False on a paused client, who raises no money row anywhere.
   */
  owedLate: boolean;
  /**
   * EVERY band this client raised, not only the one that won `attention`.
   *
   * The strip used to count `attention.kind`, which is the single TOP band, so a
   * client whose pack was ending AND who owed ₹9,000 for fifteen days was counted
   * as *pack ending* and the overdue tile read ₹0 while Today and Business both
   * said ₹12,000. The tiles answer *how many clients have this problem*, which is
   * every band raised; the row's line still shows the most urgent one.
   */
  raised: AttentionKind[];
  quietDays: number | null;
  lastLoggedAt: number | null;
  /**
   * The last session actually DELIVERED — a workout log, or a scheduled session
   * marked done, whichever is later.
   *
   * Not the same as `lastLoggedAt`, which is logs only. The row prints this one
   * because "last attended" is a fact about the client and an unlogged session
   * they turned up to is still a session they turned up to; the `quiet` band
   * keeps reading `lastLoggedAt`, because that one is a fact about the trainer's
   * logging and the deck already says so.
   */
  lastAttendedAt: number | null;
  /** Consecutive no-shows over settled sessions — the deck's `missed` streak. */
  missedStreak: number;
  sessionsLeft: number | null;
  batch: Batch;
  /** V43: the stated answer, or `unset` when the client has not given one. Never inferred from a name. */
  gender: GenderFilter;
  /** V48: the prospect's next follow-up (ISO date), for the *Follow-up date* sort. Null when none. */
  followUpOn: string | null;
  /** The last lead contact's outcome, so the row menu's Archive can start at the reason it already gave (P-1). */
  lastLeadOutcome: string | null;
}

export interface Tally {
  overdueAmt: number;
  overdueCount: number;
  dueAmt: number;
  dueCount: number;
  quiet: number;
  ending: number;
  missed: number;
  setup: number;
}

export interface Roster {
  rows: RosterRow[];
  /** One per filter chip, so the chip can print its own count. */
  counts: Record<Segment, number>;
  /**
   * How many rows carry an attention row. NOT a segment any more — it is the
   * union of four tags plus money, so it groups the list and heads the group; it
   * does not filter it.
   */
  attention: number;
  tally: Tally;
  paused: number;
  archived: number;
  /** The Archived list: from the same read, newest first — no extra request. */
  archivedRows: { id: string; name: string; reason: string | null; note: string | null; archivedAt: number | null }[];
  firstRun: boolean;
}

/**
 * WHAT THE SUMMARY STRIP COUNTS — one key per tile, and the reason it is here.
 *
 * The six figures above the table each name a subset of the rows underneath
 * them: *₹6,400 overdue > 7d · 1* is one client, *2 gone quiet* is two. Before
 * this axis existed the trainer read the number and then went and found those
 * rows by eye in a list of twenty-three, which is exactly the work the figure
 * was supposed to have already done.
 *
 * These are NOT the same cut as `money`. `owes` is "any rupee outstanding" and
 * is a question about the client; `overdue` is "outstanding past seven days"
 * and is a question about the debt. The strip already drew both separately and
 * has since the screen shipped — this only lets you press them.
 */
export type Focus = 'overdue' | 'due' | 'quiet' | 'ending' | 'missed' | 'setup';

export interface Filters {
  mode: DeliveryMode[];
  money: ('owes' | 'paid' | 'ending')[];
  batch: Batch[];
  /** OR within the axis like the other three; `unset` finds the clients whose answer is still missing. */
  gender: GenderFilter[];
  /**
   * At most one at a time, unlike every other axis here.
   *
   * The tiles are alternative readings of one roster, not facets that compose:
   * *gone quiet* and *not set up* are disjoint by construction, so a pair of
   * them selected together can only ever mean the union — which is what `all`
   * already is, one row up. A second press clears it.
   */
  focus: Focus | null;
}

export const NO_FILTERS: Filters = { mode: [], money: [], batch: [], gender: [], focus: null };

/** The gender axis: the four stated answers (`lib/clients/gender.ts`) plus *not given yet*. */
export type GenderFilter = Gender | 'unset';

export function filterCount(f: Filters): number {
  return f.mode.length + f.money.length + f.batch.length + f.gender.length + (f.focus ? 1 : 0);
}

/**
 * The predicate behind each tile, written against the SAME expressions
 * `buildRoster` tallies with.
 *
 * That is the whole contract of this function: a tile that says 2 and selects
 * three rows is worse than a tile that does nothing, so the count and the
 * filter must not be able to drift. `overdue`/`due` split on `severity` here
 * because that is how `overdueLateRows`/`dueSoonRows` split there, and the
 * other four read `attention.kind` because that is what the tally counts.
 */
export function matchesFocus(r: RosterRow, focus: Focus): boolean {
  switch (focus) {
    case 'overdue':
      return r.raised.includes('overdue') && r.owedLate;
    case 'due':
      return r.raised.includes('overdue') && !r.owedLate;
    case 'quiet':
      return r.raised.includes('quiet');
    case 'ending':
      return r.raised.includes('pack');
    case 'missed':
      return r.raised.includes('missed');
    case 'setup':
      return r.raised.includes('setup');
  }
}

/** The tile labels, in the strip's own order. Used by the removable chip row. */
export const FOCUS_LABEL: Record<Focus, string> = {
  overdue: 'Overdue',
  due: 'Due soon',
  quiet: 'Gone quiet',
  ending: 'Pack ending',
  missed: 'Missed 2+',
  setup: 'Not set up',
};

/**
 * The tags, in the order they are drawn — worst first, so the filter row reads
 * the same way the default sort does.
 *
 * `tone` is a webapp.css `.tag--*` variant. Two of the six are deliberately
 * neutral: *Lapsed* and *Paused* are both states where nothing is going wrong
 * any more, one because it is over and one because it was chosen. A tone on
 * every row is a tone on no row.
 */
export const TAGS: { key: ClientTag; label: string; tone: string; hint: string }[] = [
  { key: 'at-risk', label: 'At risk', tone: 'tag--danger', hint: 'Missed 2 or more, or quiet past their own gap' },
  { key: 'expiring', label: 'Expiring', tone: 'tag--warn', hint: '2 sessions or 7 days left' },
  /* '' is the base `.tag` — surface-3 on ink-2, the neutral one. */
  { key: 'lapsed', label: 'Lapsed', tone: '', hint: 'Nothing delivered in 30 days' },
  { key: 'active', label: 'Active', tone: 'tag--ok', hint: 'Training at the frequency you set' },
  { key: 'prospect', label: 'Prospect', tone: 'tag--info', hint: 'An enquiry — not training yet' },
  { key: 'paused', label: 'Paused', tone: '', hint: 'Paused by you' },
];

export const TAG_LABEL: Record<ClientTag, string> = TAGS.reduce(
  (acc, t) => { acc[t.key] = t.label; return acc; },
  {} as Record<ClientTag, string>,
);

export const TAG_TONE: Record<ClientTag, string> = TAGS.reduce(
  (acc, t) => { acc[t.key] = t.tone; return acc; },
  {} as Record<ClientTag, string>,
);

/**
 * The filter row: *All* and then one chip per tag, in the tags' own order.
 *
 * *Needs attention* and *Invited* were the two chips this replaced. Attention is
 * not a state a client is in — it is the union of four of them, and it is
 * already what the default sort and the group header say; *Invited* became
 * *Prospect*, which is the same set of clients under the name the product uses
 * for them. Money is deliberately NOT a chip here: it is not a tag, it has its
 * own axis in the filter panel (*Pending* / *Paid up*), and it is a column on
 * every row.
 */
export const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'all', label: 'All' },
  ...TAGS.map((t) => ({ key: t.key as Segment, label: t.label })),
];

export const SORTS: { key: SortKey; label: string; hint?: string }[] = [
  { key: 'attention', label: 'Needs attention first', hint: 'At risk, then expiring, then pending' },
  { key: 'name', label: 'Name A–Z' },
  { key: 'recent', label: 'Last attended', hint: 'Most recent first' },
  { key: 'left', label: 'Sessions left', hint: 'Fewest first' },
  { key: 'owed', label: 'Amount pending', hint: 'Highest first' },
  { key: 'follow-up', label: 'Follow-up date', hint: 'Prospects, soonest first' },
];

/* -------------------------------------------------------------------- input */

export interface RosterInput {
  clients: ClientWire[];
  packages: PackageWire[];
}

/* ------------------------------------------------------------------- rules */

const lower = (v: string | undefined | null): string => (v ?? '').toLowerCase();

function readStatus(raw: string): RosterStatus {
  const value = lower(raw);
  if (value === 'paused' || value === 'on_hold') return 'paused';
  if (value === 'invited') return 'invited';
  if (value === 'archived') return 'archived';
  if (value === 'inactive') return 'inactive';
  if (value === 'prospect') return 'prospect';
  return 'active';
}

function parseDay(value?: string | null): number | null {
  if (!value) return null;
  const t = Date.parse(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(t) ? null : t;
}

function programLine(
  program: ClientWire['program'] | undefined,
  now: number,
): string | null {
  if (!program) return null;
  const label = program.name?.trim();
  if (!label) return null;

  const start = parseDay(program.startDate);
  const end = parseDay(program.endDate);
  if (start === null) return label;

  const week = Math.floor((startOfDay(now) - startOfDay(start)) / (7 * DAY_MS)) + 1;
  if (week < 1) return label;
  if (end === null) return `${label} · Week ${week}`;

  const total = Math.max(1, Math.ceil((startOfDay(end) - startOfDay(start)) / (7 * DAY_MS)));
  return `${label} · Week ${Math.min(week, total)} of ${total}`;
}

const DAY_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(at: number): string {
  const d = new Date(at);
  return `${d.getDate()} ${DAY_NAMES[d.getMonth()]}`;
}

/** The client's batch from their weekly slots (api-contract Clients): the earliest start decides. */
function readBatch(slots: ClientWire['slots']): Batch {
  if (slots.length === 0) return 'none';
  const hour = Math.min(...slots.map((s) => Number(s.start.slice(0, 2))));
  if (hour < 12) return 'morning';
  if (hour >= NIGHT_FROM) return 'night';
  return hour >= EVENING_FROM ? 'evening' : 'morning';
}

function groupBy<T extends { clientId: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(row.clientId);
    if (list) list.push(row);
    else out.set(row.clientId, [row]);
  }
  return out;
}

/** Inline port of `app/src/clients/schedule.ts`'s `onboardingStep`. */
function onboardingStep(input: {
  weeklySchedule: Array<unknown>;
  hasLiveProgram: boolean;
  hasWorkouts: boolean;
}): 'schedule' | 'plan' | null {
  if (input.hasWorkouts) return null;
  const hasSchedule = input.weeklySchedule.length > 0;
  if (!hasSchedule) return input.hasLiveProgram ? null : 'schedule';
  return input.hasLiveProgram ? null : 'plan';
}

/* -------------------------------------------------------------------- build */

export function buildRoster(input: RosterInput, now: number): Roster {
  const byPackage = groupBy(input.packages);

  const rows = input.clients
    .filter((c) => readStatus(c.status) !== 'archived')
    .map((c) => buildRow(c, now, byPackage));

  const counts: Record<Segment, number> = {
    all: rows.length,
    'at-risk': rows.filter((r) => r.tag === 'at-risk').length,
    expiring: rows.filter((r) => r.tag === 'expiring').length,
    lapsed: rows.filter((r) => r.tag === 'lapsed').length,
    active: rows.filter((r) => r.tag === 'active').length,
    prospect: rows.filter((r) => r.tag === 'prospect').length,
    paused: rows.filter((r) => r.tag === 'paused').length,
  };

  /* The tally is `matchesFocus` counted, so a tile's figure and the rows it
     selects cannot drift — and both read every band raised, not the top one. */
  const attentionRows = rows.filter((r) => r.attention);
  const where = (focus: Focus) => rows.filter((r) => matchesFocus(r, focus));
  const overdueLateRows = where('overdue');
  const dueSoonRows = where('due');

  const tally: Tally = {
    overdueAmt: overdueLateRows.reduce((s, r) => s + r.owed, 0),
    overdueCount: overdueLateRows.length,
    dueAmt: dueSoonRows.reduce((s, r) => s + r.owed, 0),
    dueCount: dueSoonRows.length,
    quiet: where('quiet').length,
    ending: where('ending').length,
    missed: where('missed').length,
    setup: where('setup').length,
  };

  return {
    rows,
    counts,
    attention: attentionRows.length,
    tally,
    paused: counts.paused,
    archived: input.clients.filter((c) => readStatus(c.status) === 'archived').length,
    archivedRows: input.clients
      .filter((c) => readStatus(c.status) === 'archived')
      .map((c) => ({ id: c.id, name: c.name?.trim() || 'Client', reason: c.archiveReason, note: c.archiveNote, archivedAt: c.archivedAt }))
      .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0)),
    firstRun: input.clients.length === 0,
  };
}

export function buildRow(
  client: ClientWire,
  now: number,
  byPackage: Map<string, PackageWire[]>,
): RosterRow {
  const status = readStatus(client.status);
  const name = client.name?.trim() || 'Client';
  const packs = byPackage.get(client.id) ?? [];

  /* money — `amountDue` on each pack, computed on the server; how long it has
     been owed runs from the oldest due date among the packs still owing. */
  const owing = packs.filter((p) => num(p.amountDue) > 0);
  const owed = owing.reduce((sum, p) => sum + num(p.amountDue), 0);
  const dueDays = owing.map((p) => parseDay(p.dueDate) ?? p.createdAt);
  const owedDays = dueDays.length > 0 ? Math.max(0, daysBetween(Math.min(...dueDays), now)) : 0;

  /* pack */
  /* A single session's sale is not a pack (V41's rule for the portal, and `!p.sessionId` below): counted here its "1 of 1"
     won the minimum, so a paused client with 8 left read "1 sessions left" beside a 9/9 tile (29 Nov 2026). */
  const livePacks = packs.filter((p) => !DEAD_PACKAGE.has(lower(p.status)) && !p.sessionId);
  const remaining = livePacks
    .map((p) => p.sessionsRemaining)
    .filter((n): n is number => typeof n === 'number');
  const sessionsLeft = remaining.length > 0 ? Math.min(...remaining) : null;
  const leanest =
    sessionsLeft === null
      ? undefined
      : livePacks.find((p) => p.sessionsRemaining === sessionsLeft);

  /*
   * The pack that RAISES the row is the worst of theirs by band, not the one with
   * the fewest sessions — `deck.ts`'s rule: a nearly-empty pack that runs to
   * December and a full one that expires on Friday, and "fewest sessions" picks
   * the wrong one. The `Sessions left` COLUMN still shows the leanest.
   */
  let worstPack: {
    band: AttentionBand; remaining: number; daysLeft: number | null; id: string;
    /** Set when the pack has already run past its end date — `deck.ts`'s rule. */
    endedAt?: number;
  } | null = null;
  /* A pack running now (by `deck.ts`'s reading), which is what renews a closed one. */
  const hasRunning = packs.some((p) =>
    // A paused pack is still the client's running one (9 Nov 2026), so it renews a closed one as well.
    !p.sessionId && packStanding({ ...p, updatedAt: p.createdAt }, now)?.kind === 'live');
  for (const p of packs) {
    /* V32 · a single session's own sale is not a pack: no band, no Renew (its money is still counted above). */
    if (p.sessionId) continue;
    /* A paused pack raises no band: its date is frozen and today is not. */
    if (p.pausedAt) continue;
    if (typeof p.sessionsRemaining !== 'number') continue;
    /* `updatedAt` is not on this wire, so a pack USED UP is not raised here —
       only one run past its date, which the date alone can tell. */
    const standing = packStanding({ ...p, updatedAt: p.createdAt }, now);
    if (standing === null || standing.kind === 'used') continue;
    if (standing.kind === 'ended' && hasRunning) continue;
    const endsAt = parseDay(p.endDate);
    const daysLeft = endsAt === null ? null : Math.max(0, daysBetween(now, endsAt));
    const band = standing.kind === 'ended' ? 'pack-expiring' : packBand(p.sessionsRemaining, daysLeft);
    if (band === null) continue;
    if (worstPack === null || attentionWeight(band) > attentionWeight(worstPack.band)) {
      worstPack = {
        band, remaining: p.sessionsRemaining,
        daysLeft: standing.kind === 'ended' ? 0 : daysLeft, id: p.id,
        endedAt: standing.kind === 'ended' ? standing.endedAt : undefined,
      };
    }
  }

  /* quiet and attended — both `stats.lastDoneAt`, the newest delivered session */
  const lastLoggedAt = client.stats.lastDoneAt;
  const lastAttendedAt = client.stats.lastDoneAt;
  const quietDays =
    client.program && status === 'active'
      ? daysBetween(lastLoggedAt ?? client.createdAt, now)
      : null;

  /* missed — the server counts the streak over the whole history (settled sessions only). */
  const missedStreak = client.stats.missedStreak;
  const missedRecent = 0;

  /* attention */
  let attention: RosterRow['attention'];
  let line: string | null = null;
  let severity: RosterRow['severity'];

  const inviteDays = daysBetween(client.createdAt, now);

  const setupStep =
    status === 'active'
      ? onboardingStep({
          weeklySchedule: client.slots,
          hasLiveProgram: client.program !== null,
          hasWorkouts: client.stats.sessionsDone > 0,
        })
      : null;

  const candidates: {
    band: AttentionBand;
    kind: AttentionKind;
    action: string;
    magnitude: number;
    line: string;
  }[] = [];

  /*
   * The number belongs to a trainer account, so no invite can ever reach it.
   *
   * The first band, above money, and deliberately: every other attention item is
   * a thing that became true over time and will still be true tomorrow, whereas
   * this one is a typo the trainer made seconds ago and can fix in seconds.
   * Ranking it below an overdue payment would bury the one item on the roster
   * that is actually a data-entry mistake — and the trainer would go on
   * believing they had invited somebody they had not.
   *
   * The client themselves is untouched by it: they can be scheduled, logged and
   * billed exactly like anyone else. Only app access is impossible.
   *
   * Copied from the mobile file rather than re-derived — this half went without
   * the band entirely until `membershipStatus` reached `GET /v1/clients`, and
   * the whole point of the port is that "needs attention" means the same thing
   * on both halves.
   */
  if (lower(client.membershipStatus ?? '') === 'unavailable') {
    candidates.push({
      band: 'unavailable',
      kind: 'unavailable',
      action: 'Fix number',
      magnitude: 0,
      line: 'That number is a trainer account — they can’t be invited',
    });
  }

  /* V48 — a prospect's follow-up, due today or missed. The same band, line and verb as Today's row, so the two
     screens say one thing; it navigates to the file, where the Lead card has Call, WhatsApp and Log. */
  const lead = client.lead;
  if (status === 'prospect' && lead?.nextFollowUpOn && followUpDue(lead.nextFollowUpOn, now)) {
    const s = followUpState(lead.nextFollowUpOn, now);
    candidates.push({
      band: 'follow-up',
      kind: 'follow-up',
      action: 'Follow up',
      magnitude: s.kind === 'late' ? s.days : 0,
      line: followUpLine(lead, now),
    });
  }

  if (setupStep) {
    candidates.push({
      band: 'setup',
      kind: 'setup',
      action: 'Set up',
      magnitude: 0,
      /* *Not in your week yet — pick their training days* until this pass, and
         the clause was the only one of its kind on the screen. Every other line
         this function writes is a STATE and nothing else — *Pack is empty*,
         *Missed the last 2 sessions*, *Week picked, no plan on it yet*, which is
         this band's own sibling two characters below — and the verb lives in
         `action`, which the roster draws as a button on the same row. This one
         said the state AND the instruction, so the row read *Not in your week
         yet — pick their training days · Set up*.

         It was also, at 324px, the widest line in the table by 50px, and the
         roster's What's-up track is sized off the widest line: one row's extra
         clause was setting a column width for all twenty-three. Cutting it to
         the state alone is 130px and matches the sibling. */
      line:
        setupStep === 'schedule'
          ? 'Not in your week yet'
          : 'Week picked, no plan on it yet',
    });
  }

  if (status !== 'paused') {
    if (owed > 0) {
      const band = moneyBand(owedDays, false);
      candidates.push({
        band,
        kind: 'overdue',
        action: 'Remind',
        magnitude: moneyMagnitude(owed),
        line: moneyLine(owed, owedDays, band === 'overdue-late'),
      });
    }
    if (quietDays !== null && quietDays >= QUIET_DAYS) {
      candidates.push({
        band: 'quiet',
        kind: 'quiet',
        /* `Check in`, not `Nudge` — Today's word for this band since 27 Aug 2026,
         * and now that `missed` is raised here too the roster would otherwise
         * offer two different verbs for one act: asking after somebody. */
        action: 'Check in',
        magnitude: quietDays,
        line: quietLine(quietDays),
      });
    }
    if (worstPack) {
      const { band, remaining: left, daysLeft } = worstPack;
      const byDate = band === 'pack-expiring' && daysLeft !== null;
      candidates.push({
        band,
        kind: 'pack',
        action: 'Renew',
        /* Fewer left is more urgent inside the two session bands; fewer DAYS left
         * is more urgent inside the date band. Same axis, different unit, and
         * `attentionWeight` clamps so a magnitude cannot reach the band above. */
        magnitude: byDate ? PACK_EXPIRING_DAYS - daysLeft! : PACK_ENDING - left,
        /* The sentence follows the BAND, not the data: a pack in `pack-expiring`
         * landed there because of its date, so it says the date. */
        line: worstPack.endedAt !== undefined
          ? packEndedLine(worstPack.endedAt, left)
          : byDate
            ? packExpiryLine(daysLeft!, WEEKDAYS_LONG[isoWeekday(now + daysLeft! * DAY_MS)])
            : packLine(left),
      });
    }
    /*
     * Both readings of "missed 2+" raise the row, and the SENTENCE says which one
     * did — because a tag reading *At risk* over a line reading *Base · Week 5*
     * is a claim about somebody the trainer knows with no evidence attached, and
     * the first thing they will do is stop believing the tag.
     *
     * The streak keeps `deck.ts`'s wording exactly. The scattered case gets its
     * own, and that phrasing lives HERE rather than in `deck.ts` on purpose: it
     * is a different fact, and `deck.ts` is a port of the phone's file — a
     * helper added there that the phone does not have is the drift the header of
     * this file exists to prevent.
     */
    if (missedStreak >= MISSED_STREAK) {
      candidates.push({
        band: 'missed',
        kind: 'missed',
        action: 'Check in',
        // A longer streak is more urgent, and it saturates fast on purpose: four
        // missed in a row and five are the same conversation.
        magnitude: missedStreak,
        line: missedLine(missedStreak),
      });
    } else if (missedRecent >= MISSED_RECENT) {
      candidates.push({
        band: 'missed',
        kind: 'missed',
        action: 'Check in',
        // Below any streak of the same size, which is what a lower magnitude in
        // the same band means: two in a row is worse news than two in a month.
        magnitude: Math.max(1, missedRecent - 1),
        line: `Missed ${missedRecent} sessions in ${MISSED_WINDOW_DAYS} days`,
      });
    }
    if (status === 'invited' && inviteDays >= INVITE_STALE_DAYS) {
      candidates.push({
        band: 'invite-stale',
        kind: 'invite',
        action: 'Resend',
        magnitude: inviteDays,
        line: `Invited ${inviteDays} days ago · not set up`,
      });
    }
  }

  const top = candidates
    .map((c) => ({ ...c, weight: attentionWeight(c.band, c.magnitude) }))
    .sort((a, b) => b.weight - a.weight)[0];

  if (top) {
    attention = {
      kind: top.kind, action: top.action, weight: top.weight,
      packageId: top.kind === 'pack' ? worstPack?.id : undefined,
    };
    severity = attentionSeverity(top.band);
    line = top.line;
  } else if (status === 'paused') {
    const back = parseDay(client.pausedUntil);
    /* A return date that has PASSED is the news, not the pause. "back 28 Oct"
       read on 6 Nov says the client is coming back when they were due nine days
       ago; nothing resumes a client on its own (resuming rebooks their week and
       restarts their packs, which is the trainer's call), so the line says the
       date was missed and the row's menu carries Resume. */
    const overdueBy = back !== null ? daysBetween(back, now) : 0;
    const tail = back !== null
      ? overdueBy > 0
        ? `was due back ${shortDate(back)} · ${overdueBy} day${overdueBy === 1 ? '' : 's'} ago`
        : `back ${shortDate(back)}`
      : sessionsLeft === null ? 'no pack' : `${sessionsLeft} session${sessionsLeft === 1 ? '' : 's'} left`;
    line = `Paused ${shortDate(client.pausedAt ?? now)} · ${tail}`;
  } else if (status === 'invited') {
    line = `Invited ${inviteDays === 0 ? 'today' : `${inviteDays} days ago`}`;
  }

  /* A prospect with nothing due says what the enquiry is: when to get back to them, else where they came from. */
  if (!line && status === 'prospect' && lead) {
    if (lead.nextFollowUpOn) line = followUpPhrase(lead.nextFollowUpOn, now);
    else if (lead.source) line = `Enquiry · ${sourceLabel(lead.source)}${lead.interestedPackName ? ` · ${lead.interestedPackName}` : ''}`;
  }

  if (!line) {
    line =
      programLine(client.program, now) ??
      (lastLoggedAt ? `Last session ${shortDate(lastLoggedAt)}` : 'No plan yet');
  }

  const letter = (name[0] ?? '#').toUpperCase();

  /*
   * Silence is measured from the last DELIVERED session, and from `createdAt`
   * when there has never been one — so a client added this morning is not
   * lapsed, and one added five weeks ago who never started is.
   */
  const silentDays = daysBetween(lastAttendedAt ?? client.createdAt, now);

  const tag = readTag({
    status,
    silentDays,
    dormantAfter: dormantAfterDays(client.slots),
    missedStreak,
    missedRecent,
    packBand: worstPack?.band ?? null,
    hasAttended: lastAttendedAt !== null,
  });

  return {
    id: client.id,
    name,
    phone: client.phone ?? undefined,
    status,
    tag,
    mode: readMode({ client: client.schedule.deliveryMode }),
    letter: /[A-Z]/.test(letter) ? letter : '#',
    line,
    severity,
    attention,
    setupStep: setupStep ?? undefined,
    pack: leanest
      ? {
          remaining: leanest.sessionsRemaining ?? 0,
          total: leanest.sessionsTotal ?? undefined,
          ended: packStanding({ ...leanest, updatedAt: leanest.createdAt }, now)?.kind === 'ended',
          daysLeft: (() => {
            const ends = parseDay(leanest.endDate);
            return ends === null ? null : Math.max(0, daysBetween(now, ends));
          })(),
        }
      : undefined,
    owed,
    owedLate: status !== 'paused' && owed > 0 && moneyBand(owedDays, false) === 'overdue-late',
    raised: candidates.map((c) => c.kind),
    quietDays,
    lastLoggedAt,
    lastAttendedAt,
    missedStreak,
    sessionsLeft,
    batch: readBatch(client.slots),
    gender: asGender(client.gender) ?? 'unset',
    followUpOn: status === 'prospect' ? lead?.nextFollowUpOn ?? null : null,
    lastLeadOutcome: lead?.lastOutcome ?? null,
  };
}

/**
 * Their own gap, doubled — how long silence has to run before it is drift.
 *
 * `weeklySchedule` is how many times a week the trainer said this client trains,
 * so the gap between sessions is 7 / that, and missing two of them is the first
 * moment worth a word. Doubled rather than exact because one skipped session is
 * a busy week: a 3×-a-week client is at risk after a week of silence, a
 * once-a-week client after a fortnight.
 *
 * Floored at `QUIET_DAYS`, which is the reason a client with no schedule at all
 * still gets an answer: with nothing said about frequency the deck's own
 * seven-day rule is the best available, and it is the number the `quiet` band
 * uses on the same row.
 */
function dormantAfterDays(weeklySchedule?: Array<unknown> | null): number {
  const perWeek = Array.isArray(weeklySchedule) ? weeklySchedule.length : 0;
  if (perWeek <= 0) return QUIET_DAYS;
  return Math.max(QUIET_DAYS, Math.max(1, Math.ceil(7 / perWeek)) * 2);
}

/**
 * The one tag a row shows, from the six a client can qualify for at once.
 *
 * The order below IS the decision, and every step of it is one that could have
 * gone the other way:
 *
 *   1 `paused` — a trainer's own statement outranks anything derived from data
 *     they paused on purpose.
 *   2 `prospect` — an enquiry cannot be at risk, quiet or lapsed; there is
 *     nothing yet to be at risk OF. It stops being one the moment they attend,
 *     whatever their status row still says.
 *   3 `lapsed` — ABOVE at-risk, not below it. At risk means there is something
 *     left to save; a month of silence is past that, and a roster that calls a
 *     client of six weeks ago "at risk" is a roster that never tells the trainer
 *     who has actually gone.
 *   4 `at-risk` — the drift, by either reading of "missed 2+".
 *   5 `expiring` — below at-risk because a pack running out on somebody who is
 *     still turning up is a renewal conversation, and the same pack on somebody
 *     who has stopped is a leaving one. Both are urgent; only one is about the
 *     pack.
 *   6 `active` — the fallback, and it means what the brief says: attending
 *     inside their expected frequency, with nothing else true of them.
 */
function readTag(input: {
  status: RosterStatus;
  silentDays: number;
  dormantAfter: number;
  missedStreak: number;
  missedRecent: number;
  packBand: AttentionBand | null;
  hasAttended: boolean;
}): ClientTag {
  if (input.status === 'paused') return 'paused';
  if (input.status === 'prospect') return 'prospect';
  if (input.status === 'invited' && !input.hasAttended) return 'prospect';
  /* `inactive` is the server's own word for a roster row nobody has touched;
   * it is the same thing this screen calls lapsed, so it is not a seventh tag. */
  if (input.status === 'inactive') return 'lapsed';
  if (input.silentDays >= LAPSED_DAYS) return 'lapsed';
  if (input.missedStreak >= MISSED_STREAK) return 'at-risk';
  if (input.missedRecent >= MISSED_RECENT) return 'at-risk';
  if (input.silentDays > input.dormantAfter) return 'at-risk';
  /* Every pack band — empty, ending by count, expiring by date. The tag is one
   * word for "this pack is nearly over", and which axis it is nearly over on is
   * what the row's own line says. */
  if (input.packBand !== null) return 'expiring';
  return 'active';
}

/* ---------------------------------------------------------------- sort/filter */

/**
 * The default order, and it is never alphabetical: at risk, then expiring, then
 * dues, then everyone else.
 *
 * This is a TIER above `attentionWeight`, not a replacement for it. The ladder
 * in `deck.ts` ranks by what is at stake — a package running out outranks money
 * owed, which is the decision of 27 Aug 2026 and is right for a queue of things
 * to DO. This screen is a list of PEOPLE, and the brief orders it by who is
 * closest to leaving: the client drifting away comes before the pack that needs
 * renewing, because renewing a pack for somebody who has stopped coming is not a
 * conversation that happens.
 *
 * So the tier decides which group a row is in and `attentionWeight` orders it
 * inside that group — which keeps every phrasing, severity and within-band
 * ordering identical to Today's. Two rows in the same tier with no attention row
 * at all fall through to the name, so the tail of the list is stable.
 *
 * Dues is a tier without being a tag: money is a state, not a state of the
 * client, and it is a column on every row.
 */
function attentionTier(r: RosterRow): number {
  if (r.tag === 'at-risk') return 0;
  if (r.tag === 'expiring') return 1;
  if (r.owed > 0) return 2;
  if (r.tag === 'lapsed') return 3;
  if (r.tag === 'prospect') return 4;
  /* Last, below plain Active. A paused client is the one row on the roster where
   * nothing is expected to happen, so nothing about them is urgent. */
  if (r.tag === 'paused') return 6;
  return 5;
}

export function sortRows(rows: RosterRow[], key: SortKey): RosterRow[] {
  return [...rows].sort((a, b) => {
    if (key === 'attention') {
      const ta = attentionTier(a);
      const tb = attentionTier(b);
      if (ta !== tb) return ta - tb;
      const wa = a.attention?.weight ?? -1;
      const wb = b.attention?.weight ?? -1;
      if (wa !== wb) return wb - wa;
      return a.name.localeCompare(b.name);
    }
    if (key === 'name') return a.name.localeCompare(b.name);
    if (key === 'recent') {
      return (b.lastAttendedAt ?? 0) - (a.lastAttendedAt ?? 0);
    }
    if (key === 'left') {
      const la = a.sessionsLeft ?? Infinity;
      const lb = b.sessionsLeft ?? Infinity;
      return la - lb;
    }
    if (key === 'owed') return b.owed - a.owed;
    if (key === 'follow-up') {
      /* ISO dates sort as strings; a row with none goes last, then by name so two ties never swap (trap 29). */
      const fa = a.followUpOn ?? '9999-12-31';
      const fb = b.followUpOn ?? '9999-12-31';
      return fa < fb ? -1 : fa > fb ? 1 : a.name.localeCompare(b.name);
    }
    return 0;
  });
}

/**
 * Name or phone, and nothing else.
 *
 * The phone is matched on DIGITS on both sides, because a trainer reads a number
 * off a WhatsApp thread as `+91 98410 22119` and the column holds `9841022119`.
 * Two digits before that kicks in, so typing a name that starts with a letter is
 * never a phone search and `S` does not match every number containing a 5.
 */
export function searchRows(rows: RosterRow[], query: string): RosterRow[] {
  const q = query.trim().toLowerCase();
  if (q === '') return rows;
  const digits = q.replace(/\D/g, '');
  return rows.filter((r) => {
    if (r.name.toLowerCase().includes(q)) return true;
    if (digits.length >= 2 && r.phone) return r.phone.replace(/\D/g, '').includes(digits);
    return false;
  });
}

export function filterRows(rows: RosterRow[], filters: Filters, segment: Segment): RosterRow[] {
  let result = rows;

  if (segment !== 'all') result = result.filter((r) => r.tag === segment);

  if (filters.mode.length > 0) result = result.filter((r) => filters.mode.includes(r.mode));

  if (filters.money.length > 0) {
    result = result.filter((r) => {
      if (filters.money.includes('owes') && r.owed > 0) return true;
      if (filters.money.includes('paid') && r.owed === 0) return true;
      if (filters.money.includes('ending') && r.raised.includes('pack')) return true;
      return false;
    });
  }

  if (filters.batch.length > 0) result = result.filter((r) => filters.batch.includes(r.batch));

  if (filters.gender.length > 0) result = result.filter((r) => filters.gender.includes(r.gender));

  /* Last, so it narrows whatever the other three left rather than competing
     with them — a trainer who has pressed *Gone quiet* and then typed a name
     means both. */
  if (filters.focus) result = result.filter((r) => matchesFocus(r, filters.focus!));

  return result;
}
