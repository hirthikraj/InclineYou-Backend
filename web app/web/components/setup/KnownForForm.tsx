'use client';

import Link from 'next/link';
import { useState } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { IconCheck, IconPlus } from '@/components/auth/Icons';
import type { Identity } from '@/lib/profile/api';
import { sectionsOf } from '@/lib/profile/completeness';
import { LANGUAGE_LEVELS, NATIVE, languagesLine, levelOf } from '@/lib/profile/languages';
import { SPECIALITY_GROUPS } from '@/lib/profile/specialities';
import { saveKnownFor, skipKnownFor } from '@/lib/setup/actions';
import {
  CERTIFICATIONS,
  CERTIFICATIONS_COMMON,
  EXPERIENCE_BANDS,
  LANGUAGES,
  NOT_CERTIFIED,
  SPECIALITIES,
  SPECIALITY_CAP,
  initialsOf,
  isCustom,
  labelFor,
} from '@/lib/setup/options';
import { SETUP_PARTS, partOf } from '@/lib/setup/parts';
import { stepBefore, stepHref, type SetupState } from '@/lib/setup/steps';
import { avatarToken } from '@/lib/today/time';
import { SetupFrame } from './SetupFrame';
import { skipHomeAction } from './StepFoot';
import { useStepAction } from './useStepAction';

/**
 * Step 6 · KNOWN FOR (5 Dec 2026, from the reference): the four profile questions — specialities, years, languages,
 * certifications — and Instagram, on one page with the trainer's page beside it.
 *
 * The four are still four steps in `SETUP_STEPS`; every route among them draws this page, and Finish setup writes them
 * in one PATCH (`saveKnownFor`), marking each one answered or skipped. A year is the V57 column and sets the band on the
 * server; a band alone is for a trainer who would rather not say the year.
 *
 * Left out of the reference, on purpose:
 *   · the cards' *More ›* links into Settings → Profile — the profile is behind setup, so they would bounce back here;
 *     *More* opens the rest of the list in place instead, and only where there is more to show;
 *   · nothing on the preview is a real button: *Ask to join* is how the page reads, not something to press.
 */

const YEAR_MIN = 1950;

/** "K11 CPT" for a chip; the full name is what the profile shows. */
function certShort(id: string): string {
  return labelFor(id, CERTIFICATIONS).replace(' — Certified Personal Trainer', ' CPT');
}

function yearsFrom(year: number): string {
  const n = new Date().getFullYear() - year;
  return n <= 0 ? 'Started this year' : n === 1 ? '1 year coaching' : `${n} years coaching`;
}

/** The band a year implies — `TrainerService`'s rule, drawn so the chips agree with the year as it is typed. */
function bandOf(year: number): string {
  const n = new Date().getFullYear() - year;
  return n < 1 ? 'lt1' : n <= 2 ? '1_2' : n <= 5 ? '3_5' : n <= 10 ? '6_10' : '10_plus';
}

