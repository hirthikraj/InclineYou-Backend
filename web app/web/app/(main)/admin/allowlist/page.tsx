import { notFound } from 'next/navigation';

import { AllowlistPanel } from '@/components/admin/AllowlistPanel';
import { Unavailable } from '@/components/today/Unavailable';
import { getAllowlist } from '@/lib/admin/api';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Sign-up allowlist · Admin · InclineYou' };

/**
 * `/admin/allowlist` — the invite-only gate (V52, api-contract 1.2 adm-a1…adm-a4). Only an admin's session can read it
 * (`ADMIN_PHONES` on the backend); for anybody else the server answers 404 and so does this page.
 */
export default async function Page() {
  let entries;
  try {
    entries = await getAllowlist();
  } catch {
    return <Unavailable kind="unreachable" />;
  }
  if (entries === null) notFound();
  return <AllowlistPanel initial={entries} />;
}
