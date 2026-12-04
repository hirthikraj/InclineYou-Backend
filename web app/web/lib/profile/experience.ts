import type { CoachedPlace } from './api';
import { EXPERIENCE_BANDS, type Option } from '@/lib/setup/options';

/**
 * THE EXPERIENCE TAB'S RULES (V57, 4 Dec 2026). Pure, so the tab, the preview and the join page read them one way.
 */

/** `TrainerService.EXPERIENCE_WITH`. Adults only (25 Sep 2026), so there is no teenagers entry. */
export const EXPERIENCE_WITH: Option[] = [
  { id: 'beginners', label: 'Beginners' },
  { id: 'busy_professionals', label: 'Busy professionals' },
  { id: 'women', label: 'Women' },
  { id: 'over_50s', label: 'Over 50s' },
  { id: 'athletes', label: 'Athletes' },
  { id: 'injury_return', label: 'Coming back from injury' },
  { id: 'natal', label: 'Before and after pregnancy' },
];
export const MAX_EXPERIENCE_WITH = 4;
export const MAX_HIGHLIGHTS = 3;
export const MAX_HIGHLIGHT = 120;
export const MAX_PLACES = 10;
export const MAX_PLACE = 80;
export const FIRST_YEAR = 1950;

export function thisYear(now = new Date()): number {
  return now.getFullYear();
}

/** `TrainerService.bandOf`. */
export function bandOf(years: number): string {
  if (years < 1) return 'lt1';
  if (years <= 2) return '1_2';
  if (years <= 5) return '3_5';
  if (years <= 10) return '6_10';
  return '10_plus';
}

export function bandLabel(id: string): string {
  return EXPERIENCE_BANDS.find((b) => b.id === id)?.label ?? '';
}

/** "8 years", "Less than a year", "1 year". */
export function yearsLabel(years: number): string {
  if (years < 1) return 'Less than a year';
  return `${years} year${years === 1 ? '' : 's'}`;
}

/** What a client reads as the headline figure: the year when the trainer chose it, else the band. */
export function experienceLine(e: { band: string; since: number | null; showSince: boolean }): string {
  if (e.since && e.showSince) return `Coaching since ${e.since}`;
  const band = e.since ? bandOf(thisYear() - e.since) : e.band;
  return bandLabel(band);
}

/** "2018 – now", "2016 – 2018", "2019", "". */
export function yearsOf(p: CoachedPlace): string {
  if (p.current) return p.from ? `${p.from} – now` : 'Now';
  if (p.from && p.to) return p.from === p.to ? String(p.from) : `${p.from} – ${p.to}`;
  return p.from ? `From ${p.from}` : p.to ? `Until ${p.to}` : '';
}

/** Newest first: current places, then by the year they started (and ended), latest first. Undated ones last. */
export function newestFirst(places: CoachedPlace[]): CoachedPlace[] {
  const key = (p: CoachedPlace) => (p.current ? 10_000 : 0) + (p.to ?? p.from ?? 0);
  return [...places].sort((a, b) => key(b) - key(a) || (b.from ?? 0) - (a.from ?? 0));
}

/** "beginners and busy professionals", "women, athletes and over 50s". Lowercased after the first for a sentence. */
export function withSentence(ids: string[]): string {
  const labels = ids.map((id) => EXPERIENCE_WITH.find((o) => o.id === id)?.label ?? id).map((l) => l.toLowerCase());
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

/**
 * Whether the bio's own "eight years" agrees with the start year, for the aside's *Check this*. Finds the first
 * "<n> years" or "<word> years" in the bio; `null` when the bio names no number of years or there is no year to check.
 * A claim one year off counts as matching: "8 years" in a bio written last spring is not a contradiction.
 */
export function bioCheck(bio: string, since: number | null): { quote: string; claimed: number; actual: number; ok: boolean } | null {
  if (!since) return null;
  const m = bio.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\+?\s+years?\b(?:\s+[A-Za-z’']+){0,3}/i);
  if (!m) return null;
  const raw = m[1].toLowerCase();
  const claimed = /^\d+$/.test(raw) ? Number(raw) : WORDS[raw];
  const actual = thisYear() - since;
  return { quote: m[0].trim(), claimed, actual, ok: Math.abs(claimed - actual) <= 1 };
}
