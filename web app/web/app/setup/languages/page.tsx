import { KnownForForm } from '@/components/setup/KnownForForm';
import { getIdentity } from '@/lib/profile/api';
import { requireSetup } from '@/lib/setup/guard';

export const metadata = { title: 'Known for · InclineYou' };

/**
 * Step 6 · known for (redesigned 5 Dec 2026). Experience, specialities, certifications and languages are one page now;
 * each of the four routes draws it, so a link to any of them (the intro, the Done screen, a skipped step) lands here.
 */
export default async function Page() {
  const [state, identity] = await Promise.all([requireSetup(), getIdentity()]);
  return <KnownForForm state={state} identity={identity} />;
}
