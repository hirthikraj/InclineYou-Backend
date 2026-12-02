'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

import { PRIMARY } from './nav';

/**
 * `G` then a letter: go to a section (1 Dec 2026).
 *
 * The letters were drawn for months (the palette's *Go to* rows print `G T`,
 * `G S` …, built from `PRIMARY[].accel`) and nothing listened for them, so the
 * hint was a promise the product broke. This is the listener, reading the SAME
 * `accel` field the palette prints, so a hint and its key cannot drift apart.
 *
 * The sequence, as Linear and GitHub run it: press `G`, release, press the
 * letter within `WINDOW_MS`. Any other key, or a pause, disarms it.
 *
 * It stands down whenever the keys mean something else:
 *  - typing: an input, textarea, select or contenteditable has focus (so a
 *    trainer typing "gs" into a note, or into the palette, types "gs");
 *  - a chord: ⌘, Ctrl or Alt held (⌘K is the palette's, and browsers own the
 *    rest), or the key is auto-repeating, or an IME is composing;
 *  - a modal surface is open: a dialog owns the keyboard while it shows;
 *  - someone else already handled the key (`defaultPrevented`).
 * Shift is allowed through only as "not pressed": `G` then `Shift+S` is not
 * the sequence, so capitals typed outside a field do nothing.
 */
const WINDOW_MS = 1200;

/** The letter after `G`, lower-cased, to the route it opens. From `nav.tsx`. */
const ROUTES: ReadonlyMap<string, string> = new Map(
  PRIMARY.filter((d) => d.accel).map((d) => [d.accel.toLowerCase(), d.href]),
);

function isTyping(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function modalOpen(): boolean {
  return document.querySelector('[aria-modal="true"], dialog[open]') !== null;
}

export function useGoShortcuts(): void {
  const router = useRouter();

  useEffect(() => {
    let armedAt = 0;

    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.isComposing) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) {
        armedAt = 0;
        return;
      }
      if (isTyping(document.activeElement) || isTyping(e.target as Element | null)) return;
      if (modalOpen()) return;

      const key = e.key.toLowerCase();
      const armed = armedAt > 0 && e.timeStamp - armedAt <= WINDOW_MS;

      if (armed) {
        armedAt = 0;
        const href = ROUTES.get(key);
        if (href) {
          e.preventDefault();
          router.push(href);
          return;
        }
        // `G G` re-arms rather than dying, so a doubled first press still works.
        if (key !== 'g') return;
      }
      if (key === 'g') armedAt = e.timeStamp;
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);
}
