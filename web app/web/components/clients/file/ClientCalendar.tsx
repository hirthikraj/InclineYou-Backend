'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Chevron, ChevronLeft } from '@/components/shell/Icons';
import type { ClientDetailWire, ClientPackageWire } from '@/lib/clients/client-api';
import type { SessionTableRow } from '@/lib/clients/sessions-table';
import { MONTHS_LONG, startOfDay, startOfMonth, startOfWeek } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { Tag } from '@/web-components/ui/Tag';

import { ChangeToCancelled, MarkButtons } from './SessionMarks';
import { dateStr, num } from './shared';

/**
 * THE CLIENT FILE'S CALENDAR — HISTORY DRAWN AS A MONTH (3 Dec 2026, from the reference).
 *
 * A month grid on the left and the chosen day on the right. What the grid says that the list cannot:
 * - **the usual week against what happened** — a usual day with nothing booked is a dashed *Not booked* once
 *   it has passed and a quiet *Usual · free* ahead, so a client drifting away shows as a run of dashed cells;
 * - **the pack's term** as a line along the foot of every day it covered, with *Pack ends* and *₹ due* on the
 *   days those fall.
 * The head counts the month: *0 of 3 kept · 9 usual days not booked*.
 *
 * Every day is a button that selects it; the panel shows its sessions with the verb each one is owed
 * (Done / No-show on an unmarked one, *Change to cancelled* on a no-show) or, on an empty day, *Book this day*.
 */

const WEEKDAY_HEAD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface Who {
  Subj: string;
  his: string;
}

interface Day {
  at: number;
  inMonth: boolean;
  isToday: boolean;
  rows: SessionTableRow[];
  /** A usual weekday with nothing on it: `missed` once it has passed, `free` from today on. */
  usual: 'missed' | 'free' | null;
  /** Inside a pack's term — the line along the cell's foot. */
  inPack: boolean;
  due: boolean;
  packEnds: boolean;
}

