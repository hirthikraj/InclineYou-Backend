'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { useProfileDraft } from '@/components/settings/ProfileDraft';
import { Chevron } from '@/components/shell/Icons';
import type { JoinPageSummary } from '@/lib/join/api';
import { shownCertifications } from '@/lib/profile/certifications';
import { sectionsOf } from '@/lib/profile/completeness';
import { bioCheck, experienceLine, withSentence, yearsOf } from '@/lib/profile/experience';
import { cameFor } from '@/lib/profile/specialities';
import { languageName, languagesLine, levelOf } from '@/lib/profile/languages';
import { shortLink } from '@/lib/profile/social';
import { BIO_WORDS_MIN, wordCount } from '@/lib/profile/identity';
import { profileTabHref } from '@/lib/profile/tabs';
import { workLines } from '@/lib/profile/work';
import {
  CERTIFICATIONS,
  EXPERIENCE_BANDS,
  LANGUAGES_ON_CARD,
  NOT_CERTIFIED,
  SPECIALITIES,
  labelFor,
} from '@/lib/setup/options';
import { Avatar } from '@/web-components/ui/Avatar';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

/**
 * THE PROFILE'S ASIDE, redrawn from the reference (4 Dec 2026). It is drawn on all seven tabs, sticky, fed by
 * `ProfileDraftProvider` so a field being typed shows here at once. Two cards:
 *
 *   · **How clients see you**, in two views. *Your page* is the trainer as the join page draws them: name, headline,
 *     city, experience and languages, specialities, credentials, the bio and the page's button. *Shared link* is the
 *     preview a chat app builds from the page's title and description (`app/join/[slug]` `generateMetadata`). Each app
 *     draws it its own way, so the card says so rather than imitating one app's chrome.
 *   · **Make your profile stronger**: what is still missing, most useful first. Each row goes to the field or the tab
 *     that fills it. Nothing in it is required; it says what a client would see more of.
 *
 * There is no photo: the backend has no image store, so the initials stand in, and the card says so once.
 */
