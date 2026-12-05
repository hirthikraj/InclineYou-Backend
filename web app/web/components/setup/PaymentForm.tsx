'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { IconCheck, IconRupee } from '@/components/auth/Icons';
import { RENEWAL_SESSIONS } from '@/lib/business/overview';
import { savePayment, skipStep } from '@/lib/setup/actions';
import { rupees, type Pack } from '@/lib/setup/money';
import { SETUP_PARTS, partOf } from '@/lib/setup/parts';
import { STEP_LABELS, stepAfter, stepBefore, stepHref, type SetupState } from '@/lib/setup/steps';
import { isUpiFormat, selfTestLink, upiSuggestions } from '@/lib/setup/upi';
import { QrCode } from '@/web-components/ui/QrCode';
import { Switch } from '@/web-components/ui/Switch';
import { Tag } from '@/web-components/ui/Tag';
import { SetupFrame } from './SetupFrame';
import { skipHomeAction } from './StepFoot';
import { useStepAction } from './useStepAction';

/**
 * Step 5 · GETTING PAID (5 Dec 2026, from the reference): where clients' money goes, and what a client sees of it.
 *
 * Two things are stored, the same two Business → Payment setup stores (`PUT /v1/business/payments`): the UPI ID and
 * *Let clients pay part of a pack*. Everything else the reference draws as a switch is drawn as what is TRUE, the owner's
 * call for Payment setup (3 Dec 2026): cash and bank transfer are always there to record, and money owed shows on Today
 * from its due date — the trainer sends each reminder from their own WhatsApp.
 *
 * THE ₹1 (22 Nov 2026, kept): we check that an ID has the shape of one, never that it is the trainer's, and one wrong
 * letter sends a client's money to a stranger. So an ID is saved only with the trainer's tick that their own ₹1
 * arrived. The reference's *You can continue now and test the ₹1 later* holds — Continue is live without the tick — but
 * it then saves no ID (the one on file, if any, stays), which is what makes *Clients only see this ID after your ₹1
 * test* true: there is no "untested" flag to keep, the ID simply is not on file yet. Until it is, clients settle in cash.
 *
 * Left out of the reference, on purpose:
 *   · the *On my own / For a gym / Both* switch — it changed nothing here; where you coach is step 2's, and the gym line
 *     at the bottom follows it;
 *   · *When money is owed · 3 of 3 on · Change* — there are no reminder rules to change; the row says what happens;
 *   · *We'll tell you when it's ready* under autopay — nothing would tell them.
 */

/** Which app each handle usually comes from — the second line on a chip, so a trainer finds theirs by the app they use. */
const HANDLE_APP: Record<string, string> = {
  '@okhdfcbank': 'GPay · HDFC',
  '@ybl': 'PhonePe',
  '@paytm': 'Paytm',
  '@oksbi': 'GPay · SBI',
  '@upi': 'BHIM',
};

function appOf(id: string): string {
  const at = id.indexOf('@');
  return at < 0 ? '' : HANDLE_APP[id.slice(at)] ?? '';
}

function prettyPhone(phone: string): string {
  const d = phone.replace(/\D/g, '').slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : phone;
}

