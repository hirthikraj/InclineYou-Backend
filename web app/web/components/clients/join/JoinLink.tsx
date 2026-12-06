'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { saveJoinLink } from '@/lib/join/actions';
import type { JoinLinkData, JoinPackOption } from '@/lib/join/api';
import { JOIN_LIMITS, type JoinLinkWire, type JoinQuestion } from '@/lib/join/types';
import { waSendUrl } from '@/lib/text/whatsapp-link';
import Link from 'next/link';

import { Check, Copy, Download, ExternalLink, Instagram, Lock, WhatsApp } from '@/components/shell/Icons';
import { TopBar } from '@/components/shell/TopBar';
import { SaveRow } from '@/components/settings/IdentityForm';
import { Button } from '@/web-components/ui/Button';
import { Avatar } from '@/web-components/ui/Avatar';
import { Message } from '@/web-components/ui/Message';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { QrCode } from '@/web-components/ui/QrCode';
import { Switch } from '@/web-components/ui/Switch';
import { Tag } from '@/web-components/ui/Tag';
import { TextField } from '@/web-components/ui/Field';
import { ClientsTabs } from './JoinTabs';
import { JoinPlans } from './JoinPlans';
import { JoinOnboarding } from './JoinOnboarding';
import { QuestionBuilder } from '@/components/assessments/QuestionBuilder';

/**
 * `/clients/join-link` — THE TRAINER'S PUBLIC JOIN PAGE, AND EVERYTHING ON IT (api-contract 1.2, jl-a1/jl-a2; V45).
 *
 * Redrawn from the reference (4 Dec 2026). The link card comes first: on or off, the address, the QR code and the ways to
 * share it. Four numbered steps follow, in the order the page shows them: the welcome line, the packs, the questions, and
 * what a new client gets on approval. Beside them, a phone shows the page as the draft stands.
 *
 * ── WHAT IS NOT HERE, ON PURPOSE ────────────────────────────────────────────
 * · **No *Accept automatically*.** Every join waits in Join requests: approving is adding, which is what keeps "only a number a
 *   trainer added can sign in" true (decided 22 Nov 2026).
 * · **No online payment.** There is no gateway at launch; plans on the page are paid to the trainer directly, and approving a
 *   request goes on to *Sell a pack* in the money book.
 * · **No welcome email.** There is no mail transport; the welcome message lands in the client's portal inbox.
 *
 * One form, one Save: the server takes the whole thing (PUT), so two halves of the page can never land half-way.
 */
type Draft = {
  slug: string;
  takingJoins: boolean;
  welcomeLine: string;
  questions: JoinQuestion[];
  packIds: string[];
  allowNoPlan: boolean;
  welcomeMessage: string;
  checkInTemplateId: string;
};

function draftOf(l: JoinLinkWire): Draft {
  return {
    slug: l.slug,
    takingJoins: l.takingJoins,
    welcomeLine: l.welcomeLine ?? '',
    questions: l.questions,
    packIds: l.packIds,
    allowNoPlan: l.allowNoPlan,
    welcomeMessage: l.welcomeMessage ?? '',
    checkInTemplateId: l.checkInTemplateId ?? '',
  };
}


