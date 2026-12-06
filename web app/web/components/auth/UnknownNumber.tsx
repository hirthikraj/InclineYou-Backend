'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { abandonPending, claimTrainer, signOut } from '@/lib/auth/actions';
import { SETUP_STEPS } from '@/lib/setup/steps';
import { waSendUrl } from '@/lib/text/whatsapp-link';
import { IconCheck, IconDumbbell, IconLock, IconUser, IconWarn, IconWhatsApp } from './Icons';
import { Button } from '@/web-components/ui/Button';

/**
 * Frame 3a · we don't know this number yet.
 *
 * ── THE LIKELIEST FIRST LAUNCH IN THE WHOLE PRODUCT ──────────────────────────
 *
 * Trainers create clients, so the most probable first experience anyone has is a
 * client opening the app, typing their number, and the system having never seen
 * it — because their trainer has not added them yet, or added a different number.
 * Without this screen they are at a spinner, and the mobile spec calls that "the
 * single most common way a coaching app loses a client on day one".
 *
 * ── TWO EXITS, AND NEITHER IS A DEAD END ─────────────────────────────────────
 *
 * One creates a trainer account. The other says, truthfully, that the fix is not
 * on this screen — their trainer adds them, and nothing here can. A screen with
 * one exit would be a screen that guesses, and guessing wrong in the trainer
 * direction hands a coaching workspace to somebody who wanted to be a client.
 *
 * ── AND IT APPEARS AFTER THE CODE, NEVER BEFORE ──────────────────────────────
 *
 * Answering "is this number known?" before somebody has proved they own it hands
 * anybody the customer list, one number at a time. So the screen costs a
 * verification to reach, and the note at the bottom says so rather than leaving
 * it to be inferred.
 *
 * ── THIS IS WHERE A TRAINER ACCOUNT IS CREATED — NOT AT SIGN-IN ──────────────
 *
 * Verifying used to mint one for any number that passed, which quietly handed a
 * workspace to every client who tried the app before their trainer got round to
 * it. `claimTrainer` is called from exactly here, which is why the third element
 * on the screen — *typed it wrong?* — matters: one wrong digit produces this
 * screen and looks exactly like being a new user.
 */
export function UnknownNumber({
  phone,
  policyVersion,
}: {
  phone: string | null;
  /** The privacy notice in force, which pressing "Open my trainer account" accepts. */
  policyVersion: string;
}) {
  const router = useRouter();
  /* A CHOICE, THEN AN ACT (5 Dec 2026, from the reference). The two exits were buttons and the first one created an
     account on a single press — on the screen a typo lands people on. Now they are two radios: picking one says what
     happens next, and only the trainer's own button below creates anything. */
  const [who, setWho] = useState<'trainer' | 'client' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function beTrainer() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await claimTrainer();
      if (result.ok) {
        router.push(result.next);
        return;
      }
      setError(result.message);
    });
  }

  function differentNumber() {
    if (pending) return;
    startTransition(async () => {
      await abandonPending();
      router.push('/sign-in');
    });
  }

  return (
    <>
      <div className="unk__who">
        <span className="tag tag--ok unk__ok"><IconCheck size={12} />Code confirmed</span>
        {phone ? <b className="asx__num">{phone}</b> : null}
        <button type="button" className="unk__lnk" onClick={differentNumber} disabled={pending}>
          Not my number
        </button>
      </div>

      <header>
        <h2 className="stp__hd" id="unk-h">This number is new to InclineYou</h2>
        <p className="stp__sub" style={{ marginTop: 8 }}>Which one are you?</p>
      </header>

      <div className="unk__opts" role="radiogroup" aria-labelledby="unk-h">
        <Option
          on={who === 'trainer'}
          icon={<IconDumbbell size={18} />}
          title="I’m a trainer"
          body="I coach clients and want my own account"
          onPick={() => setWho('trainer')}
          disabled={pending}
        />
        <Option
          on={who === 'client'}
          icon={<IconUser size={18} />}
          title="I train with a trainer"
          body="My trainer uses InclineYou, or will"
          onPick={() => setWho('client')}
          disabled={pending}
        />
      </div>

      {who === 'trainer' ? (
        <div className="unk__next">
          {/* Pressing it IS the acceptance (`POST /v1/trainers` carries the version), so it says so above the button. */}
          <p className="small">
            {/* Derived from SETUP_STEPS, so the promise cannot drift from the flow. */}
            Setup takes about a minute, {SETUP_STEPS.length} questions. Opening an account means you accept our privacy
            notice (version {policyVersion}).
          </p>
          <Button variant="primary" size="lg" wide onClick={beTrainer} disabled={pending}>
            {pending ? 'Setting that up…' : 'Open my trainer account'}
          </Button>
          <div aria-live="polite">
            {error ? (
              <div className="msg msg--err" style={{ marginTop: 10 }}>
                <IconWarn size={15} />
                <span>{error}</span>
              </div>
            ) : null}
          </div>
        </div>
      ) : who === 'client' ? (
        <ClientHow phone={phone} />
      ) : null}

      {/* One wrong digit lands somebody here and looks exactly like being new, so the cause is named before either
          choice is made: a client who picks "trainer" to get past a typo has made an account they did not want. */}
      <div className="unk__warn">
        <span aria-hidden="true">!</span>
        <p>
          Have an account already? You may have signed up with another number. One wrong digit is the usual cause.{' '}
          <button type="button" className="unk__lnk" onClick={differentNumber} disabled={pending}>
            Try a different number
          </button>
        </p>
      </div>

      <p className="unk__trust">
        <IconLock size={14} />
        <span>We only ask this after the code, so nobody can check which numbers use InclineYou.</span>
      </p>

      {/* The token here is a 15-minute pending one, so signing out only clears the sitting. A form posting the server
          action, so it works before hydration too. */}
      <form action={signOut} className="unk__out">
        <button type="submit" className="unk__lnk" disabled={pending}>Sign out</button>
      </form>
    </>
  );
}

