import { SUPPORT_WHATSAPP_NUMBER } from '@/lib/auth/policy';
import { Logo } from '@/web-components/ui/Logo';
import { IconDumbbell, IconUser, IconWallet } from './Icons';
import { ThemeToggle } from './ThemeToggle';

/** The three steps of the way in. `/sign-in` is 0, `/sign-in/verify` is 1; nobody stays on "You're in" to see it. */
const STEPS = ['Number', 'Code', 'You\u2019re in'] as const;

const FEATURES: { icon: 'dumbbell' | 'wallet' | 'user' | 'phone'; text: string }[] = [
  { icon: 'dumbbell', text: 'Plans, sets and progress for every client' },
  { icon: 'wallet', text: 'Packs, payments and who owes what' },
  { icon: 'user', text: 'Clients see their own plan in a portal' },
];

const FEATURE_ICON = {
  dumbbell: <IconDumbbell size={15} />,
  wallet: <IconWallet size={15} />,
  user: <IconUser size={15} />,
  phone: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="7" y="3" width="10" height="18" rx="2.2" />
      <path d="M11 17.5h2" />
    </svg>
  ),
};

/** The lead with one word in the accent — the last by default (EVERY SESSION. EVERY **NUMBER.**), or the one named. */
function accentLast(lead: string, word?: string) {
  if (word) {
    const at = lead.toLowerCase().indexOf(word.toLowerCase());
    if (at >= 0) {
      return (
        <>
          {lead.slice(0, at)}
          <span className="asx__hi">{lead.slice(at, at + word.length)}</span>
          {lead.slice(at + word.length)}
        </>
      );
    }
  }
  const i = lead.trimEnd().lastIndexOf(' ');
  if (i < 0) return <span className="asx__hi">{lead}</span>;
  return (
    <>
      {lead.slice(0, i + 1)}
      <span className="asx__hi">{lead.slice(i + 1)}</span>
    </>
  );
}

/**
 * The canvas every sign-in screen sits on — §04's `.authwrap`.
 *
 * One dark ground, ruled and lit the way inclineyou.com is, with the form
 * centred on it as a card. No half carries controls and no half is brand; there
 * is one column, and the brand is what it is standing on.
 *
 * ── WHO IS SIGNING IN IS NOT KNOWN ON THE TWO BUSIEST SCREENS ───────────────
 *
 * `/sign-in` and `/sign-in/verify` are drawn BEFORE anybody's role is resolved.
 * `destinationFor` runs on the VERIFY response — a client and a trainer type
 * their number into the same field and read the same plate on the way in, and
 * `personaFor` only tells them apart afterwards. The first draft of this shell
 * had the eyebrow default to *Trainer console* and the headline to *Two books.
 * One login.*, which is a fact about a trainer's account — their own training
 * kept apart from their clients' — and a client has no second book to make
 * sense of it with.
 *
 * So **the defaults below are audience-neutral and must stay that way.** The
 * four screens that DO know who is reading (`/role` and `/unattached` are
 * client-only, `/setup/done` is trainer-only, `/new` is either) pass their own.
 *
 * ── WHY `lead` IS REQUIRED ──────────────────────────────────────────────────
 *
 * It is set in caps at up to 40px, which a full sentence does not survive, and
 * every call-site's `quote` is a sentence. Required, the compiler asks for the
 * short line instead of silently blowing one up.
 *
 * ── THE ORDER OF THE CHILDREN IS LOAD-BEARING ───────────────────────────────
 *
 * §04 staggers `.authwrap__in > *` by `:nth-child`. Four children exactly:
 * lockup, headline block, card, foot. A fifth sibling added here inherits the
 * last delay rather than going undrawn, which is the failure worth having.
 */
export function AuthShell({
  eyebrow = 'Coaching, written down',
  lead = 'Every session. Every number.',
  quote = 'The plan, the sets and the payments — in one place both of you can see.',
  split = false,
  step,
  accent,
  features,
  children,
}: {
  /** The sign-in family's plate (5 Dec 2026, from the reference): the brand on a dark half, the form on the other.
      The invite, join and setup screens keep the single column. */
  split?: boolean;
  /** Which of Number · Code · You're in to light, on the split plate. Omitted draws no steps. */
  step?: 0 | 1 | 2;
  /** The word of `lead` to set in lime; the last one when omitted. */
  accent?: string;
  /** The three lines under the quote, on a screen with steps; the product's own three when omitted. */
  features?: { icon: 'dumbbell' | 'wallet' | 'user' | 'phone'; text: string }[];
  /** The mono, tracked-out microlabel over the headline. Never names a role
      unless the screen knows which role is reading it. */
  eyebrow?: string;
  /** Two to five words, set in caps. Not a sentence. */
  lead?: string;
  /** The sentence under the card. `null` draws none — `/setup/done`, where it repeated the card (22 Nov 2026). */
  quote?: string | null;
  children: React.ReactNode;
}) {
  if (split) {
    const support = SUPPORT_WHATSAPP_NUMBER;
    return (
      <div className="app app--noshell">
        <div className="asx">
          <div className="asx__theme"><ThemeToggle /></div>
          {/* Pinned dark like the old canvas; the form's half keeps the document's theme, which is the app's. */}
          <aside className="asx__brand" data-theme="dark">
            <Logo cap={19} />
            <div className="asx__say">
              <span className="asx__k">{eyebrow}</span>
              <p className="asx__lead">{accentLast(lead, accent)}</p>
              {quote ? <p className="asx__quote">{quote}</p> : null}
              {/* The product in three lines, on the two screens everybody passes; a paused or removed client's own
                  screen keeps to its own sentence. */}
              {step != null ? (
                <ul className="asx__feats">
                  {(features ?? FEATURES).map((f) => (
                    <li key={f.text}><span>{FEATURE_ICON[f.icon]}</span>{f.text}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            <p className="asx__by">The app for personal trainers and the people they coach</p>
          </aside>
          <main className="asx__main">
            <div className="asx__col">
              <div className="asx__mlogo"><Logo cap={17} /></div>
              {step != null ? (
                <ol className="asx__steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
                  {STEPS.map((t, i) => (
                    <li key={t} data-s={i < step ? 'done' : i === step ? 'now' : undefined} aria-current={i === step ? 'step' : undefined}>
                      <i />
                      {t}
                    </li>
                  ))}
                </ol>
              ) : null}
              <div className="authwrap__card asx__card">{children}</div>
              {support ? (
                <p className="asx__help">
                  Trouble signing in?{' '}
                  <a href={`https://wa.me/${support}`} target="_blank" rel="noreferrer">Message us on WhatsApp</a>
                </p>
              ) : null}
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="app app--noshell">
      {/* `data-theme` is on the CANVAS and not on the card inside it: §01's
          palettes are attribute-scoped, so this pins the ground to the brand's
          dark while the card keeps whatever theme the document is in — which is
          the theme of the application it is about to open. */}
      <div className="authwrap" data-theme="dark">
        <div className="authwrap__in">
          <Logo cap={19} />
          <div className="authwrap__say">
            <span className="authwrap__k">{eyebrow}</span>
            <p className="authwrap__lead">{lead}</p>
          </div>
          <div className="authwrap__card">{children}</div>
          <div className="authwrap__foot">
            {quote ? <p className="authwrap__quote">{quote}</p> : null}
            <p className="authwrap__by">
              The app for personal trainers <b>and the people they coach</b>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