export function JoinLink({ data }: { data: JoinLinkData }) {
  const router = useRouter();
  const [saved, setSaved] = useState<JoinLinkWire>(data.link);
  const [draft, setDraft] = useState<Draft>(() => draftOf(data.link));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pending, start] = useTransition();

  /* The packs compare as a set: the switches keep price-list order, which an older save may not have. */
  const norm = (d: Draft) => JSON.stringify({ ...d, packIds: [...d.packIds].sort() });
  const dirty = norm(draft) !== norm(draftOf(saved)) || !saved.exists;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setDone(null);
  };

  const url = saved.url;
  const live = saved.exists && saved.takingJoins;
  const packsById = new Map(data.packs.map((p) => [p.id, p]));
  /* In price-list order: the page offers them in the order the switches are drawn. */
  const offered = data.packs.filter((p) => draft.packIds.includes(p.id)).map((p) => p.id);

  function save(next: Draft = draft) {
    const badQ = next.questions.findIndex((q) => !q.text.trim() || (q.kind === 'choice' && q.options.filter((o) => o.text.trim()).length < 2));
    if (badQ >= 0) {
      setError(`Question ${badQ + 1} needs ${next.questions[badQ].text.trim() ? 'at least two answers to pick from' : 'its wording'}.`);
      return;
    }
    setError(null);
    start(async () => {
      const r = await saveJoinLink({
        // Ignored by the server since 22 Nov 2026: the link is the business name, made once and never edited.
        slug: saved.slug,
        takingJoins: next.takingJoins,
        welcomeLine: next.welcomeLine.trim() || null,
        questions: next.questions.map((q) => ({
          ...q,
          text: q.text.trim(),
          options: q.kind === 'choice' ? q.options.map((o) => ({ ...o, text: o.text.trim() })).filter((o) => o.text) : [],
        })),
        packIds: data.packs.filter((p) => next.packIds.includes(p.id)).map((p) => p.id),
        allowNoPlan: next.allowNoPlan || next.packIds.filter((id) => packsById.has(id)).length === 0,
        welcomeMessage: next.welcomeMessage.trim() || null,
        checkInTemplateId: next.checkInTemplateId || null,
      });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setSaved(r.link);
      setDraft(draftOf(r.link));
      setDone(r.link.takingJoins ? 'Saved. Your join page is live.' : 'Saved. The page is off until you switch on Take new clients.');
      router.refresh();
    });
  }

  /** The on/off switch saves at once — it is the one control a trainer reaches for in a hurry ("I'm full"). */
  function toggleLive(on: boolean) {
    const next = { ...draft, takingJoins: on };
    setDraft(next);
    save(next);
  }

  async function copy(what: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 2500);
    } catch {
      setError('Your browser would not copy. Select the link and copy it by hand.');
    }
  }

  const bio = `${(saved.welcomeLine ?? 'Train with me').slice(0, 100)} 👉 ${url}`.slice(0, 150);
  const waText = `${saved.welcomeLine ?? `Want to train with me?`} Ask to join here: ${url}`;

  function downloadPng() {
    // The 1024px copy, drawn hidden beside the visible one: a PNG of the screen-sized code would print soft.
    const svg = document.querySelector('#jl-qr-src svg');
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    img.onload = () => {
      const size = 1024;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, size, size);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `join-${saved.slug}.png`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }, 'image/png');
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  }



  const first = (data.trainerName || '').trim().split(/\s+/)[0] || 'your trainer';
  const ownCount = draft.questions.length;

  return (
    <>
      <TopBar crumb="Clients" title="Join link" />
      <main className="main body--flush jl" id="main-content">
        <PageHeader
          className="ph--pglist ph--clients"
          title="Join link"
          sub="One link for your bio, your status and the gym wall. People ask to train with you; you say yes."
        >
          <ClientsTabs current="link" joining={data.pending} />
        </PageHeader>

        <div className="jl__body jlx">
          {error && <Message tone="err" alert>{error}</Message>}

          {/* ── THE LINK ─────────────────────────────────────────────────────────────────────────────────────────── */}
          <section className="jlx-card jlx-link" aria-labelledby="jlx-link-t">
            <div className="jlx-link__main">
              <div className="jlx-link__hd">
                <div>
                  <h2 className="jlx-link__t" id="jlx-link-t">
                    Your join page <Tag tone={live ? 'ok' : 'neutral'}>{live ? 'Live' : 'Off'}</Tag>
                  </h2>
                  <p className="jlx-link__sub">
                    {!saved.exists
                      ? 'Save once to make your link. It stays off until you switch on Take new clients.'
                      : live
                        ? 'People who open your link fill in a short form and wait in Joining until you approve them.'
                        : 'Anyone who opens your link sees “This page isn’t taking new clients.” Set it up below, then switch it on.'}
                  </p>
                </div>
                <label className="jlx-take">
                  <span>Take new clients</span>
                  <Switch checked={draft.takingJoins} onChange={toggleLive} label="Take new clients" disabled={pending} />
                </label>
              </div>

              {/* THE LINK IS THE BUSINESS NAME, AND IT IS NOT EDITABLE (22 Nov 2026, the owner's call): made the first time
                  the page is saved and fixed after, so a QR code already on a wall keeps working. A fact, not a field. */}
              <div className="jlx-url">
                <span className="jlx-url__l">Your link</span>
                <div className="jlx-url__row">
                  <code className="jlx-url__v">{url}</code>
                  {saved.exists && (
                    <Button variant="ink" icon={copied === 'link' ? <Check size={15} /> : <Copy size={15} />} onClick={() => copy('link', url)}>
                      {copied === 'link' ? 'Copied' : 'Copy link'}
                    </Button>
                  )}
                </div>
                <span className="jlx-url__h">
                  {saved.exists
                    ? 'Stays the same if you rename your business, so links and QR codes you’ve shared keep working.'
                    : 'Made from your business name when you first save. Set the name in Settings → Business.'}
                </span>
              </div>

              {saved.exists && (
                <div className="jl-share jlx-share">
                  <Button size="sm" variant="secondary" icon={<WhatsApp size={15} />} href={waSendUrl(null, waText)} target="_blank" rel="noopener noreferrer">
                    Share on WhatsApp
                  </Button>
                  <Button size="sm" variant="secondary" icon={<Instagram size={15} />} onClick={() => copy('bio', bio)}>
                    {/* One span: the button is a flex row with a gap, and loose text pieces became separate flex items. */}
                    {copied === 'bio' ? 'Copied for your bio' : <span>Copy for <span className="jl-wide">Instagram </span>bio</span>}
                  </Button>
                  <Button size="sm" variant="secondary" icon={<ExternalLink size={15} />} href={url} target="_blank" rel="noopener noreferrer">Open page</Button>
                </div>
              )}
            </div>

            {saved.exists && (
              <div className="jlx-qr">
                <QrCode value={url} label={`QR code for ${url}`} size={84} className="jlx-qr__c" />
                <span id="jl-qr-src" hidden>
                  <QrCode value={url} label="" size={1024} />
                </span>
                <div className="jlx-qr__t">
                  <b>QR code</b>
                  <span>For the gym wall</span>
                  <Button size="sm" variant="secondary" icon={<Download size={15} />} onClick={downloadPng}>Download PNG</Button>
                </div>
              </div>
            )}
          </section>

          <div className="jlx-grid">
            <form
              className="jl-form jlx-form"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <Step n={1} title="Welcome line" aside="Shown at the top of your page">
                <TextField
                  label="Welcome line"
                  hideLabel
                  placeholder="Train with me: online or at the studio"
                  value={draft.welcomeLine}
                  maxLength={JOIN_LIMITS.welcomeLine}
                  onChange={(e) => set('welcomeLine', e.target.value)}
                />
                <p className="jlx-foot">
                  <span>Your name, headline, bio and certifications come from <Link className="inv-link" href="/settings/profile">your profile</Link>.</span>
                  <span className="jlx-count">{draft.welcomeLine.length}/{JOIN_LIMITS.welcomeLine}</span>
                </p>
              </Step>

              <Step
                n={2}
                title="Packs to offer"
                aside={`${offered.length} of ${data.packs.length} on your page`}
                sub="Switch on the packs people can pick when they ask to join. They pay you directly."
                flush
                foot={data.packs.length > 0 ? <>Prices and sessions come from <Link className="inv-link" href="/business/packages">your price list</Link>. Only packs you sell yourself appear here.</> : undefined}
              >
                <JoinPlans
                  packs={data.packs}
                  offered={offered}
                  onChange={(ids) => set('packIds', ids)}
                  allowNoPlan={draft.allowNoPlan}
                  onAllowNoPlan={(on) => set('allowNoPlan', on)}
                  max={JOIN_LIMITS.plans}
                />
              </Step>

              <Step n={3} title="Questions on the form" aside={`${ownCount} of ${JOIN_LIMITS.questions} of your own`}>
                <div className="jlx-always">
                  <span>Always asked:</span>
                  {['Name', 'Mobile', 'Date of birth'].map((x) => (
                    <span key={x} className="jlx-chip"><Lock size={11} />{x}</span>
                  ))}
                </div>
                {/* THE ASSESSMENT'S OWN BUILDER (22 Nov 2026, the owner's call): the same four answer types, cards and
                    ordering a trainer already knows from Clients → Assessments, with a Required switch of the page's own. No
                    suggested-question bank: that catalogue asks about health, which this page must not. */}
                <QuestionBuilder
                  bare
                  items={draft.questions}
                  onChange={(next) =>
                    set('questions', next.map((q) => ({ ...q, required: draft.questions.find((x) => x.id === q.id)?.required ?? false })))
                  }
                  required={{
                    of: (id) => draft.questions.find((q) => q.id === id)?.required ?? false,
                    set: (id, on) => set('questions', draft.questions.map((q) => (q.id === id ? { ...q, required: on } : q))),
                  }}
                  max={JOIN_LIMITS.questions}
                  listLabel="Questions on your join page"
                  writeLabel="Add a question"
                  writeHint={ownCount === 0 ? <>e.g. “What’s your main goal?” or “Which times suit you?”</> : undefined}
                />
                <p className="jlx-foot">Keep health, injury and medication questions for the first assessment, after they’re your client.</p>
              </Step>

              <Step n={4} title="When you approve someone" aside="Optional">
                <JoinOnboarding
                  message={draft.welcomeMessage}
                  onMessage={(t) => set('welcomeMessage', t)}
                  templateId={draft.checkInTemplateId}
                  onTemplate={(id) => set('checkInTemplateId', id)}
                  templates={data.templates}
                  trainerName={data.trainerName}
                />
              </Step>

              <div className="jl-save">
                {done && !dirty && <Message tone="ok">{done}</Message>}
                {/* The confirmation already says it is saved; the resting note is for arriving on a saved page. */}
                <SaveRow pending={pending} dirty={dirty} note={saved.exists && !done ? 'Everything is saved.' : undefined} />
                {dirty && !pending && saved.exists && (
                  <Button variant="ghost" onClick={() => { setDraft(draftOf(saved)); setError(null); }}>Discard</Button>
                )}
              </div>
            </form>

            <JoinPreview
              name={data.trainerName}
              headline={data.trainerHeadline}
              first={first}
              welcome={draft.welcomeLine.trim()}
              plans={offered.map((id) => packsById.get(id)!).filter(Boolean)}
              allowNoPlan={draft.allowNoPlan}
              questions={draft.questions.map((q) => q.text.trim()).filter(Boolean)}
              open={draft.takingJoins}
            />
          </div>
        </div>
      </main>
    </>
  );
}

