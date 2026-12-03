'use client';

import { useMemo, useState, useTransition } from 'react';

import { recordPayment } from '@/lib/money/actions';
import { assignPackage, renewPack } from '@/lib/clients/package-actions';
import { methodLabel, packName, packTerms, whatsappUrl } from '@/lib/clients/billing';
import type { ClientDetailWire, ClientPackageWire, ClientPaymentWire, PriceListPackWire } from '@/lib/clients/client-api';
import { rupees } from '@/lib/today/time';
import { useToast } from '@/lib/toast/store';
import { newId } from '@/lib/ids';

import { dateStr, isoDateStr, num } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Modal, ModalHost } from '@/web-components/ui/Modal';

/**
 * RECORD A PAYMENT — the Payments tab's one money door (3 Dec 2026, from the reference).
 *
 * *What is it for?* comes first because it decides everything under it: money for the same pack again (a renewal),
 * for another pack off the price list (a sale), or towards a balance already owed. A renewal or a sale makes the pack
 * and then records the money against it — two writes, each with an id minted when the sheet opened, so a retried tap
 * answers what the first one made instead of selling twice.
 *
 * What the reference drew and this does not: **Card** as a way to pay (the ledger knows UPI, cash and bank transfer
 * only), and a receipt the platform sends — nothing sends from here, so *Send a receipt* drafts one in the trainer's own
 * WhatsApp, the way every nudge does. A custom pack, a start date, a discount or sessions delivered without a pack are
 * the full sale panel's, one link away.
 */

type Target =
  | { kind: 'renew'; pkg: ClientPackageWire; price: number }
  | { kind: 'sell'; pack: PriceListPackWire }
  | { kind: 'balance'; pkg: ClientPackageWire };

type Option = { key: string; target: Target | null; title: string; sub: string; amount: number; disabled?: boolean };

const METHODS = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
] as const;

function todayISO(now: number): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function voice(client: ClientDetailWire) {
  const first = client.name.trim().split(/\s+/)[0] || 'They';
  /* Pronouns only from what the client's record says (V43), never from a name. */
  if (client.gender === 'female') return { first, pos: 'her', obj: 'her', subj: 'she', promised: 'She’s promised', asks: 'she ever asks' };
  if (client.gender === 'male') return { first, pos: 'his', obj: 'him', subj: 'he', promised: 'He’s promised', asks: 'he ever asks' };
  return { first, pos: 'their', obj: 'them', subj: 'they', promised: 'They’ve promised', asks: 'they ever ask' };
}

