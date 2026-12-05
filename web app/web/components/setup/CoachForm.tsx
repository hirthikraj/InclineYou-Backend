'use client';

import Link from 'next/link';
import { useState } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { IconCheck, IconDumbbell, IconUser, IconUsers } from '@/components/auth/Icons';
import { GymPicker } from '@/components/profile/GymPicker';
import { saveCoach, skipStep } from '@/lib/setup/actions';
import { initialsOf, type WorkMode } from '@/lib/setup/options';
import { SETUP_PARTS, partOf } from '@/lib/setup/parts';
import type { PlaceHit } from '@/lib/places/types';
import { STEP_LABELS, stepAfter, stepHref, type SetupState } from '@/lib/setup/steps';
import { avatarToken } from '@/lib/today/time';
import { SetupFrame } from './SetupFrame';
import { skipHomeAction } from './StepFoot';
import { useStepAction } from './useStepAction';

/**
 * Step 2 · HOW YOU COACH (5 Dec 2026, from the reference): whose clients they are, and where you train them.
 *
 * Saved by `saveCoach` as a gym on the profile and V34's training modes, which is all the wire has: *for a gym* and
 * *both* are the same record (a gym), so a trainer coming back with a gym on file sees *Both* picked, the reading the
 * packs step has always made. The reference's "you keep 60%" is left out — what a trainer keeps is set on each gym
 * pack, on the next step, and a picker here would save nothing. So is its "This sets up for you" list's travel time
 * and video links: neither is built.
 */
const WHOSE: { id: WorkMode; title: string; body: string; icon: React.ReactNode }[] = [
  { id: 'independent', title: 'On my own', body: 'Your clients, your prices. You collect the money.', icon: <IconUser size={16} /> },
  { id: 'gym', title: 'For a gym', body: 'The gym sells the packs and pays you a share.', icon: <IconDumbbell size={16} /> },
  { id: 'both', title: 'Both', body: 'Your own clients, plus clients from a gym.', icon: <IconUsers size={16} /> },
];

type Place = 'gym_floor' | 'home_visit' | 'online';

export function CoachForm({ state }: { state: SetupState }) {
  const { run, pending, message, setMessage } = useStepAction();
  const [mode, setMode] = useState<WorkMode | null>(
    state.gymName ? 'both' : state.trainingModes.length > 0 ? 'independent' : null,
  );
  const [places, setPlaces] = useState<Place[]>(
    state.trainingModes.filter((m): m is Place => m === 'gym_floor' || m === 'home_visit' || m === 'online'),
  );
  const [gymName, setGymName] = useState(state.gymName ?? '');
  const [gymPlace, setGymPlace] = useState<PlaceHit | null | undefined>(undefined);
  const [areas, setAreas] = useState(state.serviceAreas.join(', '));
  const [pressed, setPressed] = useState(false);

  const withGym = mode === 'gym' || mode === 'both';
  /* A gym IS a place you train: picking *for a gym* ticks it and holds it ticked, as the server would. */
  const picked = (p: Place) => places.includes(p) || (p === 'gym_floor' && withGym);
  const gymMissing = withGym && gymName.trim().length === 0;
  const nothing = !withGym && places.length === 0;
  const first = state.name.split(' ')[0] || 'coach';
  const next = stepAfter('coach');
  const here = partOf('coach');
  const skipHome = skipHomeAction(state, run);

  function toggle(p: Place) {
    if (p === 'gym_floor' && withGym) return;
    setPlaces((now) => (now.includes(p) ? now.filter((x) => x !== p) : [...now, p]));
    if (message) setMessage(null);
  }

  function submit() {
    setPressed(true);
    if (mode === null) {
      setMessage({ tone: 'warn', icon: 'warn', lead: 'Pick whose clients they are.', rest: 'It decides which price lists the next step sets up.' });
      return;
    }
    if (gymMissing) return;
    if (nothing) {
      setMessage({ tone: 'warn', icon: 'warn', lead: 'Pick at least one place you train clients.' });
      return;
    }
    run(() =>
      saveCoach({
        mode,
        places: withGym ? [...new Set<Place>(['gym_floor', ...places])] : places,
        gymName: withGym ? gymName : '',
        gymPlace: withGym ? gymPlace : null,
        areas: areas.split(','),
      }),
    );
  }

  const note = gymMissing ? 'Add the gym’s name so clients know where to come.' : 'Change any of this later in your profile.';

  return (
    <SetupFrame
      current="coach"
      state={state}
      out={
        skipHome ? (
          <button type="button" className="stf__later" onClick={skipHome} disabled={pending}>Finish later</button>
        ) : null
      }
      foot={
        <>
          <Link className="stf__back" href={stepHref('name')}>Back</Link>
          <span className="stf__note">{note}</span>
          <button type="button" className="stf__skip" disabled={pending} onClick={() => run(() => skipStep('coach'))}>
            Skip this step
          </button>
          <button type="submit" form="coach-form" className="stf__go stf__go--ink" disabled={pending}>
            {pending ? 'Saving…' : next ? <>Continue<span className="stf__to"> <span aria-hidden="true">→</span> {STEP_LABELS[next]}</span></> : 'Continue'}
          </button>
        </>
      }
    >
      <div className="stn">
        <form
          id="coach-form"
          className="stn__form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <p className="stn__k">Step {here + 1} of {SETUP_PARTS.length} · {SETUP_PARTS[here].title}</p>
          <h1 className="stn__h">How do you work, {first}?</h1>
          <p className="stn__sub">Two taps. This decides which price lists you&rsquo;ll need, so the app stays simple.</p>

          <p className="stn__l stc__q" id="whose-l">Whose clients are they?</p>
          <div className="stc__whose" role="radiogroup" aria-labelledby="whose-l">
            {WHOSE.map((w) => (
              <button
                key={w.id}
                type="button"
                role="radio"
                aria-checked={mode === w.id}
                className="stc__opt"
                disabled={pending}
                onClick={() => {
                  setMode(w.id);
                  if (message) setMessage(null);
                }}
              >
                <span className="stc__ic">{w.icon}</span>
                <b>{w.title}</b>
                <span>{w.body}</span>
              </button>
            ))}
          </div>

          <p className="stn__l stc__q" id="where-l">
            Where do you train them? <span className="stn__opt">pick all that apply</span>
          </p>
          <div className="stc__where" role="group" aria-labelledby="where-l">
            <Where
              on={picked('gym_floor')}
              locked={withGym}
              title="At a gym"
              body={withGym ? 'Included, since you work for a gym' : 'They come to the floor you work on'}
              onClick={() => toggle('gym_floor')}
              disabled={pending}
            />
            <Where on={picked('home_visit')} title="At their home" body="You travel to them" onClick={() => toggle('home_visit')} disabled={pending} />
            <Where on={picked('online')} title="Online" body="Video sessions or a plan you check" onClick={() => toggle('online')} disabled={pending} />
          </div>

          {withGym || picked('home_visit') ? (
            <div className="stc__more">
              {withGym ? (
                <div className="stc__gym">
                  <GymPicker
                    id="gym"
                    label="Which gym?"
                    name={gymName}
                    place={gymPlace ?? null}
                    invalid={pressed && gymMissing}
                    disabled={pending}
                    placeholder="Search for your gym — Iron Temple, Adyar"
                    onChange={(n) => {
                      setGymName(n.name);
                      setGymPlace(n.place as PlaceHit | null);
                      if (message) setMessage(null);
                    }}
                  />
                  <p className="fld__h">What you keep of each gym pack is set with the pack, on the next step.</p>
                </div>
              ) : null}
              {picked('home_visit') ? (
                <div className="fld">
                  <label className="fld__l" htmlFor="areas">Areas you cover for home visits</label>
                  <input
                    id="areas"
                    className="ctl stn__in"
                    value={areas}
                    disabled={pending}
                    placeholder="e.g. Adyar, Besant Nagar"
                    onChange={(e) => setAreas(e.target.value)}
                  />
                  <span className="fld__h">Separate them with commas. They show on your page.</span>
                </div>
              ) : null}
            </div>
          ) : null}

          <MessageSlot message={message} />
        </form>

        <Preview
          state={state}
          mode={mode}
          gym={withGym ? gymName.trim() : ''}
          home={picked('home_visit')}
          online={picked('online')}
          areas={areas}
        />
      </div>
    </SetupFrame>
  );
}