export function PaymentForm({ state, packs, partPayments: storedPart, savedUpi }: {
  state: SetupState;
  packs: Pack[];
  partPayments: boolean;
  savedUpi: string;
}) {
  const { run, pending, message, setMessage } = useStepAction();
  const suggestions = upiSuggestions(state.phone);
  const saved = savedUpi.trim();

  const [upi, setUpi] = useState(saved);
  const [typing, setTyping] = useState(saved !== '' && !suggestions.includes(saved));
  const [touched, setTouched] = useState(false);
  /** The trainer's word that their own ₹1 arrived. An ID already on file was theirs to put there. Reset on any change. */
  const [tested, setTested] = useState(saved !== '' && isUpiFormat(saved));
  const [partPayments, setPartPayments] = useState(storedPart);
  const input = useRef<HTMLInputElement>(null);

  const here = partOf('payment');
  const next = stepAfter('payment');
  const back = stepBefore('payment');
  const skipHome = skipHomeAction(state, run);

  const trimmed = upi.trim();
  const valid = isUpiFormat(trimmed);
  const showError = touched && trimmed.length > 0 && !valid;
  /** The ID a client would see after Continue: a tested one, else the one already on file. */
  const live = valid && tested ? trimmed : saved && isUpiFormat(saved) ? saved : '';
  const gymName = state.gymName?.trim() || null;
  const gymPacks = packs.filter((p) => p.owner === 'gym');
  const shares = Array.from(new Set(gymPacks.map((p) => p.trainerSharePercent).filter((s): s is number => s != null && s > 0)));

  function clear() {
    if (message) setMessage(null);
  }

  function pick(value: string) {
    setUpi(value);
    setTyping(false);
    setTouched(false);
    setTested(saved !== '' && value === saved);
    clear();
  }

  function submit() {
    if (trimmed && !valid) {
      setTouched(true);
      setTyping(true);
      requestAnimationFrame(() => input.current?.focus());
      return;
    }
    run(() => savePayment({ upiId: valid && tested ? trimmed : null, partPayments }));
  }

  const note = valid && !tested
    ? 'You can continue now and test the ₹1 later.'
    : live
      ? 'Clients can pay you by UPI.'
      : 'You can add your UPI ID later in Business.';

  return (
    <SetupFrame
      current="payment"
      state={state}
      out={skipHome ? <button type="button" className="stf__later" onClick={skipHome} disabled={pending}>Finish later</button> : null}
      notice={message ? <MessageSlot message={message} /> : null}
      foot={
        <>
          {back ? <Link className="stf__back" href={stepHref(back)}>Back</Link> : <span />}
          <span className="stf__note">{note}</span>
          <button type="button" className="stf__skip" disabled={pending} onClick={() => run(() => skipStep('payment'))}>
            Skip this step
          </button>
          <button type="button" className="stf__go stf__go--ink" disabled={pending} onClick={submit}>
            {pending ? 'Saving…' : next ? <>Continue<span className="stf__to"> <span aria-hidden="true">→</span> {STEP_LABELS[next]}</span></> : 'Continue'}
          </button>
        </>
      }
    >
      <div className="stn">
        <div className="stn__form">
          <p className="stn__k">Step {here + 1} of {SETUP_PARTS.length} · {SETUP_PARTS[here].title}</p>
          <h1 className="stn__h">Where should clients&rsquo; money go?</h1>
          <p className="stn__sub">Clients pay you straight into your bank. The money never passes through InclineYou.</p>

          <section className="sgp__sec" aria-labelledby="gp-upi">
            <h2 className="stp__h" id="gp-upi">Your UPI ID</h2>
            {suggestions.length ? (
              <p className="stn__hint">
                Made from {prettyPhone(state.phone)}, the number you just verified. GPay, PhonePe and Paytm all work, with no fees.
              </p>
            ) : null}

            {suggestions.length ? (
              <div className="sgp__ids" role="radiogroup" aria-labelledby="gp-upi">
                {suggestions.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={!typing && trimmed === id}
                    className="sgp__id"
                    disabled={pending}
                    onClick={() => pick(id)}
                  >
                    {/* Breaks only at the @, never inside the handle: a split handle is the misreading this step exists to stop. */}
                    <b>{id.slice(0, id.indexOf('@'))}<wbr />{id.slice(id.indexOf('@'))}</b>
                    <small>{appOf(id)}</small>
                  </button>
                ))}
                <button
                  type="button"
                  role="radio"
                  aria-checked={typing}
                  className="sgp__id sgp__id--own"
                  disabled={pending}
                  onClick={() => {
                    setTyping(true);
                    if (suggestions.includes(trimmed)) setUpi('');
                    setTested(false);
                    clear();
                    requestAnimationFrame(() => input.current?.focus());
                  }}
                >
                  <b>Type a different one</b>
                </button>
              </div>
            ) : null}

            {typing || !suggestions.length ? (
              <div className={`fld sgp__fld${showError ? ' fld--err' : ''}`}>
                <label className="fld__l" htmlFor="gp-upi-in">UPI ID</label>
                <input
                  id="gp-upi-in"
                  ref={input}
                  className="ctl mono"
                  value={upi}
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  inputMode="email"
                  placeholder="name@okhdfcbank"
                  aria-invalid={showError || undefined}
                  aria-describedby="gp-upi-h"
                  disabled={pending}
                  onBlur={() => setTouched(true)}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    setUpi(v);
                    setTested(saved !== '' && v === saved);
                    if (touched && isUpiFormat(v)) setTouched(false);
                    clear();
                  }}
                />
                <span className="fld__h" id="gp-upi-h">
                  {showError
                    ? 'A UPI ID has an @ in it, like yourname@okhdfcbank. The part after the @ depends on your app.'
                    : 'Open GPay, PhonePe or Paytm → your profile → UPI ID.'}
                </span>
              </div>
            ) : null}

            {valid ? (
              <>
                <div className="sgp__read">
                  <div className="stn__lrow">
                    <span className="sgp__cap">Clients will pay</span>
                    {tested ? <Tag tone="ok">Tested by you</Tag> : <Tag tone="warn">Not tested yet</Tag>}
                  </div>
                  <p className="sgp__vpa">{trimmed}</p>
                  <small>Check it against the one your UPI app shows under your profile.</small>
                </div>

                <div className="sgp__test" data-done={tested || undefined}>
                  <div className="sgp__testtx">
                    <p>
                      <b>We checked the shape, not the account.</b> One wrong letter sends money to a stranger, so pay
                      yourself ₹1 to be sure. Clients only see this ID after your ₹1 test; until then they pay you by cash.
                    </p>
                    <label className="sgp__tick">
                      <input
                        type="checkbox"
                        checked={tested}
                        disabled={pending}
                        onChange={(e) => { setTested(e.target.checked); clear(); }}
                      />
                      <span><b>The ₹1 arrived in my account.</b> This UPI ID is mine.</span>
                    </label>
                  </div>
                  <a className="sgp__qr" href={selfTestLink(trimmed, state.name)} aria-label={`Pay ₹1 to ${trimmed} with a UPI app`}>
                    <span className="sgp__qrdesk">
                      <QrCode key={trimmed} value={selfTestLink(trimmed, state.name)} label={`UPI payment code for ₹1 to ${trimmed}`} size={96} />
                      <small>Scan to pay ₹1</small>
                    </span>
                    <span className="sgp__qrtouch"><IconRupee size={14} /> Pay ₹1 with a UPI app</span>
                  </a>
                </div>
              </>
            ) : null}
          </section>

          <section className="sgp__sec" aria-labelledby="gp-other">
            <h2 className="stp__h" id="gp-other">Other ways to pay you</h2>
            <div className="sgp__rows">
              <div className="sgp__row">
                <span>
                  <b>Cash</b>
                  <small>Handed to you at a session. Record it in Payments the same day.</small>
                </span>
                <span className="sgp__always">Always on</span>
              </div>
              <div className="sgp__row">
                <span>
                  <b>Bank transfer</b>
                  <small>For bigger packs, by NEFT or IMPS. Recorded the same way.</small>
                </span>
                <span className="sgp__always">Always on</span>
              </div>
              <div className="sgp__row">
                <span>
                  <b>Let clients pay part of a pack</b>
                  <small>A client can tell you they&rsquo;ve paid some of what&rsquo;s left, and you confirm it.</small>
                </span>
                <Switch checked={partPayments} disabled={pending} onChange={(v) => { setPartPayments(v); clear(); }} label="Let clients pay part of a pack" />
              </div>
            </div>
          </section>

          <div className="sgp__rows sgp__owed">
            <div className="sgp__row">
              <span>
                <b>When money is owed</b>
                <small>
                  It shows on Today from the due date, and a renewal when {RENEWAL_SESSIONS} sessions are left. You send
                  each reminder yourself, on WhatsApp.
                </small>
              </span>
            </div>
          </div>

          <p className="sgp__soon">
            <Tag tone="info">Coming soon</Tag> <b>Autopay with Razorpay</b>, for renewals that pay themselves.
          </p>

          {gymName ? (
            <p className="sgp__gym">
              For gym clients, {gymName} collects
              {shares.length === 1 ? <> and pays you {shares[0]}%</> : gymPacks.length ? <> and pays you your share of each pack</> : null}.
              Your statement for each month is in Business › Gym.
            </p>
          ) : null}
        </div>

        <Preview state={state} packs={packs} upi={live} pendingUpi={valid && !tested ? trimmed : ''} partPayments={partPayments} gymName={gymName} shares={shares} />
      </div>
    </SetupFrame>
  );
}

