'use client';

import { Fragment } from 'react';

import type { ScheduleDay } from '@/lib/schedule/grid';
import type { ScheduleSession } from '@/lib/schedule/session';
import { minuteOfDay } from '@/lib/today/time';
import { Plus } from '@/components/shell/Icons';

/** 54px an hour: a one-hour card is 50px and a 45-minute one 36px, so both
 *  hold a name and its times without clipping. */
const PX = 0.9;
const MIN_CARD = 36;

function hourLabel(m: number) {
  const h = Math.floor(m / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}
function clock(m: number) {
  const h = Math.floor(m / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')}`;
}
function span(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h} h ${m} m` : h ? `${h} h` : `${m} m`;
}

type Seg = { from: number; to: number };

/**
 * THE DAY ON AN HOUR TRACK, ON A PHONE (27 Nov 2026) — the owner's reference.
 *
 * The desk's `TimeGrid` carries a detail lane, a scale fitted to a window and
 * its own scroller; at 390px all three are in the way. This is the phone's
 * answer: one column at 54px an hour, the working windows as SEGMENTS with
 * their hour labels, the hours nobody works collapsed to one band between
 * them, free time as a dashed box that books, and each session a card with
 * its name, its times and one state chip (*To log · Now · Next · Done*). The
 * page scrolls; the track has no scroller of its own.
 *
 * A session outside every window widens a segment to the hours around it
 * rather than vanishing, the rule `DayBoard` keeps with its *Outside your
 * hours* group.
 */
export function DayHours({
  day,
  now,
  onOpenSession,
  onBook,
}: {
  day: ScheduleDay;
  now: number;
  onOpenSession: (id: string) => void;
  onBook: (dayAt: number, minute: number) => void;
}) {
  const nowMin = day.isToday ? minuteOfDay(now) : day.isPast ? 24 * 60 : -1;
  const placed = [...day.placed].filter((p) => !p.hidden).sort((a, b) => a.startMinute - b.startMinute);
  const live = placed.find(
    (p) => !p.session.done && !p.session.dead && p.startMinute <= nowMin && nowMin < p.endMinute,
  );
  const next = day.isToday
    ? placed.find((p) => !p.session.done && !p.session.dead && p.startMinute > nowMin)
    : undefined;

  /* Segments: the windows, plus whole hours around anything booked outside them. */
  const raw: Seg[] = day.windows.map((w) => ({ from: w.startMinute, to: w.endMinute }));
  for (const p of placed) {
    if (!raw.some((s) => p.startMinute >= s.from && p.startMinute < s.to)) {
      raw.push({ from: Math.floor(p.startMinute / 60) * 60, to: Math.ceil(p.endMinute / 60) * 60 });
    }
  }
  raw.sort((a, b) => a.from - b.from);
  const segs: Seg[] = [];
  for (const s of raw) {
    const last = segs[segs.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else segs.push({ ...s });
  }

  if (segs.length === 0) {
    return <p className="mph__card dhr__none">{day.windows.length === 0 ? 'A day off.' : 'Nothing booked.'}</p>;
  }

  return (
    <div className="mph__card dhr">
      {segs.map((seg, i) => {
        const prev = segs[i - 1];
        const hours: number[] = [];
        for (let m = Math.ceil(seg.from / 60) * 60; m <= seg.to; m += 60) hours.push(m);
        const y = (m: number) => (m - seg.from) * PX;
        const inSeg = (from: number) => from >= seg.from && from < seg.to;
        return (
          <Fragment key={seg.from}>
            {prev && (
              <p className="dhr__quiet">
                {hourLabel(prev.to)} – {hourLabel(seg.from)} · outside working hours
              </p>
            )}
            <div className="dhr__seg" style={{ height: (seg.to - seg.from) * PX }}>
              {hours.map((m) => (
                <span key={m} className="dhr__h" style={{ top: y(m) }} aria-hidden="true">{hourLabel(m)}</span>
              ))}
              <div className="dhr__tk">
              {hours.filter((m) => m > seg.from && m < seg.to).map((m) => (
                <i key={m} className="dhr__ln" style={{ top: y(m) }} aria-hidden="true" />
              ))}

              {day.gaps.filter((g) => inSeg(g.startMinute)).map((g) => (
                <button
                  key={`g${g.startMinute}`}
                  type="button"
                  className="dhr__gap"
                  style={{ top: y(g.startMinute) + 2, height: Math.max(g.minutes * PX - 4, MIN_CARD) }}
                  onClick={() => onBook(day.at, g.startMinute)}
                  aria-label={`Free from ${clock(g.startMinute)} for ${span(g.minutes)}. Book.`}
                >
                  <span>Free · {span(g.minutes)}</span>
                  <em><Plus size={12} />Book</em>
                </button>
              ))}

              {placed.filter((p) => inSeg(p.startMinute)).map((p) => {
                const s = p.session as ScheduleSession;
                const isLive = live?.session.id === s.id;
                const isNext = next?.session.id === s.id;
                const late = s.late && !isLive && !s.done && !s.noShow && !s.dead && p.endMinute <= nowMin;
                const chip = s.done ? { t: 'Done', k: 'ok' }
                  : s.noShow ? { t: 'No-show', k: 'danger' }
                  : s.dead ? { t: 'Cancelled', k: 'mute' }
                  : late ? { t: 'To log', k: 'warn' }
                  : isLive ? { t: 'Now', k: 'now' }
                  : isNext ? { t: 'Next', k: 'mute' }
                  : s.noPack ? { t: 'No pack', k: 'warn' }
                  : null;
                const w = 100 / Math.max(1, p.lanes);
                const h = Math.max((p.endMinute - p.startMinute) * PX - 4, MIN_CARD);
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={[
                      'dhr__s',
                      isLive ? 'dhr__s--now' : '',
                      s.mode === 'remote' ? 'dhr__s--on' : '',
                      s.done || s.noShow || s.dead ? 'dhr__s--past' : '',
                      p.clashesWith.length ? 'dhr__s--clash' : '',
                      h < 44 ? 'dhr__s--short' : '',
                    ].filter(Boolean).join(' ')}
                    style={{
                      top: y(p.startMinute) + 2,
                      height: h,
                      left: `calc(${p.lane * w}% + 2px)`,
                      width: `calc(${w}% - 4px)`,
                    }}
                    onClick={() => onOpenSession(s.id)}
                  >
                    <span className="dhr__who">
                      <b>{s.clientName}</b>
                      <span>{clock(p.startMinute)}–{clock(p.endMinute)}{s.mode === 'remote' ? ' · Online' : ''}</span>
                    </span>
                    {chip && <em className={`dhr__chip dhr__chip--${chip.k}`}>{chip.t}</em>}
                  </button>
                );
              })}

              {nowMin >= seg.from && nowMin < seg.to && (
                <i className="dhr__now" style={{ top: y(nowMin) }} aria-hidden="true" />
              )}
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
