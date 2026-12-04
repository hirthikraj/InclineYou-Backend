'use client';

import Link from 'next/link';
import { useState } from 'react';

import { AddChip, Chip, ChipRow } from '@/components/setup/Chips';
import { AddOwn } from '@/components/setup/AddOwn';
import { GroupLabel } from '@/components/setup/SetupShell';
import type { Identity } from '@/lib/profile/api';
import type { PlaceHit, StoredGymPlace } from '@/lib/places/types';
import {
  AREA_CAP,
  TRAINING_MODES,
  cleanArea,
  modeLabel,
} from '@/lib/profile/work';

/**
 * WHERE YOU WORK — the first half of the profile's *Work & hours* tab.
 *
 * **Controlled, and it owns no answer.** Every value comes down from
 * `WorkPanel` and every edit goes back up, because the tab has ONE Save and that
 * button has to know what changed in both halves to decide which endpoints to
 * call. A section holding its own draft would have made that impossible without
 * a ref, which is the shape a controlled component already is.
 *
 * The one piece of state left here is `addingArea` — whether the escape hatch is
 * open. That is not an answer, nothing is saved from it, and lifting it would
 * only mean the parent re-rendered the whole week band to open a text field.
 *
 * ── THE TWO QUESTIONS THAT LOOK LIKE ONE ────────────────────────────────────
 *
 * `work_mode` (V23) and `training_modes` (V34) are both here and they are not
 * the same answer. The first is commercial — it decides which price lists exist
 * on the packs step and who is pre-selected to collect at add-client — and its
 * own migration says in bold that it must never gate a feature. The second is
 * what a CLIENT is choosing between: do you come to me, do I come to you, is it
 * a call.
 *
 * Neither can be derived from the other. A trainer at a gym may take home visits
 * on Sundays; an independent trainer may work out of a studio they do not own.
 * So the section asks both, one under the other, with a line saying which one
 * changes something elsewhere in the app — because a profile field that quietly
 * moves a default two screens away is the thing a settings screen owes the
 * trainer a sentence about.
 *
 * ── 4 DEC 2026: THE GYM MOVED TO GYM SHARE ──────────────────────────────────
 *
 * The *How you are paid* cards, the gym search and the map link left this tab:
 * the gym is set up, changed and turned off on `/business/gym` (`GymSetup.tsx`,
 * `saveGym`), and this section shows it read-only with a link there. What
 * follows is the history of the destructive edit this tab used to carry.
 *
 * ── AND THE ONE DESTRUCTIVE EDIT ────────────────────────────────────────────
 *
 * Choosing *on my own* takes this whole gym block off the screen and the save
 * clears `gymName` (and the place link with it). Since v1.1 the gym's share is
 * per pack rather than a trainer-wide percentage, so nothing else is cleared
 * with it. That is reported in the sentence AFTER the save rather than
 * warned about before it: a `.fld__e` under the vacated fields painted the app's
 * validation red over a perfectly valid answer, and left a red block exactly
 * where a section had just correctly disappeared. What must never happen is the
 * quiet alternative — keeping a hidden gym name because its field left the
 * screen, so a client reads a gym the trainer no longer works at.
 */

/** The five answers this section edits. `WorkPanel` holds it; this draws it. */
export interface PlaceDraft {
  /** `'independent' | 'gym' | 'both'`, or `''` for never answered. */
  mode: string;
  gymName: string;
  /** The picked place; `null` for a typed gym. */
  gymPlace: PlaceHit | StoredGymPlace | null;
  mapLink: string;
  modes: string[];
  areas: string[];
}

/** True when the gym fields belong on screen at all. */
export function atGym(draft: PlaceDraft): boolean {
  return draft.mode === 'gym' || draft.mode === 'both';
}

