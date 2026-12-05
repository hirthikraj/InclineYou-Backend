'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';

import { dayLong, formatMinute, formatMinuteRange, isoWeekday, rupees, WEEKDAYS_LONG } from '@/lib/today/time';
import type { RateSource } from '@/lib/today/day';
import type { BookSession, ScheduleClient } from '@/lib/schedule/session';
import { bookSession, undoBooking } from '@/lib/schedule/actions';
import { useToast } from '@/lib/toast/store';
import { lengthChoices, SNAP_MINUTES } from '@/lib/schedule/result';
import { TimeField } from '@/components/shell/TimeField';
import {
  collisionsAt, insideHours, pickRows, slotLine, suggestClients, type RosterPick,
} from '@/lib/schedule/book';
import { Chevron, ChevronLeft, Search } from '@/components/shell/Icons';
import { SlotPicker } from '@/web-components/ui/SlotPicker';
import { openTimes, windowsOn, zoneLabel } from '@/lib/schedule/slots';
import type { WorkWindow } from '@/lib/today/day';
import { DAY_MS, MONTHS_LONG, startOfDay, startOfWeek } from '@/lib/today/time';
import { Cross, WarnTriangle } from './Icons';
import { useDismiss } from '@/lib/ui/dismiss';
import { Button } from '@/web-components/ui/Button';
import { ButtonGroup } from '@/web-components/ui/ButtonGroup';
import { Tag } from '@/web-components/ui/Tag';
import { KeyValueRow } from '@/web-components/ui/KeyValue';
import { TextField } from '@/web-components/ui/Field';
import {
  BILLING_CHOICES, coverage, coverageLine, defaultBilling, isProspect, noPackLine, readPrice, serviceOf, type Billing,
} from '@/lib/schedule/billing';
import { Avatar } from '@/web-components/ui/Avatar';
import { newId } from '@/lib/ids';

/**
 * NEW SESSION — AND THE CLICK ANSWERED THREE OF THE FIVE QUESTIONS.
 *
 * Frames 4a and 4b. A booking needs five answers: which day, what time, who, how
 * long, and against which plan. Opening this from a click on the grid supplies
 * the first two and the form asks the rest — which is why the roster is a ranked
 * list here and an alphabetical scroll on the phone. `lib/schedule/book.ts`
 * carries the ranking and why it is deliberately not cleverer.
 *
 * ── PICKING THE CLIENT REDRAWS THE PICTURE ───────────────────────────────────
 *
 * Frame 4b's whole subject: the block goes from 60 to whatever THIS client's
 * sessions are, because `session_duration_minutes` is theirs and not a default.
 * Picking somebody therefore changes the length, the delivery mode and the plan
 * in one step — and every one of those is still editable afterwards, because a
 * default that cannot be overridden is a rule wearing a control's clothes.
 *
 * ── WHAT IS WARNED ABOUT AND WHAT IS REFUSED ─────────────────────────────────
 *
 * Nothing is refused except a booking with no client, which is not a booking.
 * A clash is NAMED — "Arjun S is already here" — and the button still books,
 * because the trainer sometimes means it and because a wall they cannot pass is a
 * wall they work around by guessing. Outside working hours is stated the same
 * way and for the reason `WorkingHoursScreen` states on itself: those hours
 * constrain what a client can self-book and have never constrained the trainer.
 *
 * The one thing that changes the BUTTON is the clash: it goes secondary and reads
 * *Book anyway*. Same action, different sentence — which is the difference
 * between error prevention and an obstacle.
 */

