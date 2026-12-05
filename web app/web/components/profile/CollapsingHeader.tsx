'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * The profile's header, which folds to its tab strip once the page is scrolled (5 Dec 2026). On a phone the subtitle,
 * the progress and the two buttons stood ~150px above every tab's content for the whole scroll.
 *
 * The page scrolls in `.body`, the header's sibling, so that is what is listened to. Two thresholds, not one: folding
 * the header gives `.body` more height, and on a page barely longer than the screen a single threshold would fold and
 * unfold on every frame. It only folds when there is enough to scroll that it will stay folded.
 */
export function CollapsingHeader({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    const body = ref.current?.parentElement?.querySelector<HTMLElement>('.body');
    if (!body) return;
    const onScroll = () => {
      const y = body.scrollTop;
      setFolded((was) => {
        if (was) return y > 8;
        return y > 56 && body.scrollHeight - body.clientHeight > 200;
      });
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => body.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div ref={ref} className={`${className}${folded ? ' is-folded' : ''}`}>
      {children}
    </div>
  );
}
