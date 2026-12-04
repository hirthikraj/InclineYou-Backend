import Link from 'next/link';

import type { JoinCardWire } from '@/lib/join/types';
import { CERTIFICATIONS, SPECIALITIES, labelFor, labelList } from '@/lib/setup/options';
import { experienceLine, withSentence, yearsOf } from '@/lib/profile/experience';
import { languagesLine } from '@/lib/profile/languages';
import { workLines } from '@/lib/profile/work';
import { Avatar } from '@/web-components/ui/Avatar';
import { JoinForm } from './JoinForm';

/**
 * What `/join/{slug}` says for each answer the server can give (jn-a1).
 *
 * Closed is one page for every reason — off, unknown, gone — and it is kind, because the person reading it followed a link the
 * trainer put up. Open is the trainer's card (the invite's, so a client sees the same person both ways in), the welcome line,
 * and the form.
 */
export function JoinView({ card, slug }: { card: JoinCardWire | null; slug: string }) {
  if (card === null) {
    return (
      <>
        <h2 className="stp__hd" style={{ fontSize: 26 }}>We couldn’t open this just now</h2>
        <p className="stp__sub" style={{ marginTop: 8 }}>Reload the page in a moment.</p>
      </>
    );
  }
  if (card.state !== 'open') {
    return (
      <>
        <h2 className="stp__hd" style={{ fontSize: 26 }}>This page isn’t taking new clients</h2>
        <p className="stp__sub" style={{ marginTop: 8 }}>
          The trainer may have paused new joins, or changed their link. Ask them for the current one.
        </p>
        <p className="inv-aside">
          Already a client? <Link href="/sign-in">Sign in</Link>
        </p>
      </>
    );
  }

  const t = card.trainer;
  const first = t.name.split(' ')[0] || 'the trainer';
  const xp = card.trainerExperience;
  const notes = card.trainerSpecialityNotes;
  const w = card.trainerWork;
  const work = w
    ? workLines({ modes: w.modes, gymName: w.gymName, areas: w.serviceAreas, platform: w.onlinePlatform, anywhere: w.onlineAnywhere, city: card.trainerCity })
    : [];
  const xpLine = xp ? experienceLine({ band: xp.band ?? '', since: xp.showSinceYear ? (xp.coachingSince ?? null) : null, showSince: xp.showSinceYear }) : '';
  return (
    <>
      <div className="inv-who">
        <Avatar name={t.name} id={slug} size="xl" />
        <div className="inv-who__t">
          <h2 className="stp__hd" style={{ fontSize: 26 }}>{t.name}</h2>
          {t.headline && <p className="inv-who__h">{t.headline}</p>}
          {card.trainerCity && <p className="inv-who__h">{card.trainerCity}</p>}
        </div>
      </div>

      {card.welcomeLine && <p className="jn-welcome">{card.welcomeLine}</p>}
      {t.bio && <p className="inv-bio">{t.bio}</p>}

      <dl className="inv-facts">
        {xpLine && (
          <>
            <dt>Coaching</dt>
            <dd>{xpLine}</dd>
          </>
        )}
        {xp?.clientsCoached ? (
          <>
            <dt>Coached</dt>
            <dd>{xp.clientsCoached} client{xp.clientsCoached === 1 ? '' : 's'}</dd>
          </>
        ) : null}
        {xp && xp.places.length > 0 && (
          <>
            <dt>Coached at</dt>
            <dd>
              {xp.places.map((p, i) => (
                <span key={i} className="jn-place">
                  {p.place}
                  {p.role ? `, ${p.role}` : ''}
                  {yearsOf(p) ? ` (${yearsOf(p)})` : ''}
                </span>
              ))}
            </dd>
          </>
        )}
        {xp && xp.experienceWith.length > 0 && (
          <>
            <dt>Most with</dt>
            <dd>{withSentence(xp.experienceWith).replace(/^./, (c) => c.toUpperCase())}</dd>
          </>
        )}
        {t.certifications.length > 0 && (
          <>
            <dt>Certified</dt>
            <dd>{labelList(t.certifications, CERTIFICATIONS, 4)}</dd>
          </>
        )}
        {t.specialities.length > 0 && (
          <>
            <dt>Works on</dt>
            <dd>
              {notes && t.specialities.some((id) => notes[id]) ? (
                t.specialities.map((id) => (
                  <span key={id} className="jn-place">
                    {labelFor(id, SPECIALITIES)}
                    {notes[id] ? <span className="jn-note"> · {notes[id]}</span> : null}
                  </span>
                ))
              ) : (
                labelList(t.specialities, SPECIALITIES, 5)
              )}
            </dd>
          </>
        )}
        {work.length > 0 && (
          <>
            <dt>Coaches</dt>
            <dd>
              {work.map((line) => (
                <span key={line} className="jn-place">{line}</span>
              ))}
            </dd>
          </>
        )}
        {t.languages.length > 0 && (
          <>
            <dt>Speaks</dt>
            <dd>{languagesLine(t.languages, card.trainerLanguageLevels)}</dd>
          </>
        )}
      </dl>

      {xp && xp.highlights.length > 0 && (
        <ul className="jn-hl" aria-label="Highlights">
          {xp.highlights.map((h, i) => <li key={i}>{h}</li>)}
        </ul>
      )}

      {/* Only when the trainer chose *Anyone who opens my page* (V55): the server sends no number otherwise. The chat opens
          in the visitor's own WhatsApp; nothing is sent by this page. */}
      {card.trainerPhone && (
        <p className="inv-links">
          <a href={`https://wa.me/${card.trainerPhone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">
            WhatsApp {first} before you ask
          </a>
        </p>
      )}

      {(t.introVideoId || t.instagramHandle || t.youtubeHandle || card.trainerGoogleReviewsUrl || card.trainerWebsiteUrl || card.trainerFacebookUrl) && (
        <p className="inv-links">
          {t.introVideoId && (
            <a href={`https://www.youtube.com/watch?v=${t.introVideoId}`} target="_blank" rel="noopener noreferrer">
              Watch their intro
            </a>
          )}
          {t.instagramHandle && (
            <a href={`https://www.instagram.com/${t.instagramHandle.replace(/^@/, '')}/`} target="_blank" rel="noopener noreferrer">
              Instagram {t.instagramHandle}
            </a>
          )}
          {t.youtubeHandle && (
            <a href={`https://www.youtube.com/${t.youtubeHandle}`} target="_blank" rel="noopener noreferrer">
              YouTube {t.youtubeHandle}
            </a>
          )}
          {card.trainerGoogleReviewsUrl && (
            <a href={card.trainerGoogleReviewsUrl} target="_blank" rel="noopener noreferrer">
              Google reviews
            </a>
          )}
          {card.trainerFacebookUrl && (
            <a href={card.trainerFacebookUrl} target="_blank" rel="noopener noreferrer">
              Facebook
            </a>
          )}
          {card.trainerWebsiteUrl && (
            <a href={card.trainerWebsiteUrl} target="_blank" rel="noopener noreferrer">
              Website
            </a>
          )}
        </p>
      )}

      <JoinForm
        slug={slug}
        trainerFirstName={first}
        questions={card.questions}
        plans={card.plans}
        allowNoPlan={card.allowNoPlan}
        policyVersion={card.policyVersion}
        privacySummary={card.privacySummary}
      />

      <p className="inv-aside">
        Already {first}’s client? <Link href="/sign-in">Sign in</Link>
      </p>
    </>
  );
}
