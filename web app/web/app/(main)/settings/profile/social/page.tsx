import { SocialPanel } from '@/components/settings/SocialPanel';
import { getJoinPage } from '@/lib/join/api';
import { getIdentity } from '@/lib/profile/api';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Social links · InclineYou' };

/** The join page is read for *Link back from Instagram*; `cache()`d, so the layout's read of it is the same request. */
export default async function Page() {
  const [identity, join] = await Promise.all([getIdentity(), getJoinPage()]);

  return <SocialPanel initial={identity} join={join} />;
}
