'use client';

import { useEffect, useState, useTransition } from 'react';

import { loadClientsForPanel, loadPackagesForPanel } from '@/lib/business/actions';
import type { PickableClient, PickablePackage } from '@/lib/business/types';
import { recordPayment, type MoneyWriteResult } from '@/lib/money/actions';
import { rupees } from '@/lib/today/time';
import { Checkbox } from '@/web-components/ui/Checkbox';
import { useDismiss } from '@/lib/ui/dismiss';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { DateField } from '@/web-components/ui/DateField';

/**
 * RECORD PAYMENT — a side panel, and it reads its own data.
 *
 * ── IT NO LONGER BORROWS THE PAGE'S BOOK ─────────────────────────────────────
 *
 * It used to be handed every client and every package the trainer had, and worked
 * the gym's cut out from ONE trainer-wide percentage. Both are gone. The panel
 * asks for the client list when it opens and for a client's packages when one is
 * chosen, so the page behind it holds a screenful and not the book.
 *
 * ── THE SPLIT COMES FROM THE PACKAGE, NEVER FROM A TYPED PERCENTAGE ──────────
 *
 * On a gym package the trainer's cut varies with the price — it is a percentage OR
 * a flat amount set on each package — so there is no single rate to multiply by.
 * Once a package is chosen, the panel shows what THAT package's own share makes of
 * the amount in the box: gym = amount − trainer share, derived and never typed. A
 * package with no share (an independent client\'s) shows no split at all, because
 * the trainer keeps all of it and a card saying so is noise.
 *
 * ── AND THE WAY IT WAS COLLECTED FOLLOWS THE CLIENT ──────────────────────────
 *
 * A gym client\'s money goes through the gym\'s front office, so there is no
 * method to pick and none is sent; the database stamps `collected_by` from the
 * client\'s type. An independent client\'s offers UPI, cash and bank, and no *Gym
 * front office* chip — which used to be offered to everyone, and recorded a
 * trainer-collected payment against a client who owed the gym.
 */

interface Props {
  initialClientId?: string | null;
  onClose: () => void;
  /** After a payment is saved: the page behind re-reads itself. */
  onRecorded: () => void;
}

type Method = 'upi' | 'cash' | 'bank';

const METHOD_LABEL: Record<Method, string> = {
  upi: 'UPI',
  cash: 'Cash',
  bank: 'Bank transfer',
};

function localDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function paidAtFor(dateStr: string, now: number): number {
  if (dateStr === localDate(now)) return now;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return now;
  return new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
}

/** The trainer\'s fraction of a package\'s price, or null when the package has no share (all of it is theirs). */
function trainerRatio(p: PickablePackage): number | null {
  if (p.trainerSharePercent !== null) return p.trainerSharePercent / 100;
  if (p.trainerShareAmount !== null && p.amount > 0) return Math.min(1, p.trainerShareAmount / p.amount);
  return null;
}

