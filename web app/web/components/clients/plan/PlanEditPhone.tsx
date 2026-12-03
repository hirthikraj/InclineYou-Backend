'use client';

/**
 * THE CLIENT PLAN'S EDIT MODE ON A PHONE (3 Dec 2026, from the reference) — in place of `PhoneProgram`, which
 * the template builder keeps.
 *
 * The desk's model at a thumb's width: the strip above (`PlanEditBar`, restyled under 900px), one day at a time
 * picked by tabs that say its weekday and how many workouts it holds, the day's workouts as cards that open the
 * same workout dialog the desk does, the review folded under them, and the staged draft's two verbs pinned to
 * the foot. Every write goes through the props — the same functions the desk board calls — so the phone and the
 * desk cannot do two different things to one plan.
 */

import { useState, type ReactNode } from 'react';

import type { ExerciseNameWire } from '@/lib/programs/api';
import { entriesFor, workoutsOf, type Entry } from '@/lib/programs/blueprint';
import { DayMenuItems, WorkoutMenuItems, type DayActions, type WorkoutActions } from '@/components/programs/week/menus';
import { More, PartText, longFigures, planPrescription } from '@/components/programs/week/DayCard';
import { Button } from '@/web-components/ui/Button';

import { ChangeBody, ChangeFoot, type ChangeState } from './ChangePanel';
import { firstName } from './PlanRail';

