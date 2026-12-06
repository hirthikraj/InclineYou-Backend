'use client';

import { ClaimsQueue } from '@/components/business/ClaimsQueue';
import type { PaymentClaimWire } from '@/lib/claims/types';
import { useEffect, useState } from 'react';
import type { BusinessWire } from '@/lib/practice/types';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { Check, Plus } from '@/components/shell/Icons';
import { NudgeButton } from '@/components/nudge/NudgeButton';
import { rupees } from '@/lib/today/time';
import { writeOffPayment } from '@/lib/money/actions';
import { remind as draftReminder } from '@/lib/today/actions';
import { useToast } from '@/lib/toast/store';
import {
  canInvoice,
  INVOICES_ENABLED,
  isCollected,
  methodLabel,
  packName,
  packTerms,
  viaGym,
} from '@/lib/clients/billing';
import type {
  ClientDetailWire,
  ClientPackageWire,
  ClientPaymentWire,
  PackageAdjustmentWire,
  PriceListPackWire,
} from '@/lib/clients/client-api';

import { CollectSheet } from './CollectSheet';
import { InvoiceSheet } from './InvoiceSheet';
import { DeletePaymentSheet, EditPaymentSheet, RefundSheet, WriteOffOwedSheet } from './MoneySheets';
import { PackLife, type PackLifeMode } from './PackLife';
import { PackPanel } from './PackPanel';
import { RecordPaymentSheet } from './RecordPaymentSheet';
import { dateStr, isoDateStr, longDateStr, num } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Modal, ModalHost } from '@/web-components/ui/Modal';
import { RowMenu, type RowMenuItem } from '@/web-components/ui/RowMenu';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Tag } from '@/web-components/ui/Tag';
import { newId } from '@/lib/ids';

/**
 * PAYMENTS — WHAT THIS PERSON OWES, WHAT THEY HAVE PAID, AND WHAT YOU DO NEXT.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * WHAT WAS WRONG WITH THE TAB THIS REPLACES · MEASURED 19 Sep 2026, 1536×695
 * ════════════════════════════════════════════════════════════════════════════
 *
 * **1 · It could not do anything.** On `cli_008` it reported ₹6,400 six days
 * overdue and carried no control anywhere on the screen to collect it, settle
 * it, chase it or renew the pack. The one button the tab drew was *Sell a
 * pack*, rendered only for a client with **no** pack — so the tab was mute for
 * exactly the client it was most urgent for. `recordPayment`, `markPaid`,
 * `writeOffPayment` and `sendReminder` had all existed for weeks, one screen
 * away in the money book, reachable from here by nothing.
 *
 * **2 · A help essay held 43% of the lower page.** *When the share is zero* was
 * a 607×223 card of general documentation about gym splits, drawn for every
 * client of a trainer who has a gym — including this one, whose gym share is
 * ₹0 on every row she has ever paid. It was the second-largest thing on the
 * screen and it was not about her. What replaces it is one sentence, drawn only
 * where a share actually exists, saying what THIS client's cut was.
 *
 * **3 · The Package column was 807px holding 70px of ink.** Five columns in
 * 1,409px and the void between *8 sessions* and the date was 737 of them. Capped
 * tracks now, with the surplus falling into the trailing action column — the one
 * gap on a row nobody reads as a void, because an edge control is expected to
 * sit at the edge.
 *
 * **4 · Two headings, two vocabularies.** *Subscriptions* was an `h2.small` and
 * *Past packs* a `p.small`, eight pixels of styling apart, while a comment in
 * this file claimed they were "one vocabulary rather than two". Both are `Card`
 * heads now.
 *
 * **5 · The layout was set from a style attribute.** `gridTemplateColumns`
 * inline was why `app.css` needed `!important` on `.cfgrid` at 1240 — its own
 * comment named this file as the reason and said the override could go once the
 * last caller did. The second column is gone entirely, so the grid is gone, so
 * the inline tracks are gone, and **the `!important` went with them**: this tab
 * was the last one setting layout from a style attribute on the whole route.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * INVOICES ARE OUT OF v1 (R27)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * The sheet, the column and *Raise an invoice* stay behind `INVOICES_ENABLED`
 * (MUST-19); `invoice_no` is later-schema. The rule they will follow when it
 * turns on is in `lib/clients/billing.ts`: a bill belongs to a client the
 * trainer collects from, never a gym client.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * THE MONEY BOOK CAN NOW BE CORRECTED (R73)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * A pack that is owed can have its dues written off; one fully paid can be
 * refunded, which closes it for good; a row typed wrong can be edited, and one
 * recorded by mistake deleted. `MoneySheets.tsx` carries the four sheets. A
 * refunded pack takes no payment write at all — the server refuses with
 * PACKAGE_CLOSED — so none of those controls is drawn on one.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * THREE STANDINGS, NOT TWO
 * ════════════════════════════════════════════════════════════════════════════
 *
 * A client can hold more than one live pack — every renewal taken before the
 * current one ran out leaves two rows `active`, because a sale may not be
 * edited. The old tab took `packages.find(status === 'active')` and drew the
 * one it found.
 *
 * So: **Current** is the pack the next session comes off, **Also bought** is
 * live and waiting behind it, **Past packs** is everything closed. The order is
 * `createdAt` ascending because that is the order the server SPENDS them in
 * (`sessions/{id}/done` takes the first active row it finds, and the wire hands
 * them over in creation order) — this is not the page choosing a favourite, it
 * is the page reading which one is draining.
 *
 * A queued pack gets no *Renew* of its own: renewing the pack behind the one in
 * play would sell a third. It gets *Take a payment*, because money owed on it
 * is owed now.
 */

/**
 * What a closed pack's tag should say.
 *
 * The sweep closes a pack `completed` when the sessions ran out and `expired`
 * when the calendar did with sessions still on it, and the difference is the
 * trainer's next conversation: one is a renewal, the other is a client who lost
 * something they paid for.
 */
function closedTag(pkg: ClientPackageWire): { label: string; tone: 'neutral' | 'warn' } {
  if (pkg.status === 'expired') {
    const left = pkg.sessionsRemaining ?? 0;
    return {
      label: left > 0 ? `Ran out of time · ${left} unused` : 'Ran out of time',
      tone: 'warn',
    };
  }
  if (pkg.status === 'completed') return { label: 'Finished', tone: 'neutral' };
  if (pkg.status === 'refunded') return { label: 'Refunded', tone: 'warn' };
  if (pkg.status === 'cancelled') return { label: 'Ended early', tone: 'neutral' };
  return { label: 'Closed', tone: 'neutral' };
}

