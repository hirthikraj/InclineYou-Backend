'use client';

import type { MonthSummary } from '@/lib/schedule/month';
import { Figure, Figures } from '@/web-components/ui/Figures';

/** Plural weekday names, Monday-first — `working_hours.weekday`'s convention. */
const WEEKDAYS_PLURAL = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];

/**
 * THE MONTH IN THREE FIGURES (27 Nov 2026) — the owner's reference, over the
 * month grid and only there.
 *
 * How much (sessions, with the in-person/online split the month cells no
 * longer draw as a bar), how full (booked hours against working hours), and
 * the PATTERN — the one figure the grid cannot state, because it is a reading
 * across every Monday at once rather than a fact about any one day. Week and
 * Day do not get this strip: it costs ~90px, and on the hour grid every pixel
 * is a longer hour (`useCwScale`), so it is the month's alone (owner's call).
 *
 * `Figures` from the catalogue, not a new strip: three figures on one ruled
 * line is exactly what `c-figures` is.
 */
export function MonthStats({ summary }: { summary: MonthSummary }) {
  const over = summary.utilisation !== null && summary.utilisation > 100;
  const avg = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

  return (
    <section className="mostats" aria-label="The month in figures">
      <Figures>
        <Figure
          label="Sessions"
          value={summary.sessions}
          hint={`${summary.floor} in person · ${summary.remote} online`}
        />
        <Figure
          label="Hours booked"
          value={summary.utilisation === null ? '—' : `${summary.utilisation}%`}
          tone={over ? 'warn' : 'neutral'}
          hint={
            summary.utilisation === null
              ? 'No working hours set'
              : `${summary.bookedHours} of ${summary.workHours} working hours · ${summary.workingDays} working days`
          }
        />
        <Figure
          label="Pattern"
          value={
            summary.busiest
              ? `${WEEKDAYS_PLURAL[summary.busiest.weekday]} are busiest`
              : 'Not enough yet'
          }
          hint={
            summary.busiest && summary.lightest
              ? `${avg(summary.busiest.avg)} sessions on average · ${WEEKDAYS_PLURAL[summary.lightest.weekday]} lightest at ${avg(summary.lightest.avg)}`
              : 'Needs two working weekdays to compare'
          }
        />
      </Figures>
    </section>
  );
}
