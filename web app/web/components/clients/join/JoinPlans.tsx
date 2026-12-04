'use client';

import Link from 'next/link';

import type { JoinPackOption } from '@/lib/join/api';
import { planLine } from '@/lib/join/types';
import { Switch } from '@/web-components/ui/Switch';

/**
 * THE JOIN PAGE'S PACKS, redrawn from the reference (4 Dec 2026). Every pack on the trainer's own price list gets one row,
 * with its price and a switch. The page offers the packs in price-list order, the same order drawn here. The old
 * *On your page* list had a grip and an order of its own, so the trainer was answering one question twice.
 *
 * While nothing is switched on, everybody joins without a pack, so that choice is a sentence. Once a pack is on, it
 * becomes a switch of its own.
 */
const INR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export function JoinPlans({
  packs,
  offered,
  onChange,
  allowNoPlan,
  onAllowNoPlan,
  max,
}: {
  /** The trainer's own active packs, in price-list order. */
  packs: JoinPackOption[];
  /** Ids on the page. */
  offered: string[];
  onChange: (ids: string[]) => void;
  allowNoPlan: boolean;
  onAllowNoPlan: (on: boolean) => void;
  max: number;
}) {
  const on = new Set(offered);
  const count = packs.filter((p) => on.has(p.id)).length;
  const full = count >= max;
  /* Price-list order, whatever order the ids were stored in. */
  const toggle = (id: string, next: boolean) =>
    onChange(packs.filter((p) => (p.id === id ? next : on.has(p.id))).map((p) => p.id));

  if (packs.length === 0) {
    return (
      <p className="jlx-empty">
        Your price list is empty, so there is nothing to offer yet. Add packs on{' '}
        <Link className="inv-link" href="/business/packages">Business → Packages</Link>.
      </p>
    );
  }

  return (
    <>
      <ul className="jlx-packs" aria-label="Packs on your price list">
        {packs.map((p) => {
          const isOn = on.has(p.id);
          return (
            <li key={p.id} className={`jlx-pack${isOn ? ' is-on' : ''}`}>
              <span className="jlx-pack__t">
                <b>{p.name}</b>
                <span>{planLine(p)}</span>
              </span>
              <b className="jlx-pack__a">{INR.format(p.amount)}</b>
              <Switch
                checked={isOn}
                disabled={!isOn && full}
                label={`Offer ${p.name} on your join page`}
                onChange={(next) => toggle(p.id, next)}
              />
            </li>
          );
        })}
      </ul>
      {full && <p className="jlx-pnote">That’s the most a page can show ({max}). Switch one off to offer another.</p>}
      {count === 0 ? (
        <p className="jlx-pnote jlx-pnote--info">
          <InfoDot />
          <span>None switched on, so people ask to join without picking a pack and you sell them one after you approve.</span>
        </p>
      ) : (
        <div className="jlx-pnote jlx-pnote--row">
          <span>
            <b>Let people join without a pack</b>
            <span>Adds a “Not sure yet” choice under your packs.</span>
          </span>
          <Switch checked={allowNoPlan} label="Let people join without a pack" onChange={onAllowNoPlan} />
        </div>
      )}
    </>
  );
}

function InfoDot() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.5v.5" strokeLinecap="round" />
    </svg>
  );
}
