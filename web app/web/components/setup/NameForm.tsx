'use client';

import { useRef, useState } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { finishFromName, saveName } from '@/lib/setup/actions';
import { SETUP_PARTS } from '@/lib/setup/parts';
import { GENDERS, initialsOf, type Gender } from '@/lib/setup/options';
import { avatarToken } from '@/lib/today/time';
import type { SetupState } from '@/lib/setup/steps';
import { SetupFrame } from './SetupFrame';
import { useStepAction } from './useStepAction';

/** Lines to start the headline from, tapped in whole; nothing in them is anybody's real detail. */
const HEADLINE_STARTS = [
  'Strength & fat-loss coach',
  'Personal trainer · gym, home and online',
  'Helping beginners get strong',
];

/** Long enough for a full South Indian name, short enough to fit an invite line. */
const MAX_NAME = 60;

/**
 * `TrainerService.MAX_HEADLINE`. One line beside an avatar at every width the
 * two halves draw — the example, "Strength & fat-loss coach · Indiranagar", is
 * 39 of it.
 */
const MAX_HEADLINE = 80;

/**
 * Frame 5a · `/setup/name` — the only answer that cannot be skipped.
 *
 * **Two fields now — the name, and V33's headline under it.** The headline is
 * *optional inside the one mandatory step*, which is the whole reason it is here
 * rather than in a ninth step: the flow promises about a minute over eight steps
 * and its pre-flight screen exists because the most-named onboarding complaint
 * in the teardown was SURPRISE, not length. A second field on a step already
 * being paid for costs nothing; a ninth row on the rail is a broken promise. The
 * other two identity fields — a 200-word bio and an intro video — would be that
 * broken promise, so they are Settings' (`/settings/profile`).
 *
 * **The preview earns its place, and now it previews something.** Profile photos
 * are not built yet — there is no image store in the backend at all — so the
 * initials still do an avatar's work, derived live and shown back. With the
 * headline beside them the card stops being a spelling check and becomes the
 * thing itself: this is the trainer card a client sees on an invite, drawn from
 * what is in the two fields right now. It shows what the answers are *for*
 * rather than just collecting them.
 *
 * **And the validation names the reason, not the rule.** When it is empty the
 * message is *"your name is the one thing we can't skip"* — because a client
 * receiving an invite has to see who it is from. Not "required", not an
 * asterisk, and **no red outline before the field has been left**: NN/g's second
 * and first hostile patterns respectively.
 *
 * **Continue is not disabled while the field is empty, and that is the fix to a
 * dead end.** It was — which meant a trainer who landed here and pressed the one
 * primary button on the screen got nothing at all: no movement, no message, no
 * reason, because the message was only wired to blur. A greyed-out primary with
 * nothing beside it explaining itself is the "broken button" `app.css` already
 * names twice, and it was standing on the one step with no Skip. So the click
 * fires, the sentence appears, and **focus goes to the field** — because on a
 * phone the dock is at the bottom of the screen and the message it just produced
 * is above the fold behind it.
 */
/* REDESIGNED 5 Dec 2026 from the reference: the step in `SetupFrame` (six parts across the top, Back and the primary
   across the bottom), the fields on the left and "your page, live" on the right — the card a client sees, and the
   name as an invite shows it. The rules above are unchanged: name and gender both required, Continue never dead,
   focus taken to what is missing. The reference's photo card is left out (there is no image store), and its gender
   row says "optional", which this step is not. */
