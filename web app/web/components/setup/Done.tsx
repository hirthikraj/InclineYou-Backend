import Link from 'next/link';

import { IconCheck } from '@/components/auth/Icons';
import { ThemeToggle } from '@/components/auth/ThemeToggle';
import { TRAINING_MODES } from '@/lib/profile/work';
import { METER_WHY, meterItems, meterPercent } from '@/lib/setup/meter';
import { rupees, type Pack } from '@/lib/setup/money';
import { LANGUAGES, SPECIALITIES, initialsOf, labelFor, labelList } from '@/lib/setup/options';
import { SETUP_PARTS, type SetupPart } from '@/lib/setup/parts';
import { isAnswered, type SetupState, type SetupStep } from '@/lib/setup/steps';
import type { StoredHour } from '@/lib/setup/api';
import { avatarToken } from '@/lib/today/time';
import { Mark } from '@/web-components/ui/Logo';

/**
 * `/setup/done` (redrawn 5 Dec 2026, in the six-part setup's frame): what each part saved, where to finish the ones that
 * were skipped, and the next thing worth doing.
 *
 * Unchanged in argument from frame 6a: **no confetti** — finishing a form is not an achievement; the celebration belongs
 * to the first booking and the first payment — and the profile meter still opens at the work done (step 1 is never
 * skippable), weighted as `lib/setup/meter.ts` weights it.
 *
 * What is new is the record. Setup ends by dropping its skip marks, so this screen reads each part's answer off the
 * profile itself and, for one with nothing in it, links to where it lives now — Settings, Business — rather than back
 * into a flow the trainer has finished. A route rather than a state, so it survives a refresh and can be linked to from
 * a support conversation.
 */

/** Where each step is finished after setup. The flow is behind `requireSetup`; these screens are not. */
const FINISH_AT: Record<SetupStep, { href: string; where: string }> = {
  name: { href: '/settings/profile', where: 'Profile' },
  coach: { href: '/settings/profile/work', where: 'Work & hours' },
  hours: { href: '/settings/profile/work', where: 'Work & hours' },
  packs: { href: '/business/packages', where: 'Packages' },
  payment: { href: '/business/payment-setup', where: 'Payment setup' },
  experience: { href: '/settings/profile/experience', where: 'Profile' },
  specialities: { href: '/settings/profile/specialities', where: 'Profile' },
  certifications: { href: '/settings/profile/certifications', where: 'Profile' },
  languages: { href: '/settings/profile/languages', where: 'Profile' },
};

const STEP_WORD: Partial<Record<SetupStep, string>> = {
  experience: 'years coaching',
  specialities: 'specialities',
  certifications: 'certifications',
  languages: 'languages',
};

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function hoursLine(hours: StoredHour[], minutes: number): string | null {
  if (!hours.length) return null;
  const days = [...new Set(hours.map((h) => h.weekday))].sort((a, b) => a - b);
  const total = hours.reduce((s, h) => s + Math.max(0, h.endMinute - h.startMinute), 0);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const run = contiguous && days.length > 2 ? `${WEEKDAY[days[0]]}–${WEEKDAY[days[days.length - 1]]}` : days.map((d) => WEEKDAY[d]).join(', ');
  return `${run} · ${h} h${m ? ` ${m} min` : ''} a week · ${minutes}-min sessions`;
}

function packLine(packs: Pack[]): string | null {
  if (!packs.length) return null;
  const [first, ...rest] = packs;
  return `${first.name} · ${rupees(first.amount)}${rest.length ? `, and ${rest.length} more` : ''}`;
}

function coachLine(state: SetupState): string | null {
  const modes = state.trainingModes.map((id) => TRAINING_MODES.find((m) => m.id === id)?.label).filter((x): x is string => !!x);
  if (!modes.length) return null;
  const gym = state.gymName?.trim();
  const where = gym ? (state.workMode === 'gym' ? `For ${gym}` : `On your own and at ${gym}`) : 'On your own';
  return `${where} · ${modes.join(', ')}`;
}

function knownLine(state: SetupState): string | null {
  const bits = [
    state.specialities.length ? labelList(state.specialities, SPECIALITIES, 2) : '',
    state.languages.length ? labelList(state.languages, LANGUAGES, 3) : '',
  ].filter(Boolean);
  return bits.length ? bits.join(' · ') : null;
}

interface Row {
  part: SetupPart;
  done: boolean;
  missing: SetupStep[];
  line: string;
  finish: { href: string; where: string } | null;
}

function rowsOf(state: SetupState, hours: StoredHour[], packs: Pack[]): Row[] {
  const lines: Record<string, string | null> = {
    name: [state.name, state.headline].filter((x) => x.trim()).join(' · ') || null,
    coach: coachLine(state),
    hours: hoursLine(hours, state.sessionMinutes),
    packs: packLine(packs),
    payment: state.upiId.trim() ? state.upiId.trim() : null,
    known: knownLine(state),
  };
  const empty: Record<string, string> = {
    coach: 'Not said yet',
    hours: 'Not set yet',
    packs: 'No packs yet',
    payment: 'Not yet. Clients pay you by cash or bank transfer until you add it.',
    known: 'Nothing yet. Clients read this before they ask to join.',
  };
  return SETUP_PARTS.map((part) => {
    const key = part.steps.length > 1 ? 'known' : part.steps[0];
    const missing = part.steps.filter((s) => !isAnswered(s, state));
    return {
      part,
      done: missing.length < part.steps.length,
      missing,
      line: lines[key] ?? empty[key] ?? '',
      finish: missing[0] ? FINISH_AT[missing[0]] : null,
    };
  });
}