export function PlanEditPhone({
  clientName,
  days,
  labels,
  rows,
  sourceWeek,
  names,
  weekdaysOf,
  nextFreeSlot,
  onAddDay,
  onEditWorkout,
  onCreateWorkout,
  workoutActions,
  dayActions,
  copied,
  onPaste,
  onCancelCopy,
  changeState,
  unsaved,
  saving,
  onDiscard,
  onSave,
  onDone,
}: {
  clientName: string;
  days: number[];
  labels: Record<string, string>;
  /** The week on screen's rows (its own, or week 1's when it repeats). */
  rows: Entry[];
  sourceWeek: number;
  names: Record<string, ExerciseNameWire>;
  weekdaysOf: (day: number) => string[];
  nextFreeSlot: number | null;
  onAddDay: (slot: number) => void;
  onEditWorkout: (workoutId: string) => void;
  onCreateWorkout: (day: number) => void;
  workoutActions: WorkoutActions;
  dayActions: DayActions;
  copied: { name: string; day: number } | null;
  onPaste: (day: number) => void;
  onCancelCopy: () => void;
  changeState: ChangeState;
  unsaved: boolean;
  saving: boolean;
  onDiscard: () => void;
  onSave: () => void;
  onDone: () => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const day = picked != null && days.includes(picked) ? picked : (days[0] ?? null);
  const first = firstName(clientName);
  const dayRows = day == null ? [] : entriesFor(rows, sourceWeek, day);
  const workouts = workoutsOf(dayRows);
  const on = day == null ? [] : weekdaysOf(day);

  return (
    <div className="cpep">
      <div className="cpep__tabs" role="tablist" aria-label="Which day">
        {days.map(d => {
          const n = workoutsOf(entriesFor(rows, sourceWeek, d)).length;
          const wd = weekdaysOf(d);
          return (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === day}
              className="cpep__tab"
              onClick={() => setPicked(d)}
            >
              <b>Day {d}</b>
              <span>
                {wd.length > 0 ? `${wd.join(', ')} · ` : ''}
                {n} workout{n === 1 ? '' : 's'}
              </span>
            </button>
          );
        })}
        {nextFreeSlot != null && (
          <button
            type="button"
            className="cpep__tab cpep__tab--add"
            onClick={() => {
              onAddDay(nextFreeSlot);
              setPicked(nextFreeSlot);
            }}
          >
            + Day {nextFreeSlot}
          </button>
        )}
      </div>

      {day == null ? (
        <p className="cpep__hint">No days laid out yet. Add one to start writing this plan.</p>
      ) : (
        <>
          <div className="cpep__hintrow">
            <p className="cpep__hint">
              {on.length > 0 ? `${first} trains it on ${on.join(' and ')}. ` : 'No weekday booked for it yet. '}
              Tap a workout to edit it.
            </p>
            <More
              label={`More actions for Day ${day}`}
              items={close => (
                <DayMenuItems
                  day={day}
                  actions={dayActions}
                  close={close}
                  workouts={workouts.map(w => ({ id: w.id, name: w.name || labels[String(day)] || 'Workout' }))}
                />
              )}
            />
          </div>

          {workouts.length === 0 && <p className="cpep__none">Nothing on this day yet.</p>}

          {workouts.map((w, i) => {
            const title = w.name || (workouts.length === 1 ? labels[String(day)] : '') || `Workout ${w.ordinal}`;
            return (
              <section
                key={w.id}
                className="cpep__wk"
                aria-label={`Workout · ${title}`}
                onClick={e => {
                  if ((e.target as HTMLElement).closest('button,a,[role="menu"]')) return;
                  onEditWorkout(w.id);
                }}
              >
                <header className="cpep__wkh">
                  <h3>{title}</h3>
                  <button type="button" className="cpep__edit" onClick={() => onEditWorkout(w.id)}>
                    Edit <span aria-hidden="true">›</span>
                  </button>
                  <More
                    label={`More actions for ${title}`}
                    items={close => (
                      <WorkoutMenuItems
                        workoutId={w.id}
                        name={title}
                        first={i === 0}
                        last={i === workouts.length - 1}
                        actions={workoutActions}
                        close={close}
                      />
                    )}
                  />
                </header>
                <p className="cpep__fig">{longFigures(w.entries)}</p>
                <ol className="cpep__rows">
                  {w.entries.map((e, k) => (
                    <li key={e.uid}>
                      <span className="cpep__o">{k + 1}</span>
                      <span className="cpep__n">{names[e.exerciseId]?.name ?? 'Exercise not in your library'}</span>
                      <span className="cpep__p">
                        {planPrescription(e, Boolean(e.groupId)).map((p, j) => (
                          <PartText key={j} part={p} />
                        ))}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}

          {copied &&
            (copied.day === day ? (
              <button type="button" className="cpep__add" onClick={onCancelCopy}>
                Copying {copied.name} — cancel
              </button>
            ) : (
              <button type="button" className="cpep__add cpep__add--paste" onClick={() => onPaste(day)}>
                + Paste {copied.name}
              </button>
            ))}

          <button type="button" className="cpep__add" onClick={() => onCreateWorkout(day)}>
            + Add a workout to Day {day}
          </button>
        </>
      )}

      <Fold state={changeState} first={first} />

      <div className="cpep__bar">
        {unsaved ? (
          <Button variant="secondary" size="lg" onClick={onDiscard} disabled={saving}>
            Discard
          </Button>
        ) : (
          <Button variant="secondary" size="lg" onClick={onDone}>
            Done
          </Button>
        )}
        <Button variant="primary" size="lg" onClick={onSave} disabled={!unsaved || saving}>
          {saving ? 'Saving…' : unsaved ? `Save ${changeState.diff.total}` : 'Saved'}
        </Button>
      </div>
    </div>
  );
}

/** The review, folded under the day — its count and who sees it on the summary line, the list inside. */
function Fold({ state, first }: { state: ChangeState; first: string }) {
  const settled = state.savedChanges !== null && state.diff.total === 0 && state.save === 'clean';
  const body: ReactNode =
    state.diff.total === 0 && !settled ? (
      <p className="cpch__none">No changes yet. Edit a workout or add one, and each change is listed here.</p>
    ) : settled ? (
      <ChangeFoot state={state} />
    ) : (
      <ChangeBody state={state} />
    );
  return (
    <details className="cpep__fold">
      <summary>
        <b>
          Your changes <span className="cpch__n">· {state.diff.total}</span>
        </b>
        <span>{settled ? `Saved to ${first}'s plan` : `${first} sees nothing until you save`}</span>
      </summary>
      <div className="cpep__foldb">
        {state.saveError && !settled && (
          <p className="small pg__behindbad" role="status">
            {state.saveError}
          </p>
        )}
        {body}
      </div>
    </details>
  );
}