export function RecordPanel({ initialClientId = null, onClose, onRecorded }: Props) {
  const { closing, dismiss, dismissThen, ref: panelRef } = useDismiss<HTMLElement>(onClose);

  const [clients, setClients] = useState<PickableClient[] | null>(null);
  const [clientsFailed, setClientsFailed] = useState<string | null>(null);
  /* One client's packages at a time, tagged with whose they are so a slow answer
     for the PREVIOUS choice can never be drawn under the current one. */
  const [loaded, setLoaded] = useState<{ clientId: string; packages: PickablePackage[] } | null>(null);
  const [packagesFailed, setPackagesFailed] = useState<string | null>(null);

  const [clientId, setClientId] = useState(initialClientId ?? '');
  const [packageId, setPackageId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('upi');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [today] = useState(() => localDate(Date.now()));
  /* The server's window for when money landed (18 Nov 2026): at most 3 months back. */
  const [earliest] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return localDate(d.getTime());
  });
  const [paidOn, setPaidOn] = useState(today);
  const [awaiting, setAwaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  /* A package is billable when it is running or still owes — a finished pack can
     still be owed for. The server's `amountDue` is the only measure of "owes". */
  const fetchPackages = (id: string) => {
    void loadPackagesForPanel(id).then((res) => {
      if (!res.ok) { setPackagesFailed(res.message); return; }
      setLoaded({ clientId: id, packages: res.data });
      /* The one-package case is the common one: a client on a single running pack
         has nothing to choose, so it is chosen and the amount is what is owed. */
      if (res.data.length === 1) {
        setPackageId(res.data[0].id);
        setAmount(res.data[0].amountDue > 0 ? String(res.data[0].amountDue) : '');
      }
    });
  };

  useEffect(() => {
    void loadClientsForPanel().then((res) => {
      if (res.ok) setClients(res.data);
      else setClientsFailed(res.message);
    });
    if (initialClientId) fetchPackages(initialClientId);
    // Once, on open — `fetchPackages` only closes over setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedClient = clients?.find((c) => c.id === clientId);
  const isGymClient = selectedClient?.clientType === 'gym';
  const clientPackages = loaded?.clientId === clientId ? loaded.packages : null;
  const selectedPackage = clientPackages?.find((p) => p.id === packageId);

  const amountNum = parseFloat(amount) || 0;
  const ratio = selectedPackage ? trainerRatio(selectedPackage) : null;
  const yours = ratio === null ? amountNum : Math.round(amountNum * ratio);
  const gymCut = amountNum - yours;
  const hasSplit = ratio !== null;

  const handleClientChange = (id: string) => {
    setClientId(id);
    setPackageId('');
    setAmount('');
    setReference('');
    setNote('');
    setLoaded(null);
    setPackagesFailed(null);
    if (id) fetchPackages(id);
  };

  const handlePackageChange = (id: string) => {
    setPackageId(id);
    const pkg = clientPackages?.find((p) => p.id === id);
    setAmount(pkg && pkg.amountDue > 0 ? String(pkg.amountDue) : '');
  };

  /* The way it came in. A gym client has none to choose: the front office took it. */
  const sentMethod: Method | null = isGymClient ? null : method;
  const showAwaiting = isGymClient || method === 'upi' || method === 'bank';
  const isAwaiting = showAwaiting && awaiting;

  const handleSave = () => {
    if (!packageId) { setError('Select a package first.'); return; }
    if (!amountNum || amountNum <= 0) { setError('Enter a valid amount.'); return; }

    setError(null);
    startTransition(async () => {
      const result: MoneyWriteResult = await recordPayment({
        packageId,
        amount: amountNum,
        method: sentMethod,
        /* A payment that has not arrived is recorded `pending` — no `paidAt` —
           and is settled later from its row. */
        paidAt: isAwaiting ? undefined : paidAtFor(paidOn, Date.now()),
        upiReference: sentMethod && sentMethod !== 'cash' ? reference || undefined : undefined,
        note: note || undefined,
      });
      if (result.ok) {
        onRecorded();
        dismissThen(onClose);
      } else {
        setError(result.message ?? 'Something went wrong.');
      }
    });
  };

  const [picking, setPicking] = useState(!initialClientId);
  const owedOnPack = selectedPackage?.amountDue ?? 0;

  return (
    /* `.rp-panel` and NOT a `style` attribute: an inline width outranks the phone's sheet rule in app.css.
       REDRAWN 3 Dec 2026 in the create-exercise pane's look — cards on the canvas, one question each: who paid and
       for which pack, how much, and how it came in. The pack is a list of rows to tap rather than a select, because the
       one fact that decides it (what each still owes) belongs on the row. */
    <>
    <button
      className={`scrim scrim--soft${closing ? ' scrim--out' : ''}`}
      type="button"
      aria-label="Close panel"
      onClick={dismiss}
    />
    <aside
      ref={panelRef}
      className={`panel rp-panel rpx${closing ? ' panel--out' : ''}`}
      role="dialog"
      aria-label="Record a payment"
    >
      <div className="panel__hd">
        <div className="xc-hd">
          <span className="panel__t">Record a payment</span>
          <span className="xc-hd__sub">Bookkeeping only. InclineYou never holds the money.</span>
        </div>
        <span style={{ flex: 1 }} />
        <button className="btn btn--icon btn--ghost" type="button" aria-label="Close" onClick={dismiss}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>

      <div className="panel__body">
        <div className="rpx-body">
          {/* ── Who paid, and for which pack ── */}
          <section className="xc-card" aria-labelledby="rpx-who-t">
            <header className="xc-card__hd"><h3 id="rpx-who-t">Who paid</h3></header>
            <div className="xc-card__b">
              {clientId && selectedClient && !picking ? (
                <div className="rpx-client">
                  <Avatar name={selectedClient.name} id={selectedClient.id} size="sm" />
                  <span className="rpx-client__n">
                    <b>{selectedClient.name}</b>
                    {isGymClient && <small>Gym client · pays the front office</small>}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setPicking(true)}>Change</Button>
                </div>
              ) : (
                <div className="xc-f">
                  <label className="xc-f__l" htmlFor="rp-client">Client</label>
                  <select
                    className="ctl"
                    id="rp-client"
                    value={clientId}
                    onChange={(e) => { handleClientChange(e.target.value); if (e.target.value) setPicking(false); }}
                  >
                    <option value="">{clients === null && !clientsFailed ? 'Loading clients…' : 'Select a client…'}</option>
                    {(clients ?? []).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.clientType === 'gym' ? ' · gym client' : ''}</option>
                    ))}
                  </select>
                  {clientsFailed && <p className="msg msg--err"><span>{clientsFailed}</span></p>}
                </div>
              )}

              {clientId && (
                <div className="xc-f">
                  <span className="xc-f__l" id="rpx-pk-l">For</span>
                  {packagesFailed ? (
                    <p className="msg msg--err"><span>{packagesFailed}</span></p>
                  ) : clientPackages === null ? (
                    <p className="xc-f__h">Loading their packs…</p>
                  ) : clientPackages.length === 0 ? (
                    <p className="rpx-none">
                      Nothing to record against {selectedClient?.name}: no pack running and nothing owed on the ones that
                      finished. Sell a pack from their file first.
                    </p>
                  ) : (
                    <div className="rpx-pks" role="radiogroup" aria-labelledby="rpx-pk-l">
                      {clientPackages.map((p) => {
                        const on = p.id === packageId;
                        /* A closed pack in this list is here for its balance, so it says what it owes, not sessions left. */
                        const meta = p.status === 'active'
                          ? `${p.sessionsRemaining ?? '?'}${p.sessionsTotal ? ` of ${p.sessionsTotal}` : ''} sessions left · ${rupees(p.amount)}`
                          : `Finished · ${rupees(p.amount)}`;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            className="rpx-pk"
                            onClick={() => handlePackageChange(p.id)}
                          >
                            <span className="rpx-pk__dot" aria-hidden="true" />
                            <span className="rpx-pk__t">
                              <b>{p.name}</b>
                              <small>{meta}</small>
                            </span>
                            <span className={`rpx-pk__due${p.amountDue > 0 ? ' is-owed' : ''}`}>
                              {p.amountDue > 0 ? <>{rupees(p.amountDue)}<small>owed</small></> : <small>Paid up</small>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* ── How much ── */}
          {packageId && (
            <section className="xc-card" aria-labelledby="rpx-amt-t">
              <header className="xc-card__hd">
                <h3 id="rpx-amt-t">Amount</h3>
                {owedOnPack > 0 && <span className="xc-card__n">{rupees(owedOnPack)} owed on this pack</span>}
              </header>
              <div className="xc-card__b">
                <div className="rpx-amt">
                  <span className="rpx-amt__p" aria-hidden="true">₹</span>
                  <input
                    className="rpx-amt__in"
                    id="rp-amount"
                    aria-label="Amount in rupees"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={owedOnPack > 0 ? String(owedOnPack) : '0'}
                  />
                  {owedOnPack > 0 && amountNum !== owedOnPack && (
                    <button type="button" className="exf-chip" onClick={() => setAmount(String(owedOnPack))}>
                      Full balance
                    </button>
                  )}
                </div>

                {selectedPackage && amountNum > 0 && amountNum < owedOnPack && (
                  /* The BALANCE minus this payment, not the sticker price minus it: part payment is the normal case. */
                  <p className="rpx-line rpx-line--warn">{rupees(owedOnPack - amountNum)} will still be owed after this.</p>
                )}
                {selectedPackage && amountNum > owedOnPack && (
                  /* The database caps a package at its price, so this would be refused — said here, where it can be fixed. */
                  <p className="msg msg--err">
                    <span>{owedOnPack > 0 ? `Only ${rupees(owedOnPack)} is owed on this pack.` : 'Nothing is owed on this pack.'}</span>
                  </p>
                )}

                {/* The split, from THIS package's own share. Hidden while awaiting: the cut is stamped when the money is
                    confirmed, and a split for a payment that has not happened states a fact about a month not closed. */}
                {hasSplit && amountNum > 0 && !isAwaiting && (
                  <dl className="rpx-split">
                    <div><dt>Gym keeps</dt><dd>−{rupees(gymCut)}</dd></div>
                    <div className="is-yours"><dt>You get</dt><dd>{rupees(yours)}</dd></div>
                  </dl>
                )}
              </div>
            </section>
          )}

          {/* ── How it came in ── */}
          {packageId && (
            <section className="xc-card" aria-labelledby="rpx-how-t">
              <header className="xc-card__hd"><h3 id="rpx-how-t">How it came in</h3></header>
              <div className="xc-card__b">
                {isGymClient ? (
                  <p className="rpx-none">
                    {selectedClient?.name} pays the gym&rsquo;s front office, so there is no method to pick. This records
                    that the gym has the money.
                  </p>
                ) : (
                  <div className="xc-f">
                    <span className="xc-f__l" id="rpx-m-l">Paid by</span>
                    <div className="xc-pills" role="radiogroup" aria-labelledby="rpx-m-l">
                      {(['upi', 'cash', 'bank'] as Method[]).map((m) => (
                        <button key={m} type="button" role="radio" aria-checked={method === m} className="exf-chip" onClick={() => setMethod(m)}>
                          {METHOD_LABEL[m]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* The date is almost always already right — today, nine times in ten. It writes `paid_at`; no future
                    dates, because the server clamps one to now and a field that rewrites what you typed is worse. */}
                <div className="xc-f">
                  <label className="xc-f__l" htmlFor="rp-date">{isAwaiting ? 'Asked for on' : 'Received on'}</label>
                  <DateField
                    id="rp-date"
                    label={isAwaiting ? 'Asked for on' : 'Received on'}
                    block
                    value={paidOn}
                    min={earliest}
                    max={today}
                    onChange={setPaidOn}
                    disabled={isAwaiting}
                  />
                </div>

                {/* Reference — UPI and bank both have one worth keeping. */}
                {!isGymClient && (method === 'upi' || method === 'bank') && (
                  <div className="xc-f">
                    <label className="xc-f__l" htmlFor="rp-ref">
                      {method === 'bank' ? 'Transaction reference' : 'UPI reference'} <span className="rpx-opt">optional</span>
                    </label>
                    <input
                      className="ctl mono"
                      id="rp-ref"
                      type="text"
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      placeholder={method === 'bank' ? 'UTR or transaction id' : 'UPI ref'}
                    />
                  </div>
                )}

                <div className="xc-f">
                  <label className="xc-f__l" htmlFor="rp-note">Note <span className="rpx-opt">optional</span></label>
                  <input
                    className="ctl"
                    id="rp-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. rest of the pack, paying Tuesday"
                    maxLength={280}
                  />
                </div>

                {showAwaiting && (
                  <Checkbox
                    className="rpx-wait"
                    align="start"
                    checked={awaiting}
                    onChange={(e) => setAwaiting(e.target.checked)}
                    label={<><b>The money has not arrived yet.</b> It shows under <i>Pending</i> until you confirm it.</>}
                  />
                )}
              </div>
            </section>
          )}

          {error && (
            <p className="msg msg--err" role="alert">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              <span>{error}</span>
            </p>
          )}
        </div>
      </div>

      {/* One Save: *Save & send receipt* sent no receipt (there is no receipt route), so it went. */}
      <div className="panel__foot">
        <Button variant="ghost" onClick={dismiss} disabled={isPending}>
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={handleSave}
          disabled={isPending || !packageId || !amountNum}
        >
          {isPending ? 'Saving…' : isAwaiting ? 'Record as pending' : amountNum > 0 ? `Record ${rupees(amountNum)}` : 'Record payment'}
        </Button>
      </div>
    </aside>
    </>
  );
}