/** One of the two answers: a radio drawn as a card. */
function Option({
  on,
  icon,
  title,
  body,
  onPick,
  disabled,
}: {
  on: boolean;
  icon: React.ReactNode;
  title: string;
  body: string;
  onPick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      className="unk__opt"
      data-on={on || undefined}
      onClick={onPick}
      disabled={disabled}
    >
      <span className="unk__ic">{icon}</span>
      <span className="unk__tx">
        <b>{title}</b>
        <span>{body}</span>
      </span>
      <span className="unk__radio" aria-hidden="true" />
    </button>
  );
}

/**
 * "I train with a trainer" — the fix is not on this screen, so the screen says how it happens and hands over the one
 * message that starts it (5 Dec 2026, from the reference).
 *
 * The steps are the invite as built: the trainer adds the number, sends the personal link from their own WhatsApp,
 * and the link's page asks for a date of birth and one code to that number. The reference's "no new code needed" is
 * not true of it, so it is not said.
 *
 * The button is a `wa.me` link with the text and no number — we do not know the trainer's — so WhatsApp opens on its
 * contact picker with the message filled in. Nothing is sent until the person sends it.
 */
function ClientHow({ phone }: { phone: string | null }) {
  const text = `Hi! I’d like to track my training with you on InclineYou.${phone ? ` My number is ${phone}.` : ''} Could you add me?`;
  /* The number never breaks across lines on screen; the message sent keeps ordinary spaces. */
  const shown = phone ? text.replace(phone, phone.replace(/ /g, '\u00a0')) : text;
  return (
    <div className="unk__next unk__how" role="region" aria-label="How your trainer adds you">
      <b>Your trainer adds you. Here&rsquo;s how it works:</b>
      <ol className="unk__steps">
        <li data-now>
          <i>1</i>
          <span>
            <b>Ask your trainer to add you</b>
            <span>They add you with this number{phone ? <>: <b className="unk__nb">{phone}</b></> : null}.</span>
          </span>
        </li>
        <li>
          <i>2</i>
          <span>
            <b>You get a WhatsApp invite</b>
            <span>From your trainer, with a link to your portal.</span>
          </span>
        </li>
        <li>
          <i>3</i>
          <span>
            <b>Open the link and you&rsquo;re in</b>
            <span>Your date of birth and one code, then your plan, sessions and progress are there.</span>
          </span>
        </li>
      </ol>
      <div className="unk__chat">
        <p className="unk__bubble">{shown}</p>
        <small>Ready to send to your trainer</small>
      </div>
      <a className="unk__wa" href={waSendUrl(null, text)} target="_blank" rel="noreferrer">
        <IconWhatsApp size={18} />
        Message my trainer on WhatsApp
      </a>
      <p className="small unk__fine">
        Already have an invite link? Open it from your trainer&rsquo;s WhatsApp message. Nothing was created just now.
      </p>
    </div>
  );
}
