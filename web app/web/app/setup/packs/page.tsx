import { PacksForm } from '@/components/setup/PacksForm';
import { getPacks } from '@/lib/setup/api';
import { requireSetup } from '@/lib/setup/guard';

export const metadata = { title: 'What you sell · InclineYou' };

/** Step 4 · what you sell (redesigned 5 Dec 2026) — your packs, and the gym's. */
export default async function Page() {
  const state = await requireSetup();
  const packs = await getPacks();
  return <PacksForm state={state} packs={packs} />;
}
