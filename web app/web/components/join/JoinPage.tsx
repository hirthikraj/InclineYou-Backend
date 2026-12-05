'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';

import { Glyph } from '@/components/shell/Icons';
import { setShowPrices } from '@/lib/join/actions';
import { SERVICE_TABS, bestValue, clock, hoursSentence, perSession, span, weekOf } from '@/lib/join/page';
import { money, type JoinCardWire, type JoinPlanWire } from '@/lib/join/types';
import { metaOf, titleOf } from '@/lib/profile/certification-meta';
import { experienceLine, withSentence, yearsOf } from '@/lib/profile/experience';
import { languageName, levelOf } from '@/lib/profile/languages';
import { platformLabel } from '@/lib/profile/work';
import { CERTIFICATIONS, NOT_CERTIFIED, SPECIALITIES, labelFor } from '@/lib/setup/options';
import { Avatar } from '@/web-components/ui/Avatar';
import { Logo } from '@/web-components/ui/Logo';
import { Switch } from '@/web-components/ui/Switch';
import { JoinForm } from './JoinForm';

type Open = Extract<JoinCardWire, { state: 'open' }>;

/** Set on "Open my page": the trainer is looking at their own page. */
export interface Owner {
  url: string;
  showPrices: boolean;
}

/**
 * THE JOIN PAGE, redrawn from the reference (5 Dec 2026, V62) — what `/join/{slug}` shows a stranger, and what "Open my
 * page" shows the trainer with an owner bar on top and dashed tips only they see.
 *
 * Everything on it is something the trainer wrote on their profile or the server counted; nothing is a sample. Left out
 * of the reference on purpose: a reply-time promise ("usually replies within a day", nothing measures it), a payment
 * line under the packs (how a client pays is between them), and *Report this page* (there is nowhere for a report to go
 * yet). The hours are titled *When I coach*, not *Usually free*: they are the trainer's working week, and a booked hour
 * is still in it.
 *
 * The page can only make a REQUEST (jn-a2): *Ask to join* and *Ask about this pack* go to the form at the foot of the
 * main column, the second with that pack picked. On the owner's view the form is a tip instead — a trainer cannot ask
 * to join their own page.
 */
