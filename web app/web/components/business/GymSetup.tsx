'use client';

import { useState } from 'react';

import { GymPicker, type GymChoice } from '@/components/profile/GymPicker';
import { saveGym } from '@/lib/profile/actions';
import type { PlaceHit, StoredGymPlace } from '@/lib/places/types';
import { MAX_GYM_NAME, MAX_MAP_LINK, looksLikeUrl } from '@/lib/profile/work';
import { rupees } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { GymShell } from './GymPanels';

/**
 * THE GYM ITSELF, ON THE GYM SHARE PAGE (4 Dec 2026, the owner's call) — the one place a trainer sets it up, changes
 * it or turns Gym share off. Work & hours and Packages show it read-only and point here.
 *
 * Two shapes: `GymSetupCard`, the whole page for a trainer with no gym (the Business pane draws the row muted with
 * *Set up* and lands here); and `GymPane`, the header chip's side pane once there is one. Both save through
 * `saveGym`, which keeps the profile's rules (a picked place or a typed name, never both; `gym_floor` added). The
 * gym is still ONE field on the trainer, so the profile and the client portal show whatever is saved here.
 */
export type SavedGym = { name: string; place: StoredGymPlace | null; mapLink: string };

/** A stored directory row, or a fresh pick, as `saveGym` sends it (the server keeps the coordinates it has). */
function asHit(p: PlaceHit | StoredGymPlace | null): PlaceHit | null {
  if (!p) return null;
  if ('lat' in p) return p;
  return { placeId: p.placeId, name: p.name, address: p.address ?? '', city: p.city ?? '', lat: null, lng: null, mapLink: p.mapLink ?? '' };
}

function useGymDraft(saved: SavedGym) {
  const [choice, setChoice] = useState<GymChoice>({ name: saved.name, place: saved.place });
  const [mapLink, setMapLink] = useState(saved.mapLink);
  const [touched, setTouched] = useState(false);
  const link = mapLink.trim();
  const linkBroken = touched && link.length > 0 && !looksLikeUrl(link);
  const named = choice.name.trim() !== '' || choice.place !== null;
  const dirty = choice.name.trim() !== saved.name
    || (choice.place?.placeId ?? null) !== (saved.place?.placeId ?? null)
    || link !== saved.mapLink;
  return { choice, setChoice, mapLink, setMapLink, setTouched, linkBroken, named, dirty, link };
}

function GymFields({ d, disabled }: { d: ReturnType<typeof useGymDraft>; disabled: boolean }) {
  return (
    <>
      <div className="xc-f">
        <GymPicker
          id="gs-gym"
          label="Gym or studio"
          name={d.choice.name}
          place={d.choice.place}
          disabled={disabled}
          maxLength={MAX_GYM_NAME}
          onChange={(next) => {
            d.setChoice(next);
            // A picked place brings its map link; one already pasted is the trainer's and stays.
            if (!d.mapLink.trim() && next.place?.mapLink) d.setMapLink(next.place.mapLink);
          }}
        />
      </div>
      <div className="xc-f">
        <label className="xc-f__l" htmlFor="gs-map">Map link <span className="rpx-opt">optional</span></label>
        <input
          className="ctl"
          id="gs-map"
          type="url"
          inputMode="url"
          value={d.mapLink}
          maxLength={MAX_MAP_LINK}
          disabled={disabled}
          placeholder="https://maps.app.goo.gl/…"
          onBlur={() => d.setTouched(true)}
          onChange={(e) => d.setMapLink(e.target.value)}
        />
        {d.linkBroken
          ? <p className="rpx-line rpx-line--warn" style={{ margin: 0 }}>That doesn’t look like a link. Paste the one from the map’s Share button.</p>
          : <p className="xc-f__h">Clients see it on your profile, to find the gym.</p>}
      </div>
    </>
  );
}

const TURNS_ON = [
  'This page: your share of every gym pack, what the gym owes you, and the statement you send it',
  'A gym price list on Packages, with your part of each pack',
  'Gym clients when you add a client — the gym collects their money',
  'The gym’s name on your profile and in your clients’ portal',
];

