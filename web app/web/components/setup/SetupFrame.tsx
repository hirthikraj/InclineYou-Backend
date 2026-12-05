'use client';

import { ThemeToggle } from '@/components/auth/ThemeToggle';
import { SETUP_PARTS, partOf, partSettled } from '@/lib/setup/parts';
import type { SetupState, SetupStep } from '@/lib/setup/steps';
import { Mark } from '@/web-components/ui/Logo';

/**
 * THE REDESIGNED STEP FRAME (5 Dec 2026, from the reference): a top bar with the six parts as progress segments and
 * the way out, the step's own body, and a bottom bar with Back, a note and the primary.
 *
 * It replaces `SetupShell`'s rail for the steps that have moved to it (step 1 first). The rail was the record of
 * every answer; the segments are only where you are — the answers themselves are on the page preview beside each
 * step, and the intro and *Finish later*'s completion meter carry the rest.
 */
export function SetupFrame({
  current,
  state,
  out,
  notice,
  foot,
  children,
}: {
  current: SetupStep;
  state: SetupState;
  /** The top bar's way out — *Finish later*. */
  out?: React.ReactNode;
  /**
   * A prompt pinned just above the bottom bar — what pressing the primary needs answered. Drawn here and not at the end
   * of the form, because the form scrolls and the button does not: a warning under the last field of a long step is
   * off-screen exactly when it is raised.
   */
  notice?: React.ReactNode;
  /** The bottom bar. */
  foot: React.ReactNode;
  children: React.ReactNode;
}) {
  const here = partOf(current);
  return (
    <div className="app app--noshell">
      <div className="stf">
        <header className="stf__top">
          <span className="stf__mark" aria-hidden="true"><Mark /></span>
          <ol className="stf__parts" aria-label={`Part ${here + 1} of ${SETUP_PARTS.length}`}>
            {SETUP_PARTS.map((p, i) => (
              <li
                key={p.short}
                data-s={i === here ? 'now' : partSettled(p, state) ? 'done' : undefined}
                aria-current={i === here ? 'step' : undefined}
              >
                <i />
                <span>{p.short}</span>
              </li>
            ))}
          </ol>
          <span className="stf__right">
            <ThemeToggle />
            {out}
          </span>
        </header>
        <div className="stf__body">{children}</div>
        <footer className="stf__foot">
          {notice ? <div className="stf__notice">{notice}</div> : null}
          {foot}
        </footer>
      </div>
    </div>
  );
}
