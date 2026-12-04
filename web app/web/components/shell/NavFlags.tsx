'use client';

import { createContext, useContext } from 'react';

import type { SectionPage } from './nav';

/**
 * WHAT THE TRAINER'S PROFILE SWITCHES ON IN THE NAVIGATION — one flag, so far.
 *
 * `nav.tsx` is a constant: a list of places. A place that exists only for some
 * trainers (*Gym share* is meaningless without a gym) cannot be a constant row,
 * and filtering it at the two surfaces that draw a section's pages — the pane and
 * the phone's sheet — would be two copies of one rule. So the rule is one helper
 * here, the flag arrives once from the layout (which already reads the profile for
 * the workspace switcher, so it costs nothing extra), and both surfaces read it.
 *
 * MUTED, NOT HIDDEN (4 Dec 2026, the owner's call). *Gym share* used to be left
 * out for a trainer with no gym, which left an independent trainer who starts at
 * a gym no way to find it. Now every trainer sees the row; without a gym it is
 * drawn muted with *Set up*, and the page itself is where the gym is set up — the
 * one place a trainer edits it.
 */
export interface NavFlags {
  /** A gym is on the profile (typed or picked). */
  hasGym: boolean;
}

const Ctx = createContext<NavFlags>({ hasGym: false });

export const NavFlagsProvider = Ctx.Provider;

export function useNavFlags(): NavFlags {
  return useContext(Ctx);
}

/** The pages of a section as this trainer sees them: all of them, with `off` on a page whose need is not met. */
export function visiblePages(pages: SectionPage[], flags: NavFlags): SectionPage[] {
  return pages.map((p) => (p.needs === 'gym' && !flags.hasGym ? { ...p, off: true } : p));
}
