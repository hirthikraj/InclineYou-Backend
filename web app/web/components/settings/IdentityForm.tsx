'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { usePublishDraft } from '@/components/settings/ProfileDraft';
import type { Message } from '@/lib/auth/copy';
import { saveIdentity } from '@/lib/profile/actions';
import type { Identity } from '@/lib/profile/api';
import {
  BIO_CHARS_WARN_FROM,
  BIO_WORDS_MAX,
  BIO_WORDS_MIN,
  MAX_BIO,
  MAX_CITY,
  MAX_HEADLINE,
  MAX_NAME,
  canonicalVideoId,
  wordCount,
} from '@/lib/profile/identity';
import Link from 'next/link';

import { Check, Copy } from '@/components/shell/Icons';
import { MAX_EMAIL, looksLikeEmail } from '@/lib/account/rules';
import type { JoinPageSummary } from '@/lib/join/api';
import { renameBusiness } from '@/lib/practice/actions';
import { BUSINESS_LIMITS } from '@/lib/practice/types';
import { profileTabHref } from '@/lib/profile/tabs';
import { SPECIALITIES, labelFor } from '@/lib/setup/options';
import { Button } from '@/web-components/ui/Button';
import { ChoiceList } from '@/web-components/ui/ChoiceList';
import { Field, TextField } from '@/web-components/ui/Field';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Tag } from '@/web-components/ui/Tag';

/**
 * IDENTITY — the profile's first tab, and the four fields a CLIENT reads.
 *
 * Setup collects two of them (the name, and the headline beside it) because
 * that flow promises about a minute over eight steps and a 200-word bio inside
 * it is the SURPRISE its pre-flight screen exists to prevent. The other two are
 * only ever asked for here. But this tab edits **all four**, because
 * `AGENTS.md` states the rule and this screen was the first to implement it: *a
 * finished profile is Settings' to edit* — which is exactly why `/setup`
 * redirects a `setupComplete` trainer to `/today`. A Settings screen that could
 * edit half the identity and sent the trainer back into a redirecting flow for
 * the rest would be a dead end wearing a link.
 *
 * ## Three decisions in the fields
 *
 * **The bio's placeholder is a whole example bio, not a description of one.**
 * The brief for this field named the failure precisely — *trainers write nothing
 * or an essay* — and a `placeholder="Tell clients about yourself"` produces both:
 * it says what to type and nothing about how much, so the confident write 400
 * words and everybody else writes none. Seventy words of a real trainer's
 * introduction sets the length, the register and the subject matter in the one
 * place a blank field is actually being read.
 *
 * **The counter reports WORDS until the cap is near, then characters.** The ask
 * is 100-200 words; the enforcement is 1200 characters. A person writes to the
 * first and a column can only promise the second, so the counter says whichever
 * is the useful thing at that moment rather than showing two numbers at once. It
 * is never a warning — under 100 words it reads *"aim for 100-200"*, not
 * *"too short"*, because nothing here is refused for being brief.
 *
 * **The video is a link and stays a link.** No embedded player, no thumbnail
 * fetched from YouTube: this screen writes a profile, and a preview that needed
 * an outbound request would make a settings form depend on somebody else's
 * uptime. What it does show is that the server understood it — the canonical URL
 * comes back on save, and it is a different string from the paste.
 *
 * ## THE PREVIEW IS NO LONGER THIS FILE'S, AND THAT IS THE POINT
 *
 * *How clients see you* was drawn here, inside this form, and it was in the
 * wrong place in both directions. It showed **every other tab's answer** — the
 * experience band, the languages, the specialities, the certificates, the work,
 * the links — while living inside the one tab that edits none of them, so the
 * six tabs whose answers it draws could not see it. And MEASURED at 1536×695 it
 * was the first thing to scroll off the screen: 1046px of content in a 510px
 * window, with the card gone by the time the bio it previews was being typed.
 *
 * It is `ProfileAside` now — in `layout.tsx`, sticky, on all seven tabs. This
 * form's part of the arrangement is one effect: it publishes the name and the
 * headline into `ProfileDraftProvider` as they are typed, which is what keeps
 * the card live. Nothing else on this tab is drawn on the card — the bio and the
 * video are not on it — so nothing else is published.
 *
 * ## And one about the save
 *
 * **One button, not autosave.** A bio that saved as it was typed would store a
 * half-written sentence a few times a minute. The button is disabled only while
 * a save is in flight — never for "nothing changed", which is a dead button the
 * trainer has to guess the reason for. The unsaved marker beside it earns its
 * place now that the tabs are routes: switching tab is a navigation, and a
 * navigation takes unsaved edits with it.
 */