/** Whole days from `now` to an ISO date, counted on the DATE and not the clock. */
function daysUntil(iso: string, now: number): number {
  const DAY = 86_400_000;
  const a = new Date(iso);
  const target = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const t = new Date(now);
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.round((target - today) / DAY);
}

/** *in 5 days* · *today* · *4 days overdue*. The tone the tile should wear with it. */
function dueRead(iso: string, now: number): { text: string; tone: 'danger' | 'warn' | 'neutral' } {
  const d = daysUntil(iso, now);
  if (d < 0) return { text: `${-d} day${d === -1 ? '' : 's'} overdue`, tone: 'danger' };
  if (d === 0) return { text: 'due today', tone: 'danger' };
  if (d <= 7) return { text: `in ${d} day${d === 1 ? '' : 's'}`, tone: 'warn' };
  return { text: `in ${d} days`, tone: 'neutral' };
}

/**
 * The live pack's status stamp.
 *
 * A paused pack is still the current one — the clock is stopped, not the
 * agreement — so it keeps its place and says so in warn rather than dropping to
 * the closed vocabulary `closedTag` speaks.
 */
function liveTag(pkg: ClientPackageWire, queued: boolean) {
  if (pkg.pausedAt != null) return <Tag tone="warn">Paused</Tag>;
  if (queued) return <Tag>Waiting</Tag>;
  return <Tag tone="acc">Current</Tag>;
}

/**
 * What is still owed on one pack — the server's `amountDue`, and nothing else.
 *
 * It is `amount − paid − written off`, never below zero, and zero on a
 * cancelled or refunded pack (L5). This file used to re-add payments itself and
 * then subtract write-offs the old server did not know about; v1's figure
 * already knows, and a second sum here is how two screens come to disagree.
 */
function owedOn(pkg: ClientPackageWire): number {
  return num(pkg.amountDue);
}

/** The pack the page read adjustments for — client-api's `livePackage` rule (the running one, else the newest). */
/** The pack's name, plus its terms unless the name already says them (`12 sessions · floor` was printed twice). */
function packLabel(pkg: ClientPackageWire): string {
  const n = packName(pkg);
  const t = packTerms(pkg);
  return !t || n.includes(t) ? n : t.includes(n) ? t : `${n} · ${t}`;
}

function livePackageId(packages: ClientPackageWire[]): string | null {
  const packs = packages.filter((p) => !p.sessionId);
  return (packs.find((p) => p.status === 'active') ?? packs[0])?.id ?? null;
}

/**
 * Can this pack be refunded? Only fully paid, with nothing written off, and
 * once — the rule `check_package_ledger()` holds on the server. Drawn only
 * where it would succeed, so the Refund button never answers a 409.
 */
function refundable(pkg: ClientPackageWire, payments: ClientPaymentWire[]): boolean {
  return (
    pkg.status !== 'refunded' &&
    num(pkg.amountPaid) > 0 &&
    num(pkg.amountPaid) >= num(pkg.amount) &&
    !payments.some((p) => p.packageId === pkg.id && p.status === 'write_off')
  );
}

