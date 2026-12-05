'use client';

import { ThemeSwitch } from '@/web-components/ui/ThemeSwitch';
import Link from 'next/link';
import { useState } from 'react';

/* The auth folder holds the glyph set for this whole document — `webapp-auth.html`
   is one file covering sign-in (§04–§08) and setup (§09–§11), so the icons are
   in one place rather than copied into a second. */
import { IconCheck, IconChevronDown } from '@/components/auth/Icons';
import { Logo } from '@/web-components/ui/Logo';
import { RAIL_FOOT } from '@/lib/setup/copy';
import {
  CERTIFICATIONS,
  EXPERIENCE_BANDS,
  GENDERS,
  LANGUAGES,
  SPECIALITIES,
  labelFor,
  labelList,
} from '@/lib/setup/options';
import {
  SETUP_STEPS,
  STEP_HINTS,
  STEP_LABELS,
  isAnswered,
  isRequired,
  isSettled,
  settledCount,
  stepHref,
  type SetupState,
  type SetupStep,
} from '@/lib/setup/steps';
import { Button } from '@/web-components/ui/Button';

/**
 * The rail — frames 4a, 4b, 5a–5e — and the bar it becomes on a phone.
 *
 * **It carries the answers, which is what makes it a record rather than a
 * progress bar.** A done row shows what was said, the current row is lit, the
 * rest recede. And because the rail is already the progress indicator there is
 * **no bar as well** — two progress systems for one flow is the mistake the
 * mobile design names by name, and the reason the phone's resume screen drops
 * its step bar too.
 *
 * Every row is a `Link`, because every step is its own URL. That is not a
 * convenience: a rail row that changed state in place rather than navigating
 * would break the back button on a flow whose whole claim is that a refresh
 * mid-flow lands where it left off.
 *
 * ## Under 900px it is a bar, and it is still one indicator
 *
 * `.stp` is a 332px track beside the form, which on a 390px phone leaves 58px
 * for the form. The rail cannot be the half that disappears — `SetupShell`'s
 * comment says why — so it re-shapes: the count, the step's name and a meter
 * across the top, with the eight-row record one tap behind a disclosure.
 *
 * **The meter is not the second progress system §10 forbids.** That rule is
 * about two of them being visible at once, and here exactly one ever is: the bar
 * on a phone, the rows on a desk. The record is still the record — it is one tap
 * away rather than gone, because "what did I already answer" is a question a
 * trainer asks occasionally and "which step is this" is one they ask constantly.
 *
 * A client component for that one piece of state. The toggle is overruled by CSS
 * above 900px rather than branched on in JSX, so there is one rail rather than a
 * desktop one and a mobile one that can disagree about what a done row says.
 */
export function Rail({ current, state }: { current: SetupStep | null; state: SetupState }) {
  const [open, setOpen] = useState(false);
  const index = current ? SETUP_STEPS.indexOf(current) : -1;
  const done = settledCount(state);
  const percent = Math.round((done / SETUP_STEPS.length) * 100);

  return (
    <div className="stp__l">
      {/* The theme beside the logo (22 Nov 2026). Sign-in is always dark; setup follows the saved choice, which is dark
          until somebody picks light — and nothing on these nine screens let anybody pick. Here at every width: the top
          of the rail on a desk, the top bar on a phone, with no disclosure to open first. It writes the one preference
          the whole app reads, so what is chosen here is what the app opens in afterwards. */}
      <div className="stp__brand">
        <Logo cap={18} />
        <ThemeSwitch />
      </div>

      {/* The bar. In the markup at every width and shown only under 900px — see
          the class comment. */}
      <div className="stp__mob">
        <div className="stp__mobrow">
          <span className="micro">
            {current ? `Step ${index + 1} of ${SETUP_STEPS.length}` : 'Setting up'}
          </span>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls="stp-record"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? 'Hide steps' : 'All steps'}
            <IconChevronDown size={13} />
          </Button>
        </div>
        <p className="stp__mobt">
          {current ? (
            <>
              {STEP_LABELS[current]} <span>· {STEP_HINTS[current]}</span>
            </>
          ) : (
            <>
              8 questions <span>· about a minute</span>
            </>
          )}
        </p>
        <div
          className="meter"
          style={{ marginTop: 8 }}
          role="progressbar"
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={SETUP_STEPS.length}
          aria-label={`${done} of ${SETUP_STEPS.length} steps settled`}
        >
          <i style={{ width: `${percent}%` }} />
        </div>
      </div>

      {/* The record: the rail on a desk, a disclosure panel on a phone. */}
      <div className="stp__rec" id="stp-record" data-open={open}>
        {/* No inline margin. It was `26px 0 10px`, and those 26px were the last
            6 pixels standing between the eight-row record and a rail that fits
            without scrolling on a 1366×768 laptop — a number worth having in
            the stylesheet next to the row height it has to agree with, rather
            than in a style attribute that no rule can see. See `.stp__cnt`. */}
        <p className="micro stp__cnt">
          SETTING UP · STEP {index >= 0 ? index + 1 : 1} OF {SETUP_STEPS.length}
        </p>

        <nav className="wiz" aria-label="Setup steps">
          {SETUP_STEPS.map((step, i) => (
            <RailRow
              key={step}
              step={step}
              number={i + 1}
              current={step === current}
              state={state}
              onNavigate={() => setOpen(false)}
            />
          ))}
        </nav>

        <p className="small" style={{ marginTop: 'auto', paddingTop: 20 }}>
          {RAIL_FOOT}
        </p>
      </div>
    </div>
  );
}

