'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';

import { SavePin } from '@/components/settings/IdentityForm';
import { usePublishDraft } from '@/components/settings/ProfileDraft';
import { Glyph } from '@/components/shell/Icons';
import type { Message } from '@/lib/auth/copy';
import type { JoinPageSummary } from '@/lib/join/api';
import { saveSocialLinks } from '@/lib/profile/actions';
import type { Identity } from '@/lib/profile/api';
import {
  MAX_SOCIAL_LINK,
  looksLikeFacebook,
  looksLikeGoogleListing,
  looksLikeInstagram,
  looksLikeVideo,
  looksLikeWebsite,
  looksLikeYouTubeChannel,
  shortLink,
} from '@/lib/profile/social';
import { Button } from '@/web-components/ui/Button';

type Key = 'instagram' | 'youtube' | 'google' | 'website' | 'facebook';

/**
 * THE SOCIAL LINKS TAB, redrawn from the reference (5 Dec 2026, V61).
 *
 *   · **Social links**: Instagram, a YouTube channel and the Google listing where reviews are, always on screen; a
 *     website and a Facebook page behind *+ Website* and *+ Facebook page*, so the card does not open on five empty
 *     boxes. A link that is set is always drawn.
 *   · **Link back from Instagram**: the join page's address and *Copy link*, for a bio or a WhatsApp status.
 *
 * Instagram and YouTube are canonicalised by the server (`SocialLink.java`, V35), Facebook too (V61); the Google link is
 * kept as pasted, like the map link, because a Maps URL has no single canonical shape. The checks here are loose and
 * only catch the obvious paste — the server's refusal is the authority, and its sentence is shown as it comes.
 *
 * The V61 three are sent only when they changed, so a backend before V61 still takes an Instagram edit.
 */
export function SocialPanel({ initial, join }: { initial: Identity; join: JoinPageSummary | null }) {
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(() => valuesOf(initial));
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [extra, setExtra] = useState<{ website: boolean; facebook: boolean }>({
    website: initial.websiteUrl !== '',
    facebook: initial.facebookUrl !== '',
  });
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const publish = usePublishDraft();

  /* The handles are derived server-side on write, so while a link is being typed there is none to show: the preview
     falls back to the platform's name until the save comes back with `@ravi.trains`. */
  useEffect(() => {
    publish({
      instagramUrl: v.instagram,
      youtubeUrl: v.youtube,
      instagramHandle: v.instagram === saved.instagramUrl ? saved.instagramHandle : null,
      youtubeHandle: v.youtube === saved.youtubeUrl ? saved.youtubeHandle : null,
      googleReviewsUrl: v.google,
      websiteUrl: v.website,
      facebookUrl: v.facebook,
    });
  }, [publish, v, saved]);

  const was = valuesOf(saved);
  const changed = (k: Key) => v[k] !== was[k];
  const dirty = (Object.keys(v) as Key[]).some(changed);

  function set(k: Key, value: string) {
    setV((x) => ({ ...x, [k]: value }));
    if (message) setMessage(null);
  }

  function submit() {
    setMessage(null);
    start(async () => {
      const result = await saveSocialLinks({
        instagramUrl: v.instagram,
        youtubeUrl: v.youtube,
        ...(changed('google') ? { googleReviewsUrl: v.google } : {}),
        ...(changed('website') ? { websiteUrl: v.website } : {}),
        ...(changed('facebook') ? { facebookUrl: v.facebook } : {}),
      });
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      setSaved(result.identity);
      setV(valuesOf(result.identity));
      setTouched({});
      const count = Object.values(valuesOf(result.identity)).filter(Boolean).length;
      setMessage({
        tone: 'ok',
        icon: 'check',
        lead: 'Saved.',
        rest: count === 0 ? 'Your page no longer links anywhere.' : 'Your page links to these now.',
      });
    });
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setMessage({ tone: 'err', icon: 'warn', lead: 'Your browser would not copy.', rest: 'Select the link and copy it by hand.' });
    }
  }

  const problem = (k: Key): string | null => {
    const value = v[k].trim();
    if (!touched[k] || value === '') return null;
    switch (k) {
      case 'instagram':
        if (looksLikeInstagram(value)) return null;
        return /reel|\/p\//i.test(value)
          ? 'That is a link to one post. This field wants your account: @yourname.'
          : 'That doesn’t look like an Instagram profile. Your handle on its own works.';
      case 'youtube':
        if (looksLikeYouTubeChannel(value)) return null;
        return looksLikeVideo(value)
          ? 'That is a link to one video. This field wants your channel; one intro video goes on Identity.'
          : 'That doesn’t look like a YouTube channel. Your handle on its own works.';
      case 'google':
        return looksLikeGoogleListing(value) ? null : 'That isn’t a Google link. Paste the one from Share on your Maps listing.';
      case 'website':
        return looksLikeWebsite(value) ? null : 'That doesn’t look like a web address. It reads like yourname.in.';
      case 'facebook':
        return looksLikeFacebook(value) ? null : 'That doesn’t look like a Facebook page. Paste your page’s link, not a post.';
    }
  };

  const row = (k: Key) => {
    const meta = ROWS[k];
    const err = problem(k);
    const id = `pf-${k}`;
    const removable = k === 'website' || k === 'facebook';
    return (
      <div key={k} className="scx-row">
        <span className={`scx-ic scx-ic--${k}`} aria-hidden="true">{ICON[k]}</span>
        <div className="scx-f">
          <label className="scx-l" htmlFor={id}>
            <b>{meta.label}</b>
            <span> · {meta.why}</span>
          </label>
          <div className="scx-in">
            <input
              className="ctl"
              id={id}
              value={v[k]}
              maxLength={MAX_SOCIAL_LINK}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              inputMode="url"
              placeholder={meta.placeholder}
              disabled={pending}
              aria-invalid={err ? true : undefined}
              aria-describedby={`${id}-h`}
              onBlur={() => setTouched((t) => ({ ...t, [k]: true }))}
              onChange={(e) => set(k, e.target.value)}
            />
            {removable && (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                label={`Remove ${meta.label}`}
                icon={<Glyph size={15}><path d="M6 6l12 12M18 6 6 18" /></Glyph>}
                disabled={pending}
                onClick={() => {
                  set(k, '');
                  if (saved[k === 'website' ? 'websiteUrl' : 'facebookUrl'] === '') setExtra((x) => ({ ...x, [k]: false }));
                }}
              />
            )}
          </div>
          {err ? (
            <p className="fld__e" id={`${id}-h`}>{err}</p>
          ) : (
            <span className="scx-h" id={`${id}-h`}>{meta.hint}</span>
          )}
          <SavedAs url={was[k]} current={v[k]} handle={k === 'instagram' ? saved.instagramHandle : k === 'youtube' ? saved.youtubeHandle : null} />
        </div>
      </div>
    );
  };

  const joinHost = join?.exists ? shortLink(join.url) : '';

  return (
    <form
      className="idx scx"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="idx-card scx-card" aria-labelledby="scx-t">
        <div className="scx-hd">
          <h2 className="idx-card__t" id="scx-t">Social links</h2>
          <p className="idx-card__sub">
            Where a client goes to check you out before they join. All optional. We don’t post anything or count followers.
          </p>
        </div>
        {row('instagram')}
        {row('youtube')}
        {row('google')}
        {extra.website && row('website')}
        {extra.facebook && row('facebook')}
        {(!extra.website || !extra.facebook) && (
          <div className="scx-add">
            <span>Add:</span>
            {!extra.website && (
              <button type="button" className="scx-chip" disabled={pending} onClick={() => setExtra((x) => ({ ...x, website: true }))}>
                + Website
              </button>
            )}
            {!extra.facebook && (
              <button type="button" className="scx-chip" disabled={pending} onClick={() => setExtra((x) => ({ ...x, facebook: true }))}>
                + Facebook page
              </button>
            )}
          </div>
        )}
      </section>

      <section className="idx-card scx-back" aria-labelledby="scx-back-t">
        <span className="scx-back__t">
          <h2 className="idx-card__t" id="scx-back-t">Link back from Instagram</h2>
          <p className="idx-card__sub">
            {join?.exists
              ? 'Put your page link in your Instagram bio and WhatsApp status. People who tap it can see this profile and ask to join.'
              : 'Set up your join page first, then put its link in your Instagram bio and WhatsApp status.'}
          </p>
        </span>
        {join?.exists ? (
          <span className="scx-back__a">
            <code className="scx-url">{joinHost}</code>
            <Button variant="primary" size="sm" onClick={() => copy(join.url)}>
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          </span>
        ) : join ? (
          <Link className="btn btn--secondary btn--sm" href="/clients/join-link">Set up join page</Link>
        ) : null}
      </section>

      <SavePin pending={pending} dirty={dirty} message={message} />
    </form>
  );
}

