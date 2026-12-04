'use client';

import { useEffect, useState } from 'react';

import { Glyph } from '@/components/shell/Icons';
import type { PriceListPack } from '@/lib/packs/compute';
import type { PackWrite } from '@/lib/packs/api';
import {
  MONTH_DAYS,
  PERIOD_CHOICES,
  SERVICES,
  periodLabel,
  serviceLabel,
  type PackBasis,
  type PackService,
} from '@/lib/packs/vocab';
import { useDismiss } from '@/lib/ui/dismiss';
import { usePhone } from '@/lib/ui/phone';
import { ScreenSheet } from '@/web-components/ui/ScreenSheet';
import { rupees } from '@/lib/today/time';
import { planLine } from '@/lib/join/types';
import { Button } from '@/web-components/ui/Button';

/**
 * THE PACK PANEL — one question at a time, in the order a trainer would say it
 * out loud: *who sells it, what is it, how is it counted, what does it cost, what
 * do I keep, what do I call it.*
 *
 * It replaces `PackForm`, which was one row of four fields with the owner decided
 * by which card's *Add a pack* had been pressed. Two things were wrong with that.
 * The owner was a side effect of a button position rather than an answer, so a
 * trainer with a gym had to know in advance which of two lists to add to; and the
 * name came first in the markup though it is the one thing the other answers can
 * write for you.
 *
 * ── WHAT EACH ANSWER DOES TO THE NEXT ────────────────────────────────────────
 *
 * **A gym pack is in person** (`pack_gym_floor`), so choosing the gym settles the
 * service and the step says so instead of offering three choices the server would
 * refuse. **Programming has no sessions** — it is always a period — so it takes
 * the *how is it counted* step with it and says why. And **the share is the
 * trainer's own number only**: a percentage of the price or a fixed ₹ cut, never
 * what the gym keeps, which is worked out and shown as the remainder.
 *
 * ── THE NAME FOLLOWS THE ANSWERS UNTIL THE TRAINER TOUCHES IT ─────────────────
 *
 * `12 sessions · Home visit` writes itself from the terms. Typing in the field
 * takes it over for good, so a considered name is never overwritten by a later
 * change to the count.
 *
 * ── REDRAWN FROM THE REFERENCE (4 Dec 2026): A DIALOG, AND HOW CLIENTS SEE IT ─
 *
 * At a desk it is a centred two-pane dialog rather than a side panel: the questions on the left — *where it happens*
 * (four cards, each with its service colour), *what they get* (a set number of sessions, or unlimited for a time),
 * sessions, price, *use within*, name — and on the right **How clients see it**: the pack as the join page draws a
 * plan, its name, the same `planLine` the public page uses and the price, live as the answers change, with one line
 * under it naming the next thing missing. A gym pack is never on the join page (a join is an independent client), so
 * its preview says that instead of showing a card no client would see.
 *
 * Two answers changed shape. *Use within* is a number of days (empty is no expiry) rather than five chips, and a new
 * pack starts at 60, the reference's default. And the NAME may be left blank: blank saves the name the answers write
 * (`12 sessions · Home visit`), which the field shows as its placeholder — so there is no "touched" state to explain.
 * The foot says that a new pack starts OFF the join page: it is offered there only when the card's switch is on.
 *
 * On a phone it is still the full-screen `ScreenSheet` (21 Nov 2026), with the preview under the questions.
 */
type ShareKind = 'percent' | 'amount';

const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);

export interface PackPreset {
  service: PackService;
  basis: PackBasis;
  sessions: number | null;
  validityDays: number | null;
}

/** What a new pack's sessions are good for unless the trainer says otherwise — the reference's 60 days. */
const DEFAULT_USE_WITHIN = 60;

