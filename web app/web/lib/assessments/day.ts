/**
 * DATES THAT PRINT THE SAME ON THE SERVER AND IN EVERY BROWSER (3 Dec 2026).
 *
 * `Intl.DateTimeFormat('en-IN', { month: 'short' })` is not one answer: Node's ICU and a phone's browser disagree on
 * September (*Sept* against *Sep*), and an instant formatted with no time zone lands on the device's day, not the
 * workspace's. Either difference is a hydration failure on a server-rendered list — the Assessments board's *Oldest
 * from 11 Sept* was the one seen on a phone, and React then re-rendered the whole root on the client, which is where
 * the layout's inline theme script raised *Encountered a script tag*. So: a fixed month list, and instants read on
 * India's calendar by arithmetic (the workspace zone the rest of this list already assumes; IST has no DST).
 *
 * No `server-only` (trap 18): both the server render and the browser call it, which is the point.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_MS = 5.5 * 3_600_000;

/** `yyyy-MM-dd` → `11 Sep`. */
export function dayLabel(iso: string): string {
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  return `${d} ${MONTHS[m - 1] ?? ''}`.trim();
}

/** An instant (epoch ms) → the `yyyy-MM-dd` it falls on in India. */
export function istIso(ms: number): string {
  return new Date(ms + IST_MS).toISOString().slice(0, 10);
}

/** An instant → `11 Sep`, on India's calendar. */
export function instantLabel(ms: number): string {
  return dayLabel(istIso(ms));
}

/** Today, `yyyy-MM-dd`, on India's calendar — read once by a server page and handed down, so both renders agree. */
export function todayIst(): string {
  return istIso(Date.now());
}