function valuesOf(i: Identity): Record<Key, string> {
  return { instagram: i.instagramUrl, youtube: i.youtubeUrl, google: i.googleReviewsUrl, website: i.websiteUrl, facebook: i.facebookUrl };
}

const ROWS: Record<Key, { label: string; why: string; placeholder: string; hint: string }> = {
  instagram: {
    label: 'Instagram',
    why: 'where most clients look first',
    placeholder: '@yourname',
    hint: 'Your handle, or paste your profile link. We tidy it up.',
  },
  youtube: {
    label: 'YouTube channel',
    why: 'your channel; one intro video goes on Identity',
    placeholder: '@yourchannel',
    hint: 'Your channel handle or link.',
  },
  google: {
    label: 'Google reviews',
    why: 'reviews from real clients carry weight',
    placeholder: 'Paste your Google Maps or business link',
    hint: 'Open Google Maps, find your listing, tap Share, paste the link here.',
  },
  website: {
    label: 'Website',
    why: 'your own site',
    placeholder: 'yourname.in',
    hint: 'The address as you would type it. We add https:// if it is missing.',
  },
  facebook: {
    label: 'Facebook page',
    why: 'for clients who look there',
    placeholder: 'facebook.com/yourpage',
    hint: 'Your page’s name or link, not a post.',
  },
};

function SavedAs({ url, handle, current }: { url: string; handle: string | null; current: string }) {
  if (!url || url !== current) return null;
  return (
    <p className="soc__on">
      <span aria-hidden="true">✓</span> On your page:{' '}
      <a href={url} target="_blank" rel="noreferrer noopener">
        {handle ?? shortLink(url)}
        <span className="vh"> (opens in a new tab)</span>
      </a>
    </p>
  );
}

const ICON: Record<Key, React.ReactNode> = {
  instagram: (
    <Glyph size={16}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="3.8" />
      <circle cx="17" cy="7" r=".6" fill="currentColor" />
    </Glyph>
  ),
  youtube: (
    <Glyph size={16}>
      <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
      <path d="M10 9.5v5l4.5-2.5z" fill="currentColor" />
    </Glyph>
  ),
  google: (
    <Glyph size={16}>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </Glyph>
  ),
  website: (
    <Glyph size={16}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" />
    </Glyph>
  ),
  facebook: (
    <Glyph size={16}>
      <path d="M14.5 8H16V4.8h-2.2C11.3 4.8 10 6.3 10 8.7V11H8v3.2h2V20h3.3v-5.8h2.3l.4-3.2h-2.7V9.1c0-.7.4-1.1 1.2-1.1z" />
    </Glyph>
  ),
};