export function ProfileAside({ join, clientGoals = null }: { join: JoinPageSummary | null; clientGoals?: string[] | null }) {
  const d = useProfileDraft();
  const [view, setView] = useState<'page' | 'link'>('page');
  const pathname = usePathname();
  const onLanguages = pathname.endsWith('/languages');
  if (!d) return null;

  const name = d.name.trim() || 'Your name';
  const band = EXPERIENCE_BANDS.find((b) => b.id === d.experienceBand)?.label ?? '';
  const meta = [
    d.city.trim(),
    band,
    d.languages.length > 0 && !onLanguages ? languagesLine(d.languages, d.languageLevels) : '',
  ].filter(Boolean).join(' · ');
  /* Hidden ones (V56) are off the page, so off the preview too: `shown_certifications()`'s rule. */
  const credentials = shownCertifications(d.certifications, d.certificationDetails ?? {})
    .filter((id) => id !== NOT_CERTIFIED)
    .map((id) => labelFor(id, CERTIFICATIONS));
  const onCerts = pathname.endsWith('/certifications');
  const onExperience = pathname.endsWith('/experience');
  const onSpecialities = pathname.endsWith('/specialities');
  const xpLine = experienceLine({ band: d.experienceBand, since: d.coachingSince, showSince: d.showSinceYear });
  const xpClients = (d.clientsBefore ?? 0) + d.coached.clients;
  const onWork = pathname.endsWith('/work');
  const onSocial = pathname.endsWith('/social');
  const findMe = [
    d.instagramUrl ? { k: 'Instagram', v: d.instagramHandle ?? shortLink(d.instagramUrl) } : null,
    d.youtubeUrl ? { k: 'YouTube', v: d.youtubeHandle ?? shortLink(d.youtubeUrl) } : null,
    d.googleReviewsUrl ? { k: 'Google reviews', v: 'On Google Maps' } : null,
    d.facebookUrl ? { k: 'Facebook', v: shortLink(d.facebookUrl).replace(/^facebook\.com\//, '') } : null,
    d.websiteUrl ? { k: 'Website', v: shortLink(d.websiteUrl) } : null,
  ].filter((x): x is { k: string; v: string } => x !== null);
  const othersDone = sectionsOf(d).every((s) => s.key === 'social' || s.filled);
  const work = workLines({
    modes: d.trainingModes,
    gymName: d.gymName,
    areas: d.serviceAreas,
    platform: d.onlinePlatform,
    anywhere: d.onlineAnywhere,
    city: d.city,
  });
  const how = work.join(' · ');

  return (
    <>
      <section className="pfa" aria-labelledby="pfa-t">
        <div className="pfa__hd">
          <h2 className="pfa__t" id="pfa-t">How clients see you</h2>
          <Segment label="Preview" mode="single">
            <SegmentButton mode="single" pressed={view === 'page'} onClick={() => setView('page')}>Your page</SegmentButton>
            <SegmentButton mode="single" pressed={view === 'link'} onClick={() => setView('link')}>Shared link</SegmentButton>
          </Segment>
        </div>

        {view === 'page' ? (
          <div className="pfa-card">
            <div className="pfa-card__band" aria-hidden="true" />
            <div className="pfa-card__in">
              <Avatar name={name} id={d.phone} size="lg" className="pfa-card__av" />
              <p className="pfa-card__n">{name}</p>
              {d.headline.trim() && <p className="pfa-card__h">{d.headline.trim()}</p>}
              {meta && !onExperience && <p className="pfa-card__m">{meta}</p>}
              {onLanguages ? (
                <div className="pfa-certs">
                  <span className="pfa-certs__k">Coaches in</span>
                  {d.languages.length > 0 ? (
                    <ul className="pfa-lg">
                      {d.languages.slice(0, LANGUAGES_ON_CARD).map((id) => {
                        const l = levelOf(d.languageLevels, id);
                        return (
                          <li key={id}>
                            {languageName(id)}
                            {l !== 'fluent' && <span> · {l}</span>}
                          </li>
                        );
                      })}
                      {d.languages.length > LANGUAGES_ON_CARD && <li className="pfa-lg__more">+{d.languages.length - LANGUAGES_ON_CARD} more</li>}
                    </ul>
                  ) : (
                    <p>None listed</p>
                  )}
                </div>
              ) : null}
              {onSpecialities ? (
                <div className="pfa-certs pfa-sp">
                  <span className="pfa-certs__k">Specialises in</span>
                  {d.specialities.length > 0 ? (
                    <>
                      <b className="pfa-sp__lead">{labelFor(d.specialities[0], SPECIALITIES)}</b>
                      {d.specialityNotes?.[d.specialities[0]]?.trim() && <p className="pfa-sp__note">{d.specialityNotes[d.specialities[0]].trim()}</p>}
                      {d.specialities.length > 1 && (
                        <ul>{d.specialities.slice(1).map((id) => <li key={id}><b>{labelFor(id, SPECIALITIES)}</b>{d.specialityNotes?.[id]?.trim() && <span>{d.specialityNotes[id].trim()}</span>}</li>)}</ul>
                      )}
                    </>
                  ) : (
                    <p>None listed</p>
                  )}
                </div>
              ) : null}
              {onExperience ? (
                <div className="pfa-certs pfa-xp">
                  <span className="pfa-certs__k">Experience</span>
                  {(xpLine || xpClients > 0) && (
                    <div className="pfa-xp__figs">
                      {xpLine && <span><b>{xpLine}</b>coaching experience</span>}
                      {xpClients > 0 && <span><b className="tnum">{xpClients}</b>clients coached</span>}
                    </div>
                  )}
                  {d.coachedPlaces.length > 0 && (
                    <ul className="pfa-xp__places">
                      {d.coachedPlaces.map((p, i) => (
                        <li key={i}>
                          <span className="pfa-xp__pl"><b>{p.place}</b>{p.role ? ` · ${p.role}` : ''}</span>
                          {yearsOf(p) && <span>{yearsOf(p)}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {d.experienceWith.length > 0 && <p>Most experience with {withSentence(d.experienceWith)}.</p>}
                  {d.highlights.length > 0 && (
                    <ul className="pfa-xp__hl">{d.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>
                  )}
                  {!xpLine && xpClients === 0 && d.coachedPlaces.length === 0 && <p>Nothing yet.</p>}
                </div>
              ) : null}
              {onSocial ? (
                <div className={`pfa-certs pfa-find${findMe.length === 0 ? ' is-empty' : ''}`}>
                  <span className="pfa-certs__k">Find me on</span>
                  {findMe.length > 0 ? (
                    <ul>{findMe.map((f) => <li key={f.k}><b>{f.k}</b><span>{f.v}</span></li>)}</ul>
                  ) : (
                    <p>Nothing here yet, so your page leaves this part out.</p>
                  )}
                </div>
              ) : null}
              {onWork ? (
                <div className="pfa-certs">
                  <span className="pfa-certs__k">Coaches</span>
                  {work.length > 0 ? <ul className="pfa-wk">{work.map((l) => <li key={l}>{l}</li>)}</ul> : <p>Not said yet</p>}
                </div>
              ) : null}
              {onCerts ? (
                <div className="pfa-certs">
                  <span className="pfa-certs__k">Certifications</span>
                  {credentials.length > 0 ? (
                    <ul>{credentials.map((c) => <li key={c}><CheckDot />{c}</li>)}</ul>
                  ) : (
                    <p>{d.certifications.includes(NOT_CERTIFIED) ? 'Not certified yet' : 'None listed'}</p>
                  )}
                  {credentials.length > 0 && <span className="pfa-certs__f">Self-declared by the trainer</span>}
                </div>
              ) : null}
              {!onSpecialities && !onSocial && (d.specialities.length > 0 || (!onCerts && credentials.length > 0)) && (
                <ul className="pfa-tags" aria-label="Specialities and credentials">
                  {d.specialities.slice(0, 4).map((id) => <li key={id}>{labelFor(id, SPECIALITIES)}</li>)}
                  {!onCerts && credentials.slice(0, 3).map((c) => <li key={c} className="pfa-tags__c">{c}</li>)}
                </ul>
              )}
              {onSocial ? null : d.bio.trim() ? <p className="pfa-card__b">{d.bio.trim()}</p> : <p className="pfa-card__b pfa-card__b--none">Your bio shows here.</p>}
              {how && !onWork && !onSocial && <p className="pfa-card__m">{how}</p>}
              <span className="pfa-card__cta" aria-hidden="true">Ask to join</span>
              <p className="pfa-card__f">
                {credentials.length > 0 ? 'Credentials are self-declared. ' : ''}Your initials stand in until profile photos arrive.
              </p>
            </div>
          </div>
        ) : join?.exists ? (
          <div className="pfa-link">
            <div className="pfa-link__card">
              <span className="pfa-link__host">{hostOf(join.url)}</span>
              <b>Train with {name} · InclineYou</b>
              <span>{join.welcomeLine?.trim() || d.headline.trim() || `Ask ${name} to be your trainer.`}</span>
            </div>
            <p className="pfa-link__note">
              The title and line a chat app shows when you share your link. Each app draws it its own way.
              {!join.live && <> Your page is off, so anyone who opens it sees that it isn’t taking new clients.</>}
            </p>
          </div>
        ) : (
          <p className="pfa-link__note">
            You don’t have a link yet. Set up your page in <Link className="inv-link" href="/clients/join-link">Clients → Join link</Link>.
          </p>
        )}
      </section>

      {onCerts ? (
        <GoodToKnow />
      ) : onExperience ? (
        <CheckThis />
      ) : onSpecialities ? (
        <CameFor goals={clientGoals} />
      ) : onSocial && findMe.length === 0 ? (
        <section className="pfa-note" aria-labelledby="pfa-note-t">
          <h2 className="pfa-note__t" id="pfa-note-t">{othersDone ? 'The last empty section' : 'All of it optional'}</h2>
          <p>Nothing here is required. One link, usually Instagram, is enough.</p>
        </section>
      ) : (
        <Stronger />
      )}
    </>
  );
}

/** What is still missing, most useful to a client first. Hidden once there is nothing left. */
function Stronger() {
  const d = useProfileDraft();
  if (!d) return null;
  const words = wordCount(d.bio);
  const identity = profileTabHref('identity');
  const rows: { key: string; label: string; href: string }[] = [];
  if (words < BIO_WORDS_MIN) {
    const left = BIO_WORDS_MIN - words;
    rows.push({ key: 'bio', label: words === 0 ? 'Write a few lines about you' : `Write ${left} more word${left === 1 ? '' : 's'} about you`, href: `${identity}#pf-bio` });
  }
  if (!d.introVideoUrl.trim()) rows.push({ key: 'video', label: 'Add a short intro video', href: `${identity}#pf-video` });
  if (!d.city.trim()) rows.push({ key: 'city', label: 'Add the city you’re based in', href: `${identity}#pf-city` });
  if (!d.instagramUrl) rows.push({ key: 'ig', label: 'Add your Instagram in Social links', href: profileTabHref('social') });
  for (const s of sectionsOf(d)) {
    if (s.filled || s.key === 'identity' || s.key === 'social') continue;
    rows.push({ key: s.key, label: `Add your ${s.label.toLowerCase()}`, href: s.href });
  }
  if (rows.length === 0) return null;

  return (
    <section className="pfa pfa--more" aria-labelledby="pfa-more-t">
      <h2 className="pfa__t" id="pfa-more-t">Make your profile stronger</h2>
      <ul className="pfa-more">
        {rows.map((r) => (
          <li key={r.key}>
            <Link href={r.href} className="pfa-more__r">
              <i aria-hidden="true" />
              <span>{r.label}</span>
              <Chevron size={14} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The Specialities tab's aside: what the trainer's own clients came for, read from the words of their goals
 * (`cameFor`). Only with three or more goals read, so two clients never look like a trend. It says it is a reading.
 */
function CameFor({ goals }: { goals: string[] | null }) {
  const d = useProfileDraft();
  if (!d || !goals) return null;
  const { counts, read } = cameFor(goals);
  if (read < 3 || counts.length === 0) return null;
  const top = counts.slice(0, 4);
  const max = top[0].n;
  const lead = top[0];
  const isFirst = d.specialities[0] === lead.id;
  const listed = d.specialities.includes(lead.id);
  return (
    <section className="pfa pfa--more" aria-labelledby="pfa-came-t">
      <h2 className="pfa__t" id="pfa-came-t">What your clients came for</h2>
      <ul className="pfa-came">
        {top.map((c, i) => (
          <li key={c.id}>
            <span>{c.label}</span>
            <i aria-hidden="true"><i style={{ width: `${(c.n / max) * 100}%` }} className={i === 0 ? 'is-top' : undefined} /></i>
            <b className="tnum">{c.n}</b>
          </li>
        ))}
      </ul>
      <p className="pfa-chk">
        Most of your clients came for {lead.label.toLowerCase()}.{' '}
        {isFirst ? 'It already leads your profile.' : listed ? 'If that’s the work you want more of, move it to number 1.' : 'If that’s the work you want more of, add it and put it first.'}
      </p>
      <p className="pfa-came__f">Read from the words of {read} clients’ goals. One goal can count under two.</p>
    </section>
  );
}

/**
 * The Experience tab's aside: does the bio's own "eight years" agree with the start year, and do the places start
 * before the coaching does. Nothing when there is nothing to compare.
 */
function CheckThis() {
  const d = useProfileDraft();
  if (!d) return null;
  const lines: React.ReactNode[] = [];
  const bio = bioCheck(d.bio, d.coachingSince);
  if (bio) {
    lines.push(
      bio.ok ? (
        <>Your About says “{bio.quote}”, and {d.coachingSince} matches.</>
      ) : (
        <>
          Your About says “{bio.quote}”, but starting in {d.coachingSince} makes it {bio.actual}. Change one of them on{' '}
          <Link className="inv-link" href={`${profileTabHref('identity')}#pf-bio`}>Identity</Link> or on the left.
        </>
      ),
    );
  }
  const earliest = Math.min(...d.coachedPlaces.map((p) => p.from ?? Infinity));
  if (d.coachingSince && Number.isFinite(earliest) && earliest < d.coachingSince) {
    lines.push(<>A place on your list starts in {earliest}, before you started coaching in {d.coachingSince}. Fix whichever year is wrong.</>);
  }
  if (lines.length === 0) return null;
  return (
    <section className="pfa pfa--more" aria-labelledby="pfa-chk-t">
      <h2 className="pfa__t" id="pfa-chk-t">Check this</h2>
      {lines.map((l, i) => <p key={i} className="pfa-chk">{l}</p>)}
    </section>
  );
}

/** The Certifications tab's aside: what a client does and doesn't see, and what the screen does not do for you. */
function GoodToKnow() {
  return (
    <section className="pfa pfa--more" aria-labelledby="pfa-gtk-t">
      <h2 className="pfa__t" id="pfa-gtk-t">Good to know</h2>
      <ul className="pfa-gtk">
        <li>Clients see the name of each certificate you show, in your order. The year, expiry and number stay with you.</li>
        <li>Put the one clients will recognise first. In India that’s usually K11, ACE or NASM.</li>
        <li>Turn off <b>Show on profile</b> for one that has lapsed, rather than deleting what you noted about it.</li>
        <li>No reminder is sent before one runs out. This screen flags it while you’re here.</li>
      </ul>
    </section>
  );
}

function CheckDot() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </svg>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
