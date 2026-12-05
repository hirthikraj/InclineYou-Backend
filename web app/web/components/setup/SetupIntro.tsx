'use client';

import { useState } from 'react';

import { ThemeToggle } from '@/components/auth/ThemeToggle';
import { signOut } from '@/lib/auth/actions';
import { formatPhone } from '@/lib/auth/policy';
import { SETUP_PARTS } from '@/lib/setup/parts';
import { SETUP_STEPS, isRequired, nextStep, stepHref, type SetupState } from '@/lib/setup/steps';
import { Logo } from '@/web-components/ui/Logo';

/**
 * `/setup` BEFORE ANY ANSWER (5 Dec 2026, from the reference).
 *
 * The pre-flight's argument is unchanged — say what will be asked before asking it, because the commonest onboarding
 * complaint is surprise — but it is now told as six cards and a phone that shows where each answer ends up. A trainer
 * coming back part-way still gets `Preflight`'s resume body beside the rail: the rail is their record, and this page
 * has nothing on it yet.
 *
 * The cards are the eight real steps grouped, in flow order, and each card's time is derived from how many steps it
 * holds (the same ~13 s a step that `secondsLeft` uses), so neither the grouping nor the minutes can drift from the
 * flow. The reference's *How you coach* card is left out — the flow does not ask it (it is the profile's Work & hours
 * tab), and its photo and *Skip, I'll explore first* too: there is no image store, and step 1 cannot be skipped.
 */
const CARDS = SETUP_PARTS;

const PER_STEP = 13;
const seconds = (n: number) => Math.max(10, Math.round((n * PER_STEP) / 5) * 5);
const minutes = Math.max(1, Math.round((SETUP_STEPS.length * PER_STEP) / 60));

export function SetupIntro({ state }: { state: SetupState }) {
  /* Which card the phone lights: the one under the pointer or the focus, else step 1, where the trainer starts. */
  const [lit, setLit] = useState(0);
  const first = nextStep(state) ?? 'name';
  const phone = state.phone ? formatPhone(state.phone) : null;

  return (
    <div className="app app--noshell">
      <div className="sti">
        <header className="sti__top">
          <Logo cap={18} />
          <span className="sti__right">
            {phone ? <span className="sti__who">Signed in as <b>{phone}</b></span> : null}
            <ThemeToggle />
          </span>
        </header>

        <div className="sti__grid">
          <main className="sti__main">
            <span className="sti__pill"><i aria-hidden="true" />Your coaching business, set up in about {minutes} minutes</span>
            <h1 className="sti__h">Let&rsquo;s set up your coaching business.</h1>
            <p className="sti__sub">
              {SETUP_STEPS.length} short steps in six parts, mostly tapping. Only the first — your name and gender — is
              required.
            </p>

            <ol className="sti__cards">
              {CARDS.map((c, i) => (
                <li
                  key={c.title}
                  className="sti__card"
                  data-lit={lit === i || undefined}
                  onMouseEnter={() => setLit(i)}
                  onFocus={() => setLit(i)}
                  tabIndex={0}
                  aria-label={`Part ${i + 1}: ${c.title}. ${c.body}.`}
                >
                  <span className="sti__n" aria-hidden="true">{i + 1}</span>
                  <span className="sti__tx" aria-hidden="true">
                    <b>
                      {c.title}
                      {c.steps.some(isRequired) ? <em className="sti__req">Required</em> : null}
                    </b>
                    <span>{c.body}</span>
                    <small>~{seconds(c.steps.length)} seconds</small>
                  </span>
                </li>
              ))}
            </ol>

            <div className="sti__go">
              <a className="sti__cta" href={stepHref(first)}>
                Start with your name
                <span aria-hidden="true">→</span>
              </a>
            </div>

            <ul className="sti__checks">
              <li>Saved as you go: close the tab, lose nothing</li>
              <li>Skip anything except your name</li>
              <li>Change it all later in Settings</li>
            </ul>

            {/* Not this trainer, or not now: the way out, apart from the way on. A form posting the server action, so it
                works before hydration too. */}
            <form action={signOut} className="sti__out">
              <span>Not your number{phone ? <> ({phone})</> : null}?</span>
              <button type="submit">Sign out</button>
            </form>
          </main>

          <aside className="sti__side" aria-hidden="true">
            <div className="sti__phone">
              <div className="sti__screen">
                {CARDS.map((c, i) => (
                  <div key={c.title} className={`sti__blk${i === 0 ? ' sti__blk--hero' : ''}`} data-lit={lit === i || undefined}>
                    <span className="sti__tag">Step {i + 1}</span>
                    {i === 0 ? <span className="sti__av" /> : null}
                    <b>{c.preview}</b>
                    <span className="sti__bars">
                      <i style={{ width: i === 0 ? '52%' : '34%' }} />
                      <i style={{ width: i === 0 ? '38%' : '28%' }} />
                      {i % 2 ? <i style={{ width: '22%' }} /> : null}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <p className="sti__cap">
              Part {lit + 1} fills in &ldquo;{CARDS[lit].preview}&rdquo;. Your page, your invites and your receipts all
              read from these answers.
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}