export function PaymentsTab({
  client,
  packages,
  payments,
  priceList,
  adjustments,
  business = null,
  claims = null,
  now,
}: {
  client: ClientDetailWire;
  /** Every pack the client bought, newest first — closed ones included. */
  packages: ClientPackageWire[];
  /** L7 for this client, every status. */
  payments: ClientPaymentWire[];
  /** Active entries of the list this client buys from (the owner matches their type). */
  priceList: PriceListPackWire[];
  /** The live pack's life — pauses, extensions, corrections. `PackLife` draws it. */
  adjustments: PackageAdjustmentWire[];
  /** The workspace's business (V46): the invoice's From block. Null where it could not be read. */
  business?: BusinessWire | null;
  /** V50 · this client's open "I've paid" reports; drawn first, as on Business. */
  claims?: PaymentClaimWire[] | null;
  /** The page's clock. */
  now: number;
}) {
  const clientId = client.id;
  const clientName = client.name;
  const toast = useToast();

  /* `?sell={packId}` — a join request approved with a plan picked (V45) lands here with the sale open on that plan. A
     one-shot: read once into state, then stripped (AGENTS trap 26). */
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [sellPack] = useState<string | null>(() => search.get('sell'));
  /* `?renew=1` — the schedule's *Renew* on a session no pack covers (25 Nov 2026): opens the sale on the pack they
     are on, else the last one they finished, else a fresh sale. Same one-shot as `?sell`. */
  const [renewAsked] = useState<boolean>(() => search.get('renew') !== null);
  useEffect(() => {
    if (search.get('sell') || search.get('renew') !== null) router.replace(pathname, { scroll: false });
  }, [search, router, pathname]);

  /** null = shut, 'sell' = a fresh pack, or the pack being renewed with changes. */
  const [panel, setPanel] = useState<null | 'sell' | ClientPackageWire>(() => {
    if (sellPack) return 'sell';
    if (!renewAsked) return null;
    const packs = packages.filter((p) => !p.sessionId);
    const running = packs.filter((p) => p.status === 'active').sort((a, b) => a.createdAt - b.createdAt);
    const newest = [...packs].sort((a, b) => b.createdAt - a.createdAt)[0];
    return running[0] ?? newest ?? 'sell';
  });
  /** Which pack money is being recorded against, and the row it settles if any. */
  const [collecting, setCollecting] = useState<null | {
    pkg: ClientPackageWire;
    settling: ClientPaymentWire | null;
  }>(null);
  /** The Record a payment dialog (3 Dec 2026): a sale, a renewal or a balance, and the money in one go. */
  const [recording, setRecording] = useState<null | { initial: ClientPackageWire | null; start?: 'renew' }>(null);
  const [invoicing, setInvoicing] = useState<ClientPaymentWire | null>(null);
  const [writingOff, setWritingOff] = useState<ClientPaymentWire | null>(null);
  /** The pack whose dues are being forgiven, or refunded. */
  const [forgiving, setForgiving] = useState<ClientPackageWire | null>(null);
  const [refunding, setRefunding] = useState<ClientPackageWire | null>(null);
  const [editing, setEditing] = useState<ClientPaymentWire | null>(null);
  const [deleting, setDeleting] = useState<ClientPaymentWire | null>(null);
  const [busy, setBusy] = useState(false);
  /** The ledger's two readings: every pack with its payments under it, or every payment flat. */
  const [view, setView] = useState<'pack' | 'all'>('pack');
  /** The pack card's head drives PackLife's forms. */
  const [life, setLife] = useState<PackLifeMode>(null);
  /* One id per reminder attempt, kept until it lands, so a retry logs no second
     nudge (the cooldown reads that log). */
  const [reminderId, setReminderId] = useState(() => newId());

  /* ── the standings ──────────────────────────────────────────────────────── */

  /* Ascending, which is the order the server spends them in. See the header. */
  /* The pack in play is a real pack (18 Nov 2026). A single session's own sale
     is never it: it was the oldest active row often enough to sit under
     Pause · Extend · End, and the server now refuses those on a single sale
     (422 PACKAGE_SINGLE_SESSION). Live single sales still show, after the packs. */
  const live = packages
    .filter((p) => p.status === 'active' && !p.sessionId)
    .sort((a, b) => a.createdAt - b.createdAt);
  const liveSingles = packages
    .filter((p) => p.status === 'active' && !!p.sessionId)
    .sort((a, b) => a.createdAt - b.createdAt);
  const current = live[0] ?? null;
  const queued = [...live.slice(1), ...liveSingles];
  const past = packages
    .filter((p) => p.status !== 'active' && !p.sessionId)
    .sort((a, b) => b.createdAt - a.createdAt);

  const gym = viaGym(client);
  /** Whether this screen offers bills at all — never in v1 (R27), never to a gym client. */
  const billable = INVOICES_ENABLED && !gym;

  /* ── the four figures, and the order is the reading order ───────────────── */

  const billed = packages.reduce((s, p) => s + num(p.amount), 0);
  /* Server-computed per pack and summed here, never re-added from the rows. */
  const collected = packages.reduce((s, p) => s + num(p.amountPaid), 0);
  const outstanding = packages.reduce((s, p) => s + owedOn(p), 0);
  const collectedCount = payments.filter(isCollected).length;
  /* Given back on refunded packs. Collected stays gross (what came in), and the refund is said beside it (F-13). */
  const refunded = packages.reduce((s, p) => s + num(p.amountRefunded), 0);
  /* Money the trainer has decided never to chase. It is not owed and it was
     never collected — see `owedOn` — so the tile says so rather than reporting
     a clean slate the trainer did not actually get. */
  const writtenOff = payments
    .filter((p) => p.status === 'write_off')
    .reduce((s, p) => s + num(p.amount), 0);

  /* What the gym has kept of this client's payments, ever — the `split` the
     server works out from each pack's trainer share (payment_trainer_share),
     so a share renegotiated in October cannot move September's split. */
  const gymShare = payments
    .filter(isCollected)
    .reduce((s, p) => s + num(p.split?.gym), 0);

  /*
   * THE NEXT PAYMENT IS THE EARLIEST DUE DATE THAT STILL OWES MONEY, ON ANY PACK.
   *
   * Not the live pack's. A pack that closed with a balance on it is the invoice
   * most likely to be forgotten, and it is the one whose date belongs on the
   * tile — so the sort runs over every pack with something outstanding and takes
   * the front of it. Overdue sorts first by construction, which is the order a
   * trainer wants.
   */
  const nextDuePkg =
    packages
      .filter((p) => p.dueDate && owedOn(p) > 0)
      .sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime())[0] ?? null;
  const nextDue = nextDuePkg?.dueDate ? dueRead(nextDuePkg.dueDate, now) : null;
  const unpaidPacks = packages.filter((p) => owedOn(p) > 0).length;
  /* A pack that owes money and has no pending payment row has no line in the ledger at all: the debt
     was a tile and a bar and nothing a trainer could act on from the table. */
  const owedPacks = packages
    .filter((p) => owedOn(p) > 0 && !payments.some((x) => x.packageId === p.id && x.status === 'pending'))
    .sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));

  /* The server's order already: bookAt, newest first. */
  const ledger = payments;

  /* The join the table is built on. A Map rather than a `find` per row: a client
     with three packs and forty payments is 120 scans of the same array to print
     one column. */
  const byPackage = new Map(packages.map((p) => [p.id, p]));

  const first = clientName.split(' ')[0];

  /* ── writes ─────────────────────────────────────────────────────────────── */

  async function remind() {
    setBusy(true);
    const result = await draftReminder(clientId, reminderId);
    setBusy(false);
    if (result.ok) {
      setReminderId(newId());
      /* The link is the delivery. `window.open` after an `await` can be refused
         by a popup blocker and `noopener` makes the return value null either
         way, so the toast always carries a real link — a confirm that says
         *sent* when nothing opened is the worst outcome, because the nudge IS
         logged and the cooldown then suppresses the reminder that never went. */
      toast.show({
        tone: 'ok',
        title: `Reminder drafted for ${first}`,
        body: 'Read it before you send it.',
        ...(result.whatsappUrl
          ? {
              action: {
                label: 'Open WhatsApp',
                onClick: () => window.open(result.whatsappUrl, '_blank', 'noopener'),
              },
            }
          : null),
      });
    } else {
      toast.show({ tone: 'danger', title: 'The reminder was not drafted', body: result.message });
    }
  }

  async function confirmWriteOff() {
    if (!writingOff) return;
    setBusy(true);
    const result = await writeOffPayment(writingOff.id);
    setBusy(false);
    setWritingOff(null);
    toast.show(
      result.ok
        ? {
            tone: 'ok',
            variant: 'receipt',
            title: `${rupees(num(writingOff.amount))} written off`,
            body: 'It stays on the file and stops counting as collected.',
          }
        : { tone: 'danger', title: 'The write-off did not go through', body: result.message },
    );
  }

  /* ── shared nodes ───────────────────────────────────────────────────────── */

  const sellButton = (label: string) => (
    <Button variant="primary" onClick={() => setPanel('sell')}>
      <Plus size={15} />
      {label}
    </Button>
  );

  const sheets = (
    <>
      {panel && (
        <PackPanel
          clientId={clientId}
          clientName={clientName}
          clientType={client.clientType}
          priceList={priceList}
          renewing={panel === 'sell' ? null : panel}
          initialPackId={panel === 'sell' ? sellPack : null}
          onClose={() => setPanel(null)}
        />
      )}
      {collecting && (
        <CollectSheet
          pkg={collecting.pkg}
          settling={collecting.settling}
          clientName={clientName}
          clientType={client.clientType}
          onClose={() => setCollecting(null)}
        />
      )}
      {recording && (
        <RecordPaymentSheet
          client={client}
          packages={packages}
          payments={payments}
          priceList={priceList}
          initial={recording.initial}
          start={recording.start ?? null}
          now={now}
          onClose={() => setRecording(null)}
          onMoreOptions={() => {
            setRecording(null);
            setPanel('sell');
          }}
        />
      )}
      {forgiving && (
        <WriteOffOwedSheet clientId={clientId} pkg={forgiving} onClose={() => setForgiving(null)} />
      )}
      {refunding && (
        <RefundSheet clientId={clientId} clientType={client.clientType} pkg={refunding} now={now}
          onClose={() => setRefunding(null)} />
      )}
      {editing && (
        <EditPaymentSheet clientId={clientId} clientType={client.clientType} payment={editing}
          onClose={() => setEditing(null)} />
      )}
      {deleting && (
        <DeletePaymentSheet clientId={clientId} payment={deleting} onClose={() => setDeleting(null)} />
      )}
      {/* R27: unreachable while INVOICES_ENABLED is off — nothing sets `invoicing`.
          The From block is the workspace's BUSINESS (V46): its name, tagline, address, phone and UPI ID. */}
      {INVOICES_ENABLED && invoicing && (
        <InvoiceSheet
          payment={invoicing}
          pkg={byPackage.get(invoicing.packageId) ?? null}
          clientName={clientName}
          clientPhone={client.phone}
          business={business}
          onClose={() => setInvoicing(null)}
        />
      )}
      {writingOff && (
        <ModalHost onClose={() => setWritingOff(null)} cover="frame">
          <Modal
            title={`Write off ${rupees(num(writingOff.amount))}?`}
            confirm={{ label: busy ? 'Writing off…' : 'Write it off', onClick: confirmWriteOff, danger: true }}
            cancel={{ label: 'Keep chasing it', onClick: () => setWritingOff(null) }}
          >
            {/* The word reads like a delete and it is not one, so the copy says
                so before the button is pressed rather than after. */}
            Nothing is deleted. The row stays on {first}&rsquo;s file with its amount and
            its date, drops out of what you are owed, stops counting as collected, and
            turns up on the write-offs tab and in the CA export.
          </Modal>
        </ModalHost>
      )}
    </>
  );

  /* ── the nothing-sold case ──────────────────────────────────────────────── */

  if (packages.length === 0) {
    return (
      <>
        <ClaimsQueue claims={claims} now={now} />
        <Card bare>
          <EmptyState
            kind="first-run"
            title="Nothing sold yet"
            body={`A pack is what makes the sessions countable — until there is one, every session ${first} trains is off the books.`}
            action={sellButton('Sell a pack')}
          />
        </Card>
        {sheets}
      </>
    );
  }

  /* ════════════════════════════════════════════════════════════════════════
     THE TAB, FROM THE REFERENCE · 3 Dec 2026
     ════════════════════════════════════════════════════════════════════════
     Three cards, each answering what the one above leaves open:

     · **the summary** — owed now · the current pack · paid · billed, and under
       them, only when there is one, the one thing to do about money this week
       (a pack running out, or money owed) with its two verbs.
     · **the pack in play** — what it cost, how it was paid, till when, its
       life verbs (Give more time · Pause · ⋯), and a tick per session with the
       day each was charged.
     · **packs and payments** — every pack with its payments under it, or every
       payment flat, newest first. */

  const who = voiceOf(client);
  const perWeek = client.slots.length > 0 ? client.slots.length : client.schedule.sessionsPerWeek ?? null;

  /* The live pack's charges, for its ticks — `adjustments` is read for the live pack only. */
  const charges =
    current && livePackageId(packages) === current.id
      ? adjustments
          .filter((a) => a.kind === 'session' && a.reversedAt == null)
          .sort((a, b) => a.effectiveAt - b.effectiveAt)
      : [];

  const curTotal = current?.basis === 'sessions' ? current.sessionsTotal : null;
  const curLeft = current && curTotal ? current.sessionsRemaining ?? 0 : null;
  const curUsed = curTotal != null && curLeft != null ? curTotal - curLeft : null;
  const runout = current && curLeft != null && curLeft > 0 ? runoutOf(curLeft, client, now) : null;
  /* Past the pack's own end date the calendar closes it first, so that is the date that matters. */
  const runsOut =
    current?.endDate && runout && runout > Date.parse(`${current.endDate}T00:00:00`)
      ? null
      : runout;
  const endsIn = current?.endDate ? daysUntil(current.endDate, now) : null;

  /* ── the band under the figures: one thing, the most pressing ─────────── */
  const ending =
    current && queued.filter((p) => !p.sessionId).length === 0 && current.pausedAt == null
      ? curLeft != null
        ? curLeft <= 2
        : endsIn != null && endsIn <= 7
      : false;
  const owedLate = nextDue && nextDue.tone !== 'neutral';

  const lastPayOn = (pkg: ClientPackageWire) =>
    payments
      .filter((p) => p.packageId === pkg.id && isCollected(p))
      .sort((a, b) => b.bookAt - a.bookAt)[0] ?? null;

  /* ── figures ───────────────────────────────────────────────────────────── */
  const lastOff = payments
    .filter((p) => p.status === 'write_off')
    .sort((a, b) => (b.writtenOffAt ?? b.bookAt) - (a.writtenOffAt ?? a.bookAt))[0];
  const firstPaid = payments.filter(isCollected).sort((a, b) => a.bookAt - b.bookAt)[0];
  const rateOf = (pkg: ClientPackageWire | null) =>
    pkg && pkg.basis === 'sessions' && pkg.sessionsTotal ? Math.round(num(pkg.amount) / pkg.sessionsTotal) : null;
  const curRate = rateOf(current);

  /* ── the ledger's two readings ─────────────────────────────────────────── */
  const groups = [...packages].sort((a, b) => b.createdAt - a.createdAt);
  const loose = ledger.filter((p) => !p.packageId || !byPackage.has(p.packageId));


  function payMenu(p: ClientPaymentWire): RowMenuItem[] {
    const against = p.packageId ? byPackage.get(p.packageId) : null;
    const eligible = canInvoice(p);
    const refund = p.status === 'refund';
    /* A refund row is frozen, and a refunded pack takes no payment write at all (the server answers PACKAGE_CLOSED),
       so nothing that would be refused is offered. An item that is refused is not drawn. */
    const frozen = refund || against?.status === 'refunded';
    return [
      ...(p.status === 'pending' && against && !frozen
        ? [{ key: 'settle', label: 'Mark it paid…', onSelect: () => setCollecting({ pkg: against, settling: p }) }]
        : []),
      ...(billable && eligible.ok
        ? [{ key: 'inv', label: eligible.already ? 'Open the invoice' : 'Raise an invoice…', onSelect: () => setInvoicing(p) }]
        : []),
      ...(p.reference
        ? [
            {
              key: 'copy',
              label: 'Copy the reference',
              onSelect: () => {
                navigator.clipboard?.writeText(p.reference!).then(
                  () => toast.show({ tone: 'ok', variant: 'receipt', title: `Reference ${p.reference} copied` }),
                  () => toast.show({ tone: 'danger', title: 'Could not copy it' }),
                );
              },
            },
          ]
        : []),
      ...(!frozen ? [{ key: 'edit', label: 'Correct it…', onSelect: () => setEditing(p) }] : []),
      ...(!frozen
        ? [
            { key: 'sep', separator: true as const },
            ...(p.status === 'pending'
              ? [{ key: 'off', label: 'Write it off…', danger: true, onSelect: () => setWritingOff(p) }]
              : []),
            { key: 'del', label: 'Delete (recorded by mistake)…', danger: true, onSelect: () => setDeleting(p) },
          ]
        : []),
    ];
  }

  function packMenu(pkg: ClientPackageWire, { inCard = false }: { inCard?: boolean } = {}): RowMenuItem[] {
    const owed = owedOn(pkg);
    const closed = pkg.status === 'cancelled' || pkg.status === 'refunded';
    const isCurrent = current?.id === pkg.id;
    return [
      ...(owed > 0 && !closed
        ? [
            { key: 'take', label: 'Take a payment…', onSelect: () => setRecording({ initial: pkg }) },
            { key: 'forgive', label: 'Write off what’s owed…', onSelect: () => setForgiving(pkg) },
          ]
        : []),
      /* A queued pack gets no Renew — renewing the one behind the one in play would sell a third. Nor does a single
         session's own sale: there is no pack to repeat. */
      ...(isCurrent && !pkg.sessionId ? [{ key: 'renew', label: 'Renew it…', onSelect: () => setPanel(pkg) }] : []),
      ...(owed <= 0 && refundable(pkg, payments)
        ? [{ key: 'refund', label: 'Refund…', danger: true, onSelect: () => setRefunding(pkg) }]
        : []),
      ...(inCard ? [{ key: 'end', label: 'End this pack…', danger: true, onSelect: () => setLife('end') }] : []),
    ];
  }

  /** A pack's standing, on the right of its row: *₹9,000 · paid in full* · *₹9,000 · ₹8,500 paid · ₹500 written off*. */
  function standing(pkg: ClientPackageWire) {
    const amount = num(pkg.amount);
    const paid = num(pkg.amountPaid);
    const owed = owedOn(pkg);
    const off = payments
      .filter((p) => p.packageId === pkg.id && p.status === 'write_off')
      .reduce((s, p) => s + num(p.amount), 0);
    const back = num(pkg.amountRefunded);
    const bits: string[] = [];
    if (owed > 0) bits.push(paid > 0 ? `${rupees(paid)} paid · ${rupees(owed)} owed` : `${rupees(owed)} owed`);
    else if (off > 0) bits.push(`${rupees(paid)} paid · ${rupees(off)} written off`);
    else if (back > 0) bits.push(`${rupees(back)} refunded`);
    else if (pkg.status === 'cancelled' && paid < amount) bits.push(paid > 0 ? `${rupees(paid)} paid` : 'nothing paid');
    
    return (
      <>
        <b>{rupees(amount)}</b> · {bits.length > 0 ? bits.join(' · ') : <span className="cfpy__gs-ok">paid in full</span>}
      </>
    );
  }

  function packTag(pkg: ClientPackageWire) {
    if (pkg.status === 'active') {
      if (pkg.id === current?.id) return liveTag(pkg, false);
      return liveTag(pkg, true);
    }
    const t = closedTag(pkg);
    return <Tag tone={t.tone}>{t.label}</Tag>;
  }

  function payRow(p: ClientPaymentWire, withPack: boolean) {
    const off = p.status === 'write_off';
    const refund = p.status === 'refund';
    const settled = isCollected(p);
    const against = p.packageId ? byPackage.get(p.packageId) : null;
    const items = payMenu(p);
    const how = methodLabel(p.method);
    return (
      <li key={p.id} className={`cfpy__pr${p.status === 'pending' ? ' cfpy__pr--due' : ''}`}>
        <span className="cfpy__pd">{dateStr(p.bookAt)}</span>
        <span className={`cfpy__pa${off ? ' cfpy__pa--off' : ''}`}>{rupees(num(p.amount))}</span>
        <span className="cfpy__ph">
          {off ? (
            <>
              Written off{p.note ? <span className="cfpy__ref"> {p.note}</span> : null}
            </>
          ) : how ? (
            <>
              {how}
              {p.reference && <span className="cfpy__ref mono">{p.reference}</span>}
            </>
          ) : (
            <span className="ink3">{p.status === 'pending' ? 'Not paid yet' : '—'}</span>
          )}
          {withPack && (
            <span className="cfpy__pp">{against ? packLabel(against) : 'Not against a pack'}</span>
          )}
        </span>
        <span className="cfpy__pt">
          {off ? (
            <Tag>Written off</Tag>
          ) : refund ? (
            <Tag tone="warn">Refund</Tag>
          ) : settled ? (
            <Tag tone="ok">Paid</Tag>
          ) : (
            <Tag tone="warn">Pending</Tag>
          )}
        </span>
        <span className="cfpy__pm">
          {items.length > 0 ? (
            <RowMenu label={`${rupees(num(p.amount))} on ${longDateStr(p.bookAt)}`} items={items} />
          ) : null}
        </span>
      </li>
    );
  }

  /** What is owed on a pack with no pending row to say so — a row with its verb, on top of the pack's payments. */
  function owedRow(pkg: ClientPackageWire) {
    const dueIn = pkg.dueDate ? dueRead(pkg.dueDate, now) : null;
    return (
      <li key={`owed-${pkg.id}`} className="cfpy__pr cfpy__pr--due">
        <span className="cfpy__pd">{pkg.dueDate ? isoDateStr(pkg.dueDate) : 'No date'}</span>
        <span className="cfpy__pa">{rupees(owedOn(pkg))}</span>
        <span className="cfpy__ph">
          {dueIn ? <>Due {dueIn.text}</> : 'Owed, no due date set'}
          {view === 'all' && <span className="cfpy__pp">{packLabel(pkg)}</span>}
        </span>
        <span className="cfpy__pt">
          <Tag>Owed</Tag>
        </span>
        <span className="cfpy__pm cfpy__pm--take">
          <Button variant="secondary" size="sm" onClick={() => setRecording({ initial: pkg })}>
            Take a payment
          </Button>
        </span>
      </li>
    );
  }

  const lifeButtons = current ? (
    current.pausedAt == null ? (
      <>
        <Button variant="secondary" size="sm" onClick={() => setLife('extend')}>
          Give more time
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setLife('pause')}>
          Pause
        </Button>
      </>
    ) : (
      <Button variant="secondary" size="sm" onClick={() => setLife('resume')}>
        Start it again
      </Button>
    )
  ) : null;

  return (
    <div className="cfpy">
      {/* V50 · what this client says they've paid — confirm it here or on Business; nothing counts until you do. */}
      <ClaimsQueue claims={claims} now={now} />

      {/* ── the summary ─────────────────────────────────────────────────── */}
      <Card bare className="cfpy__sum">
        <dl className="cfpy__figs">
          <div className="cfpy__fig">
            <dt>Owed now</dt>
            <dd
              className={`cfpy__v${
                outstanding <= 0 ? ' cfpy__v--ok' : owedLate ? ` cfpy__v--${nextDue!.tone}` : ''
              }`}
            >
              {rupees(outstanding)}
            </dd>
            <dd className="cfpy__d">
              {outstanding > 0
                ? nextDue
                  ? `Due ${isoDateStr(nextDuePkg!.dueDate!)} · ${nextDue.text}`
                  : `On ${unpaidPacks} pack${unpaidPacks === 1 ? '' : 's'}, no due date set`
                : writtenOff > 0 && lastOff
                  ? `All paid up · ${rupees(writtenOff)} written off in ${MONTHS[new Date(lastOff.writtenOffAt ?? lastOff.bookAt).getMonth()]}`
                  : 'All paid up'}
            </dd>
          </div>
          <div className="cfpy__fig">
            <dt>
              <span className="cfx-l">Current pack</span>
              <span className="cfx-s">Pack left</span>
            </dt>
            {current ? (
              curTotal ? (
                <dd className={`cfpy__v${curLeft != null && curLeft <= 2 ? ' cfpy__v--warn' : ''}`}>
                  {curLeft}{' '}
                  <small>
                    of {curTotal}
                    <span className="cfx-l"> left</span>
                  </small>
                </dd>
              ) : (
                <dd className="cfpy__v">
                  {current.endDate ? (
                    <>
                      <small>till</small> {isoDateStr(current.endDate)}
                    </>
                  ) : (
                    'Open'
                  )}
                </dd>
              )
            ) : (
              <dd className="cfpy__v cfpy__v--none">None</dd>
            )}
            <dd className="cfpy__d">
              {!current
                ? 'No pack running'
                : current.pausedAt != null
                  ? `Paused since ${dateStr(current.pausedAt)}`
                  : runsOut
                    ? (
                        <>
                          Runs out <span className="cfx-l">around </span>
                          <span className="cfx-s">~</span>
                          {weekdayDate(runsOut)}
                        </>
                      )
                    : current.endDate
                      ? `Valid till ${weekdayDate(Date.parse(`${current.endDate}T00:00:00`))}`
                      : packLabel(current)}
            </dd>
          </div>
          <div className="cfpy__fig">
            <dt>{gym ? 'Paid at the gym' : 'Paid to you'}</dt>
            <dd className="cfpy__v">{rupees(collected)}</dd>
            <dd className="cfpy__d">
              {collectedCount > 0 && firstPaid
                ? `${collectedCount} payment${collectedCount === 1 ? '' : 's'} since ${MONTHS[new Date(firstPaid.bookAt).getMonth()]}`
                : 'Nothing yet'}
              {/* Collected stays gross; a refund is said beside it (F-13). */}
              {refunded > 0 ? ` · ${rupees(refunded)} refunded` : null}
            </dd>
          </div>
          <div className="cfpy__fig">
            <dt>Billed</dt>
            <dd className="cfpy__v">{rupees(billed)}</dd>
            <dd className="cfpy__d">
              {packages.length} pack{packages.length === 1 ? '' : 's'}
              {curRate ? ` · ${rupees(curRate)} a session` : ''}
            </dd>
          </div>
        </dl>

        {outstanding > 0 && nextDuePkg ? (
          <div className={`cfpy__band${owedLate ? ' cfpy__band--warn' : ''}`}>
            <WarnIcon />
            <p>
              <b>{rupees(owedOn(nextDuePkg))} owed</b> on {packLabel(nextDuePkg)}
              {nextDue ? <>, due {nextDue.text === 'due today' ? 'today' : nextDue.text}</> : null}.
              {unpaidPacks > 1 ? ` ${rupees(outstanding)} across ${unpaidPacks} packs.` : ''}
            </p>
            <div className="cfpy__band-b">
              <Button
                variant="secondary"
                size="sm"
                onClick={remind}
                disabled={busy}
                title="Drafts a WhatsApp message and logs it. Nothing is sent until you press send there."
              >
                <span className="cfx-l">Draft a reminder</span>
                <span className="cfx-s">Remind {who.obj}</span>
              </Button>
              <Button variant="ink" size="sm" onClick={() => setRecording({ initial: nextDuePkg })}>
                Take a payment
              </Button>
            </div>
          </div>
        ) : ending && current ? (
          <div className="cfpy__band cfpy__band--warn">
            <WarnIcon />
            <p>
              {curLeft != null ? (
                <>
                  <b>
                    {curLeft === 0 ? 'No sessions left.' : `${curLeft} session${curLeft === 1 ? '' : 's'} left.`}
                  </b>
                  {runsOut && perWeek ? (
                    <span className="cfx-l">
                      {' '}
                      At {perWeek} a week {who.pos} pack runs out around {weekdayDate(runsOut)}.
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  <b>
                    {endsIn! <= 0 ? 'The pack ends today.' : `The pack ends in ${endsIn} day${endsIn === 1 ? '' : 's'}.`}
                  </b>
                </>
              )}{' '}
              <span className="cfx-l">Renew now so there&rsquo;s no gap.</span>
              <span className="cfx-s">
                Renew now so there&rsquo;s no gap{runsOut ? <> after {weekdayDate(runsOut)}</> : null}.
              </span>
            </p>
            <div className="cfpy__band-b">
              <NudgeButton
                clientId={clientId}
                clientName={clientName}
                template="renewal"
                label="Send renewal reminder"
                className="btn btn--sm btn--secondary cfx-l"
                showContactedNote={false}
                now={now}
              />
              <NudgeButton
                clientId={clientId}
                clientName={clientName}
                template="renewal"
                label={`Remind ${who.obj}`}
                className="btn btn--sm btn--secondary cfx-s"
                showContactedNote={false}
                now={now}
              />
              <Button variant="ink" size="sm" onClick={() => setRecording({ initial: null, start: 'renew' })}>
                <span className="cfx-l">Renew and record payment</span>
                <span className="cfx-s">Renew + record</span>
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* ── the pack in play ────────────────────────────────────────────── */}
      {current ? (
        <Card bare className="cfpy__cur">
          <div className="cfpy__ch">
            <div className="cfpy__ct">
              <h2 className="cfpy__cn">
                <span className="cfpy__cnn">{packLabel(current)}</span>
                {liveTag(current, false)}
                {owedOn(current) > 0 ? (
                  <Tag>{rupees(owedOn(current))} owed</Tag>
                ) : payments.some((p) => p.packageId === current.id && p.status === 'write_off') ? (
                  <Tag>Written off</Tag>
                ) : num(current.amountPaid) > 0 ? (
                  <Tag tone="ok">Paid in full</Tag>
                ) : null}
              </h2>
              <p className="cfpy__cm">
                {rupees(num(current.amount))}
                {curRate ? <span className="cfx-l"> · {rupees(curRate)} a session</span> : null}
                {(() => {
                  const last = lastPayOn(current);
                  const how = last ? methodLabel(last.method) : null;
                  return last ? ` · paid ${dateStr(last.bookAt)}${how ? ` by ${how}` : ''}` : '';
                })()}
                {current.endDate ? ` · valid till ${isoDateStr(current.endDate)}` : ''}
                {current.endDate && endsIn != null && endsIn >= 0 ? (
                  <span className="cfx-l">{endsIn === 0 ? ' (today)' : ` (${endsIn} day${endsIn === 1 ? '' : 's'})`}</span>
                ) : null}
              </p>
            </div>
            <div className="cfpy__ca">
              <span className="cfpy__lifeb cfpy__lifeb--hd">{lifeButtons}</span>
              <RowMenu label={packLabel(current)} items={packMenu(current, { inCard: true })} />
            </div>
          </div>

          {curTotal != null && curUsed != null ? (
            <div className="cfpy__tk">
              <div className="cfpy__tk-h">
                <span>
                  <b>{curUsed} used</b> · {curLeft} left
                </span>
                <span className="cfpy__tk-n">Each tick is a session charged</span>
              </div>
              {curTotal <= 40 ? (
                <ol className="cfpy__ticks" style={{ ['--n' as string]: curTotal }}>
                  {Array.from({ length: curTotal }, (_, i) => {
                    const on = i < curUsed;
                    /* The i-th charge's day, when the log has it — a pack corrected by hand can have used sessions
                       with no charge row, and those ticks carry no date rather than a guessed one. */
                    const at = on ? charges[i - (curUsed - charges.length)]?.effectiveAt : undefined;
                    return (
                      <li key={i} className={on ? 'on' : undefined}>
                        <span className="cfpy__tick" aria-hidden="true">
                          {on ? <Check size={11} /> : null}
                        </span>
                        <span className="cfpy__tick-d">{on ? (at ? dateStr(at) : '') : 'left'}</span>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <div className="cfpy__meter" aria-hidden="true">
                  <span style={{ inlineSize: `${Math.round((curUsed / curTotal) * 100)}%` }} />
                </div>
              )}
            </div>
          ) : current.startDate && current.endDate ? (
            (() => {
              const start = Date.parse(`${current.startDate}T00:00:00`);
              const end = Date.parse(`${current.endDate}T00:00:00`);
              const total = Math.max(1, Math.round((end - start) / 86_400_000));
              const gone = Math.min(total, Math.max(0, total - (endsIn ?? 0)));
              return (
                <div className="cfpy__tk">
                  <div className="cfpy__tk-h">
                    <span>
                      <b>Day {gone}</b> of {total}
                    </span>
                    <span className="cfpy__tk-n">
                      {isoDateStr(current.startDate)} – {isoDateStr(current.endDate)}
                    </span>
                  </div>
                  <div className="cfpy__meter" aria-hidden="true">
                    <span style={{ inlineSize: `${Math.round((gone / total) * 100)}%` }} />
                  </div>
                </div>
              );
            })()
          ) : null}

          {/* On the phone the life verbs sit under the ticks, full width (the reference). */}
          {life === null && <div className="cfpy__lifeb cfpy__lifeb--ft">{lifeButtons}</div>}

          {/* Pause · Resume · Extend · End — the forms the head's verbs open, the paused notice and the pack's history. */}
          <PackLife
            clientId={clientId}
            pkg={current}
            adjustments={adjustments.length > 0 && livePackageId(packages) === current.id ? adjustments : []}
            mode={life}
            onModeChange={setLife}
            buttons={false}
            className="cfpy__life"
          />
        </Card>
      ) : (
        <Card bare className="cfpy__cur cfpy__cur--none">
          <p>No pack running. Sessions logged from here are not counted against anything.</p>
          <div className="cfpy__ca">
            {sellButton('Sell a pack')}
            {/* The commonest thing to sell somebody with no live pack is the one they just finished. */}
            {past.length > 0 && (
              <Button variant="secondary" onClick={() => setPanel(past[0])}>
                Repeat their last pack
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* ── packs and payments ──────────────────────────────────────────── */}
      <Card bare className="cfpy__led">
        <div className="cfpy__lh">
          <div className="cfpy__lt">
            <h2 className="cfpy__h">Packs and payments</h2>
            <Segment label="Show" mode="single">
              <SegmentButton mode="single" pressed={view === 'pack'} onClick={() => setView('pack')}>
                By pack
              </SegmentButton>
              <SegmentButton mode="single" pressed={view === 'all'} onClick={() => setView('all')}>
                All payments
              </SegmentButton>
            </Segment>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setRecording({ initial: null })}>
            <Plus size={14} />
            Record a payment
          </Button>
        </div>

        {view === 'pack' ? (
          <div className="cfpy__groups">
            {groups.map((pkg) => {
              const rows = ledger.filter((p) => p.packageId === pkg.id);
              const owesRow = owedPacks.some((p) => p.id === pkg.id);
              const total = pkg.basis === 'sessions' ? pkg.sessionsTotal : null;
              const used = total != null ? total - (pkg.sessionsRemaining ?? 0) : null;
              const rate = rateOf(pkg);
              const menu = pkg.id === current?.id ? [] : packMenu(pkg);
              return (
                <section key={pkg.id} className="cfpy__g" aria-label={packLabel(pkg)}>
                  <div className="cfpy__gh">
                    <div className="cfpy__gn">
                      <b>
                        <span className="cfpy__gnn">{packLabel(pkg)}</span> {packTag(pkg)}
                      </b>
                      <span>
                        Bought {pkg.startDate ? isoDateStr(pkg.startDate) : dateStr(pkg.createdAt)}
                        {pkg.status === 'active' && pkg.endDate
                          ? ` · valid till ${isoDateStr(pkg.endDate)}`
                          : rate
                            ? ` · ${rupees(rate)} a session`
                            : ''}
                        {used != null && total != null ? <span className="cfx-s"> · {used} of {total} used</span> : null}
                      </span>
                    </div>
                    <span className="cfpy__gu">
                      {used != null && total != null ? `${used} of ${total} used` : pkg.sessionId ? 'One session' : ''}
                    </span>
                    <span className="cfpy__gs">{standing(pkg)}</span>
                    <span className="cfpy__pm">
                      {menu.length > 0 ? <RowMenu label={packLabel(pkg)} items={menu} /> : null}
                    </span>
                  </div>
                  {(rows.length > 0 || owesRow) && (
                    <ul className="cfpy__pl">
                      {owesRow && owedRow(pkg)}
                      {rows.map((p) => payRow(p, false))}
                    </ul>
                  )}
                </section>
              );
            })}
            {loose.length > 0 && (
              <section className="cfpy__g" aria-label="Not against a pack">
                <div className="cfpy__gh">
                  <div className="cfpy__gn">
                    <b>Not against a pack</b>
                  </div>
                </div>
                <ul className="cfpy__pl">{loose.map((p) => payRow(p, false))}</ul>
              </section>
            )}
          </div>
        ) : ledger.length === 0 && owedPacks.length === 0 ? (
          <p className="cfpy__blank">Nothing collected yet.</p>
        ) : (
          <ul className="cfpy__pl cfpy__pl--all">
            {owedPacks.map((pkg) => owedRow(pkg))}
            {ledger.map((p) => payRow(p, true))}
          </ul>
        )}

        <div className="cfpy__foot">
          <span>
            {gym ? 'Paid at the gym' : 'Paid to you'} {rupees(collected)}
            {writtenOff > 0 ? ` · Written off ${rupees(writtenOff)}` : ''}
            {gym && gymShare > 0 ? ` · The gym's cut ${rupees(gymShare)}` : ''}
          </span>
          <span className="cfpy__foot-r">
            <span className="cfx-l"><InfoIcon /></span>
            {gym
              ? `The gym collects from ${who.first}; each pack's share is fixed when it is sold.`
              : 'Payments are recorded by hand for now.'}
          </span>
        </div>
      </Card>

      {sheets}
    </div>
  );
}

/* ── helpers for the reference layout ─────────────────────────────────────── */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** `Tue 1 Dec`. */
function weekdayDate(ms: number): string {
  const d = new Date(ms);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function voiceOf(client: ClientDetailWire): { first: string; pos: string; obj: string } {
  const first = client.name.trim().split(/\s+/)[0] || 'They';
  /* Pronouns only from what the client's record says (V43), never from a name. */
  if (client.gender === 'female') return { first, pos: 'her', obj: 'her' };
  if (client.gender === 'male') return { first, pos: 'his', obj: 'him' };
  return { first, pos: 'their', obj: 'them' };
}

/**
 * Roughly the day the last session left is used, from the client's usual week: walk forward from tomorrow through
 * their standing slots (several on one weekday count as several), else spread the agreed sessions a week evenly.
 * An estimate, and the copy says *around*. Null when nothing says how often they train.
 */
function runoutOf(left: number, client: ClientDetailWire, now: number): number | null {
  const DAY = 86_400_000;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (client.slots.length > 0) {
    const perDay = new Map<number, number>();
    for (const s of client.slots) perDay.set(s.weekday, (perDay.get(s.weekday) ?? 0) + 1);
    let n = 0;
    for (let i = 1; i <= 366; i++) {
      const d = new Date(start.getTime() + i * DAY);
      n += perDay.get(d.getDay() || 7) ?? 0;
      if (n >= left) return d.getTime();
    }
    return null;
  }
  const perWeek = client.schedule.sessionsPerWeek;
  if (!perWeek || perWeek <= 0) return null;
  return start.getTime() + Math.ceil((left / perWeek) * 7) * DAY;
}

const WarnIcon = () => (
  <svg className="cfpy__band-i" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5.5M12 16.5v.01" />
  </svg>
);

const InfoIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8v.01" />
  </svg>
);