export function WorkPlaceFields({
  value,
  saved,
  onChange,
  disabled = false,
}: {
  value: PlaceDraft;
  /** The stored record — read only for the *Open it* link on a saved map URL. */
  saved: Identity;
  onChange: (next: PlaceDraft) => void;
  disabled?: boolean;
}) {
  const [addingArea, setAddingArea] = useState(false);

  const { gymName, modes, areas } = value;
  const atAreaCap = areas.length >= AREA_CAP;

  function toggleMode(id: string) {
    onChange({
      ...value,
      modes: modes.includes(id) ? modes.filter((m) => m !== id) : [...modes, id],
    });
  }

  function addArea(label: string) {
    const area = cleanArea(label);
    // Case-insensitively, because "Indiranagar" and "indiranagar" are one
    // neighbourhood and the server's de-duplication is exact.
    if (!area || areas.some((a) => a.toLowerCase() === area.toLowerCase())) return;
    if (areas.length >= AREA_CAP) return;
    onChange({ ...value, areas: [...areas, area] });
  }

  return (
    <>
      <h2 className="card__t">Where you work</h2>
      <p className="small" style={{ marginTop: 3, maxWidth: 620 }}>
        The gym you coach at, and the way you actually coach. A trainer at a gym can still take
        home visits, so neither answers the other. The gym is set on Gym share.
      </p>

      {/* THE GYM IS SET ON GYM SHARE (4 Dec 2026, the owner's call): one place to set it up, change it or turn it
          off, beside the pay terms and payouts it drives. Here it is read-only, so the two answers — which gym, and
          how you coach — stay on their own screens. `mode`, `gymName`, `gymPlace` and `mapLink` still ride in the
          draft unchanged, so a Save here can never clear or move the gym. */}
      <GroupLabel top={22}>Your gym</GroupLabel>
      <div className="wkg">
        {atGym(value) && gymName ? (
          <>
            <span className="wkg__ic" aria-hidden="true">{gymName.trim().charAt(0).toUpperCase()}</span>
            <span className="wkg__t">
              <b>{gymName}</b>
              <small>
                {saved.mapLink ? <a href={saved.mapLink} target="_blank" rel="noreferrer noopener">Map link</a> : 'No map link'}
                {' · '}shown on your profile and to your clients
              </small>
            </span>
            <Link className="btn btn--secondary btn--sm" href="/business/gym">Change on Gym share</Link>
          </>
        ) : (
          <>
            <span className="wkg__ic wkg__ic--none" aria-hidden="true">—</span>
            <span className="wkg__t">
              <b>On your own</b>
              <small>Coach at a gym? Add it on Gym share, with your pay terms and payouts.</small>
            </span>
            <Link className="btn btn--secondary btn--sm" href="/business/gym">Set up Gym share</Link>
          </>
        )}
      </div>

      <GroupLabel>How you coach</GroupLabel>
      <div className="row" style={{ gap: 10, alignItems: 'stretch', flexWrap: 'wrap' }}>
        {TRAINING_MODES.map((option) => {
          const on = modes.includes(option.id);
          return (
            <button
              key={option.id}
              className={`card ${on ? 'card--pick-accent' : 'card--pick'}`}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              style={{ flex: '1 1 230px' }}
              onClick={() => toggleMode(option.id)}
            >
              <div className="card__b" style={{ padding: '13px 14px' }}>
                <b className="h5" style={{ display: 'block' }}>
                  {option.label}
                </b>
                <span className="small" style={{ display: 'block', marginTop: 4 }}>
                  {option.note}
                </span>
              </div>
            </button>
          );
        })}
      </div>
      {/* Anything the server holds that this build's catalogue has lost — a mode
          from a newer build, or a `custom:` entry. Drawn rather than hidden: an
          id nobody can see is still counted, cannot be removed, and is written
          back on every Save, which is exactly what the seeded `fat_loss`
          speciality turned out to be. */}
      {modes.some((id) => !TRAINING_MODES.some((m) => m.id === id)) ? (
        <ChipRow top={10}>
          {modes
            .filter((id) => !TRAINING_MODES.some((m) => m.id === id))
            .map((id) => (
              <Chip
                key={id}
                label={modeLabel(id)}
                pressed
                disabled={disabled}
                onClick={() => toggleMode(id)}
              />
            ))}
        </ChipRow>
      ) : null}

      <GroupLabel>Areas you cover</GroupLabel>
      <p className="small" style={{ maxWidth: 620, marginTop: -4 }}>
        {modes.includes('home_visit')
          ? 'You said you take home visits — this is the answer to “how far”, and without it that is not something a client can act on.'
          : 'The neighbourhoods a client would recognise. Useful even without home visits: it is how somebody decides you are near enough.'}
      </p>
      <ChipRow top={10}>
        {areas.map((area) => (
          // A pressed chip that un-presses. Every area on this row is chosen by
          // definition, so the toggle a trainer already knows from every other
          // chip row in the app is the remove.
          <Chip
            key={area}
            label={area}
            pressed
            disabled={disabled}
            onClick={() => onChange({ ...value, areas: areas.filter((a) => a !== area) })}
          />
        ))}
        {!addingArea ? (
          <AddChip
            label={areas.length === 0 ? 'Add an area' : 'Add another'}
            disabled={disabled || atAreaCap}
            onClick={() => setAddingArea(true)}
          />
        ) : null}
      </ChipRow>
      {atAreaCap ? (
        <p className="small" style={{ marginTop: 8 }}>
          That is {AREA_CAP} — remove one to add another. The cap is about a row of tags staying
          readable, not about how far you will travel.
        </p>
      ) : null}
      {addingArea ? (
        <AddOwn
          id="pf-area-add"
          label="Which area?"
          placeholder="Indiranagar"
          hint="One neighbourhood at a time, as a client would say it."
          onAdd={addArea}
          onCancel={() => setAddingArea(false)}
        />
      ) : null}
    </>
  );
}