export function Done({ state, hours, packs }: { state: SetupState; hours: StoredHour[]; packs: Pack[] }) {
  const items = meterItems(state);
  const percent = meterPercent(items);
  const firstName = state.name.trim().split(/\s+/)[0] ?? '';
  const rows = rowsOf(state, hours, packs);
  const doneParts = rows.filter((r) => r.done).length;

  return (
    <div className="app app--noshell">
      <div className="stf">
        <header className="stf__top">
          <span className="stf__mark" aria-hidden="true"><Mark /></span>
          <ol className="stf__parts" aria-label={`${doneParts} of ${rows.length} parts answered`}>
            {rows.map((r) => (
              <li key={r.part.short} data-s={r.done ? 'done' : undefined}>
                <i />
                <span>{r.part.short}</span>
              </li>
            ))}
          </ol>
          <span className="stf__right">
            <ThemeToggle />
          </span>
        </header>

        <div className="stf__body">
          <div className="stn">
            <div className="stn__form">
              <p className="stn__k">Setup done</p>
              <h1 className="stn__h">{firstName ? `You’re set up, ${firstName}.` : 'You’re set up.'}</h1>
              <p className="stn__sub">Your first client is the next thing worth doing.</p>

              <section className="sdn__sec" aria-labelledby="dn-rec">
                <div className="stn__lrow">
                  <h2 className="stp__h" id="dn-rec">What you set up</h2>
                  <span className="stn__count">{doneParts} of {rows.length}</span>
                </div>
                <ol className="sdn__rows">
                  {rows.map((r, i) => (
                    <li key={r.part.short} data-done={r.done || undefined}>
                      <span className="sdn__n" aria-hidden="true">{r.done ? <IconCheck size={12} /> : i + 1}</span>
                      <span className="sdn__tx">
                        <b>{r.part.title}</b>
                        <small className={r.part.steps[0] === 'payment' && r.done ? 'sdn__mono' : undefined}>{r.line}</small>
                        {r.done && r.missing.length > 0 && r.part.steps.length > 1 ? (
                          <small className="sdn__miss">Still to add: {r.missing.map((s) => STEP_WORD[s]).join(', ')}</small>
                        ) : null}
                      </span>
                      {r.finish ? (
                        <Link className="sdn__fin" href={r.finish.href} aria-label={`${r.done ? 'Finish' : 'Add'} ${r.part.title} in ${r.finish.where}`}>
                          {r.done ? 'Finish' : 'Add'}
                        </Link>
                      ) : <span />}
                    </li>
                  ))}
                </ol>
              </section>

              <p className="sdn__more">
                Add a short bio and an intro video any time in <Link href="/settings/profile">Settings → Your profile</Link>.
                Clients read both before they accept an invite.
              </p>
            </div>

            <aside className="stn__side" aria-label="Your page and profile">
              <div className="stn__lrow">
                <p className="stn__live"><i aria-hidden="true" />Your page</p>
                <Link className="sdn__fin" href="/my-page">Open my page</Link>
              </div>
              <div className="stc__card">
                <div className="stc__me">
                  <span className="av stc__av" style={{ background: avatarToken(state.name) }}>{initialsOf(state.name) || '?'}</span>
                  <span>
                    <b>{state.name || 'Your name'}</b>
                    {state.headline ? <small>{state.headline}</small> : null}
                    {state.languages.length ? <small>{state.languages.map((l) => labelFor(l, LANGUAGES)).join(', ')}</small> : null}
                  </span>
                </div>
                <div className="stc__where2">
                  <p>Specialises in</p>
                  {state.specialities.length ? (
                    <div className="skf__pchips">
                      {state.specialities.map((id, i) => (
                        <span key={id} data-lead={i === 0 ? '' : undefined}>{labelFor(id, SPECIALITIES)}</span>
                      ))}
                    </div>
                  ) : (
                    <small className="stc__none">No specialities yet</small>
                  )}
                  {packs.length ? (
                    <small className="skf__facts">
                      {packs.length} pack{packs.length === 1 ? '' : 's'} · from {rupees(Math.min(...packs.map((p) => p.amount)))}
                    </small>
                  ) : null}
                  <span className="stn__ask" aria-hidden="true">Ask to join</span>
                </div>
              </div>

              <div className="stc__sets">
                <div className="stn__lrow">
                  <p>Your profile</p>
                  <span className="stn__count">{percent}%</span>
                </div>
                <span className="skf__bar" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
                {percent < 100 ? (
                  <>
                    <ul>
                      {items.map((it) => (
                        <li key={it.key} data-on={it.done || undefined}>
                          <span aria-hidden="true">{it.done ? <IconCheck size={10} /> : null}</span>
                          {it.label}
                          {!it.done ? <em className="sdn__w">+{it.weight}%</em> : null}
                        </li>
                      ))}
                    </ul>
                    <small className="sdn__why">{METER_WHY}</small>
                  </>
                ) : (
                  <small className="sdn__why">
                    Complete. Clients see your name, languages, certifications and UPI ID before they accept an invite.
                  </small>
                )}
              </div>
            </aside>
          </div>
        </div>

        <footer className="stf__foot">
          <Link className="stf__back" href="/today">Go to Today</Link>
          <span className="stf__note">You can change any of this later in Settings.</span>
          <Link className="stf__go stf__go--ink" href="/clients/new">Add your first client</Link>
        </footer>
      </div>
    </div>
  );
}
