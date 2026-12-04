import { SPECIALITIES, labelFor } from '@/lib/setup/options';

/**
 * THE SPECIALITIES TAB'S RULES (4 Dec 2026, V58). Web only: `lib/setup/options.ts` is the phone's list and has no
 * groups, so they live here, keyed by the same ids.
 */
export const MAX_SPECIALITY_NOTE = 100;

export const SPECIALITY_GROUPS: { label: string; ids: string[] }[] = [
  { label: 'Goals', ids: ['strength', 'weight_loss', 'muscle_gain', 'general_fitness', 'functional', 'mobility'] },
  { label: 'Training styles', ids: ['powerlifting', 'calisthenics', 'bodybuilding', 'hiit', 'yoga'] },
  { label: 'Special care', ids: ['rehab', 'natal', 'senior', 'womens_health', 'diabetes'] },
  { label: 'Sport', ids: ['sports', 'running'] },
];

/** A placeholder per speciality for "How you coach it", so the empty field shows the kind of line that helps. */
export const NOTE_HINTS: Record<string, string> = {
  strength: 'e.g. Barbell basics, 3 days a week, tested every 4 weeks',
  weight_loss: 'e.g. Strength training plus simple food habits, no crash diets',
  muscle_gain: 'e.g. Progressive overload with a protein target you can hit',
  general_fitness: 'e.g. A bit of everything, built around your week',
  functional: 'e.g. Carry, push, pull and squat for everyday life',
  mobility: 'e.g. 10 minutes of mobility in every session',
  powerlifting: 'e.g. Squat, bench and deadlift on a meet-style plan',
  calisthenics: 'e.g. From the first push-up to the first muscle-up',
  bodybuilding: 'e.g. Show prep with weekly check-ins',
  hiit: 'e.g. Short intervals, scaled to your fitness',
  yoga: 'e.g. Hatha basics for strength and calm',
  rehab: 'e.g. With your physio’s plan, never instead of it',
  natal: 'e.g. Gentle strength, cleared by your doctor first',
  senior: 'e.g. Balance and strength to stay independent',
  womens_health: 'e.g. Strength training that works with PCOS or thyroid',
  diabetes: 'e.g. Regular, steady training alongside your doctor’s advice',
  sports: 'e.g. Speed and strength for your sport’s season',
  running: 'e.g. Strength work for runners, from 5K to marathon',
};

/**
 * WHAT CLIENTS CAME FOR, read from the words of their goals. Goals are free text, so this is a reading, and the card
 * says so: a goal can match two specialities, and one that matches none is left out. "no bulk" is not a muscle goal, so
 * a "no <word>" is dropped before matching.
 */
const CAME_FOR: [string, RegExp][] = [
  ['weight_loss', /\b(lose|losing|loss|fat|slim|weight|inches)\b/],
  ['muscle_gain', /\b(muscle|bulk|mass|bigger|size)\b/],
  ['strength', /\b(strong|stronger|strength|bench|deadlift|squat|lifting|lift)\b/],
  ['general_fitness', /\b(fit|fitter|fitness|tone|toned|habit|active|stamina|healthy)\b/],
  ['natal', /\b(baby|pregnan\w*|post-?natal|pre-?natal|postpartum)\b/],
  ['rehab', /\b(back|knee|shoulder|injur\w*|rehab|pain|layoff|surgery)\b/],
  ['running', /\b(run|running|5k|10k|marathon)\b/],
  ['mobility', /\b(mobility|flexib\w*|stiff\w*)\b/],
];

export function cameFor(goals: string[]): { counts: { id: string; label: string; n: number }[]; read: number } {
  const tally = new Map<string, number>();
  let read = 0;
  for (const g of goals) {
    const text = g.toLowerCase().replace(/\bno\s+\w+/g, ' ');
    let hit = false;
    for (const [id, re] of CAME_FOR) {
      if (re.test(text)) {
        tally.set(id, (tally.get(id) ?? 0) + 1);
        hit = true;
      }
    }
    if (hit) read += 1;
  }
  const counts = [...tally.entries()]
    .map(([id, n]) => ({ id, label: labelFor(id, SPECIALITIES), n }))
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  return { counts, read };
}