/** The page for a trainer with no gym: what Gym share is, and the one form that turns it on. */
export function GymSetupCard({ hadRecords, onSaved }: { hadRecords: boolean; onSaved: () => Promise<void> }) {
  const d = useGymDraft({ name: '', place: null, mapLink: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setError(null);
    const res = await saveGym({ gymName: d.choice.name, gymPlace: asHit(d.choice.place), mapLink: d.link });
    if (res.ok) await onSaved();
    else setError(res.message);
    setPending(false);
  }

  return (
    <section className="gsu" aria-labelledby="gsu-t">
      <div className="gsu__intro">
        <span className="gsu__ic" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10h18" /><path d="M5 10v9" /><path d="M19 10v9" /><path d="M2 19h20" /><path d="M12 4 3 10h18z" />
          </svg>
        </span>
        <p className="gsu__k">Gym share is off</p>
        <h2 className="gsu__t" id="gsu-t">Coach at a gym? Set it up here.</h2>
        <p className="gsu__p">
          Independent trainers can leave this off. Add the gym you coach at and Gym share turns on.
        </p>
        <ul className="gsu__list">
          {TURNS_ON.map((t) => (
            <li key={t}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              <span>{t}</span>
            </li>
          ))}
        </ul>
        {hadRecords && (
          <p className="gsu__note">Your earlier pay terms, payouts and gym packs are kept, and come back when you add the gym.</p>
        )}
      </div>

      <div className="gsu__form xc-card">
        <header className="xc-card__hd"><h3>Your gym</h3></header>
        <div className="xc-card__b">
          <GymFields d={d} disabled={pending} />
          {error && <p className="msg msg--err" role="alert"><span>{error}</span></p>}
          <Button variant="primary" disabled={pending || !d.named || d.linkBroken} onClick={() => void save()}>
            {pending ? 'Turning on…' : 'Turn on Gym share'}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** The header chip's pane: change the gym, its map link, or turn Gym share off. */
export function GymPane({
  saved,
  owed,
  terms,
  onClose,
  onSaved,
}: {
  saved: SavedGym;
  /** What the gym owes over closed months — named before turning off. */
  owed: number;
  /** Whether pay terms are running — they stay, and say so. */
  terms: boolean;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const d = useGymDraft(saved);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);

  async function run(input: Parameters<typeof saveGym>[0], message: string) {
    setPending(true);
    setError(null);
    const res = await saveGym(input);
    setPending(false);
    if (res.ok) await onSaved(message);
    else setError(res.message);
  }

  return (
    <GymShell
      title="Your gym"
      sub="Saved here, shown on your profile and to your clients"
      label="Your gym"
      cards
      onClose={onClose}
      error={error}
      save={(size) => (
        <Button
          variant="primary"
          size={size}
          disabled={pending || !d.dirty || !d.named || d.linkBroken}
          onClick={() => void run({ gymName: d.choice.name, gymPlace: asHit(d.choice.place), mapLink: d.link }, 'Gym saved.')}
        >
          {pending ? 'Saving…' : 'Save'}
        </Button>
      )}
    >
      <section className="xc-card" aria-labelledby="gsp-gym-t">
        <header className="xc-card__hd"><h3 id="gsp-gym-t">Where you coach</h3></header>
        <div className="xc-card__b"><GymFields d={d} disabled={pending} /></div>
      </section>

      <section className="xc-card" aria-labelledby="gsp-off-t">
        <header className="xc-card__hd"><h3 id="gsp-off-t">Stopped coaching at {saved.name || 'this gym'}?</h3></header>
        <div className="xc-card__b">
          {!off ? (
            <>
              <p className="xc-f__h" style={{ fontSize: 12.5 }}>
                Turning Gym share off takes the gym off your profile and greys out this page. Nothing is deleted.
              </p>
              <Button variant="secondary" disabled={pending} onClick={() => setOff(true)}>Turn off Gym share</Button>
            </>
          ) : (
            <div className="gsp-off" role="group" aria-label="Turn off Gym share">
              <ul>
                {owed > 0 && <li><b>{saved.name || 'The gym'} still owes you {rupees(owed)}.</b> It stays in your book; record the payout when it comes.</li>}
                {terms && <li>Your pay terms, payouts and gym packs are kept, and come back if you add the gym again.</li>}
                <li>Your gym clients stay on your roster as they are.</li>
              </ul>
              <span className="gsp-off__b">
                <Button variant="danger" size="sm" disabled={pending}
                  onClick={() => void run({ gymName: '', gymPlace: null, mapLink: '' }, 'Gym share is off.')}>
                  {pending ? 'Turning off…' : 'Turn it off'}
                </Button>
                <Button variant="ghost" size="sm" disabled={pending} onClick={() => setOff(false)}>Keep it on</Button>
              </span>
            </div>
          )}
        </div>
      </section>
    </GymShell>
  );
}
