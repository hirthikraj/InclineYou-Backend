'use client';

import Link from 'next/link';
import { useState } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { IconCheck, IconDumbbell, IconPlus } from '@/components/auth/Icons';
import { addPack, leavePacks, removePack, skipStep } from '@/lib/setup/actions';
import { autoName, perSession, rupees, type Pack, type PackType } from '@/lib/setup/money';
import { initialsOf } from '@/lib/setup/options';
import { SETUP_PARTS, partOf } from '@/lib/setup/parts';
import { STEP_LABELS, stepAfter, stepBefore, stepHref, type SetupState } from '@/lib/setup/steps';
import { PERIOD_CHOICES, periodLabel, type PackService } from '@/lib/packs/vocab';
import { avatarToken } from '@/lib/today/time';
import { SetupFrame } from './SetupFrame';
import { skipHomeAction } from './StepFoot';
import { useStepAction } from './useStepAction';

/**
 * Step 4 · WHAT YOU SELL (5 Dec 2026, from the reference): your own packs, and the gym's if you coach for one.
 *
 * Packs are written as they are added (`addPack`), so a trainer who stops halfway keeps their prices; Continue only
 * moves on, and wants one pack on any list — *one pack is enough to start*. Which lists show follows step 2's answer: a
 * gym on file is *for a gym* or *both* (the wire cannot tell them apart), and the switch here only chooses which lists
 * to draw; it saves nothing, and changing where you coach is step 2's.
 *
 * Left out of the reference, on purpose:
 *   · the starting shapes' prices — a shape fills the form, the price is the trainer's to type (no sample figures);
 *   · *we'll check a bigger pack costs less per session* — nothing checks it;
 *   · *the gym sets these prices and adds the packs* — no gym is on the product yet (the gym platform is not built), so
 *     the trainer writes down what the gym's counter charges, and what they keep of each, as they always have;
 *   · *goes on your page* — the join page shows the packs picked for it in Joining, not every pack.
 */

type Basis = 'sessions' | 'period';
type View = 'independent' | 'gym' | 'both';

interface Draft {
  service: PackService;
  basis: Basis;
  sessions: string;
  amount: string;
  validity: string;
  period: number;
  name: string;
  share: string;
}

const SERVICES: { id: PackService; label: string; note: string }[] = [
  { id: 'floor', label: 'In person', note: 'On a gym floor or studio' },
  { id: 'home_visit', label: 'Home visit', note: 'You go to the client' },
  { id: 'remote', label: 'Online', note: 'Video sessions' },
  { id: 'programming', label: 'Programming', note: 'A plan only, no sessions' },
];

/** Starting shapes, no prices: what a pack is, filled into the form for the trainer to price. */
const SHAPES: { key: string; title: string; note: string; service: PackService; basis: Basis; sessions: number; validity: number | null; mode?: string }[] = [
  { key: 'twelve', title: '12 sessions', note: 'In person · 60 days', service: 'floor', basis: 'sessions', sessions: 12, validity: 60 },
  { key: 'eight', title: '8 sessions', note: 'In person · 45 days', service: 'floor', basis: 'sessions', sessions: 8, validity: 45 },
  { key: 'home', title: '12 home visits', note: 'Home visit · 60 days', service: 'home_visit', basis: 'sessions', sessions: 12, validity: 60, mode: 'home_visit' },
  { key: 'online', title: 'Monthly · online', note: 'Online · a month', service: 'remote', basis: 'period', sessions: 0, validity: null, mode: 'online' },
];

const blank = (service: PackService = 'floor'): Draft => ({
  service, basis: service === 'programming' ? 'period' : 'sessions', sessions: '12', amount: '', validity: '', period: 30, name: '', share: '',
});

const digits = (s: string) => Number(s.replace(/\D/g, '')) || 0;

function serviceWord(s: PackService): string {
  return s === 'floor' ? 'in person' : s === 'home_visit' ? 'home visits' : s === 'remote' ? 'online' : 'programming';
}

/** The draft as a pack, as far as it goes — for the preview and for Add. */
function readDraft(d: Draft) {
  const count = d.basis === 'period' ? 0 : digits(d.sessions);
  const type: PackType = d.basis === 'period' ? 'monthly' : count === 1 ? 'single' : 'session_pack';
  const amount = digits(d.amount);
  const validityDays = d.basis === 'period' ? d.period : digits(d.validity) || null;
  const share = digits(d.share);
  const name = d.name.trim()
    || (d.basis === 'period' ? `${periodLabel(d.period)} · ${serviceWord(d.service)}`
      : d.service === 'home_visit' && count > 1 ? `${count} home visits` : autoName(type, count));
  return { type, count, amount, validityDays, share, name };
}

