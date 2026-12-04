import { PackagesPage } from '@/components/business/PackagesPage';
import { Unavailable } from '@/components/today/Unavailable';
import { getJoinPackIds } from '@/lib/join/api';
import { requirePacks } from '@/lib/packs/guard';

/**
 * `/business/packages` — the price list. Four calls of its own and none of the
 * money book; `components/business/PackagesPage.tsx` says why that matters.
 *
 * `?from=new-client` is the detour flag from step 2 of *add a client*.
 * `?list=gym` opens the gym's price list (the Gym share page's *Edit gym packs*).
 */
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Packages · Business · InclineYou' };

export default async function Page(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = await props.searchParams;
  const [packs, joinPackIds] = await Promise.all([requirePacks(), getJoinPackIds()]);

  if (!packs.ok) {
    return (
      <Unavailable
        kind={packs.kind}
        status={packs.kind === 'refused' ? packs.status : undefined}
      />
    );
  }

  return <PackagesPage data={packs.data} joinPackIds={joinPackIds} fromNewClient={q.from === 'new-client'} startOnGym={q.list === 'gym'} />;
}