export function IdentityForm({ initial, business, join }: {
  initial: Identity;
  /** The workspace's business, for its name. Null when it could not be read: the field is then not drawn. */
  business?: { name: string; canEdit: boolean } | null;
  join?: JoinPageSummary | null;
}) {
  const [saved, setSaved] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [headline, setHeadline] = useState(initial.headline);
  const [bio, setBio] = useState(initial.bio);
  const [video, setVideo] = useState(initial.introVideoUrl);
  const [city, setCity] = useState(initial.city);
  const [gender, setGender] = useState(initial.gender);
  const [email, setEmail] = useState(initial.email);
  const [numberOnPage, setNumberOnPage] = useState(initial.numberOnPage);
  const [savedBiz, setSavedBiz] = useState(business?.name ?? '');
  const [biz, setBiz] = useState(business?.name ?? '');
  const [message, setMessage] = useState<Message | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const nameInput = useRef<HTMLInputElement>(null);
  const bioInput = useRef<HTMLTextAreaElement>(null);
  const publish = usePublishDraft();

  /* What the preview card draws, as it is typed. From an EFFECT and not from the change handlers: setting state in an
     ancestor from a keystroke handler re-renders this whole subtree synchronously with the keypress. */
  useEffect(() => {
    publish({ name, headline, bio, city, introVideoUrl: video });
  }, [publish, name, headline, bio, city, video]);

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    if (message) setMessage(null);
  };

  const trimmedName = name.trim();
  const words = wordCount(bio);
  const charsLeft = MAX_BIO - bio.length;
  // The saved-as line reads the canonical URL, which only exists after a save — see `canonicalVideoId`.
  const videoId = canonicalVideoId(video) ?? (video === saved.introVideoUrl ? saved.introVideoId : null);
  const bizEditable = !!business?.canEdit;
  const bizDirty = bizEditable && biz.trim() !== savedBiz.trim();
  const emailBroken = email.trim().length > 0 && !looksLikeEmail(email);
  const dirty =
    name !== saved.name ||
    headline !== saved.headline ||
    bio !== saved.bio ||
    video !== saved.introVideoUrl ||
    city !== saved.city ||
    gender !== saved.gender ||
    email !== saved.email ||
    numberOnPage !== saved.numberOnPage ||
    bizDirty;

  const ideas = headlineIdeas(saved, city).filter((h) => h !== headline.trim());

  function submit() {
    if (trimmedName.length === 0) {
      setMessage({
        tone: 'err',
        icon: 'warn',
        lead: 'Your name is the one thing we can’t skip.',
        rest: 'A client receiving an invite has to see who it is from.',
      });
      nameInput.current?.focus();
      return;
    }
    if (bizEditable && !biz.trim()) {
      setMessage({ tone: 'err', icon: 'warn', lead: 'Your business needs a name.', rest: 'Put back the old one, or type the one you trade under.' });
      return;
    }
    setMessage(null);
    start(async () => {
      // The four older fields always; the rest only when changed, so an unchanged key never reaches a backend that
      // predates it (the request binds strictly, and an unknown key would refuse the whole save).
      const result = await saveIdentity({
        name, headline, bio, introVideoUrl: video,
        ...(city !== saved.city ? { city } : {}),
        ...(gender !== saved.gender ? { gender } : {}),
        ...(email !== saved.email ? { email } : {}),
        ...(numberOnPage !== saved.numberOnPage ? { numberOnPage } : {}),
      });
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      // The server canonicalises the video URL and trims the city, so what was typed and what is stored can differ.
      setSaved(result.identity);
      setName(result.identity.name);
      setHeadline(result.identity.headline);
      setBio(result.identity.bio);
      setVideo(result.identity.introVideoUrl);
      setCity(result.identity.city);
      setGender(result.identity.gender);
      setEmail(result.identity.email);
      setNumberOnPage(result.identity.numberOnPage);
      if (bizDirty) {
        // A second record, owner-only: said by name when it is the half that did not land.
        const b = await renameBusiness(biz);
        if (!b.ok) {
          setMessage({ tone: 'err', icon: 'warn', lead: 'Your profile is saved, but the business name isn’t.', rest: b.message });
          return;
        }
        setSavedBiz(b.business.name);
        setBiz(b.business.name);
      }
      setMessage({ tone: 'ok', icon: 'check', lead: 'Saved.', rest: 'This is what a client sees on your page and your invites.' });
    });
  }

  function addLine(starter: string) {
    const base = bio.trimEnd();
    const next = `${base}${base ? '\n\n' : ''}${starter}`.slice(0, MAX_BIO);
    edit(setBio)(next);
    queueMicrotask(() => {
      const el = bioInput.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    });
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setMessage({ tone: 'err', icon: 'warn', lead: 'Your browser would not copy.', rest: 'Select the link and copy it by hand.' });
    }
  }

  const [cc, local] = splitPhone(saved.phone);

  return (
    <form
      className="idx"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {/* ── NAME AND HEADLINE ───────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="idx-name-t">
        <h2 className="idx-card__t" id="idx-name-t">Name and headline</h2>
        <div className="idx-2">
          <TextField
            label="Your name"
            hint="The name your clients know you by. On every invite and receipt."
            id="pf-name"
            ref={nameInput}
            value={name}
            maxLength={MAX_NAME}
            autoComplete="name"
            autoCapitalize="words"
            placeholder="Ravi Kannan"
            disabled={pending}
            onChange={(e) => edit(setName)(e.target.value)}
          />
          {business && (bizEditable ? (
            <TextField
              label="Business name"
              hint="If you trade under a brand. Changing it doesn’t change your link."
              id="pf-biz"
              value={biz}
              maxLength={BUSINESS_LIMITS.name}
              autoComplete="organization"
              placeholder="e.g. HR Strength"
              disabled={pending}
              onChange={(e) => edit(setBiz)(e.target.value)}
            />
          ) : (
            <div className="fld">
              <span className="fld__l">Business name</span>
              <span className="idx-static">{business.name}</span>
              <span className="fld__h">Set by the workspace’s owner.</span>
            </div>
          ))}
        </div>

        <TextField
          label={<span className="idx-lbl">Headline <span className="idx-lbl__n tnum">{headline.length} / {MAX_HEADLINE}</span></span>}
          hint="One line under your name: what you coach and who for. Saying where helps clients nearby find you."
          id="pf-headline"
          value={headline}
          maxLength={MAX_HEADLINE}
          autoComplete="off"
          autoCapitalize="sentences"
          placeholder="Strength & fat-loss coach · Indiranagar"
          disabled={pending}
          onChange={(e) => edit(setHeadline)(e.target.value)}
        />
        {ideas.length > 0 && (
          <div className="idx-try">
            <span>Try:</span>
            {ideas.map((h) => (
              <button key={h} type="button" className="idx-pill" disabled={pending} onClick={() => edit(setHeadline)(h)}>{h}</button>
            ))}
          </div>
        )}

        <div className="idx-2">
          <TextField
            label="City you’re based in"
            hint={<>Areas you cover go in <Link className="inv-link" href={profileTabHref('work')}>Work &amp; hours</Link>.</>}
            id="pf-city"
            value={city}
            maxLength={MAX_CITY}
            autoComplete="address-level2"
            autoCapitalize="words"
            placeholder="e.g. Chennai"
            disabled={pending}
            onChange={(e) => edit(setCity)(e.target.value)}
          />
          <div className="fld">
            <span className="fld__l" id="pf-gender-l">Gender <Optional /></span>
            <Segment label="Gender" mode="single">
              {GENDER_CHOICES.map((g) => (
                <SegmentButton key={g.id} mode="single" pressed={gender === g.id} disabled={pending} onClick={() => edit(setGender)(g.id)}>
                  {g.label}
                </SegmentButton>
              ))}
            </Segment>
            <span className="fld__h">Kept on your account. It isn’t shown on your page.</span>
          </div>
        </div>
      </section>

      {/* ── ABOUT YOU ───────────────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="idx-bio-t">
        <h2 className="idx-card__t" id="idx-bio-t">About you</h2>
        <p className="idx-card__sub">In your own words. Write it the way you’d talk to a new client on day one.</p>
        <Field label="About you" hideLabel id="pf-bio">
          {(a) => (
            <textarea className="ctl pfx-bio" {...a} ref={bioInput} rows={5} value={bio} maxLength={MAX_BIO} disabled={pending}
              placeholder={BIO_PLACEHOLDER} onChange={(e) => edit(setBio)(e.target.value)} />
          )}
        </Field>
        <div className="idx-words">
          <i className="idx-words__bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (words / BIO_WORDS_MAX) * 100)}%` }} className={words >= BIO_WORDS_MIN ? 'is-ok' : undefined} /></i>
          <span className="tnum">
            {bio.length >= BIO_CHARS_WARN_FROM
              ? <>{charsLeft} characters left</>
              : <>{words} {words === 1 ? 'word' : 'words'} · aim for {BIO_WORDS_MIN}–{BIO_WORDS_MAX}</>}
          </span>
        </div>
        <div className="idx-try">
          <span>Add a line about:</span>
          {BIO_STARTERS.map((b) => (
            <button key={b.label} type="button" className="idx-pill" disabled={pending || bio.length >= MAX_BIO - 40} onClick={() => addLine(b.starter)}>
              <span aria-hidden="true">+ </span>{b.label}
            </button>
          ))}
        </div>
      </section>

      {/* ── INTRO VIDEO ─────────────────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="idx-video-t">
        <h2 className="idx-card__t" id="idx-video-t">Intro video <Optional /></h2>
        <div className="idx-video">
          <div className="idx-video__f">
            <p className="idx-card__sub">30–60 seconds, face to the camera: who you help, and what a first session is like.</p>
            <TextField
              label="YouTube link"
              hint="Paste it from the video’s Share button. Unlisted videos work too."
              id="pf-video"
              type="url"
              inputMode="url"
              value={video}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="https://youtu.be/…"
              disabled={pending}
              onChange={(e) => edit(setVideo)(e.target.value)}
            />
          </div>
          {/* No player and no thumbnail: a settings form that fetched from YouTube would depend on its uptime and widen the
              page's CSP. The tile says whether there is a video, and links to it once saved. */}
          <div className={`idx-video__tile${videoId ? ' is-set' : ''}`}>
            <span className="idx-video__play" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" /></svg></span>
            {videoId ? (
              <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noreferrer noopener" className="inv-link">Watch on YouTube</a>
            ) : (
              <span>{video.trim() ? 'Saved when you press Save' : 'No video yet'}</span>
            )}
          </div>
        </div>
      </section>

      {/* ── HOW CLIENTS REACH YOU ───────────────────────────────────────────────────────────────────────────────── */}
      <section className="idx-card" aria-labelledby="idx-reach-t">
        <h2 className="idx-card__t" id="idx-reach-t">How clients reach you</h2>
        <p className="idx-card__sub">Your number is what invites and reminders come from on your side.</p>
        <div className="idx-2">
          <div className="fld">
            <span className="fld__l">WhatsApp number</span>
            <span className="idx-phone">
              <span className="idx-phone__cc">{cc}</span>
              <span className="tnum">{local}</span>
              <Tag tone="ok">Verified</Tag>
            </span>
            <span className="fld__h">The number you sign in with. <Link className="inv-link" href="/settings">Change it in Account</Link>.</span>
          </div>
          <TextField
            label={<>Email <Optional /></>}
            hint={emailBroken ? undefined : 'You sign in with your number, never with this. It is how we reach you outside WhatsApp.'}
            error={emailBroken ? 'That doesn’t look like an email address.' : undefined}
            id="pf-email"
            type="email"
            value={email}
            maxLength={MAX_EMAIL}
            autoComplete="email"
            placeholder="you@example.com"
            disabled={pending}
            onChange={(e) => edit(setEmail)(e.target.value)}
          />
        </div>
        <div className="idx-show">
          <span className="fld__l" id="pf-show-l">Show your number on your page</span>
          <ChoiceList
            name="pf-number"
            label="Show your number on your page"
            value={[numberOnPage ? 'anyone' : 'clients']}
            onChange={([id]) => edit(setNumberOnPage)(id === 'anyone')}
            options={[
              { id: 'anyone', text: <span className="idx-opt"><b>Anyone who opens my page</b><span>New people can WhatsApp you before they ask to join.</span></span> },
              { id: 'clients', text: <span className="idx-opt"><b>Only clients who have joined</b><span>New people use the “Ask to join” button instead. Your clients see it in their app.</span></span> },
            ]}
          />
        </div>
      </section>

      {/* ── YOUR PROFILE LINK ───────────────────────────────────────────────────────────────────────────────────── */}
      {join && (
        <section className="idx-card" aria-labelledby="idx-link-t">
          <h2 className="idx-card__t" id="idx-link-t">Your profile link</h2>
          {join.exists ? (
            <>
              <p className="idx-card__sub">
                Put it in your Instagram bio and WhatsApp status. New clients see your page and ask to join.
                {!join.live && <> It’s off right now: switch on <i>Take new clients</i> in <Link className="inv-link" href="/clients/join-link">Clients → Join link</Link>.</>}
              </p>
              <div className="idx-link">
                <code className="idx-link__v">{join.url}</code>
                <Button size="sm" variant="secondary" icon={copied ? <Check size={14} /> : <Copy size={14} />} onClick={() => copyLink(join.url)}>
                  {copied ? 'Copied' : 'Copy link'}
                </Button>
                <Button size="sm" variant="secondary" href="/clients/join-link">QR code</Button>
              </div>
            </>
          ) : (
            <p className="idx-card__sub">
              You don’t have a link yet. <Link className="inv-link" href="/clients/join-link">Set up your join page</Link> and it shows here.
            </p>
          )}
        </section>
      )}

      <SavePin pending={pending} dirty={dirty} message={message} />
    </form>
  );
}

