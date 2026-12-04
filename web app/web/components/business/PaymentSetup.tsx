'use client';

import { useEffect, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { TopBar } from '@/components/shell/TopBar';
import type { Message } from '@/lib/auth/copy';
import type { PaySetupSide } from '@/lib/business/api';
import { RENEWAL_SESSIONS, RENEWAL_WINDOW_DAYS } from '@/lib/business/overview';
import { upiPayLink } from '@/lib/money/upi';
import { previewOf } from '@/lib/nudges/preview';
import { savePaymentSetup } from '@/lib/practice/actions';
import { BUSINESS_LIMITS, type BusinessWire } from '@/lib/practice/types';
import { isUpiFormat } from '@/lib/setup/upi';
import { OVERDUE_DAYS } from '@/lib/today/deck';
import { rupees } from '@/lib/today/time';
import { AffixField } from '@/web-components/ui/AffixField';
import { BrandMark } from '@/web-components/ui/BrandMark';
import { Button } from '@/web-components/ui/Button';
import { TextField } from '@/web-components/ui/Field';
import { QrCode } from '@/web-components/ui/QrCode';
import { Switch } from '@/web-components/ui/Switch';
import { Tag } from '@/web-components/ui/Tag';
import { BizHeader } from './BizHeader';

/**
 * BUSINESS → PAYMENT SETUP (V50, 23 Nov 2026; redrawn from the reference 3 Dec 2026) — how clients pay you, and what
 * the client sees of it.
 *
 * Two settings are stored: the UPI ID and *Let clients pay part of a pack* (`PUT /v1/business/payments`). The reference
 * draws switches for more than that — UPI, cash and bank on/off, *clients can tell you they've paid*, *nudge before a
 * pack runs out* and the reminder's timing — and none of those is a setting the product has. By the owner's call (3 Dec
 * 2026) each is drawn as what is TRUE today rather than as a switch that saves nothing: UPI is on once an ID is saved,
 * cash and bank are always there to record, *I've paid* is always on, a renewal sits under *Money coming up* at
 * `RENEWAL_SESSIONS` sessions or `RENEWAL_WINDOW_DAYS` days, and a payment shows on Today from its due date
 * (`moneyBand`). Make one a real setting and its row becomes a `Switch`.
 *
 * Saving: the part-payments switch saves the moment it moves (that is what a `Switch` promises); the UPI ID has its own
 * Save beside the field, because one wrong letter in it sends a client's money to a stranger.
 *
 *   · *Check it reaches you* — the ₹1 test: only a real payment shows whose name the bank holds for the ID. Nothing
 *     records that it was done, so the page never says *verified*.
 *   · *Collect at the gym* — the trainer's phone as the till: an amount, a code, the client scans it there and then.
 *     *Quick* offers the price list's amounts.
 *   · *Autopay with Razorpay* — Coming soon (`release/autopay-design.html`). Nothing to press: a button that cannot do
 *     anything yet invites the press.
 *   · *What your client sees* — the portal's balance card and the payment reminder, drawn from the client who owes most
 *     and longest when there is one (else the editor's sample, labelled). The portal is NOT re-rendered here; these are
 *     its words, kept in step with `components/portal/money/MoneyView.tsx`. The reminder is the trainer's own wording
 *     with a sample's figures (`lib/nudges/preview.ts`): the server fills in the real ones.
 *
 * Only the workspace's owner may change it (V46); anyone else reads it.
 */
export function PaymentSetup({ initial, side, reminder }: {
  initial: BusinessWire;
  side: PaySetupSide | null;
  reminder: string | null;
}) {
  const [saved, setSaved] = useState(initial);
  const [upi, setUpi] = useState(initial.upiVpa ?? '');
  const [touched, setTouched] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const [amount, setAmount] = useState('');
  const [testOpen, setTestOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [view, setView] = useState<'portal' | 'whatsapp'>('portal');
  /* The phone has no room beside the cards, so *What your client sees* is a sheet its bar's *Preview* opens. */
  const [sheet, setSheet] = useState(false);

  const locked = !saved.canEdit || pending;
  const trimmed = upi.trim();
  const shapeOk = trimmed === '' || isUpiFormat(trimmed);
  const idDirty = trimmed !== (saved.upiVpa ?? '');
  const live = saved.upiVpa ?? null;
  const collect = Math.round(Number(amount));
  const collectOk = Number.isFinite(collect) && collect > 0;
  const collectLink = live && collectOk
    ? upiPayLink({ vpa: live, payeeName: saved.name, amount: collect, note: 'Training' })
    : '';
  const testable = trimmed !== '' && shapeOk;
  const testLink = testable
    ? upiPayLink({ vpa: trimmed, payeeName: saved.name, amount: 1, note: 'InclineYou UPI check' })
    : '';

  useEffect(() => {
    if (!full && !sheet) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setFull(false); setSheet(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full, sheet]);

  function write(next: { upiVpa: string | null; partPayments: boolean }, ok: Message, undo?: () => void) {
    setMessage(null);
    start(async () => {
      const r = await savePaymentSetup(next);
      if (!r.ok) {
        undo?.();
        setMessage({ tone: 'err', icon: 'warn', lead: r.message });
        return;
      }
      setSaved(r.business);
      setUpi(r.business.upiVpa ?? '');
      setTouched(false);
      setMessage(ok);
    });
  }

  function saveId() {
    setTouched(true);
    if (!shapeOk) return;
    write(
      { upiVpa: trimmed === '' ? null : trimmed, partPayments: saved.partPayments },
      trimmed === ''
        ? { tone: 'ok', icon: 'check', lead: 'UPI ID removed.' }
        : { tone: 'ok', icon: 'check', lead: 'UPI ID saved.', rest: 'Pay yourself ₹1 to check the name it shows.' },
    );
  }

  function setPart(next: boolean) {
    const before = saved.partPayments;
    setSaved((s) => ({ ...s, partPayments: next }));
    write(
      { upiVpa: saved.upiVpa ?? null, partPayments: next },
      { tone: 'ok', icon: 'check', lead: next ? 'Part payments allowed.' : 'Part payments off.' },
      () => setSaved((s) => ({ ...s, partPayments: before })),
    );
  }

  const price = side?.prices[0] ?? 6000;
  const half = Math.round(price / 200) * 100 || Math.round(price / 2);
  const showCode = collectOk && !!live;

  /* Drawn twice: beside the cards on a desk, and in the phone's sheet (on `document.body`, so it sits over the shell's
     tab bar, whose stacking context the page cannot reach). */
  const seeCard = (titleId: string, onClose?: () => void) => (
    <section className="bov-card psx-see">
      <div className="psx-see__hd">
        <div className="psx-see__top">
          <h2 className="bov-card__t" id={titleId}>What your client sees</h2>
          {onClose && <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>}
        </div>
        <div className="psx-seg" role="tablist" aria-label="Preview">
          <button type="button" role="tab" aria-selected={view === 'portal'} onClick={() => setView('portal')}>Their portal</button>
          <button type="button" role="tab" aria-selected={view === 'whatsapp'} onClick={() => setView('whatsapp')}>WhatsApp reminder</button>
        </div>
      </div>
      <div className="psx-see__b" role="tabpanel">
        <Preview view={view} side={side} upi={testable ? trimmed : live} reminder={reminder} business={saved.name} />
      </div>
    </section>
  );

  return (
    <>
      <TopBar
        crumb="Business / Payment setup"
        title="Payment setup"
        subtitle="Money goes straight to you"
        titleHref="/business/payments"
        backLabel="Back to Payments"
        phoneAction={<Button variant="secondary" size="sm" aria-expanded={sheet} aria-controls="psx-see" onClick={() => setSheet(true)}>Preview</Button>}
      />
      <main className="main" id="main-content">
        <BizHeader
          title="Payment setup"
          subtitle={<span className="psx-wide">How clients pay you. The money goes straight to you, never through InclineYou.</span>}
          showPeriod={false}
          primary={
            <ul className="psx-pills" aria-label="How clients can pay">
              <li className={live ? 'is-on' : ''}><i aria-hidden="true" />{live ? 'UPI on' : 'UPI not set up'}</li>
              <li className="is-on"><i aria-hidden="true" />Cash on</li>
              <li className="is-on psx-wide-pill"><i aria-hidden="true" />Bank on</li>
              <li className="is-soon"><i aria-hidden="true" />Autopay coming soon</li>
            </ul>
          }
        />
        <div className="body psx">
          <div className="psx-grid">
            <div className="psx-main">
              {!saved.canEdit && <p className="small bz-lock">Only the owner of this workspace can change how clients pay.</p>}

              <h2 className="psx-lbl">Ways clients pay you</h2>

              {/* UPI — the ID, its ₹1 check, and the till that is made from it. */}
              <section className="bov-card psx-card" aria-labelledby="psx-upi-t">
                <div className="psx-m">
                  <span className="psx-ic psx-ic--brand"><BrandMark brand="upi" size="sm" /></span>
                  <div className="psx-m__t">
                    <h3 id="psx-upi-t">UPI</h3>
                    <p><span className="psx-wide">GPay, PhonePe or Paytm, straight into your bank account. Free, no fees.</span><span className="psx-narrow">GPay, PhonePe, Paytm. No fees.</span></p>
                  </div>
                  {live ? <Tag tone="ok">On</Tag> : <Tag>Not set up</Tag>}
                </div>

                <div className="psx-upi">
                  <div className="psx-upi__id">
                    <TextField
                      label="Your UPI ID"
                      hint="Shown to clients on what they owe, in Pay with UPI and in every reminder."
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      placeholder="98xxxxxx10@okaxis"
                      value={upi}
                      maxLength={BUSINESS_LIMITS.upi}
                      error={touched && !shapeOk ? 'It should look like name@bank.' : undefined}
                      disabled={locked}
                      onBlur={() => setTouched(true)}
                      onChange={(e) => {
                        setUpi(e.target.value);
                        if (message) setMessage(null);
                      }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (idDirty) saveId(); } }}
                    />
                    {saved.canEdit && idDirty && (
                      <div className="psx-upi__save">
                        <Button variant="primary" size="sm" disabled={pending || !shapeOk} onClick={saveId}>
                          {pending ? 'Saving…' : trimmed === '' ? 'Remove UPI ID' : 'Save UPI ID'}
                        </Button>
                        <Button variant="ghost" size="sm" disabled={pending} onClick={() => { setUpi(saved.upiVpa ?? ''); setTouched(false); }}>Undo</Button>
                      </div>
                    )}
                  </div>
                  <div className="psx-upi__chk">
                    <h4 className="psx-wide">Check it reaches you</h4>
                    <p className="psx-wide">Pay yourself ₹1 and see the name your UPI app shows. Clients see the same name.</p>
                    {testable && testOpen ? (
                      <div className="psx-test">
                        <a href={testLink} className="psx-qr" aria-label={`Pay ₹1 to ${trimmed} with a UPI app`}>
                          <QrCode key={trimmed} value={testLink} label={`UPI payment code for ₹1 to ${trimmed}`} size={104} />
                        </a>
                        <div>
                          <p>Scan with any UPI app, or tap the code on a phone. If the name isn’t yours, this ID is wrong.</p>
                          <Button variant="ghost" size="sm" aria-expanded onClick={() => setTestOpen(false)}>Hide</Button>
                        </div>
                      </div>
                    ) : (
                      <Button variant="secondary" size="sm" disabled={!testable} aria-expanded={false} onClick={() => setTestOpen(true)}>
                        Test with ₹1
                      </Button>
                    )}
                  </div>
                </div>

                <div className="psx-till">
                  <div className="psx-till__in">
                    <h4>Collect at the gym</h4>
                    <p className="psx-till__d"><span className="psx-wide">Type the amount and turn your screen to the client. Their UPI app fills in you and the amount.</span><span className="psx-narrow">Type the amount, then turn your phone to the client to scan.</span></p>
                    {live ? (
                      <>
                        <AffixField label="Amount" unit="rupees" affix="₹" id="psx-amount" type="number" min="1" step="1"
                          placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
                        {side && side.prices.length > 0 && (
                          <div className="psx-quick">
                            <span className="psx-wide">Quick:</span>
                            {side.prices.map((p) => (
                              <button key={p} type="button" className="exf-chip" aria-pressed={collect === p} onClick={() => setAmount(String(p))}>
                                {rupees(p)}
                              </button>
                            ))}
                          </div>
                        )}
                        {!showCode && <p className="psx-codebar">Enter an amount to show the code</p>}
                        <p className="psx-till__d psx-wide">When it shows in your UPI app, record it in Payments.</p>
                      </>
                    ) : (
                      <p className="psx-till__d"><b>Save your UPI ID first:</b> the code is made from it.</p>
                    )}
                  </div>
                  <div className={`psx-code${showCode ? ' is-live' : ''}`}>
                    {showCode ? (
                      <a href={collectLink} className="psx-qr" aria-label={`Pay ${rupees(collect)} to ${live} with a UPI app`}>
                        <QrCode value={collectLink} label={`UPI payment code for ${rupees(collect)} to ${live}`} size={120} />
                      </a>
                    ) : (
                      <span className="psx-code__ph" aria-hidden="true"><QrPlaceholder /></span>
                    )}
                    <b className="psx-code__amt">{showCode ? rupees(collect) : '₹ —'}</b>
                    <p>{showCode ? <>to <span className="mono">{live}</span></> : 'Enter an amount to make the code'}</p>
                    <Button variant="secondary" size="sm" disabled={!showCode} onClick={() => setFull(true)}>Show full screen</Button>
                  </div>
                </div>
              </section>

              {/* Cash and bank are always there to record — no switch, because there is nothing to turn off. */}
              <section className="bov-card psx-card" aria-label="Cash and bank transfer">
                <div className="psx-m">
                  <span className="psx-ic" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/></svg>
                  </span>
                  <div className="psx-m__t">
                    <h3>Cash</h3>
                    <p>Collected in hand at the gym. Record it in Payments the same day.</p>
                  </div>
                  <span className="psx-on">Always on</span>
                </div>
                <div className="psx-m psx-m--rule">
                  <span className="psx-ic" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10 12 4l9 6"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 20h18"/></svg>
                  </span>
                  <div className="psx-m__t">
                    <h3>Bank transfer</h3>
                    <p>For bigger packs, by NEFT or IMPS. Record it with the bank’s reference when it lands.</p>
                  </div>
                  <span className="psx-on">Always on</span>
                </div>
              </section>

              <section className="bov-card psx-card" aria-labelledby="psx-auto-t">
                <div className="psx-m">
                  <span className="psx-ic psx-ic--brand"><BrandMark brand="razorpay" size="sm" /></span>
                  <div className="psx-m__t">
                    <h3 id="psx-auto-t">Autopay with Razorpay <Tag tone="info">Coming soon</Tag></h3>
                    <p>Renewals pay themselves into your own Razorpay account. No chasing at the end of a pack.</p>
                  </div>
                </div>
                <ol className="psx-steps">
                  <li><b>Connect Razorpay</b><span>No account yet? We’ll walk you through making one.</span></li>
                  <li><b>Client approves once</b><span>A UPI Autopay mandate, from their own UPI app.</span></li>
                  <li><b>Renewals land on their own</b><span>Straight into your account. InclineYou takes no cut.</span></li>
                </ol>
                <p className="psx-auto__f psx-wide">
                  {side?.renewal
                    ? <>With autopay on, you’d no longer chase renewals like {firstName(side.renewal.name)}’s {rupees(side.renewal.amount)}.</>
                    : <>With autopay on, you’d no longer chase a renewal at the end of a pack.</>}
                </p>
              </section>

              <h2 className="psx-lbl">Rules</h2>

              <section className="bov-card psx-card psx-rules" aria-label="Rules">
                <div className="psx-r">
                  <div className="psx-r__t">
                    <h3>Let clients pay part of a pack</h3>
                    <p>{saved.partPayments
                      ? <>Someone can pay {rupees(half)} of a {rupees(price)} pack now. The rest stays owed and shows on Payments.</>
                      : <>A client can only tell you they paid all of what is left on a pack.</>}</p>
                  </div>
                  <Switch checked={saved.partPayments} disabled={locked} onChange={setPart} label="Let clients pay part of a pack" />
                </div>
                <div className="psx-r">
                  <div className="psx-r__t">
                    <h3>Clients can tell you they’ve paid</h3>
                    <p>They tap <b>I’ve paid</b> in their portal, with the UPI reference if they have it. It waits under <b>To confirm</b> on Payments. Nothing counts as paid until you confirm it.</p>
                  </div>
                  <span className="psx-on">Always on</span>
                </div>
                <div className="psx-r">
                  <div className="psx-r__t">
                    <h3>Nudge before a pack runs out</h3>
                    <p>When {RENEWAL_SESSIONS} sessions or {RENEWAL_WINDOW_DAYS} days are left, the renewal shows under <b>Money coming up</b> with a ready reminder.</p>
                  </div>
                  <span className="psx-on">Always on</span>
                </div>
                <div className="psx-r psx-r--stack">
                  <div className="psx-r__t">
                    <h3>Remind clients on WhatsApp</h3>
                    <p>A payment shows on Today from its due date with the reminder drafted, and is marked overdue after {OVERDUE_DAYS} days. You still press send.</p>
                  </div>
                  <span className="psx-on psx-on--plain">From the due date</span>
                </div>
              </section>

              <MessageSlot message={message} />
            </div>

            <aside className="psx-side" aria-labelledby="psx-see-t">{seeCard('psx-see-t')}</aside>
          </div>
        </div>
      </main>

      {sheet && createPortal(
        <div className="psx-sheet" onClick={() => setSheet(false)}>
          <div className="psx-sheet__in" id="psx-see" role="dialog" aria-modal="true" aria-labelledby="psx-sheet-t" onClick={(e) => e.stopPropagation()}>
            {seeCard('psx-sheet-t', () => setSheet(false))}
          </div>
        </div>,
        document.body,
      )}

      {full && showCode && createPortal(
        <div className="psx-full" role="dialog" aria-modal="true" aria-label={`Payment code for ${rupees(collect)}`} onClick={() => setFull(false)}>
          <div className="psx-full__in" onClick={(e) => e.stopPropagation()}>
            <span className="psx-qr"><QrCode value={collectLink} label={`UPI payment code for ${rupees(collect)} to ${live}`} size={300} /></span>
            <b>{rupees(collect)}</b>
            <p>Scan to pay <span className="mono">{live}</span></p>
            <Button variant="secondary" autoFocus onClick={() => setFull(false)}>Done</Button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '·';
}

function fmtDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** The portal's balance card and the payment reminder, in a phone. */
function Preview({ view, side, upi, reminder, business }: {
  view: 'portal' | 'whatsapp';
  side: PaySetupSide | null;
  upi: string | null;
  reminder: string | null;
  business: string;
}) {
  const o = side?.owing ?? null;
  const name = o ? firstName(o.name) : 'Meera';
  const amount = o ? o.total : 6000;
  const pack = o?.pack ?? '12-session pack';
  const trainer = side?.trainerName ? firstName(side.trainerName) : business;
  const sender = side?.trainerName?.trim() || business;

  if (view === 'whatsapp') {
    /* The editor's sample, with this page's subject swapped in. A sample, labelled as one: the server fills the real figures. */
    const body = reminder
      ? previewOf(reminder)
        .split('Pay by UPI to anbu@okaxis.').join(upi ? `Pay by UPI to ${upi}.` : '')
        .split('anbu@okaxis').join(upi ?? '')
        .split('Meera').join(name)
        .split('₹6,000').join(rupees(amount))
        .split('12-session pack').join(pack)
        .split('Anbu').join(trainer)
        .replace(/[ \t]+\n/g, '\n').trim()
      : null;
    return (
      <>
        {/* The chat as the client has it: the trainer's name on top, their message in the sent bubble. */}
        <div className="psx-phone psx-phone--wa">
          <div className="psx-wa__hd">
            <span className="psx-wa__av" aria-hidden="true">{initials(sender)}</span>
            <b>{sender} · trainer</b>
          </div>
          <div className="psx-wa__chat">
            {body ? (
              <p className="psx-wa">
                {body}
                <span className="psx-wa__when">on the due date</span>
              </p>
            ) : (
              <p className="psx-phone__note">The reminder’s wording couldn’t be loaded.</p>
            )}
          </div>
        </div>
        <p className="psx-see__f">
          {o ? `With ${name}’s figures` : 'A sample'}. It goes from your own number when you press Remind, filled in with that client’s own figures.{' '}
          <a className="psx-see__a" href="/settings/nudges">Change the wording</a>
        </p>
      </>
    );
  }

  return (
    <>
      <div className="psx-phone">
        <p className="psx-phone__k">{name}’s portal</p>
        <div className="psx-owe">
          <span className="psx-owe__k">Balance</span>
          <b>{rupees(amount)} to pay</b>
          <span className="psx-owe__s">On your {pack}{o?.due ? ` · due ${fmtDay(o.due)}` : ''}</span>
        </div>
        {upi ? (
          <>
            <span className="psx-phone__btn psx-phone__btn--pri">Pay {rupees(amount)} with UPI</span>
            <span className="psx-phone__to">To <span className="mono">{upi}</span></span>
          </>
        ) : (
          <p className="psx-phone__note">No UPI ID yet, so there is no Pay button: they settle it with you directly.</p>
        )}
        <span className="psx-phone__btn">I’ve paid</span>
        <p className="psx-phone__note">Then you confirm it.</p>
      </div>
      <p className="psx-see__f">{o ? `${name} owes you the most, the longest.` : 'A sample client: nobody owes you right now.'} Gym clients pay at the desk and see no UPI button.</p>
    </>
  );
}

/** A faded code that says where the real one appears. */
function QrPlaceholder() {
  return (
    <svg width="88" height="88" viewBox="0 0 24 24" fill="currentColor">
      <path d="M2 2h8v8H2zm2 2v4h4V4zM14 2h8v8h-8zm2 2v4h4V4zM2 14h8v8H2zm2 2v4h4v-4zM5 5h2v2H5zm12 0h2v2h-2zM5 17h2v2H5zM14 14h2v2h-2zm2 2h2v2h-2zm2-2h2v2h-2zm2 2h2v2h-2zm-6 2h2v2h-2zm4 0h2v4h-2zm-4 2h2v2h-2zm6 0h2v2h-2z"/>
    </svg>
  );
}