export function JoinPage({ card, slug, url, owner = null }: { card: Open; slug: string; url: string; owner?: Owner | null }) {
  const t = card.trainer;
  const first = t.name.split(' ')[0] || 'your trainer';
  const xp = card.trainerExperience;
  const w = card.trainerWork;
  const [pick, setPick] = useState<{ id: string; n: number } | null>(null);
  const [shared, setShared] = useState(false);

  function ask(planId?: string) {
    if (planId) setPick((p) => ({ id: planId, n: (p?.n ?? 0) + 1 }));
    document.getElementById('ask')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function share() {
    const href = url;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Train with ${t.name}`, url: href });
        return;
      }
      await navigator.clipboard.writeText(href);
      setShared(true);
      window.setTimeout(() => setShared(false), 2500);
    } catch {
      /* the visitor closed the share sheet */
    }
  }

  const xpLine = xp ? experienceLine({ band: xp.band ?? '', since: xp.showSinceYear ? (xp.coachingSince ?? null) : null, showSince: xp.showSinceYear }) : '';
  const place = [w?.modes.includes('gym_floor') ? w.gymName : null, card.trainerCity].filter(Boolean).join(' · ');
  const certs = t.certifications.filter((id) => id !== NOT_CERTIFIED);
  const links = [
    t.instagramHandle && { label: `Instagram ${t.instagramHandle}`, href: `https://www.instagram.com/${t.instagramHandle.replace(/^@/, '')}/` },
    t.youtubeHandle && { label: `YouTube ${t.youtubeHandle}`, href: `https://www.youtube.com/${t.youtubeHandle}` },
    card.trainerGoogleReviewsUrl && { label: 'Google reviews', href: card.trainerGoogleReviewsUrl },
    card.trainerFacebookUrl && { label: 'Facebook', href: card.trainerFacebookUrl },
    card.trainerWebsiteUrl && { label: 'Website', href: card.trainerWebsiteUrl },
  ].filter((x): x is { label: string; href: string } => Boolean(x));

  return (
    <div className={`jp${owner ? ' jp--owner' : ''}`}>
      {owner && <OwnerBar owner={owner} slug={slug} />}

      <div className="jp__in">
        <header className="jp-top">
          <Logo cap={14} />
          <span className="jp-top__a">
            <button type="button" className="btn btn--secondary btn--sm" onClick={share}>
              {shared ? 'Link copied' : 'Share'}
            </button>
            <button type="button" className="btn btn--primary btn--sm jp-ink" onClick={() => ask()}>
              Ask to join
            </button>
          </span>
        </header>

        {/* ── HERO ───────────────────────────────────────────────────────────────────── */}
        <section className="jp-hero" aria-labelledby="jp-name">
          <Avatar name={t.name} id={slug} size="xl" className="jp-hero__av" />
          <div className="jp-hero__t">
            <span className="jp-pill"><i aria-hidden="true" /> Taking new clients</span>
            <h1 id="jp-name">{t.name}</h1>
            {(t.headline || card.trainerCity) && (
              <p className="jp-hero__h">{[t.headline, card.trainerCity].filter(Boolean).join(' · ')}</p>
            )}
            <ul className="jp-chips">
              {xpLine && <li><b>{xpLine}</b> coaching</li>}
              {xp?.clientsCoached ? <li><b>{xp.clientsCoached}</b> client{xp.clientsCoached === 1 ? '' : 's'} coached</li> : null}
              {t.languages.length > 0 && <li><b>{t.languages.slice(0, 3).map((id) => languageName(id, false)).join(', ')}</b></li>}
            </ul>
            {place && <p className="jp-hero__p">{place}</p>}
          </div>
          <div className="jp-hero__cta">
            <button type="button" className="btn btn--primary" onClick={() => ask()}>Ask to join</button>
            <small>Free to ask. {first} decides.</small>
          </div>
        </section>

        <div className="jp-grid">
          <main className="jp-main">
            {t.introVideoId ? (
              <a className="jp-card jp-video" href={`https://www.youtube.com/watch?v=${t.introVideoId}`} target="_blank" rel="noopener noreferrer">
                <span className="jp-video__ic" aria-hidden="true"><Glyph size={16}><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></Glyph></span>
                <span><b>Watch my intro</b><small>A short video on YouTube</small></span>
              </a>
            ) : owner ? (
              <Tip href="/settings/profile">a 30–60 second intro video goes here, so clients can hear you before they ask. Add it on Identity.</Tip>
            ) : null}

            {(t.bio || card.welcomeLine || owner) && (
              <section className="jp-card" aria-labelledby="jp-about">
                <h2 id="jp-about">About me</h2>
                {card.welcomeLine && <p className="jp-quote">{card.welcomeLine}</p>}
                {t.bio ? <p className="jp-bio">{t.bio}</p> : owner ? <Tip href="/settings/profile">your bio goes here. A few lines on how you coach is what a stranger reads first.</Tip> : null}
                {(t.languages.length > 0 || (xp && xp.experienceWith.length > 0)) && (
                  <ul className="jp-tags">
                    {t.languages.map((id) => {
                      const l = levelOf(card.trainerLanguageLevels, id);
                      return <li key={id}>Speaks {languageName(id)}{l !== 'fluent' ? ` (${l})` : ''}</li>;
                    })}
                    {xp && xp.experienceWith.length > 0 && <li>Most experience with {withSentence(xp.experienceWith)}</li>}
                  </ul>
                )}
                {links.length > 0 && (
                  <p className="jp-links">
                    {links.map((l) => (
                      <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>
                    ))}
                  </p>
                )}
              </section>
            )}

            {t.specialities.length > 0 && (
              <section className="jp-card" aria-labelledby="jp-help">
                <h2 id="jp-help">What I can help with</h2>
                <ul className="jp-help">
                  {t.specialities.slice(0, 6).map((id, i) => (
                    <li key={id} className={i === 0 ? 'is-main' : undefined}>
                      <span className="jp-k">{i === 0 ? 'Main focus' : 'Also'}</span>
                      <b>{labelFor(id, SPECIALITIES)}</b>
                      {card.trainerSpecialityNotes?.[id] && <span>{card.trainerSpecialityNotes[id]}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {w && w.modes.some((m) => m !== 'hybrid') && (
              <section className="jp-card" aria-labelledby="jp-where">
                <h2 id="jp-where">Where we can train</h2>
                <ul className="jp-where">
                  {w.modes.includes('gym_floor') && (
                    <li>
                      <span className="jp-where__ic is-gym" aria-hidden="true"><Glyph size={16}><path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" /></Glyph></span>
                      <b>{w.gymName ? `At ${w.gymName}` : 'At the gym'}</b>
                      <span>{card.trainerCity ? `In ${card.trainerCity}.` : 'On the gym floor.'}</span>
                    </li>
                  )}
                  {w.modes.includes('home_visit') && (
                    <li>
                      <span className="jp-where__ic is-home" aria-hidden="true"><Glyph size={16}><path d="M3.5 11 12 4l8.5 7" /><path d="M5.5 9.5V20h13V9.5" /></Glyph></span>
                      <b>At your home</b>
                      <span>{w.serviceAreas.length > 0 ? `${w.serviceAreas.join(', ')}.` : 'Ask which areas.'}</span>
                    </li>
                  )}
                  {w.modes.includes('online') && (
                    <li>
                      <span className="jp-where__ic is-online" aria-hidden="true"><Glyph size={16}><rect x="3" y="6.5" width="12.5" height="11" rx="2" /><path d="m15.5 10.5 5-3v9l-5-3" /></Glyph></span>
                      <b>Online</b>
                      <span>
                        {[w.onlinePlatform ? `Live on ${platformLabel(w.onlinePlatform)}` : 'Live on a call', w.onlineAnywhere ? 'anywhere in India' : null]
                          .filter(Boolean)
                          .join(', ')}
                        .
                      </span>
                    </li>
                  )}
                </ul>
                {w.modes.includes('hybrid') && (
                  <p className="jp-note">You can mix them, for example some sessions in person and some online each week.</p>
                )}
              </section>
            )}

            {card.plans.length > 0 && <Packs card={card} first={first} owner={owner} onAsk={ask} />}

            {((xp && (xp.places.length > 0 || xp.highlights.length > 0)) || certs.length > 0) && (
              <section className="jp-card jp-two" aria-label="Experience and certifications">
                {xp && (xp.places.length > 0 || xp.highlights.length > 0) && (
                  <div>
                    <h2>Experience</h2>
                    <ul className="jp-time">
                      {xp.places.map((p, i) => (
                        <li key={i} className={p.current ? 'is-now' : undefined}>
                          <b>{p.place}</b>
                          <span>{[p.role, yearsOf(p)].filter(Boolean).join(' · ')}</span>
                        </li>
                      ))}
                    </ul>
                    {xp.highlights.length > 0 && (
                      <ul className="jp-hl">{xp.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>
                    )}
                  </div>
                )}
                {certs.length > 0 && (
                  <div>
                    <h2>Certifications</h2>
                    <ul className="jp-certs">
                      {certs.map((id) => {
                        const label = labelFor(id, CERTIFICATIONS);
                        const m = metaOf(id);
                        return (
                          <li key={id}>
                            <span className="jp-certs__ic" aria-hidden="true"><Glyph size={12}><path d="M5 12.5l4.5 4.5L19 7" /></Glyph></span>
                            <span><b>{titleOf(label)}</b><small>{m.issuer}</small></span>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="jp-fine">Self-declared by {first}. InclineYou doesn’t check certificates.</p>
                  </div>
                )}
              </section>
            )}

            {owner && !t.instagramHandle && (
              <Tip href="/settings/profile/social">add your Instagram, so clients can see your coaching before they ask.</Tip>
            )}

            {/* The form draws its own heading ("Ask … to train you"), so only the owner's tip needs one here. */}
            <section className="jp-card jp-ask" id="ask" aria-labelledby={owner ? 'jp-ask-t' : undefined} aria-label={owner ? undefined : `Ask to join ${first}`}>
              {owner && <h2 id="jp-ask-t">Ask to join {first}</h2>}
              {owner ? (
                <Tip>
                  clients fill this in: their name, number and date of birth{card.questions.length > 0 ? `, your ${card.questions.length} question${card.questions.length === 1 ? '' : 's'}` : ''}
                  {card.plans.length > 0 ? ' and a plan' : ''}, then a code to their number. You can’t ask to join your own page.
                </Tip>
              ) : (
                <>
                  <JoinForm
                    slug={slug}
                    trainerFirstName={first}
                    questions={card.questions}
                    plans={card.plans}
                    allowNoPlan={card.allowNoPlan}
                    policyVersion={card.policyVersion}
                    privacySummary={card.privacySummary}
                    pick={pick}
                  />
                  <p className="inv-aside">
                    Already {first}’s client? <Link href="/sign-in">Sign in</Link>
                  </p>
                </>
              )}
            </section>
          </main>

          <aside className="jp-side">
            <Hours rows={card.trainerHours} />
            <section className="jp-card jp-dark" aria-labelledby="jp-q">
              <h2 id="jp-q">Not sure yet? Ask a question first.</h2>
              {card.trainerPhone ? (
                <>
                  <p>Tell {first} your goal and when you’re free, on WhatsApp.</p>
                  <a className="btn btn--primary" href={`https://wa.me/${card.trainerPhone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">
                    Message on WhatsApp
                  </a>
                </>
              ) : (
                <>
                  <p>Asking is free and commits you to nothing. {first} sees your request and decides.</p>
                  <button type="button" className="btn btn--primary" onClick={() => ask()}>Ask to join</button>
                </>
              )}
            </section>
            {owner && <Tip>your initials stand in for a photo until profile photos arrive.</Tip>}
          </aside>
        </div>

        <footer className="jp-foot">
          <span>{url.replace(/^https?:\/\//, '')}</span>
          <span>Made with InclineYou</span>
        </footer>
      </div>

      {!owner && (
        <div className="jp-dock">
          <button type="button" className="btn btn--primary" onClick={() => ask()}>Ask to join {first}</button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ packs */

function Packs({ card, first, owner, onAsk }: { card: Open; first: string; owner: Owner | null; onAsk: (id: string) => void }) {
  const tabs = SERVICE_TABS.filter((s) => card.plans.some((p) => p.service === s.id));
  const [tab, setTab] = useState(tabs[0]?.id ?? 'floor');
  const shown = card.plans.filter((p) => p.service === tab);
  const best = bestValue(shown);
  const hidden = card.showPrices === false;

  return (
    <section className="jp-card" aria-labelledby="jp-packs">
      <div className="jp-hd">
        <h2 id="jp-packs">Packs and prices</h2>
        {tabs.length > 1 && (
          <div className="jp-tabs" role="tablist" aria-label="Kind of coaching">
            {tabs.map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={tab === s.id} className={tab === s.id ? 'is-on' : undefined} onClick={() => setTab(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <ul className="jp-packs">
        {shown.map((p) => {
          const badge = p.id === card.mostChosenPlanId ? 'Most chosen' : p.id === best ? 'Best value' : null;
          const each = perSession(p);
          return (
            <li key={p.id} className={badge ? 'is-badged' : undefined}>
              {badge && <span className="jp-badge">{badge}</span>}
              <span className="jp-packs__n">{p.name}</span>
              <b className="jp-packs__a tnum">{hidden ? 'Price on asking' : money(p.amount, p.currency)}</b>
              <span className="jp-packs__l">
                {each !== null && p.sessions && p.sessions > 1 && <>{money(String(Math.round(each)), p.currency)} a session<br /></>}
                {terms(p)}
              </span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => onAsk(p.id)} disabled={owner !== null}>
                Ask about this pack
              </button>
            </li>
          );
        })}
      </ul>
      {card.allowNoPlan && <p className="jp-note">Not sure which? Ask {first} without picking one.</p>}
      {owner && hidden && <Tip>prices are hidden, so clients read “Price on asking”. Turn on Show prices above to show them.</Tip>}
    </section>
  );
}

function terms(p: JoinPlanWire): string {
  if (p.basis === 'period') return p.validityDays ? `${p.validityDays} days, as many sessions as planned` : 'By the month';
  return p.validityDays ? `Use within ${p.validityDays} days` : `${p.sessions ?? ''} sessions`;
}

/* ------------------------------------------------------------------ hours */

function Hours({ rows }: { rows: Open['trainerHours'] }) {
  const week = weekOf(rows);
  const sentence = hoursSentence(week);
  if (!sentence) return null;
  const all = week.flat();
  const left = Math.min(6 * 60, ...all.map((w) => Math.floor(w.start / 60) * 60));
  const right = Math.max(22 * 60, ...all.map((w) => Math.ceil(w.end / 60) * 60));
  const width = right - left;
  const pct = (m: number) => `${((m - left) / width) * 100}%`;
  const ticks = [6 * 60, 12 * 60, 18 * 60].filter((m) => m >= left && m < right);
  const D = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return (
    <section className="jp-card" aria-labelledby="jp-hours">
      <h2 id="jp-hours">When I coach</h2>
      <figure className="jp-week" aria-hidden="true">
        {week.map((d, i) => (
          <div key={i} className={`jp-week__r${d.length === 0 ? ' is-off' : ''}`}>
            <b>{D[i]}</b>
            <span className="jp-week__t">
              {d.map((x, j) => (
                <i key={j} style={{ left: pct(x.start), width: `${((x.end - x.start) / width) * 100}%` }} title={span(x)} />
              ))}
            </span>
          </div>
        ))}
        <div className="jp-week__r jp-week__ax">
          <b />
          <span className="jp-week__t">
            {ticks.map((m) => <span key={m} style={{ left: pct(m) }}>{clock(m)}</span>)}
          </span>
        </div>
      </figure>
      <p className="jp-fine">{sentence} Ask for a time inside these.</p>
    </section>
  );
}

/* ------------------------------------------------------------------ owner */

function OwnerBar({ owner, slug }: { owner: Owner; slug: string }) {
  const [prices, setPrices] = useState(owner.showPrices);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function copy() {
    try {
      await navigator.clipboard.writeText(owner.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Your browser would not copy. Select the link and copy it by hand.');
    }
  }

  return (
    <div className="jp-own" role="region" aria-label="Your page">
      <Link className="jp-own__back" href="/settings/profile">
        <Glyph size={14}><path d="M15 6l-6 6 6 6" /></Glyph> Back to editing
      </Link>
      <p className="jp-own__t">
        {error ?? <>This is your page as a client sees it. <span>Dashed boxes</span> are tips only you can see.</>}
      </p>
      <span className="jp-own__a">
        <label className="jp-own__sw">
          Show prices
          <Switch
            checked={prices}
            disabled={pending}
            label="Show prices on your page"
            onChange={(on) => {
              setPrices(on);
              setError(null);
              start(async () => {
                const r = await setShowPrices(on);
                if (!r.ok) {
                  setPrices(!on);
                  setError(r.message);
                } else {
                  setPrices(r.showPrices);
                }
              });
            }}
          />
        </label>
        <a className="btn btn--ghost btn--sm" href={`/join/${slug}`} target="_blank" rel="noopener noreferrer">View as a client</a>
        <button type="button" className="btn btn--primary btn--sm" onClick={copy}>{copied ? 'Copied' : 'Copy my link'}</button>
      </span>
    </div>
  );
}

function Tip({ children, href }: { children: React.ReactNode; href?: string }) {
  return (
    <p className="jp-tip">
      <b>Only you see this:</b> {children}
      {href && (
        <>
          {' '}
          <Link href={href}>Open →</Link>
        </>
      )}
    </p>
  );
}
