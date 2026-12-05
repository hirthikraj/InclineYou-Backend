import { CoachForm } from '@/components/setup/CoachForm';
import { requireSetup } from '@/lib/setup/guard';

export const metadata = { title: 'How you coach · InclineYou' };

/** Step 2 · how you coach — whose clients they are, and where you train them (5 Dec 2026). */
export default async function Page() {
  const state = await requireSetup();
  return <CoachForm state={state} />;
}
