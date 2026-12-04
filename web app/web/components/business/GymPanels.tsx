'use client';

import { useEffect, useState } from 'react';

import { Glyph } from '@/components/shell/Icons';
import type { PayoutInput } from '@/lib/business/actions';
import type { Arrangement, Payout } from '@/lib/business/types';
import { useDismiss } from '@/lib/ui/dismiss';
import { usePhone } from '@/lib/ui/phone';
import { ScreenSheet } from '@/web-components/ui/ScreenSheet';
import { DateField } from '@/web-components/ui/DateField';
import { Button } from '@/web-components/ui/Button';
import { Select } from '@/web-components/ui/Select';
import { newId } from '@/lib/ids';

/**
 * THE TWO FORMS ON THE GYM PAGE, AS PANELS.
 *
 * Both used to open inside the card they belonged to, which pushed the balance
 * the trainer had just acted on down the page and, on a phone, put a four-field
 * form in the middle of a scroll. They are the Packages panel's own shell now
 * (`.panel xl-panel pkx-panel`: a side panel on a desk, a full screen on a
 * phone). Since 4 Dec 2026 both are drawn as the Record a payment pane is —
 * cards on the canvas (`.rpx`, `.xc-card`), rows to tap, the big ₹ field and a
 * card saying what the save will do — so a trainer learns one way of answering
 * on this product's money screens.
 */
export type TermsKind = 'minimum' | 'basic' | 'share';

const KIND: { id: TermsKind; title: string; note: string }[] = [
  { id: 'minimum', title: 'A minimum a month', note: 'At least this, or your share if that is more' },
  { id: 'basic', title: 'A basic fee plus your share', note: 'A fixed fee, and your share on top' },
  { id: 'share', title: 'Your share only', note: 'Nothing fixed' },
];

const METHODS: { id: NonNullable<Payout['method']>; title: string }[] = [
  { id: 'bank_transfer', title: 'Bank transfer' },
  { id: 'upi', title: 'UPI' },
  { id: 'cash', title: 'Cash' },
];

const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);

/** `YYYY-MM` options from `max` down to `min`, labelled *November 2026*. */
function monthOptions(min: string, max: string): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  let [y, m] = max.split('-').map(Number);
  for (let guard = 0; guard < 120; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key < min) break;
    out.push({ value: key, label: new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) });
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return out;
}

