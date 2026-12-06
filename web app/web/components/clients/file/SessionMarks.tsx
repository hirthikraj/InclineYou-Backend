'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { cancelSession, markDone, markNoShow, reopenSession } from '@/lib/schedule/actions';
import type { SessionTableRow } from '@/lib/clients/sessions-table';
import { useToast } from '@/lib/toast/store';
import { Button } from '@/web-components/ui/Button';

/**
 * The verbs a session row offers on the client file — the list's unmarked rows and the calendar's day panel.
 * Every one is undoable from its receipt: a settle is taken back by `reopenSession`, which reverses a pack
 * charge rather than deleting it.
 */

/**
 * *Done* and *No-show* on an unmarked session. *Done* and *No-show · −1* charge the pack under a row lock;
 * *No-show · free* does not (29 Nov 2026, F-11: the free one was only in the schedule's panel, which a past
 * session never opens).
 */
export function MarkButtons({ row, size = 'sm' }: { row: SessionTableRow; size?: 'sm' | 'md' }) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, start] = useTransition();

  const run = (kind: 'done' | 'no-show' | 'free-no-show') =>
    start(async () => {
      const res = kind === 'done'
        ? await markDone(row.id)
        : await markNoShow({ id: row.id, costsASession: kind === 'no-show' });
      if (!res.ok) {
        show({ tone: 'danger', title: <>Could not mark it</>, body: res.message });
        return;
      }
      router.refresh();
      show({
        tone: 'ok',
        variant: 'receipt',
        title: <>{kind === 'done' ? 'Marked done' : 'No-show recorded'}</>,
        body: <>{row.weekday} {row.date}.{res.message ? <> {res.message}</> : null}</>,
        action: {
          label: 'Undo',
          onClick: () =>
            void reopenSession(row.id).then((back) => {
              if (back.ok) router.refresh();
              else show({ tone: 'danger', title: <>Could not undo</>, body: back.message });
            }),
        },
      });
    });

  return (
    <span className="cfses__mark">
      <Button variant="secondary" size={size} disabled={pending} onClick={() => run('done')}>
        Done
      </Button>
      <Button variant="ghost" size={size} disabled={pending} onClick={() => run('no-show')}>
        No-show · −1
      </Button>
      <Button variant="ghost" size={size} disabled={pending} onClick={() => run('free-no-show')}>
        No-show · free
      </Button>
    </span>
  );
}

/**
 * *Change to cancelled* on a no-show: the client did tell you, or you are letting it go. Reopen, then cancel
 * as the client's cancellation and uncharged, so the pack session comes back. Undo puts the no-show back with
 * the charge it had.
 */
export function ChangeToCancelled({ row, wide }: { row: SessionTableRow; wide?: boolean }) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      const opened = await reopenSession(row.id);
      if (!opened.ok) {
        show({ tone: 'danger', title: <>Could not change it</>, body: opened.message });
        return;
      }
      const res = await cancelSession(row.id, 'client');
      if (!res.ok) {
        router.refresh();
        show({ tone: 'danger', title: <>It is booked again, not cancelled</>, body: res.message });
        return;
      }
      router.refresh();
      show({
        tone: 'ok',
        variant: 'receipt',
        title: <>Changed to cancelled</>,
        body: <>{row.weekday} {row.date}.{row.charged ? ' The pack session is back.' : ''}</>,
        action: {
          label: 'Undo',
          onClick: () =>
            void reopenSession(row.id)
              .then((back) => (back.ok ? markNoShow({ id: row.id, costsASession: row.charged }) : back))
              .then((back) => {
                router.refresh();
                if (!back.ok) show({ tone: 'danger', title: <>Could not undo</>, body: back.message });
              }),
        },
      });
    });

  return (
    <Button variant="secondary" size="sm" wide={wide} disabled={pending} onClick={run}>
      Change to cancelled
    </Button>
  );
}
