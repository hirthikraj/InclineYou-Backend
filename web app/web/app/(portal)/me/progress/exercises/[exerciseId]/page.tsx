import { notFound, redirect } from 'next/navigation';

import { LoadFailed } from '@/components/portal/LoadFailed';
import { ExerciseProgress } from '@/components/portal/plan/ExerciseProgress';
import { requirePortalSession } from '@/lib/portal/session';
import { portalGet, settle, type ExerciseSeriesWire } from '@/lib/portal/plan-api';

export const metadata = { title: 'Exercise · InclineYou' };

/** `/me/progress/exercises/:id` — one movement over time: one point per session, its top set (api-contract 1.2, pp-l4). */
export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ exerciseId: string }> }) {
  const { exerciseId } = await params;
  const session = await requirePortalSession();
  if (!session.ok) return null;
  // Strength and consistency switched off by the trainer (V63): the route refuses, so go where Progress still has something.
  if (session.me.rules?.progress === false) redirect('/me/progress/history');
  const r = await portalGet<ExerciseSeriesWire>(`/v1/portal/progress/exercises/${encodeURIComponent(exerciseId)}`);
  if (!r.ok && r.status === 404) notFound();
  const data = settle(r);
  if (!data) return <LoadFailed what="this exercise" retryHref={`/me/progress/exercises/${encodeURIComponent(exerciseId)}`} />;
  return (
    <div className="body">
      <ExerciseProgress data={data} />
    </div>
  );
}