/** The four genders, with *Prefer not to say* worded as what it does on this screen. */
const GENDER_CHOICES = [
  { id: 'man', label: 'Man' },
  { id: 'woman', label: 'Woman' },
  { id: 'nonbinary', label: 'Non-binary' },
  { id: 'undisclosed', label: 'Don’t say' },
];

/** A line to start from, appended to the bio — the trainer writes the rest. Never a finished sentence about them. */
const BIO_STARTERS = [
  { label: 'Who you help most', starter: 'The people I help most are ' },
  { label: 'What the first month looks like', starter: 'In your first month with me, ' },
  { label: 'A result you’re proud of', starter: 'One result I’m proud of: ' },
];

/**
 * Up to three headlines made from what the profile already says — its specialities, the city typed here and how the
 * trainer works. Only facts the trainer gave; nothing is offered when there is nothing to build from.
 */
function headlineIdeas(p: Identity, city: string): string[] {
  const specs = p.specialities.filter((id) => !id.startsWith('custom:')).map((id) => labelFor(id, SPECIALITIES));
  const where = city.trim() ? ` in ${city.trim()}` : '';
  const out: string[] = [];
  if (specs[0]) out.push(`${specs[0]} coach${where}`);
  if (specs.length >= 2) out.push(`Personal trainer · ${specs[0].toLowerCase()} and ${specs[1].toLowerCase()}`);
  const modes = p.trainingModes.map((m) => MODE_WORD[m]).filter(Boolean);
  if (modes.length >= 2) out.push(`${listWords(modes)} coach`);
  return [...new Set(out)].filter((h) => h.length <= MAX_HEADLINE).slice(0, 3).map((h) => h[0].toUpperCase() + h.slice(1));
}