/** `12 sessions · use within 60 days`, `Unlimited for 1 month`. */
function terms(basis: Basis, count: number, validityDays: number | null): string {
  if (basis === 'period') return `Unlimited for ${periodLabel(validityDays ?? 30)}`;
  const n = `${count} session${count === 1 ? '' : 's'}`;
  return validityDays ? `${n} · use within ${validityDays} days` : `${n} · no expiry`;
}

function packTerms(p: Pack): string {
  return terms(p.type === 'monthly' ? 'period' : 'sessions', p.type === 'single' ? 1 : (p.sessions ?? 0), p.validityDays);
}

export function PacksForm({ state, packs }: { state: SetupState; packs: Pack[] }) {
  const { run, pending, message, setMessage } = useStepAction();
  const gymName = state.gymName?.trim() || null;
  const [view, setView] = useState<View>(gymName ? 'both' : 'independent');
  const [open, setOpen] = useState<'trainer' | 'gym' | null>(packs.length === 0 ? 'trainer' : null);
  const [shape, setShape] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => blank());
  /** What Continue needs answered: no pack yet, or a pack started and not added. Cleared by any edit. */
  const [ask, setAsk] = useState<'empty' | 'draft' | null>(null);

  const mine = packs.filter((p) => p.owner === 'trainer');
  const theirs = packs.filter((p) => p.owner === 'gym');
  const sellsOwn = view !== 'gym';
  const sellsGym = view !== 'independent' && gymName != null;
  const here = partOf('packs');
  const next = stepAfter('packs');
  const back = stepBefore('packs');
  const skipHome = skipHomeAction(state, run);
  const shapes = SHAPES.filter((s) => !s.mode || state.trainingModes.includes(s.mode));

  function touch() {
    if (message) setMessage(null);
    if (ask) setAsk(null);
  }

  function openForm(owner: 'trainer' | 'gym', d: Draft = blank(), key: string | null = null) {
    setOpen(owner);
    setDraft(d);
    setShape(key);
    touch();
  }

  function pickShape(s: (typeof SHAPES)[number]) {
    openForm('trainer', {
      ...blank(s.service),
      basis: s.basis,
      sessions: s.basis === 'sessions' ? String(s.sessions) : '12',
      validity: s.validity ? String(s.validity) : '',
      // A price already typed stays: picking another shape should not throw it away.
      amount: open === 'trainer' ? draft.amount : '',
    }, s.key);
  }

  function close() {
    setOpen(null);
    setShape(null);
    setDraft(blank());
  }

  function add() {
    if (!open) return;
    const r = readDraft(draft);
    const owner = open;
    run(() =>
      addPack({
        name: r.name,
        type: r.type,
        sessions: r.type === 'monthly' ? null : r.type === 'single' ? 1 : r.count,
        amount: r.amount,
        validityDays: r.validityDays,
        owner,
        orderIndex: packs.length,
        service: draft.service,
        ...(owner === 'gym' ? { trainerSharePercent: r.share } : {}),
      }).then((res) => {
        if (res.ok) close();
        return res;
      }),
    );
  }

  function submit() {
    setMessage(null);
    if (open !== null && (draft.amount || draft.name)) {
      setAsk('draft');
      return;
    }
    if (packs.length === 0) {
      setAsk('empty');
      return;
    }
    run(() => leavePacks());
  }

  /** "Add a pack" on the prompt: open the form on the list this trainer sells from, and put the cursor in its price. */
  function startPack() {
    const owner = sellsOwn ? 'trainer' : 'gym';
    if (open !== owner) openForm(owner);
    else touch();
    requestAnimationFrame(() => {
      const price = document.getElementById(`pk-a-${owner}`);
      price?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      price?.focus({ preventScroll: true });
    });
  }

  const draftRead = readDraft(draft);
  const draftValid = draftRead.amount > 0 && (draft.basis === 'period' || draftRead.count > 0)
    && (open !== 'gym' || (draftRead.share > 0 && draftRead.share <= 100));

  const sub = sellsGym && sellsOwn
    ? `Your own packs, plus the ones ${gymName} sells. One pack is enough to start.`
    : sellsGym
      ? `The packs ${gymName} sells, and what you keep of each. One is enough to start.`
      : 'The packs you sell, and what each one costs. One pack is enough to start.';

  return (
    <SetupFrame
      current="packs"
      state={state}
      out={skipHome ? <button type="button" className="stf__later" onClick={skipHome} disabled={pending}>Finish later</button> : null}
      notice={
        ask === 'empty' ? (
          <StepAsk
            title="Add one pack to get started"
            body="One is enough to start, and you can add the rest any time. Or skip this and set your prices when your first client signs up."
            primary={{ label: 'Add a pack', onClick: startPack }}
            secondary={{ label: 'Skip this step', onClick: () => run(() => skipStep('packs')) }}
            onClose={() => setAsk(null)}
            pending={pending}
          />
        ) : ask === 'draft' ? (
          <StepAsk
            title="You started a pack and didn't add it"
            body={draftValid ? `Add “${draftRead.name}” before you go on, or drop it.` : 'Give it a price to add it, or drop it.'}
            primary={draftValid ? { label: 'Add pack', onClick: () => { setAsk(null); add(); } } : { label: 'Give it a price', onClick: startPack }}
            secondary={{ label: 'Drop it', onClick: () => { close(); setAsk(null); } }}
            onClose={() => setAsk(null)}
            pending={pending}
          />
        ) : message ? (
          <MessageSlot message={message} />
        ) : null
      }
      foot={
        <>
          {back ? <Link className="stf__back" href={stepHref(back)}>Back</Link> : <span />}
          <span className="stf__note">One pack is enough to start.</span>
          <button type="button" className="stf__skip" disabled={pending} onClick={() => run(() => skipStep('packs'))}>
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
          <h1 className="stn__h">What do clients pay for?</h1>
          <p className="stn__sub">{sub}</p>

          <div className="stp__from">
            <span>From step 2, you coach</span>
            <div className="stp__seg" role="radiogroup" aria-label="Which price lists to show">
              {(
                [
                  ['independent', 'On my own'],
                  ['gym', 'For a gym'],
                  ['both', 'Both'],
                ] as [View, string][]
              ).map(([id, label]) =>
                id !== 'independent' && !gymName ? (
                  <Link key={id} href={stepHref('coach')} className="stp__segl">{label}</Link>
                ) : (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={view === id}
                    disabled={pending}
                    onClick={() => {
                      setView(id);
                      if ((id === 'gym' && open === 'trainer') || (id === 'independent' && open === 'gym')) close();
                    }}
                  >
                    {label}
                  </button>
                ),
              )}
            </div>
          </div>

          {sellsOwn ? (
            <section className="stp__sec" aria-labelledby="own-h">
              <div className="stn__lrow">
                <h2 className="stp__h" id="own-h">Your packs</h2>
                <span className="stp__aside">You set the price and collect the money</span>
              </div>
              <PackList packs={mine} pending={pending} onRemove={(id) => run(() => removePack(id))} />

              <p className="stn__l stp__start">{mine.length ? 'Add another, starting from one of these' : 'Start from one of these'}</p>
              <div className="stp__shapes" role="radiogroup" aria-label="Start from a usual pack">
                {shapes.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    role="radio"
                    aria-checked={open === 'trainer' && shape === s.key}
                    className="stp__shape"
                    data-svc={s.service}
                    disabled={pending}
                    onClick={() => pickShape(s)}
                  >
                    <b><i aria-hidden="true" />{s.title}</b>
                    <small>{s.note}</small>
                  </button>
                ))}
              </div>

              {open === 'trainer' ? (
                <PackForm owner="trainer" gymName={gymName} draft={draft} setDraft={(d) => { setDraft(d); touch(); }} pending={pending} onAdd={add} onCancel={close} />
              ) : (
                <button type="button" className="stp__new" disabled={pending} onClick={() => openForm('trainer')}>
                  <IconPlus size={14} /> {mine.length ? 'Add another pack' : 'Make one from scratch'}
                </button>
              )}
            </section>
          ) : null}

          {sellsGym ? (
            <section className="stp__sec" aria-labelledby="gym-h">
              <div className="stn__lrow">
                <h2 className="stp__h" id="gym-h">{gymName}&rsquo;s packs</h2>
                <span className="stp__aside">The gym collects</span>
              </div>
              <p className="stp__info">
                Write down what {gymName}&rsquo;s counter charges, and what you keep of each. You sell them to your clients;
                the gym takes the money and pays you your share.
              </p>
              <PackList packs={theirs} pending={pending} gym onRemove={(id) => run(() => removePack(id))} />
              {open === 'gym' ? (
                <PackForm owner="gym" gymName={gymName} draft={draft} setDraft={(d) => { setDraft(d); touch(); }} pending={pending} onAdd={add} onCancel={close} />
              ) : (
                <button type="button" className="stp__new" disabled={pending} onClick={() => openForm('gym')}>
                  <IconPlus size={14} /> {theirs.length ? `Add another ${gymName} pack` : `Add a pack ${gymName} sells`}
                </button>
              )}
            </section>
          ) : null}

        </div>

        <Preview
          state={state}
          mine={sellsOwn ? mine : []}
          theirs={sellsGym ? theirs : []}
          gymName={sellsGym ? gymName : null}
          draft={open ? { owner: open, basis: draft.basis, service: draft.service, ...readDraft(draft) } : null}
        />
      </div>
    </SetupFrame>
  );
}

