'use client';

/**
 * THE BODY MAP (3 Dec 2026, from the reference) — a muscular figure, front and back, white with a soft grey edge
 * to every muscle; the picked muscle goes lime on both views at once.
 *
 * The drawing is `lib/exercises/bodyArt.ts`, each path keyed by the library's target. The map is the mouse's way
 * in; the muscle buttons under it are the keyboard's and the screen reader's, so the figure itself is one labelled
 * image and its paths are not tab stops — a body of forty-odd focusable shapes, in drawing order, would be a
 * worse way to reach *Quads* than the button that says it.
 *
 * *Shade by library size* tints each muscle by how many exercises it has, in three steps. Several muscles can be
 * picked at once, and `whole` (cardio, which no one muscle owns) tints the whole figure lightly.
 */

import { useId, useRef, useState, type CSSProperties } from 'react';

import { BODY_BACK, BODY_FRONT, OUTLINE_BACK, OUTLINE_FRONT, type BodyPathKind } from '@/lib/exercises/bodyArt';
import { muscleLabel } from '@/lib/exercises/muscles';

export type Tier = 0 | 1 | 2 | 3;

export interface ShadeSteps {
  tier: (n: number) => Tier;
  /** What each shade covers, from the counts themselves; a shade nothing falls in is left out. */
  legend: { tier: 1 | 2 | 3; lo: number; hi: number }[];
}

/**
 * The map's three shades, RELATIVE to the counts in front of the trainer: the muscles that have anything are put in
 * order and cut into thirds — fewest, middle, most. Fixed steps (1–25 · 26–65 · 66+) turned the map one colour as
 * soon as a filter narrowed it, which is exactly when the shading has something to say. A muscle with nothing stays
 * unshaded; equal counts always share a shade, so a third can hold more or fewer muscles than its share.
 */
export function shadeSteps(counts: Record<string, number>, targets: string[]): ShadeSteps {
  const ns = targets.map(t => counts[t] ?? 0).filter(n => n > 0).sort((a, b) => a - b);
  if (ns.length === 0) return { tier: () => 0, legend: [] };
  const distinct = [...new Set(ns)];
  /* Three or fewer different counts: one shade each, the most always the strongest. */
  const cut1 = distinct.length <= 3 ? (distinct.length === 3 ? distinct[0] : -1) : ns[Math.ceil(ns.length / 3) - 1];
  const cut2 = distinct.length <= 3 ? (distinct.length >= 2 ? distinct[distinct.length - 2] : -1) : ns[Math.ceil((2 * ns.length) / 3) - 1];
  const tier = (n: number): Tier => (n <= 0 ? 0 : n <= cut1 ? 1 : n <= cut2 ? 2 : 3);
  const legend: ShadeSteps['legend'] = [];
  for (const t of [1, 2, 3] as const) {
    const inIt = ns.filter(n => tier(n) === t);
    if (inIt.length > 0) legend.push({ tier: t, lo: inIt[0], hi: inIt[inIt.length - 1] });
  }
  return { tier, legend };
}

/* The two views' extent on the 1448 × 1448 sheet, measured once from the drawing, with a little air. */
const VIEW_BOX = '40 24 1368 1404';

export function BodyMap({
  picked,
  counts,
  steps,
  whole = false,
  also = [],
  tipOf,
  label: ariaLabel,
  onPick,
}: {
  picked: string[];
  counts?: Record<string, number>;
  /** The shades to draw, or null for the plain map. */
  steps?: ShadeSteps | null;
  whole?: boolean;
  /** Muscles drawn in the lighter lime: an exercise's *also works* (the exercise panel). */
  also?: string[];
  /** The tip's second word; the count by default. */
  tipOf?: (target: string) => string;
  label?: string;
  /** Absent: a picture to look at, not a control. */
  onPick?: (target: string) => void;
}) {
  /* Which muscle is under the pointer is state (both its halves light); where the tip sits is not — it follows
     the pointer through a ref, so moving the mouse does not re-render four hundred paths. */
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLSpanElement>(null);

  const label = ariaLabel ?? (picked.length > 0
    ? `Body map, front and back. Picked: ${picked.map(muscleLabel).join(', ')}.`
    : whole ? 'Body map, front and back. Cardio is picked.' : 'Body map, front and back.');

  function pathsOf(paths: [BodyPathKind, string][]) {
    return paths.map(([kind, d], i) => {
      if (kind === 'scalp') return <path key={i} d={d} className="bmap__scalp" />;
      if (kind === 'head') return <path key={i} d={d} className="bmap__head" />;
      if (kind === null) return <path key={i} d={d} className="bmap__skin" />;
      const n = counts?.[kind] ?? 0;
      return (
        <path
          key={i}
          d={d}
          className={`bmap__m${picked.includes(kind) ? ' is-on' : also.includes(kind) ? ' is-also' : ''}${hover === kind ? ' is-hov' : ''}`}
          data-muscle={kind}
          data-tier={steps ? steps.tier(n) : undefined}
          onClick={onPick ? () => onPick(kind) : undefined}
          onPointerMove={e => {
            const r = box.current?.getBoundingClientRect();
            if (r && tip.current) {
              tip.current.style.left = `${e.clientX - r.left}px`;
              tip.current.style.top = `${e.clientY - r.top}px`;
            }
            if (hover !== kind) setHover(kind);
          }}
        />
      );
    });
  }

  /* Each map names its own gradients. A phone keeps the hidden rail's map mounted beside the sheet's, and a
     shared id resolves to the first in the document — inside `display:none`, so the visible map's muscles had no
     fill, drew hollow and could not be tapped. */
  const gid = `bmap${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fills = { '--bm-fill': `url(#${gid}-m)`, '--bm-pick': `url(#${gid}-p)` } as CSSProperties;
  const front = pathsOf(BODY_FRONT);
  const back = pathsOf(BODY_BACK);

  return (
    <div className={`bmap${onPick ? '' : ' bmap--still'}`} ref={box} onPointerLeave={() => setHover(null)}>
      <svg viewBox={VIEW_BOX} role="img" aria-label={label} className={`bmap__svg${steps ? ' is-shade' : ''}${whole ? ' is-whole' : ''}`} style={fills}>
        <defs>
          <radialGradient id={`${gid}-m`} cx="45%" cy="38%" r="80%">
            <stop offset="0" className="bmap__g0" />
            <stop offset=".65" className="bmap__g0" />
            <stop offset="1" className="bmap__g1" />
          </radialGradient>
          <radialGradient id={`${gid}-p`} cx="45%" cy="38%" r="80%">
            <stop offset="0" className="bmap__p0" />
            <stop offset="1" className="bmap__p1" />
          </radialGradient>
        </defs>
        {[
          { paths: front, outline: OUTLINE_FRONT },
          { paths: back, outline: OUTLINE_BACK },
        ].map((v, i) => (
          <g key={i} onPointerLeave={() => setHover(null)}>
            <path d={v.outline} className="bmap__sil" />
            {v.paths}
            <path d={v.outline} className="bmap__out" />
          </g>
        ))}
        <text x="362" y="1418" className="bmap__l">Front</text>
        <text x="1086" y="1418" className="bmap__l">Back</text>
      </svg>
      <span ref={tip} className={`bmap__tip${hover ? ' is-on' : ''}`} aria-hidden="true">
        {hover && (
          <>
            {muscleLabel(hover)}
            <span>{tipOf ? tipOf(hover) : (counts?.[hover] ?? 0)}</span>
          </>
        )}
      </span>
    </div>
  );
}
