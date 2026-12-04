import { IdentityForm } from '@/components/settings/IdentityForm';
import { getJoinPage } from '@/lib/join/api';
import { getBusiness } from '@/lib/practice/api';
import { getIdentity } from '@/lib/profile/api';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Your profile · InclineYou' };

/**
 * IDENTITY — the profile's first tab, and its root: `/settings/profile` is
 * this panel rather than a redirect to it, so the account menu's *Your profile*
 * and the settings index both land somewhere real in one hop.
 *
 * The bar, the title and the tab strip are in `layout.tsx`. This page is the
 * panel and nothing else.
 *
 * Three reads, side by side (4 Dec 2026): the profile (`cache()`d, shared with the layout), the workspace's business for
 * its name, and the join page for the profile link. Either of the last two failing draws its part away, not an error.
 */
export default async function Page() {
  const [identity, business, join] = await Promise.all([getIdentity(), getBusiness(), getJoinPage()]);

  return (
    <IdentityForm
      initial={identity}
      business={business ? { name: business.name, canEdit: business.canEdit } : null}
      join={join}
    />
  );
}