function PackList({ packs, pending, gym, onRemove }: { packs: Pack[]; pending: boolean; gym?: boolean; onRemove: (id: string) => void }) {
  if (packs.length === 0) return null;
  return (
    <ul className="stp__list">
      {packs.map((p) => {
        const per = perSession(p);
        const keep = gym && p.trainerSharePercent ? Math.round((p.amount * p.trainerSharePercent) / 100) : null;
        return (
          <li key={p.id} data-svc={p.service ?? 'floor'}>
            <span className="stp__lname">
              <b><i aria-hidden="true" />{p.name}</b>
              <small>{packTerms(p)}</small>
            </span>
            <span className="stp__lprice">
              <b>{rupees(p.amount)}</b>
              <small>{keep != null ? `You keep ${rupees(keep)} · ${p.trainerSharePercent}%` : per != null ? `${rupees(per)} a session` : 'For the period'}</small>
            </span>
            <button type="button" className="stp__rm" disabled={pending} onClick={() => onRemove(p.id)} aria-label={`Remove ${p.name}`}>
              Remove
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PackForm({
  owner,
  gymName,
  draft,
  setDraft,
  pending,
  onAdd,
  onCancel,
}: {
  owner: 'trainer' | 'gym';
  gymName: string | null;
  draft: Draft;
  setDraft: (d: Draft) => void;
  pending: boolean;
  onAdd: () => void;
  onCancel: () => void;
}) {
  const r = readDraft(draft);
  const gym = owner === 'gym';
  const per = r.type === 'monthly' ? null : perSession({ type: r.type, sessions: r.count, amount: r.amount });
  const shareOk = !gym || (r.share > 0 && r.share <= 100);
  const valid = r.amount > 0 && (draft.basis === 'period' || r.count > 0) && shareOk;
  const keep = gym && r.amount > 0 && shareOk ? Math.round((r.amount * r.share) / 100) : null;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  return (
    <section className="stp__card" aria-labelledby="pk-h">
      <div className="stp__chead">
        <h3 id="pk-h">{gym ? `New ${gymName ?? 'gym'} pack` : 'New pack'}</h3>
        <button type="button" className="stp__x" aria-label="Close the new pack" onClick={onCancel}>×</button>
      </div>

      <div className="stp__cbody">
        <p className="stn__l" id={`svc-l-${owner}`}>Where it happens</p>
        <div className="stp__svcs" role="radiogroup" aria-labelledby={`svc-l-${owner}`}>
          {SERVICES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={draft.service === s.id}
              className="stp__svc"
              data-svc={s.id}
              disabled={pending}
              onClick={() => set({ service: s.id, basis: s.id === 'programming' ? 'period' : draft.basis })}
            >
              <b><i aria-hidden="true" />{s.label}</b>
              <small>{s.note}</small>
            </button>
          ))}
        </div>

        <p className="stn__l stp__gap" id={`basis-l-${owner}`}>What they get</p>
        <div className="stp__basis" role="radiogroup" aria-labelledby={`basis-l-${owner}`}>
          <button
            type="button"
            role="radio"
            aria-checked={draft.basis === 'sessions'}
            disabled={pending || draft.service === 'programming'}
            onClick={() => set({ basis: 'sessions' })}
          >
            A set number of sessions
          </button>
          <button type="button" role="radio" aria-checked={draft.basis === 'period'} disabled={pending} onClick={() => set({ basis: 'period' })}>
            Unlimited for a time
          </button>
        </div>

        <div className="stp__grid">
          {draft.basis === 'sessions' ? (
            <div className="fld">
              <label className="fld__l" htmlFor={`pk-n-${owner}`}>Sessions</label>
              <input id={`pk-n-${owner}`} className="ctl ctl--num" inputMode="numeric" value={draft.sessions} disabled={pending}
                onChange={(e) => set({ sessions: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
            </div>
          ) : (
            <div className="fld">
              <label className="fld__l" htmlFor={`pk-p-${owner}`}>How long</label>
              <select id={`pk-p-${owner}`} className="ctl" value={draft.period} disabled={pending} onChange={(e) => set({ period: Number(e.target.value) })}>
                {PERIOD_CHOICES.map((c) => <option key={c.days} value={c.days}>{c.label}</option>)}
              </select>
            </div>
          )}
          <div className="fld">
            <label className="fld__l" htmlFor={`pk-a-${owner}`}>{gym ? `What ${gymName ?? 'the gym'} charges` : 'Price'}</label>
            <div className="affix">
              <span className="affix__p">₹</span>
              <input id={`pk-a-${owner}`} className="ctl ctl--num" inputMode="numeric" value={draft.amount} placeholder="9000" disabled={pending}
                onChange={(e) => set({ amount: e.target.value.replace(/\D/g, '').slice(0, 7) })} />
            </div>
          </div>
          {draft.basis === 'sessions' ? (
            <div className="fld stp__wide">
              <label className="fld__l" htmlFor={`pk-v-${owner}`}>Use within (days) <span className="stn__opt">optional</span></label>
              <input id={`pk-v-${owner}`} className="ctl ctl--num" inputMode="numeric" value={draft.validity} placeholder="No expiry" disabled={pending}
                onChange={(e) => set({ validity: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
            </div>
          ) : null}
          {gym ? (
            <div className="fld stp__wide">
              <label className="fld__l" htmlFor="pk-s">You keep, of that price</label>
              <div className="affix">
                <span className="affix__p">%</span>
                <input id="pk-s" className="ctl ctl--num" inputMode="numeric" value={draft.share} placeholder="60" disabled={pending}
                  onChange={(e) => set({ share: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
              </div>
              <span className="fld__h">
                {keep != null ? `You get ${rupees(keep)} · ${gymName ?? 'the gym'} keeps ${rupees(r.amount - keep)}` : 'Your share of each pack the gym sells.'}
              </span>
            </div>
          ) : null}
          <div className="fld stp__wide">
            <label className="fld__l" htmlFor={`pk-name-${owner}`}>Name <span className="stn__opt">optional</span></label>
            <input id={`pk-name-${owner}`} className="ctl" value={draft.name} placeholder={r.name} maxLength={60} disabled={pending}
              onChange={(e) => set({ name: e.target.value })} />
            <span className="fld__h">Leave it blank to use &ldquo;{r.name}&rdquo;.</span>
          </div>
        </div>
      </div>

      <div className="stp__see">
        <p>How clients see it</p>
        <div className="stp__seecard" data-svc={draft.service}>
          <b>{r.name}</b>
          <small>{terms(draft.basis, r.count, r.validityDays)}</small>
          <strong>{r.amount > 0 ? rupees(r.amount) : 'Your price'}</strong>
          {per != null && per > 0 ? <small>{rupees(per)} a session</small> : null}
        </div>
      </div>

      <div className="stp__cfoot">
        <span>Changing a price later never changes a pack somebody already bought.</span>
        <button type="button" className="stp__cancel" onClick={onCancel} disabled={pending}>Cancel</button>
        <button type="button" className="stp__add" disabled={!valid || pending} onClick={onAdd}>
          {pending ? 'Adding…' : 'Add pack'}
        </button>
      </div>
    </section>
  );
}

type DraftView = ReturnType<typeof readDraft> & { owner: 'trainer' | 'gym'; basis: Basis; service: PackService };

/** The prompt above the footer: what Continue needs, and the two ways forward. */
function StepAsk({
  title,
  body,
  primary,
  secondary,
  onClose,
  pending,
}: {
  title: string;
  body: string;
  primary: { label: string; onClick: () => void };
  secondary: { label: string; onClick: () => void };
  onClose: () => void;
  pending: boolean;
}) {
  return (
    <div className="sask" role="alertdialog" aria-labelledby="sask-t" aria-describedby="sask-b">
      <span className="sask__ic" aria-hidden="true"><IconPlus size={16} /></span>
      <span className="sask__tx">
        <b id="sask-t">{title}</b>
        <small id="sask-b">{body}</small>
      </span>
      <span className="sask__act">
        <button type="button" className="sask__sec" disabled={pending} onClick={secondary.onClick}>{secondary.label}</button>
        <button type="button" className="sask__go" disabled={pending} onClick={primary.onClick} autoFocus>{primary.label}</button>
      </span>
      <button type="button" className="sask__x" aria-label="Close" onClick={onClose}>×</button>
    </div>
  );
}

function Preview({
  state,
  mine,
  theirs,
  gymName,
  draft,
}: {
  state: SetupState;
  mine: Pack[];
  theirs: Pack[];
  gymName: string | null;
  draft: DraftView | null;
}) {
  const initials = initialsOf(state.name);
  const ownDraft = draft && draft.owner === 'trainer' && draft.amount > 0 ? draft : null;
  const gymDraft = draft && draft.owner === 'gym' && draft.amount > 0 ? draft : null;
  const gymCount = theirs.length + (gymDraft ? 1 : 0);
  const any = mine.length + theirs.length > 0 || ownDraft != null || gymDraft != null;
  const sets = [
    { on: mine.length > 0 || ownDraft != null, t: 'A receipt on the client’s portal for each payment' },
    { on: any, t: 'Sessions left, on every client' },
    { on: any, t: 'A renewal reminder on Today when 2 sessions are left' },
    ...(gymName ? [{ on: gymCount > 0, t: 'Your gym share statement, each month' }] : []),
  ];

  return (
    <aside className="stn__side" aria-label="Your packs, as clients see them">
      <p className="stn__live"><i aria-hidden="true" />Your page, live</p>
      <div className="stc__card">
        <div className="stc__me">
          <span className="av stc__av" style={{ background: avatarToken(state.name) }}>{initials || '?'}</span>
          <span>
            <b>{state.name || 'Your name'}</b>
            {state.headline ? <small>{state.headline}</small> : null}
          </span>
        </div>
        <div className="stc__where2">
          <p>Train with me</p>
          {mine.length > 0 || ownDraft ? (
            <ul className="stp__plist">
              {mine.map((p) => (
                <PreviewPack key={p.id} name={p.name} terms={packTerms(p)} amount={p.amount} per={perSession(p)} />
              ))}
              {ownDraft ? (
                <PreviewPack
                  name={ownDraft.name}
                  terms={terms(ownDraft.basis, ownDraft.count, ownDraft.validityDays)}
                  amount={ownDraft.amount}
                  per={ownDraft.type === 'monthly' ? null : perSession({ type: ownDraft.type, sessions: ownDraft.count, amount: ownDraft.amount })}
                  draft
                />
              ) : null}
            </ul>
          ) : (
            <small className="stc__none">Price a pack to see it here</small>
          )}
          {gymName ? (
            <div className="stp__atgym">
              <span className="stc__ric"><IconDumbbell size={14} /></span>
              <span>
                <b>At {gymName}</b>
                <small>{gymCount > 0 ? `${gymCount} gym pack${gymCount === 1 ? '' : 's'}, paid at the counter` : 'Paid at the gym’s counter'}</small>
              </span>
            </div>
          ) : null}
        </div>
      </div>
      <div className="stc__sets">
        <p>This sets up for you</p>
        <ul>
          {sets.map((x) => (
            <li key={x.t} data-on={x.on || undefined}>
              <span aria-hidden="true">{x.on ? <IconCheck size={10} /> : null}</span>
              {x.t}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function PreviewPack({ name, terms: t, amount, per, draft }: { name: string; terms: string; amount: number; per: number | null; draft?: boolean }) {
  return (
    <li data-draft={draft || undefined}>
      <span>
        <b>{name}</b>
        <small>{t}</small>
        {draft ? <em>Not added yet</em> : null}
      </span>
      <span>
        <b>{rupees(amount)}</b>
        {per != null && per > 0 ? <small>{rupees(per)} a session</small> : null}
      </span>
    </li>
  );
}