export function PackPanel({
  gymName,
  startOwner,
  seed,
  preset,
  pending,
  error,
  hasJoinPage = false,
  onJoinPage = false,
  onSubmit,
  onClose,
}: {
  /** Whether the trainer has a join page at all, and whether the pack being edited is offered on it. */
  hasJoinPage?: boolean;
  onJoinPage?: boolean;
  /** The gym on the profile. Null means there is no second owner to ask about. */
  gymName: string | null;
  startOwner: 'trainer' | 'gym';
  seed: PriceListPack | null;
  preset: PackPreset | null;
  pending: boolean;
  error?: string | null;
  onSubmit: (fields: PackWrite, owner: 'trainer' | 'gym') => void;
  onClose: () => void;
}) {
  const editing = seed !== null;
  const from = seed ?? preset;
  const whose = gymName ?? 'the gym';

  const [owner, setOwner] = useState<'trainer' | 'gym'>(seed?.owner ?? startOwner);
  const theirs = owner === 'gym';

  const [service, setService] = useState<PackService>(from?.service ?? 'floor');
  const [basis, setBasis] = useState<PackBasis>(from?.basis ?? 'sessions');
  const [sessions, setSessions] = useState(from?.sessions != null ? String(from.sessions) : '');
  /* Sessions' *use within*, in days; empty is no expiry. A period's length is its own answer below. */
  const [useWithin, setUseWithin] = useState(
    from ? (from.basis === 'sessions' && from.validityDays != null ? String(from.validityDays) : '') : String(DEFAULT_USE_WITHIN),
  );
  const [period, setPeriod] = useState<number | null>(
    from?.basis === 'period' && from.validityDays != null && PERIOD_CHOICES.some((p) => p.days === from.validityDays)
      ? from.validityDays
      : from?.basis === 'period' ? null : MONTH_DAYS,
  );
  /* A stored length that is not one of the chips (45 days) reopens in the box, so an edit never shows a period with
     nothing pressed. */
  const [customDays, setCustomDays] = useState(
    from?.basis === 'period' && from.validityDays != null && !PERIOD_CHOICES.some((p) => p.days === from.validityDays)
      ? String(from.validityDays)
      : '',
  );
  const [amount, setAmount] = useState(seed?.amount ? String(seed.amount) : '');
  const [name, setName] = useState(seed?.name ?? '');
  const [shareKind, setShareKind] = useState<ShareKind>(seed?.trainerShareAmount != null ? 'amount' : 'percent');
  const [share, setShare] = useState(
    seed?.trainerSharePercent != null
      ? String(seed.trainerSharePercent)
      : seed?.trainerShareAmount != null ? String(seed.trainerShareAmount) : '',
  );

  const { closing, dismiss, ref: panelRef } = useDismiss<HTMLDivElement>(onClose);
  const phone = usePhone();

  /* Focus lands on the dialog, not a field: on a phone a focused input opens the keyboard over the sheet that was
     just asked for. Escape closes. */
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dismiss, panelRef]);

  /* The schema's own two rules: a gym pack is in person, programming is a period. */
  const effService: PackService = theirs ? 'floor' : service;
  const effBasis: PackBasis = effService === 'programming' ? 'period' : basis;

  const count = Number(digits(sessions, 3)) || 0;
  const price = Number(digits(amount, 7)) || 0;
  const custom = Number(digits(customDays, 4)) || null;
  const within = Number(digits(useWithin, 4)) || null;
  /* A period pack must say its length; the chips and the custom box are one answer. */
  const periodDays = effBasis === 'period' ? (custom ?? period) : null;
  const shareNum = Number(digits(share, shareKind === 'percent' ? 3 : 7));

  const mine = !theirs || share === ''
    ? null
    : shareKind === 'percent' ? Math.round((price * shareNum) / 100) : shareNum;
  const gymPart = mine === null ? null : price - mine;
  const shareOk = !theirs
    || (share !== '' && (shareKind === 'percent' ? shareNum <= 100 : shareNum <= price));

  const per = effBasis === 'sessions' && count > 0 ? Math.round((mine ?? price) / count) : null;

  /* The first thing still missing, in the order the form asks — the preview's line, and why *Add pack* is off. */
  const missing = effBasis === 'sessions' && count === 0
    ? 'Add the number of sessions.'
    : effBasis === 'period' && !(periodDays && periodDays > 0)
      ? 'Say how long it runs.'
      : price === 0
        ? 'Add a price.'
        : !shareOk
          ? 'Add your share of the price.'
          : null;
  const valid = missing === null;

  const autoName = effBasis === 'period'
    ? `${effService === 'programming' ? 'Programming' : serviceLabel(effService)} · ${periodLabel(periodDays ?? MONTH_DAYS)}${theirs ? ` · ${whose}` : ''}`
    : count > 0
      ? `${count} ${count === 1 ? 'session' : 'sessions'}${theirs ? ` · ${whose}` : effService === 'floor' ? '' : ` · ${serviceLabel(effService)}`}`
      : 'Sessions pack';
  const finalName = name.trim() || autoName;
  const validityDays = effBasis === 'period' ? periodDays : within;

  function submit() {
    if (!valid) return;
    const base: PackWrite = {
      name: finalName,
      service: effService,
      basis: effBasis,
      sessions: effBasis === 'sessions' ? count : null,
      validityDays,
      amount: price,
    };
    onSubmit(
      theirs
        ? {
            ...base,
            // Both keys, one null: the PATCH is by key presence, so changing from a percentage to a fixed amount has
            // to clear the other.
            trainerSharePercent: shareKind === 'percent' ? shareNum : null,
            trainerShareAmount: shareKind === 'amount' ? shareNum : null,
          }
        : base,
      owner,
    );
  }

  const title = editing ? 'Edit pack' : theirs ? `New ${whose} pack` : 'New pack';

  const form = (
    <div className="pkm-form">
      {!editing && gymName && (
        <Q label="Who sells it">
          <div className="pkm-opts pkm-opts--2" role="radiogroup" aria-label="Who sells it">
            <Opt on={!theirs} title="Me" note="Your own price, paid to you" onClick={() => setOwner('trainer')} />
            <Opt on={theirs} title={gymName} note="The gym’s counter price" onClick={() => setOwner('gym')} />
          </div>
        </Q>
      )}

      <Q label="Where it happens">
        {theirs ? (
          <p className="pkx-fixed"><b>In person</b> — a gym pack is always on the gym floor.</p>
        ) : (
          <div className="pkm-opts" role="radiogroup" aria-label="Where it happens">
            {SERVICES.map((s) => (
              <Opt key={s.id} on={service === s.id} svc={s.id} title={s.label} note={s.note.split(' — ')[0]} onClick={() => setService(s.id)} />
            ))}
          </div>
        )}
      </Q>

      <Q label="What they get">
        {effService === 'programming' ? (
          <p className="pkx-fixed"><b>A plan for a length of time</b> — no sessions to count; the client trains on their own.</p>
        ) : (
          <div className="pkm-seg" role="radiogroup" aria-label="What they get">
            <button type="button" role="radio" aria-checked={basis === 'sessions'} onClick={() => setBasis('sessions')}>A set number of sessions</button>
            <button type="button" role="radio" aria-checked={basis === 'period'} onClick={() => setBasis('period')}>Unlimited for a time</button>
          </div>
        )}
      </Q>

      {effBasis === 'sessions' ? (
        <div className="fld pkm-f">
          <label className="fld__l" htmlFor="pkx-n">Sessions</label>
          <input className="ctl ctl--num" id="pkx-n" inputMode="numeric" value={sessions} placeholder="12"
            onChange={(e) => setSessions(digits(e.target.value, 3))} />
        </div>
      ) : (
        <div className="pkm-f">
          <p className="fld__l pkm-l">How long it runs</p>
          <div className="pkx-chips" role="radiogroup" aria-label="How long it runs">
            {PERIOD_CHOICES.map((p) => (
              <button key={p.days} type="button" role="radio" aria-checked={custom === null && period === p.days}
                className="pkx-chip" onClick={() => { setCustomDays(''); setPeriod(p.days); }}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="fld pkx-custom">
            <label className="fld__l" htmlFor="pkx-d">Or a number of days</label>
            <input className="ctl ctl--num pkx-num" id="pkx-d" inputMode="numeric" value={customDays} placeholder="45"
              onChange={(e) => setCustomDays(digits(e.target.value, 4))} />
          </div>
        </div>
      )}

      <div className="fld pkm-f">
        <label className="fld__l" htmlFor="pkx-a">{theirs ? `What ${whose} charges` : 'Price'}</label>
        <div className="affix">
          <span className="affix__p">₹</span>
          <input className="ctl ctl--num" id="pkx-a" inputMode="numeric" value={amount} placeholder="9000"
            onChange={(e) => setAmount(digits(e.target.value, 7))} />
        </div>
        {per != null && per > 0 && price > 0 && (
          <span className="pkx-live" role="status">{rupees(per)} a session{theirs ? ' to you' : ''}</span>
        )}
      </div>

      {theirs && (
        <div className="pkm-f">
          <p className="fld__l pkm-l">Your share</p>
          <div className="pkm-seg" role="radiogroup" aria-label="How your share is stated">
            <button type="button" role="radio" aria-checked={shareKind === 'percent'} onClick={() => { setShareKind('percent'); setShare(''); }}>A percentage</button>
            <button type="button" role="radio" aria-checked={shareKind === 'amount'} onClick={() => { setShareKind('amount'); setShare(''); }}>A fixed ₹ per sale</button>
          </div>
          <div className="fld pkx-sub">
            <label className="fld__l vh" htmlFor="pkx-share">{shareKind === 'percent' ? 'Your share, of the price' : 'Your share, per sale'}</label>
            <div className="affix">
              <span className="affix__p">{shareKind === 'percent' ? '%' : '₹'}</span>
              <input className="ctl ctl--num" id="pkx-share" inputMode="numeric" value={share}
                placeholder={shareKind === 'percent' ? '60' : '5400'} aria-invalid={share !== '' && !shareOk}
                onChange={(e) => setShare(digits(e.target.value, shareKind === 'percent' ? 3 : 7))} />
            </div>
            {share !== '' && !shareOk && (
              <span className="fld__e">{shareKind === 'percent' ? 'A share is at most 100%.' : 'Your part cannot be more than the price.'}</span>
            )}
            {mine !== null && gymPart !== null && shareOk && price > 0 && (
              <span className="pkx-live" role="status">You keep {rupees(mine)} · {whose} keeps {rupees(gymPart)}</span>
            )}
            <span className="fld__h">Only your own number. The gym’s part is whatever is left.</span>
          </div>
        </div>
      )}

      {effBasis === 'sessions' && (
        <div className="fld pkm-f">
          <label className="fld__l" htmlFor="pkx-w">Use within (days)</label>
          <input className="ctl ctl--num" id="pkx-w" inputMode="numeric" value={useWithin} placeholder="No expiry"
            onChange={(e) => setUseWithin(digits(e.target.value, 4))} />
          <span className="fld__h">Leave it blank for no expiry.</span>
        </div>
      )}

      <div className="fld pkm-f">
        <label className="fld__l" htmlFor="pkx-name">Name</label>
        <input className="ctl" id="pkx-name" value={name} maxLength={80} placeholder={autoName}
          onChange={(e) => setName(e.target.value)} />
        <span className="fld__h">Leave it blank to use “{autoName}”.</span>
      </div>

      {error && <p className="msg msg--err" role="alert"><span>{error}</span></p>}
    </div>
  );

  /* HOW CLIENTS SEE IT — the join page's plan, drawn from the answers: its name, the public page's own `planLine`,
     the price. Nothing here is a promise the join page does not keep. */
  const terms = planLine({ name: finalName, service: effService, basis: effBasis, sessions: effBasis === 'sessions' ? count : null, validityDays });
  const preview = (
    <aside className="pkm-prev" aria-label="How clients see it">
      <p className="pkm-prev__k">How clients see it</p>
      {theirs ? (
        <p className="pkm-prev__note">
          Gym packs are sold at {whose}’s counter, so they are never offered on your join page. Clients on one see it in
          their app as the pack they bought.
        </p>
      ) : (
        <>
          <div className={`pkm-card pkx-svc--${effService}`}>
            <b className="pkm-card__n">{finalName}</b>
            <span className="pkm-card__t">{effBasis === 'sessions' && count === 0 ? `0 sessions · ${terms}` : terms}</span>
            <span className="pkm-card__a">{price > 0 ? rupees(price) : '₹—'}</span>
          </div>
          <p className={`pkm-prev__note${missing ? '' : ' is-ready'}`} role="status">
            {missing ?? (!hasJoinPage
              ? 'Ready. This is how a plan reads on a join page, once you set one up.'
              : editing
                ? onJoinPage
                  ? 'This is how it reads on your join page.'
                  : 'Not on your join page. Switch it on from its card to offer it there.'
                : 'Ready. It goes on your join page when you switch it on.')}
          </p>
        </>
      )}
    </aside>
  );

  const foot = editing
    ? 'Packs already sold keep exactly what was paid.'
    : theirs ? 'Changing a price later never changes a pack already sold.' : 'New packs start off your join page.';

  const saveButton = (size?: 'sm') => (
    <Button variant="primary" size={size} disabled={!valid || pending} onClick={submit}>
      {pending ? 'Saving…' : editing ? 'Save' : 'Add pack'}
    </Button>
  );

  /* ── ON A PHONE, A SCREEN AND NOT A BOX (21 Nov 2026) ─────────────────────────
     `c-screensheet` fills the screen, the back chevron is Cancel and Save is in the header. Escape still closes, and
     `dismiss` waits for the sheet's slide-out. The preview follows the questions. */
  if (phone) {
    return (
      <ScreenSheet className="pkx-sheet" title={title} backLabel="Cancel" onBack={dismiss} action={saveButton('sm')}
        closing={closing} surfaceRef={panelRef}>
        {form}
        {preview}
        <p className="pkm-foot__n">{foot}</p>
      </ScreenSheet>
    );
  }

  return (
    <>
      <button className={`pkm-scrim${closing ? ' scrim--out' : ''}`} type="button" aria-label="Close the pack dialog" onClick={dismiss} />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`pkm${closing ? ' pkm--out' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pkm-t"
      >
        <div className="pkm__hd">
          <h2 className="pkm__t" id="pkm-t">{title}</h2>
          <Button variant="ghost" iconOnly label="Close" onClick={dismiss} title={undefined}
            icon={<Glyph size={14} d="M18 6 6 18M6 6l12 12" />} />
        </div>
        <div className="pkm__body">
          {form}
          {preview}
        </div>
        <div className="pkm__foot">
          <p className="pkm-foot__n">{foot}</p>
          <Button variant="ghost" onClick={dismiss}>Cancel</Button>
          {saveButton()}
        </div>
      </div>
    </>
  );
}

function Q({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pkm-q" role="group" aria-label={label}>
      <p className="fld__l pkm-l" aria-hidden="true">{label}</p>
      {children}
    </div>
  );
}

function Opt({ on, svc, title, note, onClick }: { on: boolean; svc?: PackService; title: string; note: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={`pkm-o${svc ? ` pkx-svc--${svc}` : ''}`} onClick={onClick}>
      <b>{svc && <i className="pkx-dot" aria-hidden="true" />}{title}</b>
      <span>{note}</span>
    </button>
  );
}
