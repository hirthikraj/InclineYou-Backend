'use client';

import { useLayoutEffect, useRef } from 'react';

/**
 * ONE SHELL SURFACE AT A TIME (2 Dec 2026).
 *
 * The phone's shell has five things that open over the screen — *More*, the +,
 * the account sheet behind the avatar, the bell and search — and each kept its
 * own `open` in its own component. `TabBar` already refused *More* and the +
 * together, but nothing refused the rest: the bar stays live above every sheet
 * (app.css lifts it to z55), so a trainer with the account sheet up who pressed
 * *More* got a second sheet risen over the first, two scrims, two Escape
 * handlers and a grip on a grip.
 *
 * So the rule lives here, once: opening a surface closes whichever one was open.
 * The one being replaced closes INSTANTLY rather than gliding out — the new one
 * is rising into the same place, and two sheets in motion at one edge is the
 * stack this exists to prevent. Each caller passes the plain state setter for
 * that, never its focus-restoring close: focus belongs to the surface arriving.
 *
 * A module variable and not a context, because the five live in three different
 * trees (the bar in the shell, the avatar and bell in each screen's `TopBar`,
 * search in `PaletteHost`) and a provider over all of them would re-render the
 * shell every time one opened. A layout effect, so the old surface is gone
 * before the new one is painted — there is never a frame with both.
 */
type Owner = { close: () => void };

let owner: Owner | null = null;

export function useExclusiveSurface(open: boolean, close: () => void): void {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useLayoutEffect(() => {
    if (!open) return;
    const previous = owner;
    const me: Owner = { close: () => latest.current() };
    owner = me;
    if (previous) previous.close();
    return () => {
      if (owner === me) owner = null;
    };
  }, [open]);
}

/**
 * Close whatever is open. For the bar's tabs: a tab press means "take me there",
 * and a sheet left standing over the screen it took you to (or over the same
 * screen, when the tab was the current one) is the surface not listening.
 */
export function closeOpenSurface(): void {
  const previous = owner;
  owner = null;
  previous?.close();
}
