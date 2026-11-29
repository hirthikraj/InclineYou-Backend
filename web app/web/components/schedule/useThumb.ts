'use client';

import { useLayoutEffect, useState } from 'react';

/**
 * THE SLIDING THUMB (27 Nov 2026) — a segmented control whose white pill
 * TRAVELS to the option pressed, instead of jumping.
 *
 * The thumb is one element behind the buttons, sized and placed from the
 * pressed button's own box, so it fits labels of any width (*By client* is
 * wider than *By time*) and follows them when the font loads or the toolbar
 * reflows (a ResizeObserver, not a guess). The motion is a transition on
 * `transform` and `width` in app.css, and `prefers-reduced-motion` turns it
 * into a jump. Until the first measurement the thumb is hidden and the
 * pressed button keeps its own plate, so nothing is ever unmarked.
 *
 * `key` is whatever names the pressed option; a change re-measures.
 */
export function useThumb<T extends HTMLElement>(key: string) {
  /* A callback ref held in state, not `useRef`: the element is what the
     effect depends on, and React's refs rule refuses a ref object handed out
     of a hook and read during render. */
  const [el, ref] = useState<T | null>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      setBox(on ? { x: on.offsetLeft, w: on.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, key]);

  return [ref, box] as const;
}