function isoDay(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthParam(at: number): string {
  return isoDay(at).slice(0, 7);
}

function dayAtIso(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

function chipOf(r: SessionTableRow): { cls: string; text: string } {
  if (r.cls === 'done') return { cls: 'ok', text: `✓ ${r.time}` };
  if (r.cls === 'no_show') return { cls: 'bad', text: '✕ No-show' };
  if (r.cls === 'cancelled') return { cls: 'off', text: 'Cancelled' };
  if (r.cls === 'not_marked') return { cls: 'warn', text: 'Unmarked' };
  return { cls: 'booked', text: r.time };
}

const SPOKEN: Record<string, string> = {
  done: 'done',
  no_show: 'no-show',
  cancelled: 'cancelled',
  not_marked: 'not marked',
  booked: 'booked',
};

export function ClientCalendar({
  client,
  rows,
  packs,
  month,
  who,
  now,
}: {
  client: ClientDetailWire;
  /** Every session loaded, joined — `buildSessionRows`. */
  rows: SessionTableRow[];
  /** Every pack the client bought (`history`), for the term line and its markers. */
  packs: ClientPackageWire[];
  /** `yyyy-MM`, or null for this month. */
  month: string | null;
  who: Who;
  now: number;
}) {
  const router = useRouter();
  const today = startOfDay(now);
  const anchor = useMemo(() => {
    const m = /^(\d{4})-(\d{2})$/.exec(month ?? '');
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1).getTime() : startOfMonth(now);
  }, [month, now]);
  const mon = new Date(anchor).getMonth();
  const year = new Date(anchor).getFullYear();

  /* ── the grid ── */
  const { weeks, stats, terms } = useMemo(() => {
    const byDay = new Map<number, SessionTableRow[]>();
    for (const r of [...rows].sort((a, b) => a.at - b.at)) {
      const k = startOfDay(r.at);
      const b = byDay.get(k);
      if (b) b.push(r);
      else byDay.set(k, [r]);
    }
    const usualDays = new Set(client.slots.map((s) => s.weekday));
    const since = startOfDay(client.createdAt);
    const archived = client.status === 'archived';
    const real = packs.filter((p) => !p.sessionId && p.status !== 'refunded' && p.status !== 'cancelled' && p.startDate);
    const spans = real.map((p) => {
      const from = dayAtIso(p.startDate as string);
      const to = p.endDate ? dayAtIso(p.endDate) : p.closedAt ? startOfDay(p.closedAt) : today;
      return { p, from, to };
    });
    const dues = new Set(
      packs.filter((p) => num(p.amountDue) > 0 && p.dueDate).map((p) => dayAtIso(p.dueDate as string)),
    );
    const ends = new Set(real.filter((p) => p.endDate).map((p) => dayAtIso(p.endDate as string)));

    const start = startOfWeek(anchor);
    const out: Day[][] = [];
    let kept = 0;
    let spent = 0;
    let notBooked = 0;
    for (let w = 0; w < 6; w += 1) {
      const row: Day[] = [];
      for (let i = 0; i < 7; i += 1) {
        const s = new Date(start);
        const at = startOfDay(new Date(s.getFullYear(), s.getMonth(), s.getDate() + w * 7 + i).getTime());
        const d = new Date(at);
        const inMonth = d.getMonth() === mon && d.getFullYear() === year;
        const dayRows = byDay.get(at) ?? [];
        const weekday = d.getDay() === 0 ? 7 : d.getDay();
        const usual =
          dayRows.length === 0 && usualDays.has(weekday) && at >= since && !archived
            ? at < today ? 'missed' : 'free'
            : null;
        if (inMonth) {
          for (const r of dayRows) {
            if (r.cls === 'done') kept += 1;
            if (r.cls === 'done' || r.cls === 'no_show') spent += 1;
          }
          if (usual === 'missed') notBooked += 1;
        }
        row.push({
          at,
          inMonth,
          isToday: at === today,
          rows: dayRows,
          usual,
          inPack: spans.some((t) => at >= t.from && at <= t.to),
          due: dues.has(at),
          packEnds: ends.has(at),
        });
      }
      out.push(row);
    }
    /* Drop a sixth row that is wholly next month: a grid of six rows when the month needs five is a row of
       somebody else's days. */
    if (out[5].every((d) => !d.inMonth)) out.pop();
    const first = out[0][0].at;
    const last = out[out.length - 1][6].at;
    const visible = spans.filter((t) => t.to >= first && t.from <= last);
    return { weeks: out, stats: { kept, spent, notBooked }, terms: visible };
  }, [rows, client.slots, client.createdAt, client.status, packs, anchor, mon, year, today]);

  /* ── the chosen day: the latest day this month with a session up to today, else the first one ahead, else
     today when it is in view, else the 1st. ── */
  const initial = useMemo(() => {
    const days = weeks.flat().filter((d) => d.inMonth);
    const past = days.filter((d) => d.rows.length > 0 && d.at <= today);
    if (past.length) return past[past.length - 1].at;
    const ahead = days.find((d) => d.rows.length > 0);
    if (ahead) return ahead.at;
    return days.some((d) => d.at === today) ? today : days[0].at;
  }, [weeks, today]);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = picked ?? initial;
  const day = weeks.flat().find((d) => d.at === selected) ?? null;

  const go = (delta: number) =>
    router.push(`/clients/${client.id}/sessions?view=month&month=${monthParam(new Date(year, mon + delta, 1).getTime())}`);

  const ratio = stats.spent > 0 ? stats.kept / stats.spent : null;
  const tone = (ratio !== null && ratio < 0.5) || (ratio === null && stats.notBooked > 0) ? 'bad' : ratio !== null && ratio >= 0.8 && stats.notBooked === 0 ? 'ok' : '';
  const sum = [
    stats.spent > 0 ? `${stats.kept} of ${stats.spent} kept` : null,
    stats.notBooked > 0 ? `${stats.notBooked} usual day${stats.notBooked === 1 ? '' : 's'} not booked` : null,
  ].filter(Boolean).join(' · ');
  const hasUsual = client.slots.length > 0;

  return (
    <div className="ccal">
      <div className="ccal__main">
        <div className="ccal__bar">
          <button type="button" className="ccal__nav ccal__nav--prev" onClick={() => go(-1)} aria-label="Previous month">
            <ChevronLeft size={15} />
          </button>
          <h4 className="ccal__mon" aria-live="polite">{MONTHS_LONG[mon]} {year}</h4>
          <button type="button" className="ccal__nav ccal__nav--next" onClick={() => go(1)} aria-label="Next month">
            <Chevron size={15} />
          </button>
          {sum && <span className={`ccal__sum${tone ? ` ccal__sum--${tone}` : ''}`}>{sum}</span>}
        </div>

        <div className="ccal__grid">
          <div className="ccal__row ccal__row--head" aria-hidden="true">
            {WEEKDAY_HEAD.map((w) => (
              <span key={w} className="ccal__wd">
                <span className="ccal__wdl">{w}</span>
                <span className="ccal__wds">{w[0]}</span>
              </span>
            ))}
          </div>
          {weeks.map((week) => (
            <div key={week[0].at} className="ccal__row">
              {week.map((d) => {
                const date = new Date(d.at);
                /* Every day carries its month on a desk (owner's call, 3 Dec 2026): *Dec 2*, not *2*. The phone's
                   square days draw the bare number (`.ccal__ns`). */
                const label = `${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}`;
                const spoken = [
                  `${WEEKDAY_LONG[date.getDay()]} ${dateStr(d.at)}`,
                  ...d.rows.map((r) => `${r.time} ${SPOKEN[r.cls] ?? ''}`),
                  d.usual === 'missed' ? 'usual day, not booked' : d.usual === 'free' ? 'usual day, free' : null,
                  d.due ? 'payment due' : null,
                  d.packEnds ? 'pack ends' : null,
                  d.isToday ? 'today' : null,
                ].filter(Boolean).join(', ');
                const shown = d.rows.slice(0, 2);
                return (
                  <button
                    key={d.at}
                    type="button"
                    className={[
                      'ccal__d',
                      d.inMonth ? null : 'ccal__d--out',
                      d.isToday ? 'ccal__d--today' : null,
                      d.at === selected ? 'ccal__d--on' : null,
                      d.inPack ? 'ccal__d--pack' : null,
                    ].filter(Boolean).join(' ')}
                    aria-pressed={d.at === selected}
                    aria-label={spoken}
                    onClick={() => setPicked(d.at)}
                  >
                    <span className="ccal__dt">
                      <span className="ccal__n">
                        <span className="ccal__nl">{label}</span>
                        <span className="ccal__ns">{date.getDate()}</span>
                      </span>
                      {d.isToday ? (
                        <span className="ccal__mk ccal__mk--today">Today</span>
                      ) : d.due ? (
                        <span className="ccal__mk ccal__mk--due">₹ due</span>
                      ) : d.packEnds ? (
                        <span className="ccal__mk">Pack ends</span>
                      ) : null}
                    </span>
                    {/* The phone's mark: a dot per session, a dashed ring for a usual day with nothing booked. */}
                    <span className="ccal__dots" aria-hidden="true">
                      {d.rows.slice(0, 3).map((r) => (
                        <span key={r.id} className={`ccal__dot ccal__dot--${chipOf(r).cls}`} />
                      ))}
                      {d.usual && <span className={`ccal__dot ccal__dot--ring${d.usual === 'free' ? ' ccal__dot--faint' : ''}`} />}
                    </span>
                    <span className="ccal__chips">
                      {shown.map((r) => {
                        const c = chipOf(r);
                        return <span key={r.id} className={`ccal__chip ccal__chip--${c.cls}`}>{c.text}</span>;
                      })}
                      {d.rows.length > shown.length && <span className="ccal__more">+{d.rows.length - shown.length}</span>}
                      {d.usual === 'missed' && <span className="ccal__chip ccal__chip--usual">Not booked</span>}
                      {d.usual === 'free' && <span className="ccal__chip ccal__chip--free">Usual · free</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <ul className="ccal__key" aria-label="Key">
          <li><span className="ccal__sw ccal__sw--ok" />Done</li>
          <li><span className="ccal__sw ccal__sw--bad" />No-show</li>
          {hasUsual && (
            <li>
              <span className="ccal__sw ccal__sw--usual" />
              <span className="ccal__kl">Usual day, not booked</span>
              <span className="ccal__ks">Usual day</span>
            </li>
          )}
          {terms.slice(0, 2).map((t) => (
            <li key={t.p.id} className="ccal__kpack">
              <span className="ccal__sw ccal__sw--pack" />
              <span className="ccal__kl">Pack {dateStr(t.from)} – {dateStr(t.to)}</span>
              <span className="ccal__ks">Pack</span>
            </li>
          ))}
        </ul>
      </div>

      <aside className="ccal__panel" aria-live="polite">
        {day && <DayPanel day={day} client={client} who={who} today={today} />}
      </aside>
    </div>
  );
}

function DayPanel({ day, client, who, today }: { day: Day; client: ClientDetailWire; who: Who; today: number }) {
  const d = new Date(day.at);
  const book = `/schedule?new=1&client=${client.id}&d=${isoDay(day.at)}`;
  return (
    <>
      <p className="ccal__kick">{WEEKDAY_LONG[d.getDay()]}</p>
      <h4 className="ccal__ph">{d.getDate()} {MONTHS_LONG[d.getMonth()]}</h4>

      {day.rows.length === 0 ? (
        <div className="ccal__empty">
          <p>
            {day.usual === 'missed'
              ? `${cap(who.his)} usual day. Nothing was booked.`
              : day.usual === 'free'
                ? `${cap(who.his)} usual day, and nothing is booked yet.`
                : day.at < today
                  ? 'Nothing on this day.'
                  : 'Nothing booked on this day.'}
          </p>
          {day.at >= today && client.status !== 'archived' && (
            <Button href={book} variant="secondary" size="sm" wide>
              Book this day
            </Button>
          )}
        </div>
      ) : (
        day.rows.map((r) => <SessionCard key={r.id} r={r} who={who} />)
      )}
    </>
  );
}

function SessionCard({ r, who }: { r: SessionTableRow; who: Who }) {
  const tag =
    r.cls === 'done' ? <Tag tone="ok">Done</Tag>
      : r.cls === 'no_show' ? <Tag tone="danger">No-show</Tag>
        : r.cls === 'cancelled' ? <Tag>Cancelled</Tag>
          : r.cls === 'not_marked' ? <Tag tone="warn">Unmarked</Tag>
            : <Tag tone="info">Booked</Tag>;
  const pack =
    r.cls === 'booked' ? null : r.charged ? '1 session used' : r.cls === 'done' || r.cls === 'no_show' ? 'No session used' : null;
  const line =
    r.cls === 'no_show' ? `${who.Subj} didn’t turn up and didn’t cancel.`
      : r.cls === 'cancelled' ? 'Cancelled, so the slot was given back.'
        : r.cls === 'not_marked' ? 'Nobody marked this one, so it has not counted on the pack yet.'
          : r.cls === 'booked' ? (r.relative ? `Booked for ${r.relative.toLowerCase()}.` : null)
            : null;
  return (
    <div className="ccal__s">
      <div className="ccal__stag">
        {tag}
        {r.own && <Tag>Own workout</Tag>}
        {r.feltHard && <Tag tone="warn">Felt hard</Tag>}
      </div>
      <dl className="ccal__dl">
        <div><dt>Session</dt><dd>{r.name ?? '—'}</dd></div>
        <div><dt>Booked</dt><dd className="ccal__mono">{r.time}</dd></div>
        {r.clock && <div><dt>Trained</dt><dd className="ccal__mono">{r.clock}</dd></div>}
        {r.cls === 'done' && r.duration && (
          <div><dt>Logged</dt><dd>{[r.duration, r.exercises ? `${r.exercises} exercises` : null].filter(Boolean).join(' · ')}</dd></div>
        )}
        {pack && <div><dt>Pack</dt><dd>{pack}</dd></div>}
      </dl>
      {r.note && <p className="ccal__note">{r.note}</p>}
      {line && <p className="ccal__line">{line}</p>}
      <div className="ccal__acts">
        {r.cls === 'not_marked' && <MarkButtons row={r} />}
        {r.cls === 'no_show' && <ChangeToCancelled row={r} wide />}
        <Link className="ccal__open" href={`/sessions/${r.id}`}>Open session</Link>
      </div>
    </div>
  );
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
