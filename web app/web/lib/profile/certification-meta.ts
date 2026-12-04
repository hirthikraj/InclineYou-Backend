import { CERTIFICATIONS, CERTIFICATIONS_COMMON, NOT_CERTIFIED, type Option } from '@/lib/setup/options';

/**
 * How the Certifications tab files the catalogue (4 Dec 2026, from the reference). Web only. `lib/setup/options.ts`
 * is a copy of the phone's file and the phone has no categories, so they live here, keyed by the same ids.
 *
 * `issuer` is the short name drawn under a certificate's title. `lastsYears` is set only where the screen says how long
 * a certificate usually lasts, and that is CPR alone: first-aid cards are commonly valid for two years. The rest renew on
 * terms that differ by body and by year, and the screen would be guessing.
 */
export type CertCategory = 'personal' | 'speciality' | 'nutrition' | 'safety';

export const CERT_CATEGORIES: { id: 'popular' | CertCategory; label: string }[] = [
  { id: 'popular', label: 'Popular' },
  { id: 'personal', label: 'Personal training' },
  { id: 'speciality', label: 'Speciality' },
  { id: 'nutrition', label: 'Nutrition' },
  { id: 'safety', label: 'Safety' },
];

const META: Record<string, { issuer: string; category: CertCategory; lastsYears?: number }> = {
  k11_cpt: { issuer: 'K11 Academy', category: 'personal' },
  ace_cpt: { issuer: 'ACE', category: 'personal' },
  nasm_cpt: { issuer: 'NASM', category: 'personal' },
  issa_cpt: { issuer: 'ISSA', category: 'personal' },
  acsm_cpt: { issuer: 'ACSM', category: 'personal' },
  golds: { issuer: 'Gold’s Gym Fitness Institute', category: 'personal' },
  spefl_l4: { issuer: 'SPEFL-SC · NSQF', category: 'personal' },
  nsca_cscs: { issuer: 'NSCA', category: 'speciality' },
  nasm_ces: { issuer: 'NASM', category: 'speciality' },
  ace_gfi: { issuer: 'ACE', category: 'speciality' },
  ryt_200: { issuer: 'Yoga Alliance', category: 'speciality' },
  pn_l1: { issuer: 'Precision Nutrition', category: 'nutrition' },
  nasm_cnc: { issuer: 'NASM', category: 'nutrition' },
  issa_nutritionist: { issuer: 'ISSA', category: 'nutrition' },
  cpr: { issuer: 'First aid', category: 'safety', lastsYears: 2 },
};

const CATEGORY_LABEL: Record<CertCategory, string> = {
  personal: 'Personal training',
  speciality: 'Speciality',
  nutrition: 'Nutrition',
  safety: 'Safety',
};

/** The catalogue a trainer can add from: everything but "Not certified yet", which is the radio above the list. */
export const ADDABLE: Option[] = CERTIFICATIONS.filter((o) => o.id !== NOT_CERTIFIED);

export function metaOf(id: string): { issuer: string; category: CertCategory | null; categoryLabel: string; lastsYears?: number } {
  const m = META[id];
  if (!m) return { issuer: 'Added by you', category: null, categoryLabel: '' };
  return { ...m, categoryLabel: CATEGORY_LABEL[m.category] };
}

/** The title without the issuer prefix the catalogue's label carries: "K11 — Certified Personal Trainer" → "Certified Personal Trainer". */
export function titleOf(label: string): string {
  const i = label.indexOf(' — ');
  return i > 0 ? label.slice(i + 3) : label;
}

export function inCategory(o: Option, cat: 'popular' | CertCategory): boolean {
  if (cat === 'popular') return CERTIFICATIONS_COMMON.includes(o.id);
  return META[o.id]?.category === cat;
}
