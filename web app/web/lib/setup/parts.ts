/**
 * THE EIGHT STEPS IN SIX PARTS (5 Dec 2026).
 *
 * The redesigned setup tells the flow as six parts — the intro's cards and the progress segments over every step —
 * while the flow itself stays the eight steps in `SETUP_STEPS`, in that order. One list, so the two cannot disagree.
 */
import { SETUP_STEPS, isSettled, type SetupState, type SetupStep } from './steps';

export interface SetupPart {
  steps: SetupStep[];
  /** The intro card's title. */
  title: string;
  /** The progress bar's label. */
  short: string;
  body: string;
  /** What it fills in on the page preview. */
  preview: string;
}

export const SETUP_PARTS: SetupPart[] = [
  { steps: ['name'], title: 'About you', short: 'About you', body: 'Your name, your gender and a line under your name', preview: 'Your name' },
  { steps: ['coach'], title: 'How you coach', short: 'How you coach', body: 'On your own or for a gym, and where you train', preview: 'Where you train' },
  { steps: ['hours'], title: 'When you work', short: 'When you work', body: 'The hours clients book their sessions inside', preview: 'When you coach' },
  { steps: ['packs'], title: 'What you sell', short: 'What you sell', body: 'Your packs and what each one costs', preview: 'Packs and prices' },
  { steps: ['payment'], title: 'How you get paid', short: 'Getting paid', body: 'Your UPI ID, or do it later', preview: 'Pay by UPI' },
  {
    steps: ['experience', 'specialities', 'certifications', 'languages'],
    title: 'What you’re known for',
    short: 'Known for',
    body: 'Experience, specialities, certificates and languages',
    preview: 'Experience and specialities',
  },
];

// Every step is in exactly one part, in flow order — checked once at load so a new step cannot go missing silently.
if (SETUP_PARTS.flatMap((p) => p.steps).join() !== SETUP_STEPS.join()) {
  throw new Error('SETUP_PARTS must hold SETUP_STEPS in order');
}

export function partOf(step: SetupStep): number {
  return SETUP_PARTS.findIndex((p) => p.steps.includes(step));
}

export function partSettled(part: SetupPart, state: SetupState): boolean {
  return part.steps.every((s) => isSettled(s, state));
}