interface BookPanelProps {
  /** The day the click landed on, at local midnight. */
  dayAt: number;
  /** Minutes from midnight, already snapped to fifteen. */
  minute: number;
  clients: ScheduleClient[];
  /**
   * Who the click already named, or null.
   *
   * Only the week-by-client pivot sets it: a cell there is the intersection of a
   * person and a day, so the form opens with three of its five questions
   * answered instead of two. Everything downstream still derives from the
   * picked client the way it always did — the length, the delivery mode, the
   * rate and the pack warning are all read off `clientId` — so seeding the state
   * is the whole change, and the roster below stays open and re-pickable rather
   * than collapsing into a fact. A default that cannot be overridden is a rule
   * wearing a control's clothes.
   */
  clientId?: string | null;
  /**
   * Every session the opening screen holds, in the five fields this form reads.
   *
   * The schedule passes its own window; Today passes the thirty days it already
   * fetched. Wider than the day being booked on purpose — `suggestClients` ranks
   * on *trains around this hour on Thursdays*, and one day's rows cannot say
   * that about anybody. `collisionsAt` narrows to the slot's own day itself.
   */
  sessions: BookSession[];
  /** The opening day's merged windows — the fallback when `hours` is not given. */
  windows: { startMinute: number; endMinute: number }[];
  /**
   * Every `working_hours` row. With it, step 2's week strip can say which times
   * are open on ANY day, not only the one the panel opened on.
   */
  hours?: WorkWindow[];
  /**
   * Fetches one Monday-first week of the diary, so a day outside the screen's
   * own window is counted against its real bookings. Without it the strip
   * counts against `sessions` alone.
   */
  loadWeek?: (weekStart: number) => Promise<BookSession[] | null>;
  /**
   * The minute was CLICKED on the grid, so keep it. Otherwise (the + button, a
   * default slot) it is a guess, and step 2 snaps it to the day's first open time.
   */
  exact?: boolean;
  /** V65 · the trainer's usual session length, used when the client has none of their own. */
  usualMinutes?: number;
  /** The screen's clock (`useNow`) — no `Date.now()` during render (trap 20). */
  now: number;
  rates: RateSource;
  onClose: () => void;
  onBooked: () => void;
}

