/**
 * THE BODY MAP'S VOCABULARY (3 Dec 2026) — what a trainer calls each library target, the three groups the
 * muscle buttons sit in, and the two kit presets of *Training with*.
 *
 * The library's targets are its own words (`levator scapulae`, `spine`, `cardiovascular system`); the screen says
 * what a trainer says. Anything not named here is drawn with its own name, capitalised, so a new target in the
 * seed shows up rather than disappearing.
 */

const LABEL: Record<string, string> = {
  'levator scapulae': 'Neck',
  spine: 'Lower back',
  'cardiovascular system': 'Cardio',
};

export const CARDIO = 'cardiovascular system';

export function muscleLabel(target: string): string {
  return LABEL[target] ?? (target ? target.charAt(0).toUpperCase() + target.slice(1) : target);
}

/** Body parts as the eyebrow over a muscle says them. */
const PART: Record<string, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  'upper arms': 'Upper arms',
  'lower arms': 'Forearms',
  waist: 'Core',
  'upper legs': 'Legs',
  'lower legs': 'Calves',
  neck: 'Neck',
  cardio: 'Cardio',
};

export function partLabel(bodyPart: string): string {
  return PART[bodyPart] ?? muscleLabel(bodyPart);
}

export const MUSCLE_GROUPS: { label: string; targets: string[] }[] = [
  {
    label: 'Upper body',
    targets: ['levator scapulae', 'traps', 'delts', 'pectorals', 'serratus anterior', 'biceps', 'triceps', 'forearms', 'lats', 'upper back'],
  },
  { label: 'Core', targets: ['abs', 'spine'] },
  { label: 'Lower body', targets: ['glutes', 'quads', 'hamstrings', 'adductors', 'abductors', 'calves'] },
];

/**
 * *Training with* — which kit the list is narrowed to. There is no *Gym* choice: every exercise in the library can
 * be done in a gym, so it would list exactly what *Any kit* lists. *Home visit* is body weight and what a trainer
 * can carry into a living room; *No kit* is body weight alone. The keys are `equipment.key` (V9).
 */
export type TrainWith = 'any' | 'home' | 'none';

export const TRAIN_WITH: { value: TrainWith; label: string }[] = [
  { value: 'any', label: 'Any kit' },
  { value: 'home', label: 'Home visit' },
  { value: 'none', label: 'No kit' },
];

const HOME_KIT = [
  'body_weight', 'dumbbell', 'kettlebell', 'resistance_band', 'mini_band', 'suspension_trainer', 'stability_ball',
  'medicine_ball', 'skipping_rope', 'battle_rope', 'roller', 'ab_wheel', 'sandbag', 'gada_mace', 'indian_club',
  'weight_plate', 'bosu_ball', 'rope', 'assisted',
];

export function kitKeysFor(train: TrainWith): string[] {
  if (train === 'home') return HOME_KIT;
  if (train === 'none') return ['body_weight', 'assisted'];
  return [];
}
