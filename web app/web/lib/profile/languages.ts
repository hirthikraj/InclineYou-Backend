import { LANGUAGES, LANGUAGES_ON_CARD, isCustom, labelFor } from '@/lib/setup/options';

/**
 * THE LANGUAGES TAB'S RULES (4 Dec 2026, V59). Web only: `lib/setup/options.ts` is the phone's list, so the native
 * names and the levels live here, keyed by the same ids.
 */
export const NATIVE: Record<string, string> = {
  ta: 'தமிழ்',
  hi: 'हिन्दी',
  te: 'తెలుగు',
  ml: 'മലയാളം',
  kn: 'ಕನ್ನಡ',
  mr: 'मराठी',
  bn: 'বাংলা',
  gu: 'ગુજરાતી',
  pa: 'ਪੰਜਾਬੀ',
  ur: 'اردو',
  or: 'ଓଡ଼ିଆ',
};

/** `TrainerService.LANGUAGE_LEVELS`. An absent level is fluent: what every list before V59 meant. */
export const LANGUAGE_LEVELS: { id: string; label: string; means: string }[] = [
  { id: 'fluent', label: 'Fluent', means: 'you can explain anything' },
  { id: 'comfortable', label: 'Comfortable', means: 'sessions run fine' },
  { id: 'basic', label: 'Basic', means: 'counting reps and simple cues' },
];

export function levelOf(levels: Record<string, string> | undefined, id: string): string {
  const l = levels?.[id];
  return LANGUAGE_LEVELS.some((x) => x.id === l) ? (l as string) : 'fluent';
}

/** "Tamil · தமிழ்", or the plain label when there's no native name (English, one the trainer typed). */
export function languageName(id: string, withNative = true): string {
  const label = labelFor(id, LANGUAGES);
  return withNative && !isCustom(id) && NATIVE[id] ? `${label} · ${NATIVE[id]}` : label;
}

/**
 * What a client reads: the first `LANGUAGES_ON_CARD` in order, each marked when it is not fluent, then a count.
 * "Tamil, English, Hindi (basic) and 2 more".
 */
export function languagesLine(ids: string[], levels: Record<string, string> | undefined): string {
  const named = ids.slice(0, LANGUAGES_ON_CARD).map((id) => {
    const l = levelOf(levels, id);
    return l === 'fluent' ? labelFor(id, LANGUAGES) : `${labelFor(id, LANGUAGES)} (${l})`;
  });
  const more = ids.length - named.length;
  if (more > 0) return `${named.join(', ')} and ${more} more`;
  if (named.length <= 1) return named[0] ?? '';
  return `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
}
