import { HoursForm } from '@/components/setup/HoursForm';
import { getHours } from '@/lib/setup/api';
import { requireSetup } from '@/lib/setup/guard';

export const metadata = { title: 'When you work · InclineYou' };

/**
 * Step 3 · when you work (redesigned 5 Dec 2026).
 *
 * The stored windows are passed down rather than counted, because this step's form has to show back more than the
 * progress bar does: a resumed trainer sees the week they saved, not the default drawn over it.
 */
export default async function Page() {
  const state = await requireSetup();
  const stored = await getHours();
  return <HoursForm stored={stored} state={state} />;
}
