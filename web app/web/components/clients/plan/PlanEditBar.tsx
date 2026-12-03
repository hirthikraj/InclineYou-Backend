'use client';

/**
 * THE CLIENT PLAN'S EDIT STRIP (3 Dec 2026, from the reference) — in place of the template builder's `Toolbar`
 * while a client's copy is being edited.
 *
 * One card: which week, the one write that acts on a whole week, and how far an edit reaches. The week cells
 * draw THIS CLIENT'S block, which a template has no notion of — the weeks already behind them, the week they
 * are in now (the dot), and the one on screen (the ink) — so a trainer editing week 5 can see it is the
 * current one. The builder's *View: Week / Day* axis and its repeat sentence are not here; the reference
 * leaves them out and the plan's board is always the week.
 *
 * *Edits apply to* is `spreadWeek`: the week on screen only (what every write always did), this week and the
 * ones after it, or the whole block. The last two COPY the edited week over the others, so the title says so.
 */

import type { EditScope } from '@/lib/programs/blueprint';
import type { Detail } from '@/components/programs/Builder';
import { PlusIcon } from '@/components/programs/Icons';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

const SCOPES: { id: EditScope; label: string; title: (w: number, n: number) => string }[] = [
  { id: 'week', label: 'This week', title: w => `Changes land in week ${w} only.` },
  {
    id: 'on',
    label: 'This week on',
    title: (w, n) =>
      w >= n
        ? `Week ${w} is the last week, so this is the same as this week only.`
        : `Each change to week ${w} is copied over weeks ${w + 1}–${n}, replacing what they had.`,
  },
  {
    id: 'all',
    label: 'All weeks',
    title: (w, n) => `Each change to week ${w} is copied over every week of the ${n}, replacing what they had.`,
  },
];

export function PlanEditBar({
  weeks,
  week,
  setWeek,
  current,
  onAddWeek,
  onCopyWeek,
  scope,
  setScope,
}: {
  weeks: number;
  week: number;
  setWeek: (w: number) => void;
  /** The client's week of the block right now, or null when the plan is not running. */
  current: number | null;
  onAddWeek?: () => void;
  onCopyWeek: () => void;
  scope: EditScope;
  setScope: (s: EditScope) => void;
}) {
  return (
    <div className="cpe">
      <div className="cpe__wk">
        <span className="cpe__k" id="cpe-weeks">
          Week
        </span>
        <div className="cpe__cells" role="group" aria-labelledby="cpe-weeks">
          {Array.from({ length: weeks }, (_, i) => i + 1).map(w => {
            const done = current != null && w < current;
            const now = current === w;
            return (
              <button
                key={w}
                type="button"
                className={`cpe__c${done ? ' cpe__c--done' : ''}${now ? ' cpe__c--now' : ''}`}
                aria-pressed={week === w}
                aria-label={`Week ${w}${now ? ', this week' : done ? ', done' : ''}`}
                onClick={() => setWeek(w)}
              >
                {w}
              </button>
            );
          })}
          {onAddWeek && (
            <button type="button" className="cpe__c cpe__c--add" aria-label="Add a week" onClick={onAddWeek}>
              <PlusIcon size={12} />
            </button>
          )}
        </div>
        <button type="button" className="cpe__copy" onClick={onCopyWeek}>
          Copy week {week} to…
        </button>
      </div>

      <div className="cpe__scope">
        <span className="cpe__k">Edits apply to</span>
        <Segment label="Which weeks an edit lands in" mode="single">
          {SCOPES.map(s => (
            <SegmentButton
              key={s.id}
              mode="single"
              pressed={scope === s.id}
              title={s.title(week, weeks)}
              onClick={() => setScope(s.id)}
            >
              {s.label}
            </SegmentButton>
          ))}
        </Segment>
      </div>
    </div>
  );
}

/** The line over the board, and the density switch the read view uses, worded the same. */
export function PlanEditHint({ detail, setDetail }: { detail: Detail; setDetail: (d: Detail) => void }) {
  return (
    <div className="cpe__hint">
      <p>Each day holds one or more workouts. Click a workout to edit its exercises and sets.</p>
      <Segment label="How much each row shows" mode="single">
        <SegmentButton mode="single" pressed={detail === 'compact'} onClick={() => setDetail('compact')}>
          Compact
        </SegmentButton>
        <SegmentButton mode="single" pressed={detail === 'full'} onClick={() => setDetail('full')}>
          Detailed
        </SegmentButton>
      </Segment>
    </div>
  );
}