export function RecordPaymentSheet({
  client,
  packages,
  payments,
  priceList,
  initial = null,
  start = null,
  now,
  onClose,
  onMoreOptions,
}: {
  client: ClientDetailWire;
  packages: ClientPackageWire[];
  payments: ClientPaymentWire[];
  priceList: PriceListPackWire[];
  /** A pack whose balance the sheet opens on — a row's *Take a payment*. */
  initial?: ClientPackageWire | null;
  /** Open on the renewal — the summary band's *Renew and record payment*. */
  start?: 'renew' | null;
  now: number;
  onClose: () => void;
  /** The full sale panel: a custom pack, a start date, a discount. */
  onMoreOptions: () => void;
}) {
  const toast = useToast();
  const [busy, startWrite] = useTransition();
  const who = voice(client);
  const gym = client.clientType === 'gym';

  /* Minted when the sheet opens, kept across retries. */
  const [saleId] = useState(() => newId());
  const [paymentId] = useState(() => newId());
  /* A sale that landed when its payment did not: a retry records the payment only. */
  const [madeId, setMadeId] = useState<string | null>(null);

  const options = useMemo<Option[]>(() => {
    const packs = packages.filter((p) => !p.sessionId);
    const live = packs.filter((p) => p.status === 'active').sort((a, b) => a.createdAt - b.createdAt);
    const current = live[0] ?? null;
    const newest = [...packs].sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
    /* Renewing the pack behind the one in play would sell a third, so a waiting pack means no Renew. */
    const renewFrom = live.length > 1 ? null : current ?? (newest && newest.status !== 'refunded' ? newest : null);
    const listed = (id: string | null) => (id ? priceList.find((p) => p.id === id) ?? null : null);
    const out: Option[] = [];

    if (renewFrom) {
      /* The server copies the terms of a live price-list entry, else the old pack's own. */
      const entry = listed(renewFrom.packId);
      const price = entry ? num(entry.amount) : num(renewFrom.amount);
      out.push({
        key: 'renew',
        target: { kind: 'renew', pkg: renewFrom, price },
        title: `Renew: ${label(renewFrom)}`,
        sub: current
          ? `Same as now. Used once ${who.pos} current pack runs out.`
          : `The same pack ${who.subj} finished on ${renewFrom.closedAt ? dateStr(renewFrom.closedAt) : 'last'}.`,
        amount: price,
      });
    }
    for (const pack of priceList) {
      if (renewFrom && pack.id === renewFrom.packId) continue;
      const amount = num(pack.amount);
      const bits = [
        pack.validityDays ? `Valid ${pack.validityDays} days` : null,
        pack.basis === 'sessions' && pack.sessions ? `${rupees(Math.round(amount / pack.sessions))} a session` : null,
      ].filter(Boolean);
      out.push({
        key: `sell-${pack.id}`,
        target: { kind: 'sell', pack },
        title: pack.name,
        sub: bits.join(' · ') || 'Off your price list',
        amount,
      });
    }
    /* Balances: every pack that still owes, oldest due first; and the current pack's, greyed, when it owes nothing. */
    const owing = packages
      .filter((p) => num(p.amountDue) > 0 && p.status !== 'cancelled' && p.status !== 'refunded')
      .sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
    for (const pkg of owing) {
      out.push({
        key: `bal-${pkg.id}`,
        target: { kind: 'balance', pkg },
        title: pkg.id === current?.id ? `Balance on ${who.pos} current pack` : `Balance on ${label(pkg)}`,
        sub: `${rupees(num(pkg.amountPaid))} of ${rupees(num(pkg.amount))} paid${pkg.dueDate ? ` · due ${isoDateStr(pkg.dueDate)}` : ''}`,
        amount: num(pkg.amountDue),
      });
    }
    if (current && !owing.some((p) => p.id === current.id)) {
      const last = payments
        .filter((p) => p.packageId === current.id && p.status === 'paid')
        .sort((a, b) => b.bookAt - a.bookAt)[0];
      out.push({
        key: 'bal-none',
        target: null,
        title: `Balance on ${who.pos} current pack`,
        sub: last ? `Nothing owed. It was paid in full on ${dateStr(last.bookAt)}.` : 'Nothing owed on it.',
        amount: 0,
        disabled: true,
      });
    }
    /* Money already owed is the likelier errand, so its balances lead when there are any. */
    const owed = out.filter((o) => o.key.startsWith('bal-') && !o.disabled);
    return owed.length > 0 ? [...owed, ...out.filter((o) => !owed.includes(o))] : out;
  }, [packages, payments, priceList, who.pos, who.subj]);

  const [key, setKey] = useState<string>(() => {
    if (start === 'renew' && options.some((o) => o.key === 'renew')) return 'renew';
    if (initial && num(initial.amountDue) > 0) return `bal-${initial.id}`;
    const firstBalance = options.find((o) => o.key.startsWith('bal-') && !o.disabled);
    return (firstBalance ?? options.find((o) => !o.disabled))?.key ?? '';
  });
  const chosen = options.find((o) => o.key === key) ?? null;

  /* A long price list would push the amount below the fold: two packs show, the rest behind one toggle — and the
     picked one is never hidden. */
  const [allPacks, setAllPacks] = useState(false);
  const sells = options.filter((o) => o.key.startsWith('sell-'));
  const hidden = allPacks ? [] : sells.slice(2).filter((o) => o.key !== key);
  const shown = options.filter((o) => !hidden.includes(o));
  const target = chosen?.target ?? null;

  const [amount, setAmount] = useState(() => (chosen && chosen.amount > 0 ? String(chosen.amount) : ''));
  const [day, setDay] = useState(todayISO(now));
  const [method, setMethod] = useState<'upi' | 'cash' | 'bank_transfer'>('upi');
  const [reference, setReference] = useState('');
  const [arrived, setArrived] = useState(true);
  const phone = client.phone ?? null;
  const [receipt, setReceipt] = useState(!gym && !!phone);

  function pick(o: Option) {
    if (o.disabled) return;
    setKey(o.key);
    setAmount(o.amount > 0 ? String(o.amount) : '');
  }

  const value = Number(amount);
  const cap = chosen?.amount ?? 0;
  const amountOk = Number.isFinite(value) && value > 0 && value <= cap;
  const today = todayISO(now);
  const dayOk = !arrived || (day !== '' && day <= today);
  const valid = !!target && amountOk && dayOk;
  const wantsReference = !gym && method !== 'cash';

  const amountHint = !target
    ? null
    : !(value > 0)
      ? 'How much came in.'
      : value > cap
        ? target.kind === 'balance'
          ? `${rupees(cap)} is all that's owed on this pack.`
          : `More than the pack's ${rupees(cap)}. An advance is recorded by selling the next pack first.`
        : value === cap
          ? target.kind === 'balance'
            ? 'Clears the balance.'
            : 'Matches the pack price.'
          : `${rupees(cap - value)} will still be owed on this pack.`;

  const sellsLine = !target
    ? ''
    : target.kind === 'renew'
      ? `Renews ${who.pos} pack: ${label(target.pkg)}`
      : target.kind === 'sell'
        ? `Sells ${who.obj} a new pack: ${target.pack.name}`
        : `Towards the balance on ${label(target.pkg)}`;

  function paidAtOf(): number {
    if (day === today) return Date.now();
    /* A back-dated payment counts at midday of that day, so no timezone moves it across midnight. */
    return Date.parse(`${day}T12:00:00`);
  }

  function submit() {
    if (!valid || !target) return;
    startWrite(async () => {
      let packageId = target.kind === 'balance' ? target.pkg.id : madeId;
      let sold: string | null = null;
      if (!packageId) {
        const made =
          target.kind === 'renew'
            ? await renewPack(client.id, target.pkg.id, { id: saleId })
            : await assignPackage(client.id, { id: saleId, packId: (target as { pack: PriceListPackWire }).pack.id });
        if (!made.ok || !made.packageId) {
          toast.show({ tone: 'danger', title: 'Nothing was recorded', body: made.message ?? 'The pack was not sold.' });
          return;
        }
        packageId = made.packageId;
        sold = target.kind === 'renew' ? label(target.pkg) : (target as { pack: PriceListPackWire }).pack.name;
        setMadeId(packageId);
      }
      const how = gym ? null : method;
      const ref = wantsReference && reference.trim() ? reference.trim() : undefined;
      const paid = await recordPayment({
        id: paymentId,
        packageId,
        amount: value,
        method: how,
        ...(arrived ? { paidAt: paidAtOf() } : {}),
        ...(ref ? { upiReference: ref } : {}),
      });
      if (!paid.ok) {
        toast.show({
          tone: 'danger',
          title: sold ? `The pack is sold, but the payment was not recorded` : 'That payment was not recorded',
          body: `${paid.message ?? 'Nothing changed.'}${sold ? ' Try again: the pack will not be sold twice.' : ''}`,
        });
        return;
      }
      const words = `${rupees(value)} ${arrived ? 'received' : 'expected'}${how && arrived ? ` by ${methodLabel(how)}` : ''}`;
      const text = `Hi ${who.first}, this is to confirm I received ${rupees(value)}${how ? ` by ${methodLabel(how)}` : ''} on ${dateStr(paidAtOf())}${
        ref ? ` (ref ${ref})` : ''
      } for ${sold ?? (target.kind === 'balance' ? label(target.pkg) : '')}. Thank you!`;
      const link = receipt && arrived && !gym ? whatsappUrl(phone, text) : null;
      toast.show({
        tone: 'ok',
        variant: 'receipt',
        title: `${words} from ${who.first}`,
        body: sold ? `${sold} is on the books.` : arrived ? 'It counts as collected.' : 'Still owed until you mark it paid.',
        /* The link is the delivery: `window.open` after an await can be refused by a popup blocker. */
        ...(link ? { action: { label: 'Send the receipt', onClick: () => window.open(link, '_blank', 'noopener') } } : null),
      });
      onClose();
    });
  }

  return (
    <ModalHost onClose={onClose} cover="frame" initialFocus=".rps__opt[aria-checked='true']">
      <Modal
        sheet
        width={480}
        className="rps"
        title={`Record a payment from ${who.first}`}
        sub={gym ? 'For money the gym collected from them at the desk.' : 'For money you’ve received outside the app: UPI, cash or bank transfer.'}
        onClose={onClose}
        foot={
          <>
            <div className="rps__sum">
              <b>
                {value > 0 ? rupees(value) : '₹0'} {arrived ? 'received' : 'expected'}
                {!gym && arrived ? ` by ${methodLabel(method)}` : ''}
              </b>
              <span>{sellsLine}</span>
            </div>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submit} disabled={!valid || busy}>
              {busy ? 'Recording…' : 'Record payment'}
            </Button>
          </>
        }
      >
        <fieldset className="rps__fs">
          <legend className="rps__l">What is it for?</legend>
          {options.length === 0 ? (
            <p className="rps__none">
              Nothing to pay for yet. Sell {who.obj} a pack first.
            </p>
          ) : (
            <div className="rps__opts" role="radiogroup" aria-label="What is it for?">
              {shown.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  role="radio"
                  aria-checked={o.key === key}
                  aria-disabled={o.disabled || undefined}
                  className="rps__opt"
                  onClick={() => pick(o)}
                >
                  <span className="rps__dot" aria-hidden="true" />
                  <span className="rps__ot">
                    <b>{o.title}</b>
                    <span>{o.sub}</span>
                  </span>
                  <span className="rps__oa">{rupees(o.amount)}</span>
                </button>
              ))}
            </div>
          )}
          {hidden.length > 0 && (
            <button type="button" className="rps__more" onClick={() => setAllPacks(true)}>
              Show {hidden.length} more pack{hidden.length === 1 ? '' : 's'} from your price list
            </button>
          )}
          <button type="button" className="rps__more" onClick={onMoreOptions}>
            A different pack, a start date or a discount…
          </button>
        </fieldset>

        <div className={arrived ? 'rps__two' : 'rps__two rps__two--one'}>
          <div className="fld">
            <label className="fld__l" htmlFor="rps-amount">{arrived ? 'Amount received' : 'Amount expected'}</label>
            <div className="rps__amt">
              <span aria-hidden="true">₹</span>
              <input
                id="rps-amount"
                className="ctl"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={amount}
                disabled={!target}
                aria-invalid={target && value > cap ? true : undefined}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            {amountHint && <p className={`rps__hint${value > cap ? ' rps__hint--bad' : ''}`}>{amountHint}</p>}
          </div>
          {arrived && (
            <div className="fld">
              <label className="fld__l" htmlFor="rps-day">Date</label>
              <input id="rps-day" className="ctl" type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
              {!dayOk && <p className="rps__hint rps__hint--bad">Not a day still to come.</p>}
            </div>
          )}
        </div>

        {gym ? (
          <p className="rps__gym">
            <b>Gym collected.</b> {who.first} pays at the gym&rsquo;s desk, so there is no method to pick.
          </p>
        ) : (
          <>
            <div className="rps__fs">
              <p className="rps__l" id="rps-by">Paid by</p>
              <div className="rps__seg" role="radiogroup" aria-labelledby="rps-by">
                {METHODS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={method === m.value}
                    onClick={() => setMethod(m.value)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            {wantsReference && (
              <div className="fld rps__fs">
                <label className="fld__l" htmlFor="rps-ref">
                  {method === 'upi' ? 'UPI reference' : 'Bank reference'} <span className="ink3">(optional)</span>
                </label>
                <input
                  id="rps-ref"
                  className="ctl mono"
                  value={reference}
                  maxLength={64}
                  placeholder={method === 'upi' ? 'e.g. 12-digit UPI ref' : 'e.g. NEFT or IMPS ref'}
                  onChange={(e) => setReference(e.target.value)}
                />
                <p className="rps__hint">
                  The reference from {who.pos} bank or UPI app. Handy if {who.asks} about this payment.
                </p>
              </div>
            )}
          </>
        )}

        <div className="rps__fs">
          <p className="rps__l" id="rps-arr">Has the money arrived?</p>
          <div className="rps__cards" role="radiogroup" aria-labelledby="rps-arr">
            <button type="button" role="radio" aria-checked={arrived} onClick={() => setArrived(true)}>
              <b>Received</b>
              <span>{gym ? 'The gym has it' : 'It’s in your account or hand'}</span>
            </button>
            <button type="button" role="radio" aria-checked={!arrived} onClick={() => setArrived(false)}>
              <b>Expected</b>
              <span>{who.promised} to pay. Track it as owed.</span>
            </button>
          </div>
        </div>

        {!gym && phone && arrived && (
          <label className="rps__rc">
            <input type="checkbox" checked={receipt} onChange={(e) => setReceipt(e.target.checked)} />
            Send {who.first} a receipt on WhatsApp
          </label>
        )}
      </Modal>
    </ModalHost>
  );
}

/** The pack's name, plus its terms unless the name already says them. */
function label(pkg: ClientPackageWire): string {
  const n = packName(pkg);
  const t = packTerms(pkg);
  return !t || n.includes(t) ? n : t.includes(n) ? t : `${n} · ${t}`;
}
