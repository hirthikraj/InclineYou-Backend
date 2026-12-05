'use client';

/**
 * WHAT THIS MOVEMENT IS, FROM THE CONSOLE (5 Dec 2026).
 *
 * The ⓘ beside a movement's name. The library's own body (`ExerciseInfo` — targets, movement, form cues, how to do
 * it; the same one the program builder opens), headed by the two lines only this screen knows: what the plan asks
 * of it today and what this client has done on it. A panel, like the set panel, so the set stays on screen behind it.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';

import type { ExerciseWire } from '@/lib/exercises/api';
import { readExercise } from '@/lib/exercises/read';
import type { LogExerciseViewX as LogExerciseView } from '@/lib/sessionlog/select';
import { saySet } from '@/lib/sessionlog/kinds';
import { useDismiss } from '@/lib/ui/dismiss';
import { usePhone } from '@/lib/ui/phone';
import { ExerciseInfo, ExerciseInfoSkeleton } from '@/components/programs/ExerciseInfo';
import { ScreenSheet } from '@/web-components/ui/ScreenSheet';
import { Button } from '@/web-components/ui/Button';

const day = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export function ExerciseSheet({
  view,
  libraryId,
  clientId,
  clientFirst,
  plan,
  onClose,
}: {
  view: LogExerciseView;
  libraryId: string;
  clientId: string;
  clientFirst: string;
  /** `4 × 10 at 60 kg · rest 2:00`, or null off the plan. */
  plan: string | null;
  onClose: () => void;
}) {
  const [row, setRow] = useState<{ id: string; ex: ExerciseWire | null } | null>(null);
  const { closing, dismiss, ref } = useDismiss<HTMLDivElement>(onClose);
  const phone = usePhone();

  useEffect(() => {
    let live = true;
    void readExercise(libraryId).then((ex) => { if (live) setRow({ id: libraryId, ex }); });
    return () => { live = false; };
  }, [libraryId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dismiss]);

  const loaded = row && row.id === libraryId ? row : null;
  const best = view.best
    ? saySet({ loadKind: view.best.loadKind, effortKind: view.best.effortKind, loadValue: view.best.loadValue, effortValue: view.best.effortValue })
    : null;

  const body = (
    <div className="xsh">
      <div className="xsh__you">
        <div>
          <span>Today</span>
          <b>{plan ?? (view.unplanned ? 'Added today, off the plan' : 'No plan for this one')}</b>
        </div>
        <div>
          <span>With {clientFirst}</span>
          <b>{view.historySets > 0 ? view.last.replace(/^Last:\s*/, 'Last ') : 'Never logged before'}</b>
          {best ? <small>Best {best} · {day(view.best!.date)}</small> : null}
        </div>
      </div>
      {loaded === null ? (
        <ExerciseInfoSkeleton />
      ) : loaded.ex ? (
        <ExerciseInfo exercise={loaded.ex} />
      ) : (
        <p className="xi__none">The library could not answer for this one just now. Today&rsquo;s sets are unaffected.</p>
      )}
    </div>
  );

  const all = (
    <Link className="xsh__all" href={`/clients/${clientId}/exercises/${libraryId}`}>
      Every session of it with {clientFirst} →
    </Link>
  );

  if (phone) {
    return (
      <ScreenSheet title={view.name} backLabel="Close" onBack={dismiss} closing={closing} surfaceRef={ref}>
        {body}
        <p style={{ marginTop: 16 }}>{all}</p>
      </ScreenSheet>
    );
  }

  return (
    <>
      <div className={`scrim scrim--soft${closing ? ' scrim--out' : ''}`} onClick={dismiss} aria-hidden="true" />
      <div ref={ref} className={`panel${closing ? ' panel--out' : ''}`} style={{ width: 420 }} role="dialog" aria-label={`About ${view.name}`}>
        <div className="panel__hd setp__hd">
          <span className="panel__t">{view.name}</span>
          <button type="button" className="setp__x" onClick={dismiss} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="panel__body">{body}</div>
        <div className="panel__foot">
          {all}
          <Button variant="secondary" onClick={dismiss} style={{ marginLeft: 'auto' }}>Close</Button>
        </div>
      </div>
    </>
  );
}