function RailRow({
  step,
  number,
  current,
  state,
  onNavigate,
}: {
  step: SetupStep;
  number: number;
  current: boolean;
  state: SetupState;
  onNavigate: () => void;
}) {
  const settled = isSettled(step, state);
  // `--now` wins over `--done`: a trainer who navigated back to a step they
  // already answered is on that step, and two lit rows would say otherwise.
  const mod = current ? ' wiz__i--now' : settled ? ' wiz__i--done' : '';
  const answer = settled && !current ? answerFor(step, state) : null;

  return (
    <Link
      className={`wiz__i${mod}`}
      href={stepHref(step)}
      aria-current={current ? 'step' : undefined}
      /* The panel closes on the way out. On a phone the record is an overlay on
         the step you are leaving, and leaving it open would put the next step's
         headline under a list of the last one's answers. */
      onClick={onNavigate}
    >
      <span className="wiz__n">
        {settled && !current ? <IconCheck size={12} /> : number}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="wiz__t">{STEP_LABELS[step]}</span>
        {answer ? (
          <span className="wiz__a">{answer}</span>
        ) : (
          <span className="wiz__s">{STEP_HINTS[step]}</span>
        )}
      </span>
      {/* Marked BEFORE the step is reached, not on arrival — the most-named
          onboarding complaint in the teardown was surprise.

          It marks the REQUIRED step now, not the optional ones, and the switch
          is the same rule pointed the other way. When four of eight were
          optional the marker carried information on half the rows; with seven
          of eight optional it would sit on seven, which is furniture rather
          than a marker, and the one row a trainer actually has to notice would
          be the only one with nothing on it. See `.wiz__req` in §10. */}
      {isRequired(step) ? <span className="wiz__req">required</span> : null}
    </Link>
  );
}

/**
 * What a settled row shows.
 *
 * "Skipped" is its own answer and reads as one — a row that showed nothing would
 * be indistinguishable from a step not yet reached, and the trainer would not
 * know whether the flow still wanted it.
 */
function answerFor(step: SetupStep, state: SetupState): string {
  if (!isAnswered(step, state)) return 'Skipped';

  switch (step) {
    case 'name':
      /* Both halves, because both are what settled the row. A rail that showed
         only the name would be a record of half an answer on the one step that
         refuses to accept half an answer. `undisclosed` is printed as given:
         this is the trainer's own record of what they said, not the card a
         client reads — `NameForm`'s preview is the one that stays quiet. */
      return state.gender ? `${state.name} · ${labelFor(state.gender, GENDERS)}` : state.name;
    case 'coach':
      return [state.gymName, state.trainingModes.includes('home_visit') ? 'home visits' : null, state.trainingModes.includes('online') ? 'online' : null]
        .filter(Boolean).join(' · ');
    case 'experience':
      return state.experience ? labelFor(state.experience, EXPERIENCE_BANDS) : '';
    case 'specialities':
      return labelList(state.specialities, SPECIALITIES);
    case 'certifications':
      return labelList(state.certifications, CERTIFICATIONS, 2);
    case 'languages':
      return labelList(state.languages, LANGUAGES);
    case 'hours':
      return `${state.hoursCount} window${state.hoursCount === 1 ? '' : 's'}`;
    case 'packs':
      return `${state.packCount} pack${state.packCount === 1 ? '' : 's'}`;
    case 'payment':
      return state.upiId;
  }
}
