'use server';

import { getToken } from '@/lib/auth/session';
import { currentMonth } from '@/lib/money/period';
import { getSummary } from '@/lib/business/api';
import { loadClaims } from '@/lib/claims/actions';

/**
 * THE MONEY FIGURES ON THE PHONE'S *MORE* TILES (2 Dec 2026).
 *
 * The bar used to fold the money book's one alert into a red dot on *More*; the
 * launcher puts it back as a figure on the tile that owns it. Read when the sheet
 * OPENS, not in the shell's layout: the layout runs on every hard load and every
 * refresh, and two money reads there would add their latency to every screen in
 * the app for a sheet most visits never open.
 *
 * Every figure is the server's own (`/v1/money/summary`'s `now`, the same numbers
 * the Payments tiles and Today's week card show), so the tile cannot disagree with
 * the page it opens. `null` on any failure: the tiles then keep their one-line
 * descriptions rather than showing a zero that is not true.
 */
export interface LauncherFigures {
  /** Owed as of today, late or not. */
  owed: number;
  /** The part of `owed` past its grace — the only reason a figure turns red. */
  overdue: number;
  clientsOwing: number;
  /** Collected so far this month. */
  collected: number;
  /** Clients' "I've paid" reports waiting to be confirmed; null when unread. */
  toConfirm: number | null;
}

export async function loadLauncherFigures(): Promise<LauncherFigures | null> {
  if (!(await getToken())) return null;
  try {
    const [summary, claims] = await Promise.all([getSummary(currentMonth(Date.now())), loadClaims('open')]);
    return {
      owed: summary.now.pending,
      overdue: summary.now.overdue,
      clientsOwing: summary.now.clientsOwing,
      collected: summary.total.collected,
      toConfirm: claims ? claims.length : null,
    };
  } catch {
    return null;
  }
}