export function GymShell({
  title,
  label,
  onClose,
  save,
  error,
  children,
  sub,
  cards = false,
}: {
  title: string;
  /** A line under the title — the record pane's *xc-hd* (desk only; the phone's screen has one line). */
  sub?: string;
  /** Cards on the canvas, the record pane's look (4 Dec 2026). */
  cards?: boolean;
  label: string;
  onClose: () => void;
  /** The panel's one verb. Cancel is the Shell's own: the desk's foot, or the phone's back chevron. */
  save: (size?: 'sm') => React.ReactNode;
  error?: string | null;
  children: React.ReactNode;
}) {
  const { closing, dismiss, ref } = useDismiss<HTMLDivElement>(onClose);
  const phone = usePhone();

  /* Focus lands on the panel, not a field: on a phone a focused input opens the
     keyboard over the sheet that was just asked for. */
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dismiss, ref]);

  const body = (
    <>
      {children}
      {error && <p className="msg msg--err" style={cards ? undefined : { marginTop: 12 }} role="alert"><span>{error}</span></p>}
    </>
  );

  /* ON A PHONE, A SCREEN AND NOT A BOX (21 Nov 2026, from a screenshot) — the pack
     form's change, for its reason: below 620px the side panel stopped short of the
     glass with the page and the tab bar showing under it, a body scrolling inside
     a page that scrolls, and a foot of two buttons. `c-screensheet` fills the
     screen; the back chevron is Cancel and the one verb is in the header. */
  if (phone) {
    return (
      <ScreenSheet className={`pkx-sheet${cards ? ' gtx-sheet' : ''}`} title={title} backLabel="Cancel" onBack={dismiss} action={save('sm')}
        closing={closing} surfaceRef={ref}>
        {body}
      </ScreenSheet>
    );
  }

  return (
    <>
      <button
        className={`scrim scrim--soft${closing ? ' scrim--out' : ''}`}
        type="button"
        aria-label={`Close ${label}`}
        onClick={dismiss}
      />
      <div
        ref={ref}
        tabIndex={-1}
        className={`panel xl-panel pkx-panel${cards ? ' rpx gtx' : ''}${closing ? ' panel--out' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <div className="panel__hd">
          {sub ? (
            <div className="xc-hd">
              <span className="panel__t">{title}</span>
              <span className="xc-hd__sub">{sub}</span>
            </div>
          ) : (
            <span className="panel__t">{title}</span>
          )}
          <Button
            variant="ghost"
            iconOnly
            label="Close"
            onClick={dismiss}
            style={{ marginLeft: 'auto' }}
            title={undefined}
            icon={<Glyph size={14} d="M18 6 6 18M6 6l12 12" />}
          />
        </div>
        <div className="panel__body">{cards ? <div className="rpx-body">{body}</div> : body}</div>
        <div className="panel__foot">
          <Button variant="ghost" onClick={dismiss}>Cancel</Button>
          {save()}
        </div>
      </div>
    </>
  );
}

/** "December 2026" from yyyy-MM. */
function monthLong(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function nextMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/**
 * PAY TERMS — redrawn in the record pane's look (4 Dec 2026): cards on the canvas, one question each. What the gym
 * pays (rows to tap, the running terms marked *Now*), how much (the big ₹ field), from which month (the next month
 * first, because terms are changed for a month that has not started), a note, and a card that says in one sentence
 * what the save will do — including that earlier months keep their old terms, which is what a trainer worries about
 * when they change a deal mid-arrangement.
 */
export function TermsPanel({
  fixing,
  current = null,
  pct = null,
  defaultMonth,
  gym,
  pending,
  error,
  onSave,
  onClose,
}: {
  fixing: Arrangement | null;
  /** The running terms, when there are any — what *Change terms* changes. */
  current?: Arrangement | null;
  /** The trainer's percentage when every gym pack splits the same way. */
  pct?: number | null;
  defaultMonth: string;
  gym: string;
  pending: boolean;
  error?: string | null;
  onSave: (v: { id: string; baseKind: 'minimum' | 'basic' | null; baseAmount: number; startsMonth: string; note: string | null }) => void;
  onClose: () => void;
}) {
  const [id] = useState(() => newId());
  const base0 = fixing ?? current;
  const changing = !fixing && current !== null;
  const [kind, setKind] = useState<TermsKind>(base0 ? (base0.baseKind ?? 'share') : 'minimum');
  const [amount, setAmount] = useState(base0 && base0.baseAmount > 0 ? String(base0.baseAmount) : '');
  /* Changing running terms: the next month, since this one has begun under the old ones. */
  const [month, setMonth] = useState(fixing?.startsMonth ?? (changing ? nextMonthKey(defaultMonth) : defaultMonth));
  const [note, setNote] = useState(fixing?.note ?? '');

  const base = Number(digits(amount, 7)) || 0;
  /* The server takes a start from 24 months back to 12 ahead (20 Nov 2026); the picker offers the same. */
  const monthKey = (offset: number) => {
    const d = new Date();
    const t = new Date(d.getFullYear(), d.getMonth() + offset, 1);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
  };
  const minMonth = monthKey(-24), maxMonth = monthKey(12);
  const valid = (kind === 'share' || base > 0) && /^\d{4}-\d{2}$/.test(month) && month >= minMonth && month <= maxMonth;
  /* Terms that start before the running ones began are refused (ARRANGEMENT_OVERLAP); say so before the press. */
  const overlaps = changing && current !== null && month <= current.startsMonth;
  const same = changing && current !== null
    && (kind === 'share' ? current.baseKind === null : current.baseKind === kind && current.baseAmount === base);
  const quick = [...new Set([current?.baseAmount ?? 0, 10000, 12000, 15000, 18000, 20000].filter((v) => v > 0))].slice(0, 4).sort((a, b) => a - b);

  const share = pct !== null ? `${pct}% of every gym pack` : 'your share of every gym pack';
  const sentence = !valid
    ? null
    : kind === 'minimum' ? <>You keep {share}, and never less than <b>{inr(base)}</b> a month.</>
    : kind === 'basic' ? <>You keep {share}, plus <b>{inr(base)}</b> a month on top.</>
    : <>You keep {share}. Nothing fixed.</>;

  return (
    <GymShell
      title={fixing ? 'Fix these terms' : changing ? 'Change terms' : 'Pay terms'}
      sub={`Your deal with ${gym}`}
      cards
      label={fixing ? 'Fix these pay terms' : changing ? 'Change pay terms' : 'Set pay terms'}
      onClose={onClose}
      error={error}
      save={(size) => (
          <Button
            variant="primary"
            size={size}
            disabled={!valid || pending || overlaps || same}
            onClick={() => onSave({
              id,
              baseKind: kind === 'share' ? null : kind,
              baseAmount: kind === 'share' ? 0 : base,
              startsMonth: month,
              note: note.trim() || null,
            })}
          >
            {pending ? 'Saving…' : fixing ? 'Save' : changing ? `Start from ${monthLong(month).split(' ')[0]}` : 'Save terms'}
          </Button>
      )}
    >
      <section className="xc-card" aria-labelledby="gtx-kind-t">
        <header className="xc-card__hd"><h3 id="gtx-kind-t">What does {gym} pay you?</h3></header>
        <div className="xc-card__b">
          <div className="rpx-pks" role="radiogroup" aria-labelledby="gtx-kind-t">
            {KIND.map((k) => {
              const isNow = current !== null && (current.baseKind ?? 'share') === k.id;
              return (
                <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className="rpx-pk" onClick={() => setKind(k.id)}>
                  <span className="rpx-pk__dot" aria-hidden="true" />
                  <span className="rpx-pk__t">
                    <b>{k.title}</b>
                    <small>{k.note}</small>
                  </span>
                  {isNow && <span className="tag tag--ok">Now</span>}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {kind !== 'share' && (
        <section className="xc-card" aria-labelledby="gtx-amt-t">
          <header className="xc-card__hd">
            <h3 id="gtx-amt-t">{kind === 'minimum' ? 'The minimum' : 'The basic fee'}</h3>
            {current && current.baseKind !== null && <span className="xc-card__n">Now {inr(current.baseAmount)} a month</span>}
          </header>
          <div className="xc-card__b">
            <div className="rpx-amt">
              <span className="rpx-amt__p" aria-hidden="true">₹</span>
              <input
                className="rpx-amt__in"
                id="gp-base"
                aria-label={kind === 'minimum' ? 'Minimum a month' : 'Basic fee a month'}
                inputMode="numeric"
                value={amount ? Number(amount).toLocaleString('en-IN') : ''}
                placeholder="15,000"
                onChange={(e) => setAmount(digits(e.target.value, 7))}
              />
              <span className="gtx-per">a month</span>
            </div>
            <div className="xc-pills" role="group" aria-label="Common amounts">
              {quick.map((v) => (
                <button key={v} type="button" className="exf-chip" aria-pressed={base === v} onClick={() => setAmount(String(v))}>
                  {inr(v)}
                </button>
              ))}
            </div>
            {current && current.baseKind === kind && base > 0 && base !== current.baseAmount && (
              <p className="rpx-line">
                {base > current.baseAmount ? `${inr(base - current.baseAmount)} more` : `${inr(current.baseAmount - base)} less`} than now.
              </p>
            )}
          </div>
        </section>
      )}

      {!fixing && (
        <section className="xc-card" aria-labelledby="gtx-from-t">
          <header className="xc-card__hd"><h3 id="gtx-from-t">From which month?</h3></header>
          <div className="xc-card__b">
            <div className="xc-pills" role="radiogroup" aria-labelledby="gtx-from-t">
              {[defaultMonth, nextMonthKey(defaultMonth)].map((k) => (
                <button key={k} type="button" role="radio" aria-checked={month === k} className="exf-chip" onClick={() => setMonth(k)}>
                  {monthLong(k)}
                </button>
              ))}
            </div>
            <div className="xc-f">
              {/* A `Select` of the months the server accepts (two years back, one ahead), newest first, and not
                  `<input type="month">`: that is an OS control in a light popup whatever the theme. */}
              <Select
                label="Or another month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                options={monthOptions(minMonth, maxMonth)}
              />
              {overlaps && current ? (
                <p className="rpx-line rpx-line--warn" style={{ margin: 0 }}>
                  The running terms began in {monthLong(current.startsMonth)}. Start these after it.
                </p>
              ) : (
                <p className="xc-f__h">Earlier months keep the terms they were earned under.</p>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="xc-card" aria-labelledby="gtx-note-t">
        <header className="xc-card__hd"><h3 id="gtx-note-t">Note <span className="rpx-opt">optional</span></h3></header>
        <div className="xc-card__b">
          <input className="ctl" id="gp-note" aria-labelledby="gtx-note-t" value={note} maxLength={500}
            placeholder="Agreed with the manager on 2 Dec" onChange={(e) => setNote(e.target.value)} />
        </div>
      </section>

      {sentence && (
        <section className="xc-card gtx-sum" aria-label="What this saves">
          <div className="xc-card__b">
            <p className="gtx-sum__k">{fixing ? 'Fixed terms' : `From ${monthLong(month)}`}</p>
            <p className="gtx-sum__t">{sentence}</p>
            {changing && current && !same && (
              <p className="xc-f__h">
                Until then: {current.baseKind === 'minimum'
                  ? `at least ${inr(current.baseAmount)} a month`
                  : current.baseKind === 'basic' ? `${inr(current.baseAmount)} a month plus your share` : 'your share only'}.
              </p>
            )}
            {same && <p className="xc-f__h">These are the terms you have now.</p>}
          </div>
        </section>
      )}
    </GymShell>
  );
}

/**
 * RECORD A PAYOUT — the same cards on the canvas as the terms (4 Dec 2026). How much (the big ₹ field, with what the
 * gym owes one tap away), how it came in (the method, the day, its reference), a note, and a card that says where the
 * money goes — the server pours a payout into the oldest month still owed, so the card does the same with the months
 * the page holds. Not drawn when editing: the old amount is already in those months, and a preview that ignored it
 * would be wrong.
 */
export function PayoutPanel({
  editing,
  now,
  gym,
  owing = [],
  pending,
  error,
  onSave,
  onClose,
}: {
  editing: Payout | null;
  now: number;
  gym: string;
  /** The closed months still owed, oldest first (yyyy-MM and what is left on each). */
  owing?: { month: string; balance: number }[];
  pending: boolean;
  error?: string | null;
  onSave: (v: PayoutInput, id: string) => void;
  onClose: () => void;
}) {
  const [id] = useState(() => newId());
  const day = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [method, setMethod] = useState<Payout['method']>(editing?.method ?? 'bank_transfer');
  const [reference, setReference] = useState(editing?.reference ?? '');
  const [date, setDate] = useState(day(editing?.receivedAt ?? now));
  const [note, setNote] = useState(editing?.note ?? '');

  const value = Number(digits(amount, 7)) || 0;
  const valid = value > 0 && date !== '';
  const owed = owing.reduce((s, m) => s + m.balance, 0);
  const short = (key: string) => monthLong(key).split(' ')[0];

  /* Where it goes: oldest month first, what is over is paid ahead. */
  const goes: { month: string; amount: number; full: boolean }[] = [];
  let left = value;
  for (const m of owing) {
    if (left <= 0) break;
    const take = Math.min(left, m.balance);
    goes.push({ month: m.month, amount: take, full: take >= m.balance });
    left -= take;
  }
  const ahead = left > 0 ? left : 0;
  const when = date ? new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  return (
    <GymShell
      title={editing ? 'Fix this payout' : 'Record a payout'}
      sub={editing ? `From ${gym}` : `From ${gym}. It pays the oldest month still owed.`}
      cards
      label={editing ? 'Fix this payout' : 'Record a payout'}
      onClose={onClose}
      error={error}
      save={(size) => (
          <Button
            variant="primary"
            size={size}
            disabled={!valid || pending}
            onClick={() => onSave({
              amount: value,
              method,
              reference: method === 'cash' ? null : reference.trim() || null,
              // Midday on the chosen day, so the date survives any time zone on its way to the server.
              receivedAt: Math.min(new Date(`${date}T12:00:00`).getTime(), now),
              note: note.trim() || null,
            }, id)}
          >
            {pending ? 'Saving…' : editing ? 'Save' : value > 0 ? `Record ${inr(value)}` : 'Record payout'}
          </Button>
      )}
    >
      <section className="xc-card" aria-labelledby="gpo-amt-t">
        <header className="xc-card__hd">
          <h3 id="gpo-amt-t">How much did you receive?</h3>
          {!editing && owed > 0 && <span className="xc-card__n">{gym} owes {inr(owed)}</span>}
        </header>
        <div className="xc-card__b">
          <div className="rpx-amt">
            <span className="rpx-amt__p" aria-hidden="true">₹</span>
            <input
              className="rpx-amt__in"
              id="gpo-amt"
              aria-label="Amount received"
              inputMode="numeric"
              value={amount ? Number(amount).toLocaleString('en-IN') : ''}
              placeholder="0"
              onChange={(e) => setAmount(digits(e.target.value, 7))}
            />
            {!editing && owed > 0 && (
              <button type="button" className="exf-chip" aria-pressed={value === owed} onClick={() => setAmount(String(owed))}>
                All {inr(owed)}
              </button>
            )}
          </div>
          {!editing && owing.length > 1 && (
            <div className="xc-pills" role="group" aria-label="One month">
              {owing.slice(0, 3).map((m) => (
                <button key={m.month} type="button" className="exf-chip" aria-pressed={value === m.balance} onClick={() => setAmount(String(m.balance))}>
                  {short(m.month)} · {inr(m.balance)}
                </button>
              ))}
            </div>
          )}
          {!editing && value > 0 && owed > 0 && value < owed && (
            <p className="rpx-line rpx-line--warn">{inr(owed - value)} will still be owed after this.</p>
          )}
        </div>
      </section>

      <section className="xc-card" aria-labelledby="gpo-how-t">
        <header className="xc-card__hd"><h3 id="gpo-how-t">How it came in</h3></header>
        <div className="xc-card__b">
          <div className="xc-f">
            <span className="xc-f__l" id="gpo-m-l">Paid by</span>
            <div className="xc-pills" role="radiogroup" aria-labelledby="gpo-m-l">
              {METHODS.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={method === m.id} className="exf-chip" onClick={() => setMethod(m.id)}>
                  {m.title}
                </button>
              ))}
            </div>
          </div>
          <div className="xc-f">
            <label className="xc-f__l" htmlFor="gpo-date">Received on</label>
            <DateField id="gpo-date" label="Received on" block value={date} max={day(now)} onChange={setDate} />
          </div>
          {method !== 'cash' && (
            <div className="xc-f">
              <label className="xc-f__l" htmlFor="gpo-ref">
                {method === 'upi' ? 'UPI reference' : 'Transaction reference'} <span className="rpx-opt">optional</span>
              </label>
              <input className="ctl mono" id="gpo-ref" value={reference} maxLength={64}
                placeholder={method === 'upi' ? 'The 12-digit UTR' : 'From the bank’s message'} onChange={(e) => setReference(e.target.value)} />
            </div>
          )}
        </div>
      </section>

      <section className="xc-card" aria-labelledby="gpo-note-t">
        <header className="xc-card__hd"><h3 id="gpo-note-t">Note <span className="rpx-opt">optional</span></h3></header>
        <div className="xc-card__b">
          <input className="ctl" id="gpo-note" aria-labelledby="gpo-note-t" value={note} maxLength={500}
            placeholder="Part of September, rest to follow" onChange={(e) => setNote(e.target.value)} />
        </div>
      </section>

      {!editing && value > 0 && (
        <section className="xc-card gtx-sum" aria-label="Where this payout goes">
          <div className="xc-card__b">
            <p className="gtx-sum__k">{when ? `Received ${when}` : 'This payout'}</p>
            <p className="gtx-sum__t">{inr(value)} from {gym}</p>
            {goes.length > 0 || ahead > 0 ? (
              <ul className="gpo-goes">
                {goes.map((g) => (
                  <li key={g.month}>
                    <span>{monthLong(g.month)}{g.full ? ', in full' : ''}</span>
                    <b>{inr(g.amount)}</b>
                  </li>
                ))}
                {ahead > 0 && (
                  <li><span>{owed > 0 ? 'Paid ahead' : 'Paid ahead, towards months to come'}</span><b>{inr(ahead)}</b></li>
                )}
              </ul>
            ) : null}
          </div>
        </section>
      )}
    </GymShell>
  );
}
