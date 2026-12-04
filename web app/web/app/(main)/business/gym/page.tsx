import { GymPage } from '@/components/business/GymPage';
import { Unavailable } from '@/components/today/Unavailable';
import { requireGymPage } from '@/lib/business/guard';

/**
 * `/business/gym` — what you earn coaching at the gym, what it owes you, and the statement you send it.
 *
 * Reached from the section's pane only when the trainer has a gym on the profile
 * (`components/shell/NavFlags.tsx`); the route itself answers to anyone, so a
 * bookmark after leaving a gym lands on an empty state that says what to do rather
 * than a 404. `?m=yyyy-MM` opens that month's statement (the last closed month
 * otherwise). See `components/business/GymPage.tsx`.
 */
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Gym share · Business · InclineYou' };

export default async function Page(props: PageProps<'/business/gym'>) {
  const q = await props.searchParams;
  const m = Array.isArray(q.m) ? q.m[0] : q.m;
  const result = await requireGymPage(m);

  if (!result.ok) {
    return (
      <Unavailable
        kind={result.kind}
        status={result.kind === 'refused' ? result.status : undefined}
      />
    );
  }

  return <GymPage start={result} />;
}
