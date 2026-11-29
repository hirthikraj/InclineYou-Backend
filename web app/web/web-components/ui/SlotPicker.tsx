'use client';

import type { ReactNode } from 'react';
import { Chevron, ChevronLeft } from '@/components/shell/Icons';
import { Button } from './Button';

/**
 * SlotPicker — a week of days, then the open times on the one picked.
 *
 * Two questions in the order a person answers them: *which day* (seven cards,
 * each saying how many times are still open) and *what time* (a grid of the open
 * starts on that day). The arithmetic is the caller's — this draws what it is
 * given, so the library can render it without a diary and the booking panel can
 * feed it working hours minus sessions (`lib/schedule/slots.ts`).
 *
 * A day's count is `null` while it is unknown (its week is still loading), and
 * the card says `…` rather than `0 open`: zero is a claim, unknown is not.
 *
 * The day cards are a radiogroup and so are the times — one of each is chosen.
 * Arrow keys are not wired; both are short rows of real buttons in tab order.
 */

export interface SlotDay {
  at: number;
  /** "Mon" — or "Today". */
  label: string;
  date: number;
  /** Open times on the day; null while unknown. */
  open: number | null;
  disabled?: boolean;
  /** Replaces "N open" under the date — "Off" for a day with no working hours. */
  note?: string;
  /** Drawn stepped back (a day off): still pressable, a time can be typed for it. */
  muted?: boolean;
}

export interface SlotTime {
  minute: number;
  label: string;
  /** "Morning" · "Afternoon" · "Evening". When given, the grid is split under these headings, in order of first use. */
  group?: string;
}

interface SlotPickerProps {
  title: ReactNode;
  hint?: ReactNode;
  days: SlotDay[];
  dayAt: number;
  onDay: (at: number) => void;
  /** Both optional: without them the strip is fixed and no arrows are drawn. */
  onPrevWeek?: () => void;
  onNextWeek?: () => void;
  prevDisabled?: boolean;
  /** The arrows' names — "Previous week" / "Next week" unless the strip steps by something else. */
  stepLabels?: [string, string];
  /** "Mon 23 Nov · 7 open times" — drawn above the grid. */
  caption: ReactNode;
  times: SlotTime[];
  minute: number | null;
  onTime: (minute: number) => void;
  /** Drawn in place of the grid when `times` is empty. */
  empty?: ReactNode;
}

export function SlotPicker({
  title, hint, days, dayAt, onDay, onPrevWeek, onNextWeek, prevDisabled, stepLabels = ['Previous week', 'Next week'],
  caption, times, minute, onTime, empty,
}: SlotPickerProps) {
  const groups: { name: string | null; times: SlotTime[] }[] = [];
  for (const t of times) {
    const name = t.group ?? null;
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.times.push(t);
    else groups.push({ name, times: [t] });
  }
  const timeButton = (t: SlotTime) => (
    <button
      key={t.minute}
      type="button"
      role="radio"
      aria-checked={t.minute === minute}
      className="slotp__time"
      onClick={() => onTime(t.minute)}
    >
      {t.label}
    </button>
  );
  return (
    <div className="slotp">
      <div className="slotp__hd">
        <div className="slotp__ttl">
          <p className="slotp__t">{title}</p>
          {hint && <p className="slotp__h">{hint}</p>}
        </div>
        {onPrevWeek && (
          <Button variant="secondary" size="sm" iconOnly label={stepLabels[0]} icon={<ChevronLeft size={15} />}
            onClick={onPrevWeek} disabled={prevDisabled} />
        )}
        {onNextWeek && (
          <Button variant="secondary" size="sm" iconOnly label={stepLabels[1]} icon={<Chevron size={15} />}
            onClick={onNextWeek} />
        )}
      </div>

      <div className="slotp__days" role="radiogroup" aria-label="Day">
        {days.map((d) => (
          <button
            key={d.at}
            type="button"
            role="radio"
            aria-checked={d.at === dayAt}
            disabled={d.disabled}
            className={[
              'slotp__day',
              d.open === 0 ? 'slotp__day--none' : null,
              d.muted ? 'slotp__day--off' : null,
            ].filter(Boolean).join(' ')}
            onClick={() => onDay(d.at)}
          >
            <span className="slotp__dl">{d.label}</span>
            <b className="slotp__dn">{d.date}</b>
            <span className="slotp__do">{d.note ?? (d.open === null ? '…' : `${d.open} open`)}</span>
          </button>
        ))}
      </div>

      <p className="slotp__cap">{caption}</p>

      {times.length > 0 && groups.every((g) => g.name === null) ? (
        <div className="slotp__times" role="radiogroup" aria-label="Time">
          {times.map(timeButton)}
        </div>
      ) : times.length > 0 ? (
        <div className="slotp__grp" role="radiogroup" aria-label="Time">
          {groups.map((g, i) => (
            <div key={`${g.name ?? ''}-${i}`} role="group" aria-label={g.name ?? undefined}>
              {g.name && <p className="slotp__gl" aria-hidden="true">{g.name}</p>}
              <div className="slotp__times">{g.times.map(timeButton)}</div>
            </div>
          ))}
        </div>
      ) : (
        empty && <p className="slotp__empty">{empty}</p>
      )}
    </div>
  );
}