function Where({
  on,
  locked,
  title,
  body,
  onClick,
  disabled,
}: {
  on: boolean;
  locked?: boolean;
  title: string;
  body: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-disabled={locked || undefined}
      className="stc__chk"
      disabled={disabled}
      onClick={onClick}
    >
      <span className="stc__box" aria-hidden="true">{on ? <IconCheck size={12} /> : null}</span>
      <span>
        <b>{title}</b>
        <span>{body}</span>
      </span>
    </button>
  );
}

function Preview({
  state,
  mode,
  gym,
  home,
  online,
  areas,
}: {
  state: SetupState;
  mode: WorkMode | null;
  gym: string;
  home: boolean;
  online: boolean;
  areas: string;
}) {
  const initials = initialsOf(state.name);
  const own = mode === 'independent' || mode === 'both';
  const forGym = mode === 'gym' || mode === 'both';
  const area = areas.split(',').map((a) => a.trim()).filter(Boolean).join(', ');
  const rows = [
    forGym ? { t: 'At a gym', s: gym || 'Your gym’s name', icon: <IconDumbbell size={14} /> } : null,
    home ? { t: 'At their home', s: area || 'The areas you cover', icon: <IconUser size={14} /> } : null,
    online ? { t: 'Online', s: 'Video sessions or a plan you check', icon: <IconUsers size={14} /> } : null,
  ].filter(Boolean) as { t: string; s: string; icon: React.ReactNode }[];
  const sets = [
    { on: own, t: 'Your own price list, and the payments you collect' },
    { on: forGym, t: 'The gym’s price list, with what you keep on each pack' },
    { on: home, t: 'Home-visit areas on your page' },
    { on: online, t: 'Online coaching on your page' },
  ];

  return (
    <aside className="stn__side" aria-label="Your page, as it fills in">
      <p className="stn__live"><i aria-hidden="true" />Your page, live</p>
      <div className="stc__card">
        <div className="stc__me">
          <span className="av stc__av" style={{ background: avatarToken(state.name) }}>{initials || '?'}</span>
          <span>
            <b>{state.name || 'Your name'}</b>
            {state.headline ? <small>{state.headline}</small> : null}
          </span>
        </div>
        <div className="stc__where2">
          <p>Where we can train</p>
          {rows.length ? (
            rows.map((r) => (
              <div key={r.t} className="stc__row">
                <span className="stc__ric">{r.icon}</span>
                <span><b>{r.t}</b><small>{r.s}</small></span>
              </div>
            ))
          ) : (
            <small className="stc__none">Pick where you train them</small>
          )}
        </div>
      </div>
      <div className="stc__sets">
        <p>This sets up for you</p>
        <ul>
          {sets.map((x) => (
            <li key={x.t} data-on={x.on || undefined}>
              <span aria-hidden="true">{x.on ? <IconCheck size={10} /> : null}</span>
              {x.t}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