/** One numbered card on the left: what the trainer sets, in the order the page shows it. */
function Step({ n, title, aside, sub, flush, foot, children }: {
  n: number;
  title: string;
  aside?: string;
  sub?: string;
  /** Rows run to the card's edges (the packs list). */
  flush?: boolean;
  foot?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = `jlx-s${n}`;
  return (
    <section className={`jlx-card jlx-step${flush ? ' jlx-step--flush' : ''}`} aria-labelledby={id}>
      <header className="jlx-step__hd">
        <span className="jlx-step__n" aria-hidden="true">{n}</span>
        <h2 className="jlx-step__t" id={id}>{title}</h2>
        {aside && <span className="jlx-step__a">{aside}</span>}
      </header>
      {sub && <p className="jlx-step__sub">{sub}</p>}
      <div className="jlx-step__bd">{children}</div>
      {foot && <p className="jlx-step__ft">{foot}</p>}
    </section>
  );
}

/**
 * THE PAGE AS A VISITOR'S PHONE SHOWS IT, drawn from the draft as it is typed. It is a sketch of `JoinView` and `JoinForm`
 * in their own words, not the real form: nothing in it can be pressed. While the page is off it shows the notice visitors
 * get. *Open page* is the real thing.
 */
function JoinPreview({ name, headline, first, welcome, plans, allowNoPlan, questions, open }: {
  name: string;
  headline: string | null;
  first: string;
  welcome: string;
  plans: JoinPackOption[];
  allowNoPlan: boolean;
  questions: string[];
  open: boolean;
}) {
  const INR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  return (
    <aside className="jlx-pv" aria-label="Live preview of your join page">
      <div className="jlx-pv__hd">
        <span className="jlx-pv__k">Live preview</span>
        <span>What people see on their phone</span>
      </div>
      <div className="jlx-phone">
        <div className={`jlx-phone__in${open ? '' : ' is-off'}`} aria-hidden="true">
          <div className="jlx-phone__who">
            <Avatar name={name || 'You'} size="sm" />
            <span>
              <b>{name || 'Your name'}</b>
              {headline && <span>{headline}</span>}
            </span>
          </div>
          {welcome && <p className="jlx-phone__w">{welcome}</p>}
          <span className="jlx-phone__f">Your name</span>
          <span className="jlx-phone__f">Mobile number</span>
          <span className="jlx-phone__f">Your date of birth</span>
          {plans.length > 0 && (
            <div className="jlx-phone__plans">
              <span className="jlx-phone__l">Pick a plan</span>
              {plans.map((p) => (
                <span key={p.id} className="jlx-phone__plan"><i />{p.name}<b>{INR.format(p.amount)}</b></span>
              ))}
              {allowNoPlan && <span className="jlx-phone__plan"><i />Not sure yet</span>}
            </div>
          )}
          {questions.map((q, i) => (
            <span key={i} className="jlx-phone__q"><span className="jlx-phone__l">{q}</span><span className="jlx-phone__f" /></span>
          ))}
          <span className="jlx-phone__btn">Send me a code</span>
          <span className="jlx-phone__s">This sends {first} a request — nothing is charged and no account is made until they say yes.</span>
        </div>
        {!open && (
          <div className="jlx-phone__off">
            <b>This page isn’t taking new clients</b>
            <span>That’s what visitors see while it’s off.</span>
          </div>
        )}
      </div>
    </aside>
  );
}