export function BookPanel({
  dayAt, minute, clients, clientId: asked = null, sessions, windows, hours, loadWeek, now, exact = false, rates, usualMinutes = 60, onClose, onBooked,
}: BookPanelProps) {
  /* TWO STEPS (23 Nov 2026; redrawn to the owner's frames 28 Nov 2026). Step 1
     asks WHO and nothing else — two lists, *not booked this week* over the whole
     roster A–Z — and a row goes straight to step 2, which asks everything that
     follows from the answer: where, how long, which day, what time, paid by.
     Opened from the week-by-client pivot the client is already named, so it
     opens on step 2. */
  const [step, setStep] = useState<1 | 2>(asked ? 2 : 1);
  const today = startOfDay(now);
  const opened = startOfDay(dayAt);
  const [day, setDay] = useState(opened);
  /* THE STRIP IS THE NEXT SEVEN DAYS, not a Monday-first week: on a Saturday the
     week has one day left in it, and the question a trainer is answering is
     *when next*. A day the grid was clicked on outside that window starts the
     strip on itself instead, so the clicked day is always on it. */
  const [stripAt, setStripAt] = useState(opened >= today && opened < today + 7 * DAY_MS ? today : opened);
  // The time was CLICKED on the grid, so it is an answer; otherwise nothing is picked until the trainer picks.
  const [timePicked, setTimePicked] = useState(exact);
  const [customOpen, setCustomOpen] = useState(false);
  const [weeks, setWeeks] = useState<ReadonlyMap<number, BookSession[]>>(() => new Map());
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { show } = useToast();
  const [query, setQuery] = useState('');
  const [clientId, setClientId] = useState<string | null>(asked);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [mode, setMode] = useState<'floor' | 'remote' | null>(null);
  // V32: how this booking is paid for. Null until the trainer picks one, and then
  // it follows the client: a trial for a prospect, a pack for everyone else
  // (`defaultBilling`). The price is only asked for, and only sent, for a single session.
  const [billingPicked, setBilling] = useState<Billing | null>(null);
  const [priceText, setPriceText] = useState<string | null>(null);
  const [startMinute, setStartMinute] = useState(minute);

  const returnTo = useRef<Element | null>(null);

  /* Closing is two steps and the panel owns the first — `useDismiss` applies the
     closed state, waits for its transition, then unmounts (see `SessionPanel`). */
  const { closing, dismiss, dismissThen, ref: panelRef } = useDismiss<HTMLElement>(onClose);

  /* Mounts once: remember focus, focus the panel, bind Escape. Keyed on stable
     values only — an inline `onClose` from a parent that ticks every thirty
     seconds used to tear this down and throw focus out of the field being typed
     into (found by typing into the time field). */
  useEffect(() => {
    returnTo.current = document.activeElement;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        dismiss();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      (returnTo.current as HTMLElement | null)?.focus?.();
    };
  }, [dismiss, panelRef]);

  /* Every Monday-first week the strip touches is fetched once (`loadWeek`) so its
     counts are against that week's real bookings — seven rolling days span two.
     setState lands in the promise, never synchronously in the effect. */
  const needWeeks = useMemo(
    () => [...new Set([startOfWeek(stripAt), startOfWeek(stripAt + 6 * DAY_MS + DAY_MS / 2)])],
    [stripAt],
  );
  useEffect(() => {
    if (!loadWeek) return;
    let live = true;
    for (const w of needWeeks) {
      if (weeks.has(w)) continue;
      void loadWeek(w).then((rows) => {
        if (live && rows) setWeeks((m) => (m.has(w) ? m : new Map(m).set(w, rows)));
      });
    }
    return () => {
      live = false;
    };
  }, [loadWeek, needWeeks, weeks]);

  const known = useMemo(() => {
    const byId = new Map<string, BookSession>();
    for (const s of sessions) byId.set(s.id, s);
    for (const rows of weeks.values()) for (const s of rows) byId.set(s.id, s);
    return [...byId.values()];
  }, [sessions, weeks]);

  const windowsFor = (d: number) =>
    hours ? windowsOn(hours, d) : d === opened ? windows : [];
  const dayWindows = windowsFor(day);
  const loaded = (d: number) => !loadWeek || weeks.has(startOfWeek(d));

  const at = day + startMinute * 60_000;
  const client = clients.find((c) => c.id === clientId) ?? null;
  const first = client ? client.name.split(' ')[0] || client.name : '';

  // The length is the CLIENT's until the trainer says otherwise. `minutes` stays
  // null while it is theirs, so picking a second client re-reads their length.
  const length = minutes ?? client?.minutes ?? usualMinutes;
  const delivery = mode ?? client?.mode ?? 'floor';

  /* ── step 1: the two lists ─────────────────────────────────────────────── */
  const rows = useMemo(
    () => pickRows(clients, known, now, formatMinute, today),
    [clients, known, now, today],
  );
  /* From a click on the grid the hour is known, so the people who train at it
     lead — `suggestClients`' band 1, the reason this form once ranked at all. */
  const atThisHour = useMemo(
    () => (exact ? suggestClients(clients, known, at).filter((s) => s.band === 1).map((s) => s.client.id) : []),
    // `at` is the clicked slot only while step 1 is showing; it is not re-ranked as times change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exact, clients, known],
  );
  const q = query.trim().toLowerCase();
  const byId = new Map([...rows.notBooked, ...rows.all].map((r) => [r.client.id, r]));
  const hourRows = atThisHour.map((id) => byId.get(id)).filter((r): r is RosterPick => !!r);
  const listed = new Set(hourRows.map((r) => r.client.id));
  const sections: { title: string; aside: string; rows: RosterPick[] }[] = q
    ? [{
      title: 'Matches',
      aside: '',
      rows: [...rows.notBooked, ...rows.all]
        .filter((r) => r.client.name.toLowerCase().includes(q))
        .sort((a, b) => a.client.name.localeCompare(b.client.name)),
    }]
    : [
      { title: `Usually here at ${formatMinute(minute)}`, aside: 'Same day and hour', rows: hourRows },
      { title: 'Not booked this week', aside: 'Good people to book', rows: rows.notBooked.filter((r) => !listed.has(r.client.id)) },
      { title: 'All clients', aside: 'A–Z', rows: rows.all.filter((r) => !listed.has(r.client.id)) },
    ];

  /* ── step 2: when ─────────────────────────────────────────────────────── */
  const collisions = collisionsAt(known, at, length);
  const outside = !insideHours(dayWindows, at, length);

  const stripDays = Array.from({ length: 7 }, (_, i) => startOfDay(stripAt + i * DAY_MS + DAY_MS / 2)).map((d) => {
    const date = new Date(d);
    const off = hours !== undefined && hours.length > 0 && windowsFor(d).length === 0;
    return {
      at: d,
      label: d === today ? 'Today' : SHORT_DAYS[isoWeekday(d)],
      date: date.getDate(),
      open: loaded(d) ? openTimes(windowsFor(d), known, d, length, now).length : null,
      note: d < today ? 'Past' : off ? 'Off' : undefined,
      muted: off || d < today,
    };
  });
  const times = openTimes(dayWindows, known, day, length, now);
  const offered = times.includes(startMinute);
  const shownMinute = timePicked && offered && !customOpen ? startMinute : null;
  const showCustom = customOpen || (timePicked && !offered);
  const dayName = WEEKDAYS_LONG[isoWeekday(day)];
  const emptyLine = day < today
    ? 'This day has passed. Use a custom time to back-date a session.'
    : hours && hours.length === 0
      ? 'No working hours set, so nothing is offered. Use a custom time.'
      : dayWindows.length === 0
        ? 'You do not work this day. You can still book — use a custom time.'
        : 'Nothing open at this length. Use a custom time to book anyway.';
  const stripTitle = stripAt === today
    ? 'Next 7 days'
    : `${shortDate(stripAt)} – ${shortDate(stripAt + 6 * DAY_MS + DAY_MS / 2)}`;

  const pickDay = (d: number) => {
    setDay(d);
    // A picked time does not carry to another day: what is open there is different.
    setTimePicked(false);
    setCustomOpen(false);
  };
  const moveStrip = (by: number) => {
    const next = startOfDay(stripAt + by * 7 * DAY_MS + DAY_MS / 2);
    setStripAt(next);
    pickDay(next);
  };
  const goStep = (n: 1 | 2) => {
    setStep(n);
    requestAnimationFrame(() => panelRef.current?.focus());
  };
  const rate = client ? rates.perSession.get(client.id) ?? null : null;

  /*
   * THE MONEY (V32). `coverage` asks the server's question — which live,
   * unpaused pack of THIS service will pay when it is marked done — and
   * subtracts what is already booked. It never blocks: a booking the pack does
   * not cover is still a booking, and the panel says what will happen.
   */
  const gymClient = client?.billing?.gymClient ?? false;
  // Picking a gym client after choosing Single falls back to the pack: Single is not theirs to have.
  const billingWanted: Billing = billingPicked ?? defaultBilling(client);
  const billing: Billing = gymClient && billingWanted === 'single' ? 'pack' : billingWanted;
  const service = serviceOf(mode, client?.billing ?? null);
  const covered = client ? coverage(client.billing, service, at) : null;
  const moneyLine = client && covered && billing === 'pack' ? coverageLine(covered, client.name, service) : null;
  const paying = client?.billing?.packs.find((p) => p.service === service && !p.paused
    && (p.start === null || p.start <= isoDay(at)) && (p.end === null || p.end >= isoDay(at))) ?? null;
  const packName = paying?.name?.trim()
    || (client?.packTotal != null ? `${client.packTotal} sessions` : null);
  const leftAfter = covered?.kind === 'covered' ? `${covered.after} left` : covered?.kind === 'last' ? '0 left' : '—';
  // A single session is priced at the client's per-session rate until the trainer types another.
  const priceShown = priceText ?? (rate ? String(rate) : '');
  const price = billing === 'single' ? readPrice(priceShown) : null;
  const priceMissing = billing === 'single' && price === null;
  const programLine = client ? planLine(client, now) : null;
  const usual = client ? slotLine(client.slots, formatMinute) : null;

  /*
   * One id per booking attempt (1.1 Conventions · Ids & retries). Pressing
   * Book again after a failure with the same answers is a retry of the same
   * booking and reuses it; changing any of them makes it a different booking.
   */
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const attemptFor = (key: string): string => {
    if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
    return attempt.current.id;
  };

  const book = () => {
    if (!clientId || !timePicked) return;
    setError(null);
    if (priceMissing) {
      setError('A single session needs a price.');
      return;
    }
    const requestId = attemptFor(`${clientId}|${at}|${length}|${mode ?? ''}|${billing}|${price ?? ''}`);
    start(async () => {
      const res = await bookSession({
        requestId,
        clientId,
        scheduledAt: at,
        durationMinutes: length,
        programId: client?.programId ?? null,
        // Sent only when the trainer changed it. Null means "use whatever this
        // client usually does" — freezing today's default onto the row would keep
        // drawing them on the floor forever after they switch to remote.
        deliveryMode: mode,
        billing,
        price,
      });
      if (!res.ok) {
        setError(res.message ?? 'The booking did not go through.');
        return;
      }
      attempt.current = null;
      /* A RECEIPT with an Undo: `undoBooking` (DELETE, R12) is a real inverse,
         and the new block is usually off screen behind the panel. Nobody is
         messaged either way, so undoing inside the window costs nobody anything. */
      const id = res.sessionId;
      show({
        tone: 'ok',
        variant: 'receipt',
        title: <>Booked</>,
        body: (
          <>
            {client?.name ?? 'Session'} &middot; {dayLong(day)} at {formatMinute(startMinute)}
            {/* 10 Nov 2026: a single session is sold when it is booked — owed, due on its day. */}
            {billing === 'single' && price ? <> &mdash; {first || 'They'} owes {rupees(Number(price))}, due that day.</> : null}
          </>
        ),
        /* A single session's sale goes with the booking, so its receipt stays up as
           long as a sold pack's (10 s); the server allows the Undo for 10 minutes. */
        ...(billing === 'single' ? { duration: 10_000 } : {}),
        action: id ? {
          label: 'Undo',
          onClick: () => void undoBooking(id).then((back) => {
            if (!back.ok) show({ tone: 'danger', title: <>Could not undo</>, body: back.message });
          }),
        } : undefined,
      });
      // Leaves the way a cancel does: `dismissThen` animates out, then refreshes.
      dismissThen(onBooked);
    });
  };

  const pickClient = (id: string) => {
    if (id !== clientId) {
      setClientId(id);
      // Their length and their mode come back with them — see `length`.
      setMinutes(null);
      setMode(null);
      setBilling(null);
      setPriceText(null);
      // A different length can make the picked time no longer open; ask again.
      if (!exact) setTimePicked(false);
    }
    goStep(2);
  };

  const deliveryWord = delivery === 'remote' ? 'Online' : 'In person';
  const billingWord = billing === 'pack' ? 'Pack session' : billing === 'trial' ? 'Trial' : billing === 'complimentary' ? 'Free' : 'Single session';
  const worth = billing === 'single' ? (price ? Number(price) : null) : billing === 'pack' ? rate : null;

  return (
    <>
      <div
        className={`scrim scrim--soft${closing ? ' scrim--out' : ''}`}
        onClick={dismiss}
        aria-hidden="true"
      />

      <aside
        ref={panelRef}
        tabIndex={-1}
        className={`panel sch__panel bk${closing ? ' panel--out' : ''}`}
        role="region"
        aria-label={step === 1
          ? 'New session, choose a client'
          : `New session for ${client?.name ?? 'a client'}, choose when`}
      >
        <div className="panel__hd bk__hd">
          {step === 2 && (
            <Button
              variant="ghost"
              iconOnly
              label="Back to choosing a client"
              onClick={() => goStep(1)}
              icon={<ChevronLeft size={16} />}
            />
          )}
          <div style={{ minWidth: 0 }}>
            <p className="panel__t">New session</p>
            <p className="small">{step === 1 ? 'Step 1 of 2 · Who is it for?' : 'Step 2 of 2 · When?'}</p>
          </div>
          <Button
            variant="ghost"
            iconOnly
            label="Close"
            onClick={dismiss}
            style={{ marginLeft: 'auto' }}
            title={undefined}
            icon={<Cross size={16} />}
          />
        </div>
        <div className="bk__steps" aria-hidden="true">
          <i className="bk__step bk__step--on" />
          <i className={step === 2 ? 'bk__step bk__step--on' : 'bk__step'} />
        </div>

        <div className="panel__body bk__body">
          {step === 1 && (
            <>
              <div className="search bk__search">
                <Search size={15} />
                <input
                  type="search"
                  value={query}
                  placeholder="Search by name"
                  aria-label="Search clients by name"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              {q && sections[0].rows.length === 0 && (
                <p className="small bk__none">Nobody on the roster matches “{query.trim()}”.</p>
              )}
              {sections.filter((s) => s.rows.length > 0).map((s) => (
                <section key={s.title} className="bk__sec" aria-label={s.title}>
                  <h3 className="bk__sech">
                    {s.title}
                    {s.aside && <span>{s.aside}</span>}
                  </h3>
                  <ul className="bk__list">
                    {s.rows.map(({ client: c, line, tags }) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="rowpick sch__pick bk__pick"
                          aria-current={c.id === clientId ? 'true' : undefined}
                          onClick={() => pickClient(c.id)}
                        >
                          <Avatar name={c.name} id={c.id} size="sm" />
                          <span className="sch__pickt">
                            <span className="bk__name">
                              <b>{c.name}</b>
                              {tags.map((t) => <Tag key={t.label} tone={t.tone}>{t.label}</Tag>)}
                            </span>
                            <i>{line}</i>
                          </span>
                          <Chevron size={15} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}

          {step === 2 && client && (
            <>
              <div className="sch__who bk__who">
                <Avatar name={client.name} id={client.id} size="sm" />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>{client.name}</b>
                  <i>{programLine ?? 'No live plan'}</i>
                </span>
                <Button variant="ghost" size="sm" className="bk__change" onClick={() => goStep(1)}>
                  Change
                </Button>
              </div>

              <div className="bk__pair">
                <div className="fld">
                  <span className="fld__l" id="bk-where">Where</span>
                  <ButtonGroup
                    fill
                    label="Where"
                    value={delivery}
                    onChange={(v) => setMode(v)}
                    options={[{ value: 'floor', label: 'In person' }, { value: 'remote', label: 'Online' }]}
                  />
                </div>
                <div className="fld">
                  <span className="fld__l">Length</span>
                  <ButtonGroup
                    fill
                    label="Length"
                    value={String(length)}
                    onChange={(v) => setMinutes(Number(v))}
                    options={lengthChoices(length).map((m) => ({ value: String(m), label: `${m} min` }))}
                  />
                </div>
                <p className="fld__h bk__usual">
                  {first}’s usual: {client.minutes} min{usual ? `, ${usual}` : ''}.
                </p>
              </div>

              {/* WHEN. The open times are an OFFER — working hours minus what is
                  booked — and a custom time is always there, because those hours
                  limit what a client can self-book and never limit the trainer. */}
              <div className="fld bk__when">
                <SlotPicker
                  title="Day"
                  hint={<>{stripTitle} &middot; {zoneWord(now)}</>}
                  days={stripDays}
                  dayAt={day}
                  onDay={pickDay}
                  onPrevWeek={stripAt > Math.min(today, opened) ? () => moveStrip(-1) : undefined}
                  onNextWeek={() => moveStrip(1)}
                  stepLabels={['Previous 7 days', 'Next 7 days']}
                  caption={<>Time &middot; {times.length === 0 ? 'nothing' : times.length} open on {dayName}</>}
                  times={times.map((m) => ({ minute: m, label: formatMinute(m), group: partOf(m) }))}
                  minute={shownMinute}
                  onTime={(m) => {
                    setStartMinute(m);
                    setTimePicked(true);
                    setCustomOpen(false);
                  }}
                  empty={emptyLine}
                />
                <div className="sch__other">
                  {showCustom ? (
                    <>
                      <span className="fld__l" id="bk-time-l">Custom time</span>
                      <TimeField
                        labelledBy="bk-time-l"
                        label="Starts"
                        value={startMinute}
                        onChange={(m) => {
                          setStartMinute(m);
                          setTimePicked(true);
                          setCustomOpen(true);
                        }}
                        step={SNAP_MINUTES}
                      />
                    </>
                  ) : (
                    <Button variant="ghost" size="sm" className="bk-other" onClick={() => setCustomOpen(true)}>
                      Use a custom time
                    </Button>
                  )}
                </div>
              </div>

              {/* PAID BY (V32). Four answers to one question, and the default is
                  today's: the pack pays when it is marked done. Trial and Free are
                  free on purpose, so they never turn up later as money to chase;
                  Single is sold on its own when it is booked. A gym client buys
                  only the gym's packs, so Single is not offered to one. */}
              <div className="fld bk__paid">
                <span className="fld__l">Paid by</span>
                <ButtonGroup
                  fill
                  label="Paid by"
                  value={billing}
                  onChange={(v) => setBilling(v)}
                  options={BILLING_CHOICES.filter((b) => b.id !== 'single' || !gymClient).map((b) => ({ value: b.id, label: b.label }))}
                />
                <p className="fld__h">
                  {billing === 'pack' && (covered?.kind === 'covered' || covered?.kind === 'last'
                    ? `Uses 1 session from ${first}’s pack.`
                    : 'Taken off their pack when you mark it done.')}
                  {billing === 'trial' && (isProspect(client) && billingPicked === null
                    ? `${first} hasn’t bought anything yet, so this is booked as a trial — delivered free, never charged.`
                    : 'A trial before they buy — delivered free, never charged.')}
                  {billing === 'complimentary' && 'Free — delivered, never charged.'}
                  {billing === 'single' && 'Sold on its own when you book it: owed from the session’s day until it’s paid. Their pack is not touched.'}
                </p>
                {billing === 'single' && (
                  <TextField
                    label="Price (₹)"
                    numeric
                    inputMode="decimal"
                    width={140}
                    value={priceShown}
                    onChange={(e) => setPriceText(e.target.value)}
                    error={priceMissing && priceShown !== '' ? 'A price above 0, like 800' : undefined}
                  />
                )}
                <div className="bk__kv">
                  <KeyValueRow k="Program">{programLine ?? 'No live plan'}</KeyValueRow>
                  {billing === 'pack' && <KeyValueRow k="Pack">{packName ?? '—'}</KeyValueRow>}
                  {billing === 'pack' && <KeyValueRow k="Left after this">{leftAfter}</KeyValueRow>}
                  {(billing === 'pack' || billing === 'single') && (
                    <KeyValueRow k={billing === 'single' ? 'Price' : 'Worth'}>{worth ? rupees(worth) : '—'}</KeyValueRow>
                  )}
                </div>
              </div>

              {/*
                THE VERDICTS. Every one of them names a fact, and none of them blocks.
                A clash is a decision, out-of-hours is a shrug, and an empty pack is a
                conversation — so three notes, not one sentence.
              */}
              {(collisions.length > 0 || outside || (moneyLine && covered?.kind !== 'covered') || error) && (
                <div className="col gap2">
                  {timePicked && collisions.length > 0 && (
                    <p className="sch__note sch__note--danger">
                      <WarnTriangle size={14} />
                      <span>
                        {collisions.map((c) => c.clientName).join(', ')}{' '}
                        {collisions.length === 1 ? 'is' : 'are'} already booked across this slot.{' '}
                        Booking here draws all {collisions.length + 1} side by side.
                      </span>
                    </p>
                  )}
                  {timePicked && outside && (
                    <p className="sch__note sch__note--warn">
                      <WarnTriangle size={14} />
                      <span>
                        This falls outside your working hours. That is allowed — your hours only
                        limit what a client can book themselves.
                      </span>
                    </p>
                  )}
                  {/* NO PACK (25 Nov 2026, review §5 P0): say it, and put the two ways
                      to make it paid beside the sentence. A prospect is already a trial. */}
                  {moneyLine && covered?.kind === 'none' && !isProspect(client) ? (
                    <div className="sch__note sch__note--warn">
                      <WarnTriangle size={14} />
                      <span>
                        <Tag tone="warn">No pack</Tag>{' '}
                        {noPackLine({ at }, client.billing, first)}
                        <span className="row gap2 sch__wrap" style={{ marginTop: 8 }}>
                          <Button href={`/clients/${client.id}/payments?renew=1`} variant="secondary" size="sm">
                            Renew
                          </Button>
                          {!gymClient && (
                            <Button variant="secondary" size="sm" onClick={() => setBilling('single')}>
                              Make it single{rate ? <> &middot; {rupees(rate)}</> : null}
                            </Button>
                          )}
                        </span>
                      </span>
                    </div>
                  ) : moneyLine && moneyLine.warn && (
                    <p className="sch__note sch__note--warn">
                      <WarnTriangle size={14} />
                      <span>{moneyLine.text}</span>
                    </p>
                  )}
                  {error && (
                    <p className="sch__err" role="alert">
                      <WarnTriangle size={14} />
                      {error}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {step === 2 && (
          <div className="panel__foot bk__foot">
            <div className="bk__sum" aria-live="polite">
              {timePicked ? (
                <>
                  <b>{dayName} {shortDate(day)}, {formatMinuteRange(startMinute, startMinute + length)}</b>
                  <span>
                    {deliveryWord} &middot; {length} min &middot; {billingWord}
                    {worth ? <> &middot; worth {rupees(worth)}</> : null}
                  </span>
                </>
              ) : (
                <>
                  <b>Pick a time</b>
                  <span>{first} &middot; {length} min &middot; {deliveryWord}</span>
                </>
              )}
            </div>
            <button
              className={timePicked && collisions.length ? 'btn btn--secondary' : 'btn btn--primary'}
              type="button"
              disabled={!clientId || !timePicked || pending}
              onClick={book}
            >
              {pending ? 'Booking…' : timePicked && collisions.length ? 'Book anyway' : 'Book session'}
            </button>
          </div>
        )}
      </aside>
    </>
  );
}

const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "28 Nov". */
function shortDate(at: number): string {
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS_LONG[d.getMonth()].slice(0, 3)}`;
}

/** `2026-11-28`, this device's zone — a pack's term is compared as a day. */
function isoDay(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The time grid's three headings. */
function partOf(minute: number): string {
  return minute < 12 * 60 ? 'Morning' : minute < 17 * 60 ? 'Afternoon' : 'Evening';
}

/** "India time" in IST, the GMT offset anywhere else. */
function zoneWord(at: number): string {
  const label = zoneLabel(at);
  return label.startsWith('India') ? 'India time' : label;
}

/**
 * "Conditioning · Week 8 of 12" — the week only when the plan has a real start
 * date and length; a made-up week number is worse than none (`deck.ts`).
 */
function planLine(c: ScheduleClient, now: number): string | null {
  if (!c.programName) return null;
  if (!c.programStart || !c.programWeeks) return c.programName;
  const [y, m, d] = c.programStart.split('-').map(Number);
  if (!y || !m || !d) return c.programName;
  const week = Math.floor((startOfDay(now) - new Date(y, m - 1, d).getTime()) / (7 * DAY_MS)) + 1;
  if (week < 1) return `${c.programName} · starts ${d} ${MONTHS_LONG[m - 1].slice(0, 3)}`;
  return `${c.programName} · Week ${Math.min(week, c.programWeeks)} of ${c.programWeeks}`;
}