/** What a client reads on their portal's Money screen, in its words (`components/portal/money/MoneyView.tsx`). */
function Preview({ state, packs, upi, pendingUpi, partPayments, gymName, shares }: {
  state: SetupState;
  packs: Pack[];
  upi: string;
  pendingUpi: string;
  partPayments: boolean;
  gymName: string | null;
  shares: number[];
}) {
  const own = packs.find((p) => p.owner === 'trainer');
  const first = state.name.trim().split(/\s+/)[0] || 'your trainer';
  const sets = [
    { on: !!upi, t: upi ? `UPI ID: ${upi}` : 'UPI ID: not saved yet' },
    { on: true, t: 'Cash and bank transfer, recorded by you' },
    { on: partPayments, t: partPayments ? 'Part payments on' : 'Part payments off' },
    ...(gymName ? [{ on: shares.length > 0, t: shares.length === 1 ? `Gym share at ${shares[0]}%, with a monthly statement` : 'Gym share, with a monthly statement' }] : []),
  ];

  return (
    <aside className="stn__side" aria-label="What a client sees">
      <p className="stn__live"><i aria-hidden="true" />What clients see</p>
      <div className="stc__card">
        <p className="sgp__pcap">A client&rsquo;s portal · Money</p>
        <div className="stc__where2">
          <div className="sgp__owe">
            <small>You owe</small>
            <b>{own ? rupees(own.amount) : 'Your price'}</b>
            <span>{own ? `What’s left on your ${own.name} pack` : 'What’s left on your pack'}</span>
          </div>
          {upi ? (
            <span className="sgp__pbtn sgp__pbtn--ink"><IconRupee size={13} /> Pay with UPI</span>
          ) : (
            <span className="sgp__pnone">
              {pendingUpi ? 'Pay with UPI appears here after your ₹1 test.' : 'Pay with UPI appears here once your UPI ID is saved.'}
            </span>
          )}
          <span className="sgp__pbtn">I&rsquo;ve paid</span>
          {partPayments ? <small className="sgp__pmeta">They can say they paid part of it.</small> : null}
          <small className="sgp__pcash">Paying cash? Settle it with {first} directly.</small>
        </div>
      </div>
      <div className="stc__sets">
        <p>Fills in Business › Payment setup</p>
        <ul>
          {sets.map((s) => (
            <li key={s.t} data-on={s.on || undefined}>
              <span aria-hidden="true">{s.on ? <IconCheck size={10} /> : null}</span>
              {s.t}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