export function NameForm({ state }: { state: SetupState }) {
  const { run, pending, message, setMessage } = useStepAction();
  const [name, setName] = useState(state.name);
  const [headline, setHeadline] = useState(state.headline);
  const [gender, setGender] = useState<Gender | null>(state.gender);
  const [touched, setTouched] = useState(false);
  /* Set by a submit with no gender picked; cleared by picking one. Its own state — not the shared step `message` —
     so it can be drawn UNDER THE CHIPS it is about (22 Nov 2026): in the shared slot it sat ~330px below them,
     between the preview card and the footnote, wider than the column. */
  const [genderErr, setGenderErr] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chips = useRef<HTMLDivElement>(null);

  const trimmed = name.trim();
  const empty = trimmed.length === 0;
  // Never on the first keystroke — an error that appears while you are still
  // typing your own name is an accusation.
  const showError = touched && empty;
  /* The gender chips get NO equivalent of `showError`. Blur is what makes a
     text field's error honest — you left it, so you are done with it — and a
     chip row has no blur that means that: tabbing from the last chip to
     Continue would fire it on somebody on their way to answer. The row is
     checked on submit only, and the message says which half is missing. */
  const missingGender = gender === null;
  const complete = !empty && !missingGender;
  const initials = initialsOf(name);

  /** Both halves, in the order the eye meets them. */
  function check(): boolean {
    if (empty) {
      setTouched(true);
      // The message is at the top of a screen whose dock is at the bottom of it.
      // Moving focus takes the trainer to what the message is about rather than
      // leaving them looking at the button that appeared not to work.
      input.current?.focus();
      return false;
    }
    if (missingGender) {
      setGenderErr(true);
      // Same move as the name: take them to the row the message is about.
      chips.current?.querySelector<HTMLButtonElement>('button')?.focus();
      return false;
    }
    return true;
  }

  function submit() {
    if (!check()) return;
    run(() => saveName(trimmed, headline, gender));
  }

  /* The name step's own *Skip to home*, and the reason it is a different action
     from every other step's: here the answer is on the SCREEN and not on the
     account yet. `finishFromName` writes it and stamps the flow in one call —
     see the action for why that is not two calls from here. */
  function skipHome() {
    if (!check()) return;
    run(() => finishFromName(trimmed, headline, gender));
  }

  const cta = empty ? 'Add your name to continue' : missingGender ? 'Pick one to continue' : 'Continue';
  const part = SETUP_PARTS[0];

  return (
    <SetupFrame
      current="name"
      state={state}
      out={
        /* Always drawn; pressed with an answer missing it does what Continue does — says which, and goes there. */
        <button type="button" className="stf__later" onClick={skipHome} disabled={pending}>
          Finish later
        </button>
      }
      foot={
        <>
          <button type="button" className="stf__back" disabled>
            Back
          </button>
          <span className="stf__note">Only your name and how clients see you are required.</span>
          <button
            type="submit"
            form="name-form"
            className="stf__go"
            data-ready={complete || undefined}
            disabled={pending}
          >
            {pending ? 'Saving…' : cta}
          </button>
        </>
      }
    >
      <div className="stn">
        <form
          id="name-form"
          className="stn__form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <p className="stn__k">Step 1 of {SETUP_PARTS.length} · {part.title}</p>
          <h1 className="stn__h">What should clients call you?</h1>
          <p className="stn__sub">This name goes on every invite, reminder and receipt you send.</p>

          <div className={`fld${showError ? ' fld--err' : ''} stn__fld`}>
            <label className="fld__l" htmlFor="nm">Your name</label>
            <input
              className="ctl stn__in"
              id="nm"
              ref={input}
              value={name}
              maxLength={MAX_NAME}
              autoFocus
              autoComplete="name"
              autoCapitalize="words"
              autoCorrect="off"
              placeholder="e.g. Ravi Kannan"
              disabled={pending}
              aria-invalid={showError ? true : undefined}
              aria-describedby="nm-h"
              onBlur={() => setTouched(true)}
              onChange={(e) => {
                setName(e.target.value);
                if (touched && e.target.value.trim().length > 0) setTouched(false);
                if (message) setMessage(null);
              }}
            />
            <span className="fld__h" id="nm-h" aria-live="polite">
              {showError ? (
                <span className="fld__e">
                  <b>Your name is the one thing we can’t skip.</b> A client receiving an invite has to see who it is from.
                </span>
              ) : (
                'The name your clients already know you by.'
              )}
            </span>
          </div>

          <div className="stn__grp">
            <p className="stn__l" id="gd-l">You are</p>
            <p className="stn__hint">
              Many clients, women especially, look for a trainer of a certain gender. Clients filter on it;
              &ldquo;Prefer not to say&rdquo; is a real answer and is stored as one.
            </p>
            <div
              className="stn__seg"
              role="radiogroup"
              aria-labelledby="gd-l"
              aria-describedby="gd-msg"
              aria-invalid={genderErr || undefined}
              ref={chips}
            >
              {GENDERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={gender === option.id}
                  disabled={pending}
                  onClick={() => {
                    setGender(option.id as Gender);
                    setGenderErr(false);
                    if (message) setMessage(null);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div id="gd-msg" aria-live="polite">
              {genderErr && (
                <p className="fld__e stp__err">
                  <b>Pick one.</b> “Prefer not to say” is a real answer — it is stored as one, so we stop asking.
                </p>
              )}
            </div>
          </div>

          <div className="fld stn__fld">
            <label className="fld__l stn__lrow" htmlFor="hl">
              <span>One line about you <span className="stn__opt">optional</span></span>
              <span className="stn__count tnum" aria-hidden="true">{headline.length}/{MAX_HEADLINE}</span>
            </label>
            <input
              className="ctl stn__in"
              id="hl"
              value={headline}
              maxLength={MAX_HEADLINE}
              autoComplete="off"
              autoCapitalize="sentences"
              placeholder="What you coach, and where"
              disabled={pending}
              aria-describedby="hl-h"
              onChange={(e) => {
                setHeadline(e.target.value);
                if (message) setMessage(null);
              }}
            />
            <div className="stn__starts" id="hl-h">
              <span>Tap one to start:</span>
              {HEADLINE_STARTS.map((line) => (
                <button key={line} type="button" disabled={pending} onClick={() => setHeadline(line)}>
                  {line}
                </button>
              ))}
            </div>
          </div>

          <MessageSlot message={message} />
        </form>

        <Preview name={trimmed} headline={headline.trim()} initials={initials} />
      </div>
    </SetupFrame>
  );
}

/** "Your page, live": the card a client sees, and the name as an invite carries it, drawn from the fields as typed. */
function Preview({ name, headline, initials }: { name: string; headline: string; initials: string }) {
  return (
    <aside className="stn__side" aria-label="Your page, as it fills in">
      <p className="stn__live"><i aria-hidden="true" />Your page, live</p>
      <div className="stn__card">
        <div className="stn__band" />
        <span className={initials ? "av stn__av" : "stn__av"} style={initials ? { background: avatarToken(name) } : undefined}>
          {initials || '?'}
        </span>
        <b className={name ? undefined : 'stn__ph'}>{name || 'Your name'}</b>
        <span className={headline ? 'stn__line' : 'stn__line stn__ph'}>{headline || 'One line about you'}</span>
        <span className="stn__bones" aria-hidden="true"><i /><i /></span>
        <span className="stn__bones stn__bones--lines" aria-hidden="true"><i /><i /></span>
        <span className="stn__ask" aria-hidden="true">Ask to join</span>
      </div>
      <div className="stn__chat">
        <p className="stn__bubble">
          A message from <b>{name || 'your name'}</b> with your personal link to join on InclineYou.
        </p>
        <small>How your name reaches a client: on the invite you send from your own WhatsApp</small>
      </div>
      {/* Photos are a pass of their own — the backend has no image store — so the card says what stands in. */}
      <p className="stn__fine">Your initials stand in for a photo.</p>
    </aside>
  );
}