const MODE_WORD: Record<string, string> = { gym_floor: 'gym', home_visit: 'home', online: 'online' };

function listWords(w: string[]): string {
  return w.length <= 1 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`;
}

/** `+919841055501` → [`+91`, `98410 55501`]. Anything else is shown as stored. */
function splitPhone(phone: string): [string, string] {
  const m = phone.match(/^\+91(\d{5})(\d{5})$/);
  return m ? ['+91', `${m[1]} ${m[2]}`] : ['', phone];
}

/**
 * The save row every profile tab draws.
 *
 * ── THERE IS NO BUTTON UNTIL THERE IS SOMETHING TO SAVE ─────────────────────
 *
 * It used to be always live, and that left the primary with no good answer for
 * being pressed with no edits in hand. Every available answer was bad: write
 * the unchanged values back, which on the Work tab would have flattened a
 * working week nobody touched; answer "Saved." having saved nothing; or print a
 * *Nothing to save* notice, which is a screen explaining a button it drew
 * itself. **Nothing to do is better said by there being nothing to press.**
 *
 * This is NOT the greyed-out primary `NameForm` argues against, and the
 * difference is what the button would have said. In setup, Continue stays live
 * on an incomplete step because pressing it is how a trainer finds out *what is
 * missing* — the click has work to do. Here, with nothing edited, the click has
 * none, and a disabled button would sit there implying otherwise.
 *
 * ── AND THE UNSAVED MARKER IS NOT DECORATION ────────────────────────────────
 *
 * Before the tabs it would have been — the profile was one page with one button
 * and nowhere to go with edits in hand. Now every tab is a route, so
 * *Certifications* is a navigation away from a half-typed bio, and the only
 * honest thing is to say so before the click rather than after it.
 *
 * The preview card is the second reason it earns its place, and it is a NEW
 * one. The card beside the form redraws as the name is typed, which is exactly
 * the arrangement that could read as *already saved* — so the row saying it is
 * not sits under the fields, in the column doing the typing, rather than beside
 * the card that is telling the comfortable half of the story.
 *
 * ── THE 16px ABOVE IT IS THE STACK'S STEP ───────────────────────────────────
 *
 * It was 4. That was right while every field above carried its own 18px
 * `marginTop` and the row was a footnote to the last of them; with the fields
 * in one `FormGroup` at 16, a 4px gap made the save row look like part of the
 * video field. Both branches carry it, or the row jumps 12px the moment the
 * first character is typed.
 */
export function SaveRow({
  pending,
  dirty,
  note,
  unsaved,
}: {
  pending: boolean;
  dirty: boolean;
  /** What is at stake, when nothing is unsaved. Omit it where the card already says it: an empty row draws nothing. */
  note?: string;
  /**
   * Replaces the default *Unsaved changes* line. One caller passes it: the Work
   * & hours tab, whose single Save writes two different records, so the line
   * says which of them this press is about to touch.
   */
  unsaved?: React.ReactNode;
}) {
  // Kept while a write is in flight even though `dirty` has usually gone false
  // by then — the row must not vanish out from under the "Saving…" it is showing.
  if (!dirty && !pending) {
    if (!note) return null;
    return (
      <p className="small" style={{ marginTop: 16 }}>
        {note}
      </p>
    );
  }

  return (
    /* A class, not an inline style (22 Nov 2026, AGENTS trap 2): the inline flex-wrap outranked every rule, so the pinned
       bar could not become one row on a phone. `.svrow` in app.css. */
    <div className="svrow">
      <Button variant="primary" size="lg" type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Save'}
      </Button>
      {!pending ? (
        <span className="small svrow__t">
          {unsaved ?? (
            <>
              <b style={{ color: 'var(--tx-warn)' }}>Unsaved changes.</b> Switching tab loses them.
            </>
          )}
        </span>
      ) : null}
    </div>
  );
}

/** The same inline marker `PackSheet` and the setup name step use. */
/**
 * A save bar that is always in reach. On Work & hours the Save row was at the very end of a 1,570px page (2,900px on a phone),
 * so a trainer who changed a day saw neither Save nor any sign that something was unsaved until they scrolled to the end — and
 * a confirmation that lands there lands off-screen. This sticks to the foot of the scroller while there is anything to say
 * (unsaved, saving, or a result) and draws nothing at rest, so the resting page has no row to be orphaned.
 */
export function SavePin({
  pending,
  dirty,
  message,
  unsaved,
}: {
  pending: boolean;
  dirty: boolean;
  message: Message | null;
  unsaved?: React.ReactNode;
}) {
  /* AT REST AFTER A SAVE, IT STOPS FOLLOWING YOU (22 Nov 2026). Sticky is right while there is a Save to press; once the
     write has landed the bar held only "Saved." — in a box still sized for the button, drifting over the content on every
     scroll. So: sticky only while dirty or saving; a result on a clean form sits in the flow as one compact line; and a
     success fades after a few seconds, while an error stays until the trainer acts on it. The hide is keyed on the
     message object, so the next save's confirmation shows again (render-time reset, AGENTS trap 21). */
  const [hiddenFor, setHiddenFor] = useState<Message | null>(null);
  const resting = !dirty && !pending;
  const success = message?.tone === 'ok';
  useEffect(() => {
    if (!resting || !success || !message) return;
    const t = window.setTimeout(() => setHiddenFor(message), 4500);
    return () => window.clearTimeout(t);
  }, [resting, success, message]);

  const shown = message && hiddenFor !== message ? message : null;
  if (resting && !shown) return null;
  return (
    <div className={`pfx-pin${resting ? ' pfx-pin--done' : ''}`}>
      {shown ? <MessageSlot message={shown} /> : null}
      {dirty || pending ? <SaveRow pending={pending} dirty={dirty} unsaved={unsaved} /> : null}
    </div>
  );
}

function Optional() {
  return <span style={{ fontWeight: 400, color: 'var(--tx-ink-3)' }}>optional</span>;
}

/**
 * A whole bio, not a description of one — see the note at the top of this file.
 *
 * Seventy-odd words, first person, specific about the city and the schedule and
 * unshowy about the credential, because that is the register the field wants and
 * an abstract instruction cannot demonstrate it.
 */
const BIO_PLACEHOLDER = `Twelve years on the gym floor in Bengaluru, most of it with people who had never picked up a barbell before. I coach strength and fat loss — three sessions a week, progressive overload, nothing exotic. Mornings at a gym in Indiranagar, and online through the rest of the day. If you want a plan you can actually keep to in a working week, we will get on.`;