export function KnownForForm({ state, identity }: { state: SetupState; identity: Identity }) {
  const { run, pending, message, setMessage } = useStepAction();
  const [specs, setSpecs] = useState<string[]>(identity.specialities);
  const [year, setYear] = useState(identity.coachingSince ? String(identity.coachingSince) : '');
  const [band, setBand] = useState<string | null>(identity.experienceBand || null);
  const [langs, setLangs] = useState<string[]>(identity.languages);
  const [levels, setLevels] = useState<Record<string, string>>(identity.languageLevels ?? {});
  const [allLangs, setAllLangs] = useState(false);
  const realCerts = identity.certifications.filter((c) => c !== NOT_CERTIFIED);
  const [certMode, setCertMode] = useState<'have' | 'none' | null>(
    realCerts.length ? 'have' : identity.certifications.includes(NOT_CERTIFIED) ? 'none' : null,
  );
  const [certs, setCerts] = useState<string[]>(realCerts);
  const [allCerts, setAllCerts] = useState(false);
  const [insta, setInsta] = useState(identity.instagramUrl ?? '');

  const here = partOf('languages');
  const back = stepBefore('experience');
  const skipHome = skipHomeAction(state, run);
  const thisYear = new Date().getFullYear();
  const yearN = /^\d{4}$/.test(year) ? Number(year) : null;
  const yearOk = yearN != null && yearN >= YEAR_MIN && yearN <= thisYear;
  const shownBand = yearOk ? bandOf(yearN) : band;

  function touch() {
    if (message) setMessage(null);
  }

  function toggleSpec(id: string) {
    touch();
    if (specs.includes(id)) setSpecs(specs.filter((s) => s !== id));
    else if (specs.length < SPECIALITY_CAP) setSpecs([...specs, id]);
    else setMessage({ tone: 'warn', icon: 'warn', lead: `Up to ${SPECIALITY_CAP}.`, rest: 'Take one off to pick another.' });
  }

  function addLang(id: string) {
    touch();
    if (!langs.includes(id)) setLangs([...langs, id]);
  }

  function dropLang(id: string) {
    touch();
    setLangs(langs.filter((l) => l !== id));
    const { [id]: _gone, ...rest } = levels;
    void _gone;
    setLevels(rest);
  }

  function toggleCert(id: string) {
    touch();
    setCerts(certs.includes(id) ? certs.filter((c) => c !== id) : [...certs, id]);
  }

  const certList = certMode === 'none' ? [NOT_CERTIFIED] : certMode === 'have' ? certs : [];

  function submit() {
    if (year.trim() && !yearOk) {
      setMessage({ tone: 'warn', icon: 'warn', lead: 'Started in:', rest: `a year between ${YEAR_MIN} and ${thisYear}, or leave it empty and pick a band.` });
      return;
    }
    run(() =>
      saveKnownFor({
        specialities: specs,
        coachingSince: yearOk ? yearN : null,
        band: yearOk ? null : band,
        languages: langs,
        // Only the levels that are not the default ride: absent reads as fluent.
        languageLevels: Object.fromEntries(Object.entries(levels).filter(([, l]) => l !== 'fluent')),
        certifications: certList,
        instagram: insta,
      }),
    );
  }

  const commonCerts = CERTIFICATIONS_COMMON.filter((c) => c !== NOT_CERTIFIED);
  const certChoices = allCerts
    ? CERTIFICATIONS.filter((c) => c.id !== NOT_CERTIFIED).map((c) => c.id)
    : Array.from(new Set([...commonCerts, ...certs]));
  const langChoices = LANGUAGES.map((l) => l.id).filter((id) => !langs.includes(id));
  const langShown = allLangs ? langChoices : langChoices.slice(0, 4);

  const draftIdentity: Identity = {
    ...identity,
    specialities: specs,
    experienceBand: shownBand ?? '',
    languages: langs,
    certifications: certList,
    instagramUrl: insta.trim(),
  };

  return (
    <SetupFrame
      current="languages"
      state={state}
      out={skipHome ? <button type="button" className="stf__later" onClick={skipHome} disabled={pending}>Finish later</button> : null}
      foot={
        <>
          {back ? <Link className="stf__back" href={stepHref(back)}>Back</Link> : <span />}
          <span className="stf__note">Specialities matter most. The rest can wait.</span>
          <button type="button" className="stf__skip" disabled={pending} onClick={() => run(() => skipKnownFor())}>
            Skip this step
          </button>
          <button type="button" className="stf__go stf__go--ink" disabled={pending} onClick={submit}>
            {pending ? 'Saving…' : 'Finish setup'}
          </button>
        </>
      }
    >
      <div className="stn">
        <div className="stn__form">
          <p className="stn__k">Step {here + 1} of {SETUP_PARTS.length} · {SETUP_PARTS[here].title}</p>
          <h1 className="stn__h">What are you known for{state.name ? `, ${state.name.split(' ')[0]}` : ''}?</h1>
          <p className="stn__sub">Five quick bits of your profile. Clients read them before they ask to train with you.</p>

          <section className="skf__card" aria-labelledby="kf-spec">
            <div className="skf__hd">
              <h2 id="kf-spec">Your specialities</h2>
              <span className="stn__count">{specs.length}/{SPECIALITY_CAP}</span>
            </div>
            {SPECIALITY_GROUPS.map((g) => (
              <div key={g.label} className="skf__grp">
                <p className="skf__gl">{g.label}</p>
                <div className="skf__chips">
                  {g.ids.map((id) => {
                    const on = specs.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className="skf__chip"
                        aria-pressed={on}
                        data-lead={on && specs[0] === id ? '' : undefined}
                        disabled={pending}
                        onClick={() => toggleSpec(id)}
                      >
                        {on ? <IconCheck size={12} /> : null}
                        {labelFor(id, SPECIALITIES)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {specs.filter((id) => !SPECIALITY_GROUPS.some((g) => g.ids.includes(id))).length ? (
              <div className="skf__grp">
                <p className="skf__gl">Your own</p>
                <div className="skf__chips">
                  {specs.filter((id) => !SPECIALITY_GROUPS.some((g) => g.ids.includes(id))).map((id) => (
                    <button key={id} type="button" className="skf__chip" aria-pressed disabled={pending} onClick={() => toggleSpec(id)}>
                      <IconCheck size={12} />
                      {labelFor(id, SPECIALITIES)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <p className="stn__hint">Up to {SPECIALITY_CAP}. Your first one leads your profile.</p>
          </section>

          <section className="skf__card" aria-labelledby="kf-exp">
            <div className="skf__hd">
              <h2 id="kf-exp">How long you&rsquo;ve been coaching</h2>
            </div>
            <div className="skf__year">
              <label className="stn__l" htmlFor="kf-year">Started in</label>
              <input
                id="kf-year"
                className="ctl ctl--num skf__yin"
                inputMode="numeric"
                maxLength={4}
                placeholder="2018"
                value={year}
                disabled={pending}
                onChange={(e) => { touch(); setYear(e.target.value.replace(/\D/g, '').slice(0, 4)); }}
              />
              {yearOk ? <span className="skf__yrs">{yearsFrom(yearN)}</span> : null}
            </div>
            <p className="stn__hint">Rather not give a year? Pick a band.</p>
            <div className="skf__chips" role="radiogroup" aria-label="Years coaching">
              {EXPERIENCE_BANDS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  role="radio"
                  className="skf__chip"
                  aria-checked={shownBand === b.id}
                  disabled={pending}
                  onClick={() => { touch(); setYear(''); setBand(band === b.id && !yearOk ? null : b.id); }}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </section>

          <section className="skf__card" aria-labelledby="kf-lang">
            <div className="skf__hd">
              <h2 id="kf-lang">Languages you coach in</h2>
            </div>
            {langs.length ? (
              <ul className="skf__langs">
                {langs.map((id) => (
                  <li key={id}>
                    <span className="skf__ln">
                      <b>{labelFor(id, LANGUAGES)}</b>
                      {!isCustom(id) && NATIVE[id] ? <small lang={id}>{NATIVE[id]}</small> : null}
                    </span>
                    <span className="stp__seg" role="radiogroup" aria-label={`How well you coach in ${labelFor(id, LANGUAGES)}`}>
                      {LANGUAGE_LEVELS.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          role="radio"
                          aria-checked={levelOf(levels, id) === l.id}
                          disabled={pending}
                          onClick={() => { touch(); setLevels({ ...levels, [id]: l.id }); }}
                        >
                          {l.label}
                        </button>
                      ))}
                    </span>
                    <button type="button" className="skf__x" aria-label={`Remove ${labelFor(id, LANGUAGES)}`} disabled={pending} onClick={() => dropLang(id)}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="stn__hint">The ones you can run a session in.</p>
            )}
            <div className="skf__chips">
              {langShown.map((id) => (
                <button key={id} type="button" className="skf__chip skf__chip--add" disabled={pending} onClick={() => addLang(id)}>
                  <IconPlus size={12} />
                  {labelFor(id, LANGUAGES)}{NATIVE[id] ? <small lang={id}>{NATIVE[id]}</small> : null}
                </button>
              ))}
              {langChoices.length > 4 ? (
                <button type="button" className="skf__more" disabled={pending} onClick={() => setAllLangs(!allLangs)}>
                  {allLangs ? 'Fewer' : `${langChoices.length - 4} more`}
                </button>
              ) : null}
            </div>
            {langs.length ? (
              <p className="skf__legend">
                {LANGUAGE_LEVELS.map((l) => (
                  <span key={l.id}><b>{l.label}</b> {l.means}</span>
                ))}
              </p>
            ) : null}
          </section>

          <section className="skf__card" aria-labelledby="kf-cert">
            <div className="skf__hd">
              <h2 id="kf-cert">Certifications</h2>
            </div>
            <div className="skf__radios" role="radiogroup" aria-labelledby="kf-cert">
              {(
                [
                  ['have', 'I have certifications', 'Pick the ones you hold'],
                  ['none', 'Not certified yet', 'A real answer, not a blank'],
                ] as const
              ).map(([id, label, note]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={certMode === id}
                  className="skf__radio"
                  disabled={pending}
                  onClick={() => { touch(); setCertMode(id); }}
                >
                  <i aria-hidden="true" />
                  <span><b>{label}</b><small>{note}</small></span>
                </button>
              ))}
            </div>
            {certMode === 'have' ? (
              <div className="skf__chips">
                {certChoices.map((id) => (
                  <button key={id} type="button" className="skf__chip" aria-pressed={certs.includes(id)} disabled={pending} onClick={() => toggleCert(id)}>
                    {certs.includes(id) ? <IconCheck size={12} /> : null}
                    {certShort(id)}
                  </button>
                ))}
                <button type="button" className="skf__more" disabled={pending} onClick={() => setAllCerts(!allCerts)}>
                  {allCerts ? 'Fewer' : 'More'}
                </button>
              </div>
            ) : null}
            <p className="stn__hint">
              We don&rsquo;t check these, and clients see them as you list them. Add years, numbers and expiry later in
              Profile › Certifications.
            </p>
          </section>

          <section className="skf__card" aria-labelledby="kf-ig">
            <div className="skf__hd">
              <h2 id="kf-ig">Instagram <span className="stn__opt">optional</span></h2>
            </div>
            <label className="skf__ig">
              <span aria-hidden="true">@</span>
              <input
                aria-labelledby="kf-ig"
                className="ctl"
                placeholder="yourname"
                autoComplete="off"
                spellCheck={false}
                value={insta.replace(/^@/, '')}
                disabled={pending}
                onChange={(e) => { touch(); setInsta(e.target.value.trim()); }}
              />
            </label>
            <p className="stn__hint">Pasting your profile link works too. A post or reel link won&rsquo;t.</p>
          </section>

          <MessageSlot message={message} />
        </div>

        <Preview state={state} identity={draftIdentity} levels={levels} />
      </div>
    </SetupFrame>
  );
}

function Preview({ state, identity, levels }: { state: SetupState; identity: Identity; levels: Record<string, string> }) {
  const sections = sectionsOf({ ...identity, name: state.name || identity.name, headline: state.headline || identity.headline });
  const done = sections.filter((s) => s.filled).length;
  const where = [identity.city?.trim(), identity.languages.length ? languagesLine(identity.languages, levels) : ''].filter(Boolean).join(' · ');
  const years = identity.experienceBand ? labelFor(identity.experienceBand, EXPERIENCE_BANDS) : '';
  const certified = identity.certifications.filter((c) => c !== NOT_CERTIFIED).length;

  return (
    <aside className="stn__side" aria-label="Your page, as clients see it">
      <p className="stn__live"><i aria-hidden="true" />Your page, live</p>
      <div className="stc__card">
        <div className="stc__me">
          <span className="av stc__av" style={{ background: avatarToken(state.name) }}>{initialsOf(state.name) || '?'}</span>
          <span>
            <b>{state.name || 'Your name'}</b>
            {state.headline ? <small>{state.headline}</small> : null}
            {where ? <small>{where}</small> : null}
          </span>
        </div>
        <div className="stc__where2">
          <p>Specialises in</p>
          {identity.specialities.length ? (
            <div className="skf__pchips">
              {identity.specialities.map((id, i) => (
                <span key={id} data-lead={i === 0 ? '' : undefined}>{labelFor(id, SPECIALITIES)}</span>
              ))}
            </div>
          ) : (
            <small className="stc__none">Pick a speciality to see it here</small>
          )}
          {years || certified ? (
            <small className="skf__facts">
              {[years ? `${years} coaching` : '', certified ? `${certified} certification${certified === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}
            </small>
          ) : null}
          <span className="stn__ask" aria-hidden="true">Ask to join</span>
        </div>
      </div>
      <div className="stc__sets">
        <p>{done} of {sections.length} profile sections done</p>
        <span className="skf__bar" aria-hidden="true"><i style={{ width: `${(done / sections.length) * 100}%` }} /></span>
      </div>
    </aside>
  );
}
