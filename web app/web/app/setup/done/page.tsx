import { Done } from '@/components/setup/Done';
import { getHours, getPacks } from '@/lib/setup/api';
import { requireFinished } from '@/lib/setup/guard';

export const metadata = { title: 'You’re set up · InclineYou' };

/**
 * `/setup/done` (redrawn 5 Dec 2026 in the six-part frame). The week and the packs are read so each part's row can say
 * what it saved rather than only that it was answered.
 *
 * `requireFinished` rather than `requireSetup`: the request that stamps the profile complete navigates here, so the flow
 * guard would bounce a trainer off the screen that exists to tell them they finished.
 */
export default async function Page() {
  const [state, hours, packs] = await Promise.all([requireFinished(), getHours(), getPacks()]);
  return <Done state={state} hours={hours} packs={packs} />;
}
