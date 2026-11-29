'use client';

import { useMemo, useState } from 'react';

import type { ClientWire, ScheduleEntryPayload } from '@/lib/programs/api';
import { WEEKDAYS } from '@/lib/programs/blueprint';
import { CloseIcon, SearchIcon } from './Icons';
import { TimeField } from '@/components/shell/TimeField';
import { formatMinuteValue, parseMinuteValue } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { Message } from '@/web-components/ui/Message';
import { Why } from '@/web-components/ui/Why';
import { DateField } from '@/web-components/ui/DateField';
import { DockPanel } from '@/web-components/ui/DockPanel';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

/**
 * The grid a client's standing week seeds, or null when they have none. The template's ordinal days take
 * their weekdays in order (Day 1 = their first morning), and a day left over keeps a free weekday so the
 * seed never produces the double-booked morning a click cannot.
 */
function seedForClient(
  days: number[],
  next: ClientWire,
): Record<number, { weekday: number; time: string }> | null {
  const week = [...(next.weeklySchedule ?? [])]
    .filter(slot => slot.weekday >= 1 && slot.weekday <= 7)
    .sort((a, b) => a.weekday - b.weekday);
  if (week.length === 0) return null;
  const seeded = seedSchedule(days);
  const used = new Set<number>();
  days.forEach((day, i) => {
    const slot = week[i];
    if (!slot || used.has(slot.weekday)) return;
    used.add(slot.weekday);
    seeded[day] = { weekday: slot.weekday, time: slot.time };
  });
  const free = [1, 2, 3, 4, 5, 6, 7].filter(wd => !used.has(wd));
  days.forEach(day => {
    if (used.has(seeded[day].weekday)) {
      const spare = free.shift();
      if (spare !== undefined) seeded[day] = { ...seeded[day], weekday: spare };
    }
    used.add(seeded[day].weekday);
  });
  return seeded;
}

/**
 * ASSIGN — where an ordinal slot becomes a real Tuesday.
 *
 * The design set files this as *still open · 02*: "the step where Day 1 becomes
 * Monday 6:00 am … it has no drawing on the web yet. The app spends 597 lines on
 * it." So this frame is argued rather than copied, and it is built around the
 * one rule the server will not bend on.
 *
 * ── A TEMPLATE'S DAYS ARE ORDINAL. THE WEEKDAY IS THIS CLIENT'S ──────────────
 *
 * "Day 1" is the first day this program trains, not Monday — which is why the
 * builder has no Rest column and why a template that claimed Wednesday would be
 * claiming something it cannot know. The mapping is made **here**, once, per
 * client, and it is stored on their copy in `program.schedule`.
 *
 * `TemplateService.validateSchedule` enforces the count match: exactly one
 * weekday per slot, each weekday distinct, each time a well-formed HH:mm. This
 * form is built so that cannot be got wrong — one row per slot, a weekday
 * already taken is refused in the picker, and the button says what is missing
 * rather than going grey and silent. The server's sentence is still what a
 * trainer reads if the two ever disagree.
 *
 * ── AND WHAT IT PRODUCES IS A COPY ───────────────────────────────────────────
 *
 * `apply` writes an independent `program` with its own `program_exercise` rows.
 * Editing the blueprint afterwards changes the blueprint. That is the whole
 * reason `template` and `program` are two tables, and the panel says it in
 * words, because a trainer about to assign a program to their ninth client is
 * exactly the person who needs to know that editing it later is safe.
 */
