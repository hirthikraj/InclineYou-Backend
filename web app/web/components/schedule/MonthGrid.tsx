'use client';

import { dayLong } from '@/lib/today/time';
import type { MonthModel, MonthWeek } from '@/lib/schedule/month';
import { onlineOn, shadeFor } from '@/lib/schedule/month';
import { WarnTriangle } from './Icons';

/**
 * THE MONTH — DENSITY, NOT GEOMETRY.
 *
 * The week is one minute to one pixel. A month at that scale is about 28,000px,
 * so this is the one view that must NOT be that grid: it answers a different
 * question — *which weeks are thin* — and therefore needs a different encoding.
 * `lib/schedule/month.ts` carries the three channels and why each does exactly
 * one job; this file draws them.
 *
 * ── WHAT IS NOT BUILT HERE, AND WHY IT IS NOT A GAP ──────────────────────────
 *
 * The design's frame 3a is *"the month — density, and the dated hole"*, and the
 * dated hole is a `time_blocks` row: a fortnight away, drawn as one spanning bar
 * across the days it covers. webapp.css ships `.mo__blk` for it.
 *
 * It is not drawn, because `time_blocks` **has no REST endpoint**. It reaches the
 * wire only inside the WatermelonDB sync envelope, exactly as `working_hours` did
 * before `GET /v1/working-hours` was added for Today. Drawing it would mean
 * either `/v1/sync/pull` — which `lib/today/api.ts` forbids on a built screen, at
 * length, and a month view is precisely the screen that would abuse it — or
 * inventing the endpoint, which is a backend change and belongs in a commit that
 * also updates `backend/API.md`.
 *
 * So it is recorded rather than faked. A trainer's time off shows on this screen
 * as days with no sessions and no bar, which is true but says nothing about why.
 * `.mo__blk` stays in the stylesheet, unused, waiting for `GET /v1/time-blocks`.
 */

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface MonthGridProps {
  month: MonthModel;
  /** Opens that day in the day view. A month cell is a way in, not a surface. */
  onOpenDay: (at: number) => void;
  onOpenWeek: (at: number) => void;
}