export function AssignPanel({
  templateName,
  days,
  dayLabels,
  clients,
  initialClientId,
  onClose,
  onAssign,
  busy,
  error,
}: {
  templateName: string;
  /** The template's ordinal slots, in order. */
  days: number[];
  dayLabels: Record<string, string>;
  clients: ClientWire[];
  /** The client the trainer arrived for (`?client=`): chosen, and their week seeded, before first paint. */
  initialClientId?: string | null;
  onClose: () => void;
  onAssign: (input: {
    clientId: string;
    /** `yyyy-MM-dd`, the day the trainer picked, sent as-is (F-10: never through an instant). */
    startDate: string | null;
    schedule: ScheduleEntryPayload[];
  }) => void;
  busy: boolean;
  error: string | null;
}) {
  const [query, setQuery] = useState('');
  const initial = clients.find(c => c.id === initialClientId) ?? null;
  const [clientId, setClientId] = useState<string | null>(initial?.id ?? null);
  /* Today in the trainer's own zone — `toISOString()` is UTC, which before 05:30 in India is still yesterday (F-10). */
  const [start, setStart] = useState(() => new Date().toLocaleDateString('en-CA'));

  /* Seeded at 06:00 on the pattern a trainer would have typed — see PATTERNS
     at the foot of this file. A seed they change, rather than a blank grid they
     have to fill three times. */
  const [slots, setSlots] = useState<Record<number, { weekday: number; time: string }>>(
    () => (initial ? seedForClient(days, initial) : null) ?? seedSchedule(days),
  );
  /* FIXED DAYS, OR IN ORDER (22 Nov 2026). Times are optional on a client now —
     *3 days a week, mornings* is a real answer before the exact slots are known —
     so a client with no standing week gets the plan with NO schedule written:
     each session they book takes the next day of the plan. Seeding 06:00 here
     and saving it would book a week of sessions nobody agreed to. A client who
     already has a standing week opens on *fixed*, seeded from it. */
  const [fixed, setFixed] = useState<boolean>(() => (initial?.weeklySchedule?.length ?? 0) > 0);

  const active = useMemo(
    () => clients.filter(c => (c.status ?? 'active') !== 'inactive'),
    [clients],
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? active.filter(c => c.name.toLowerCase().includes(q)) : active;
  }, [active, query]);

  const client = clients.find(c => c.id === clientId) ?? null;
  const taken = new Set(Object.values(slots).map(s => s.weekday));

  /**
   * Choosing a client RE-SEEDS the grid from the days they already train.
   *
   * Their standing week is set when their pack is sold — that is the same
   * conversation, and it is where the money and the mornings are agreed
   * together — so by the time a plan is being assigned, most clients already
   * have four mornings that are theirs. Opening on Mon/Tue/Thu/Fri at 6am for
   * somebody who comes Tue/Wed/Fri/Sat at 7pm asks the trainer to re-type an
   * arrangement the product already knows, and the version they forget to
   * re-type is the one that moves a client's week without telling them.
   *
   * In the handler and not an effect, for the reason `AddClientFlow` gives about
   * its pack picker: an effect would paint one frame of the old seed under the
   * new name.
   *
   * The template's ordinal days take the client's weekdays IN ORDER — Day 1 is
   * their first morning of the week — and a template with more days than they
   * train keeps the seeded pattern for the rest, which is the case the mismatch
   * note below is about. Both sides are 1 = Monday here, so nothing translates:
   * `client.weeklySchedule` and `program.schedule` are the same convention and
   * `TemplateService.validateSchedule` enforces it.
   */
  function chooseClient(next: ClientWire): void {
    setClientId(next.id);
    const seeded = seedForClient(days, next);
    if (seeded) setSlots(seeded);
    setFixed(seeded !== null);
  }

  /**
   * This plan trains four days; this client bought three. A NOTE, never a
   * refusal.
   *
   * The count that matters to the server is one weekday per ordinal day, which
   * `validateSchedule` enforces and the grid cannot get wrong. This is the other
   * count — what the client is paying for — and the two disagreeing is a real
   * thing a trainer does on purpose (a four-day split run over five weeks of
   * three) as often as it is a mistake. So it is said out loud, beside the thing
   * that can be changed, and the button stays live.
   */
  const agreed = client?.sessionsPerWeek ?? null;
  const mismatch = agreed !== null && days.length > 0 && agreed !== days.length;

  const missing = fixed ? days.filter(d => !slots[d]?.time) : [];
  const ready = Boolean(clientId) && missing.length === 0 && days.length > 0;

  return (
    <DockPanel label={`Assign ${templateName}`}>
      <DockPanel.Head
        title={<>Assign {templateName}</>}
        sub={
            <>
              {days.length} day{days.length === 1 ? '' : 's'} a week to place
            </>
          }
        actions={
          <Button variant="ghost" iconOnly label="Close" onClick={onClose} title={undefined} icon={<CloseIcon />} />
        }
      />

      <DockPanel.Body>
        <section className="card">
          <div className="card__hd">
            <span className="card__t">Who</span>
          </div>
          <div className="card__b">
            {client ? (
              <p className="kv">
                <span className="kv__v">{client.name}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setClientId(null)}
                >
                  Change
                </Button>
              </p>
            ) : (
              <>
                <label className="search">
                  <SearchIcon />
                  <input
                    type="search"
                    value={query}
                    placeholder="Find a client"
                    aria-label="Find a client"
                    onChange={e => setQuery(e.target.value)}
                  />
                </label>
                <div className="pg__picklist">
                  {matches.length === 0 ? (
                    <p className="small">Nobody matches.</p>
                  ) : (
                    matches.slice(0, 30).map(c => (
                      <button
                        key={c.id}
                        className="rowpick"
                        type="button"
                        onClick={() => chooseClient(c)}
                      >
                        <span>{c.name}</span>
                        <span className="small">
                          {c.sessionsPerWeek ? `${c.sessionsPerWeek}× a week` : ''}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card__hd">
            <span className="card__t">When each day lands</span>
          </div>
          <div className="card__b">
            {days.length > 0 && (
              <Segment label="How the plan's days land" mode="single">
                <SegmentButton mode="single" pressed={!fixed} onClick={() => setFixed(false)}>
                  In order
                </SegmentButton>
                <SegmentButton mode="single" pressed={fixed} onClick={() => setFixed(true)}>
                  Fixed days and times
                </SegmentButton>
              </Segment>
            )}
            {days.length > 0 && !fixed && (
              <p className="small pg__gap">
                No standing week is saved. Each session you book takes the next day of the plan
                — Day 1, then Day 2 — whatever weekday it falls on. Set fixed days any time from
                their file.
              </p>
            )}
            {days.length === 0 ? (
              <p className="small">
                This program has no days laid out yet. Add one before assigning it.
              </p>
            ) : !fixed ? null : (
              days.map(day => {
                const slot = slots[day];
                return (
                  <div className="pg__slot" key={day}>
                    <span className="pg__slotk">
                      Day {day}
                      {dayLabels[String(day)] && (
                        <i className="pg__slotlbl">{dayLabels[String(day)]}</i>
                      )}
                    </span>
                    <div className="tools">
                      {WEEKDAYS.map((name, i) => {
                        const weekday = i + 1;
                        const mine = slot?.weekday === weekday;
                        return (
                          <Chip
                            pressed={mine}
                            key={weekday}
                            /* A weekday already spoken for is `aria-disabled`,
                               never `disabled` — the setup flow's rule, and for
                               its reason: a real `disabled` tabs a screen-reader
                               user straight past the choices they were not told
                               about. It is refused and still announced. */
                            aria-disabled={!mine && taken.has(weekday) ? true : undefined}
                            onClick={() => {
                              if (!mine && taken.has(weekday)) return;
                              setSlots(s => ({
                                ...s,
                                [day]: { weekday, time: s[day]?.time ?? '06:00' },
                              }));
                            }}
                          >
                            {name}
                          </Chip>
                        );
                      })}
                      {/* The last `<input type="time">` in the app, and it went for
                          the same reason as the other two: it drew a 24-hour field
                          from the browser's own locale, beside a screen that now
                          says `6:00 AM` everywhere else.

                          Slots are STORED as a 24-hour `HH:MM` string and handed
                          on in that shape, so this adapts rather than changing the
                          model — `parseMinuteValue` in, `formatMinuteValue` out.
                          An unparseable slot falls back to 6am, which is what
                          `seedSchedule` seeds and so cannot surprise anyone. */}
                      <TimeField
                        className="pg__slottime"
                        label={`Time for day ${day}`}
                        value={parseMinuteValue(slot?.time ?? '') ?? 6 * 60}
                        onChange={minute =>
                          setSlots(s => ({
                            ...s,
                            [day]: {
                              weekday: s[day]?.weekday ?? 1,
                              time: formatMinuteValue(minute),
                            },
                          }))
                        }
                      />
                    </div>
                  </div>
                );
              })
            )}
            {mismatch && (
              <Message tone="warn">
                {client?.name} trains {agreed} {agreed === 1 ? 'day' : 'days'} a week and
                this plan has {days.length}. Assigning it is fine — their week is what
                these weekdays say, and the sessions already booked against their pack
                follow it.
              </Message>
            )}
            {fixed && (
              <p className="small pg__gap">
                Each day needs its own weekday — the same one twice would put two sessions on one
                morning, which is why the taken ones are refused.
              </p>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card__hd">
            <span className="card__t">From when</span>
          </div>
          <div className="card__b">
            <div className="fld">
              <label className="fld__l" htmlFor="ap-start">Start date</label>
              <DateField
                id="ap-start"
                label="Start date"
                block
                /* The server's window (Programs A5, 18 Nov 2026): within 3
                   months of today either way. */
                min={isoDay(-3)}
                max={isoDay(3)}
                value={start}
                onChange={setStart}
              />
            </div>
          </div>
        </section>

        <Why heading="What this does">
          <p>
            {client ? client.name : 'Your client'} gets their <b>own copy</b> of this program. Editing{' '}
            {templateName} afterwards will not touch it — you push a change onto a client only when
            you choose to, from the list of who is on this.
          </p>
        </Why>

        {error && (
          <Why heading="Not assigned" tone="warn">
            <p>{error}</p>
          </Why>
        )}
      </DockPanel.Body>

      <DockPanel.Foot>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={!ready || busy}
          onClick={() =>
            onAssign({
              clientId: clientId!,
              startDate: start || null,
              /* Empty = in order: `postApply` writes no week and only applies. */
              schedule: fixed
                ? days.map(day => ({
                    day,
                    weekday: slots[day].weekday,
                    time: slots[day].time,
                  }))
                : [],
            })
          }
        >
          {/* The button says what is missing rather than going grey and silent —
              a disabled primary with no explanation is the commonest dead end in
              a form this shape. */}
          {busy
            ? 'Assigning…'
            : !clientId
              ? 'Choose a client'
              : missing.length > 0
                ? `Give Day ${missing[0]} a time`
                : `Assign to ${client?.name}`}
        </Button>
      </DockPanel.Foot>
    </DockPanel>
  );
}

function seedSchedule(days: number[]): Record<number, { weekday: number; time: string }> {
  const spread = days.length <= 1 ? [1] : spreadWeekdays(days.length);
  const out: Record<number, { weekday: number; time: string }> = {};
  days.forEach((day, i) => {
    out[day] = { weekday: spread[i] ?? ((i % 7) + 1), time: '06:00' };
  });
  return out;
}

/**
 * The pattern a trainer would have typed, so the form opens already right most
 * of the time.
 *
 * A TABLE, not arithmetic. The first version spread the days evenly across the
 * seven and rounded — which for three days gives **Mon / Thu / Sun**, and the
 * comment above it claimed Mon/Wed/Fri. Found by rendering, and the comment was
 * the half that was right: three days a week is Mon/Wed/Fri, four is
 * Mon/Tue/Thu/Fri, and neither is what an even spread produces. Six days rests
 * Sunday rather than Wednesday, for the same reason.
 *
 * It is a seed and not a rule — every chip is one click from changing it.
 */
const PATTERNS: Record<number, number[]> = {
  1: [1],
  2: [1, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 4, 5],
  6: [1, 2, 3, 4, 5, 6],
  7: [1, 2, 3, 4, 5, 6, 7],
};

function spreadWeekdays(count: number): number[] {
  return PATTERNS[Math.min(7, Math.max(1, count))] ?? [1];
}

/** Today moved by `months`, as the YYYY-MM-DD a date input takes, on this device's calendar. */
function isoDay(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