export function MonthGrid({ month, onOpenDay, onOpenWeek }: MonthGridProps) {
  return (
    <div className="cw__scroll cw__scroll--mo">
      <div className="mo" role="group" aria-label="The month, by how full each day is">
        <div className="mo__r">
          {DAY_SHORT.map((d) => (
            <div className="mo__hd" key={d}>
              {d}
            </div>
          ))}
          <div className="mo__hd mo__hd--rail">Week</div>
        </div>

        {month.weeks.map((week) => (
          <div className="mo__r" key={week.index}>
            {week.cells.map((cell) => {
              const { day } = cell;
              const classes = ['mo__c', `mo__c--${shadeFor(cell)}`];
              const online = onlineOn(cell);
              if (day.isToday) classes.push('mo__c--today');
              if (!cell.inMonth) classes.push('mo__c--out');

              /*
               * The whole cell is the control, and its accessible name is the
               * sentence — a date number alone tells a screen reader nothing
               * about the thing the bar beside it encodes.
               */
              const label = [
                dayLong(day.at),
                `${day.count} ${day.count === 1 ? 'session' : 'sessions'}`,
                cell.utilisation !== null
                  ? `${cell.utilisation}% of your hours${cell.over ? ', overbooked' : ''}`
                  : 'no working hours set',
                day.hasClash ? 'one clash' : null,
              ]
                .filter(Boolean)
                .join(', ');

              return (
                <button
                  type="button"
                  key={day.at}
                  className={classes.join(' ')}
                  aria-label={label}
                  aria-current={day.isToday ? 'date' : undefined}
                  onClick={() => onOpenDay(day.at)}
                >
                  {/*
                    THE REVAMP'S CELL (27 Nov 2026), from the owner's reference:
                    the day's number, the COUNT as the figure, and one line under
                    it — how booked and how many online. The 6px floor/online bar
                    is gone (approved): the cell's shade now carries *how full*
                    and the words carry the split, one signal per fact.
                  */}
                  <span className="mo__top">
                    <span className="mo__d">{day.dayOfMonth}</span>
                    {day.isToday && <span className="mo__tday">Today</span>}
                    {/* The clash marker stays with the DATE, never the count:
                        `⚠ 6` reads as six warnings. */}
                    {day.hasClash && (
                      <span className="mo__cl" title="Two or more sessions overlap on this day">
                        <WarnTriangle size={11} />
                      </span>
                    )}
                  </span>
                  {day.count > 0 && (
                    <span className={cell.full ? 'mo__cnt mo__cnt--full' : 'mo__cnt'} aria-hidden="true">
                      <b>{day.count}</b> <span>{day.count === 1 ? 'session' : 'sessions'}</span>
                    </span>
                  )}
                  {/* *Day off* where no hours are answered for that weekday —
                      a rest day, not an empty one, and it says so in words. A
                      worked day with nothing on it says *nothing booked* rather
                      than *0% booked*, which reads as a figure that failed. */}
                  <span className={cell.over ? 'mo__u mo__u--over' : 'mo__u'} aria-hidden="true">
                    {cell.utilisation === null
                      ? 'Day off'
                      : day.count === 0
                        ? 'Nothing booked'
                        : `${cell.utilisation}% booked${online ? ` · ${online} online` : ''}`}
                  </span>
                </button>
              );
            })}

            <WeekRail week={week} onOpen={onOpenWeek} />
          </div>
        ))}
      </div>
      {/* THE KEY, AT THE FOOT OF THE GRID IT EXPLAINS (the reference's
          placement). On the month it is not in the toolbar any more: a legend
          is read once and looked up after, and the toolbar is controls. */}
      <div className="mo__foot">
        <span className="mo__foot-k">Day shading shows how much of your working hours are booked:</span>
        <span className="mo__sw"><i className="mo__sw--b0" />under 25%</span>
        <span className="mo__sw"><i className="mo__sw--b1" />25–45%</span>
        <span className="mo__sw"><i className="mo__sw--b2" />45–60%</span>
        <span className="mo__sw"><i className="mo__sw--b3" />over 60%</span>
        <span className="mo__sw"><i className="mo__sw--over" />over your hours</span>
        <span className="mo__sw"><WarnTriangle size={11} />two at once</span>
        <span className="mo__foot-h">Click a day to open it, a week to see it whole</span>
      </div>
    </div>
  );
}

/**
 * The eighth column: the week, totalled.
 *
 * *Every calendar bounds a series in time. This one bounds it in money* — the
 * design's own subheading, and the rail is where that happens: a week is the unit
 * a trainer sells in, so a month grid whose rows do not total is a month grid
 * that says less than the week view it sits beside.
 *
 * Under 760px this column is dropped entirely rather than squeezed; see
 * *THE MONTH ON A PHONE* in app.css for what replaces it and why.
 */
function WeekRail({ week, onOpen }: { week: MonthWeek; onOpen: (at: number) => void }) {
  const first = week.cells[0]?.day.at;
  const classes = ['mo__wk'];
  if (week.thin) classes.push('mo__wk--thin');

  return (
    <button
      type="button"
      className={classes.join(' ')}
      onClick={() => first && onOpen(first)}
      aria-label={
        `Week of ${first ? dayLong(first) : ''}: ${week.sessions} `
        + `${week.sessions === 1 ? 'session' : 'sessions'}`
        + (week.utilisation !== null ? `, ${week.utilisation}% of your hours` : '')
        + (week.thin ? '. The thinnest week of the month.' : '')
      }
    >
      <b>
        {week.sessions} {week.sessions === 1 ? 'session' : 'sessions'}
      </b>
      {/* The week's fill as a bar — the one bar left in the month, because a
          week has no shade of its own to carry it. */}
      {week.utilisation !== null && week.sessions > 0 && (
        <span className={`mo__wkb${week.over ? ' mo__wkb--over' : ''}`} aria-hidden="true">
          <i style={{ width: `${Math.min(100, week.utilisation)}%` }} />
        </span>
      )}
      {/* A week with nothing in it says so once, in the line above. Printing
          "0%" beside "0 sessions" is the same fact twice, and a month opened on
          a future date is five of those stacked down the rail. */}
      {week.sessions > 0 && (
        <span className={week.over ? 'mo__wku--over' : undefined}>
          {week.utilisation !== null ? `${week.utilisation}% booked` : 'no hours set'}
        </span>
      )}
    </button>
  );
}
