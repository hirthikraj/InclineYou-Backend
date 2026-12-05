'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';

import type { NewClientData, WorkingHourWire, UpcomingSessionWire } from '@/lib/clients/new-api';
import {
  checkPhone,
  createClient,
  saveSchedule,
  sellPack,
  updateClientDetails,
  applyTemplate,
  type WeeklySlot,
} from '@/lib/clients/new-actions';
import { adultCutoff, checkBirthDate } from '@/lib/clients/adult';
import { DateField } from '@/web-components/ui/DateField';
import { bookSession } from '@/lib/schedule/actions';
import { Glyph } from '@/components/shell/Icons';
import { avatarToken, initials, rupees, isoWeekday, startOfDay, dayStamp, DAY_MS, formatMinute, WEEKDAYS_LONG } from '@/lib/today/time';
import { packSubtitle, type Pack } from '@/lib/setup/money';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Tag } from '@/web-components/ui/Tag';
import { Chip } from '@/web-components/ui/Chip';
import { KeyValueRow } from '@/web-components/ui/KeyValue';
import { ListRow, ListRowNumber } from '@/web-components/ui/ListRow';
import { EmptyState } from '@/web-components/ui/EmptyState';
import {
  DAY_PARTS, DaysPerWeekField, Sec, WEEKDAYS, WeekFields, halfHours, hhmm, partOf,
} from './WeekFields';
import { SlotPicker as DayTimePicker } from '@/web-components/ui/SlotPicker';

const DAY_PART_LABEL = Object.fromEntries(DAY_PARTS.map(p => [p.key, p.label])) as Record<string, string>;
import { InviteButton } from './InviteButton';
import { GENDERS, asGender, type Gender } from '@/lib/clients/gender';
import { addDaysIso, LEAD_SOURCES, shortDay, todayIso, type LeadSource } from '@/lib/clients/lead';
import { newId } from '@/lib/ids';

/* ─────────────────────────────────────────────────── icons ── */

function XIcon() {
  return <Glyph size={15} d="M18 6L6 18M6 6l12 12" />;
}

function ArrowIcon() {
  return (
    <span className="adarrow" style={{ display: 'inline-flex' }}>
      <Glyph size={14} d="M5 12h13m-5-6 6 6-6 6" />
    </span>
  );
}

function PackIcon({ size = 20 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <rect x="3" y="8" width="18" height="13" rx="2" />
      <path d="M19 8V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v2" />
      <line x1="12" y1="12" x2="12" y2="17" />
    </Glyph>
  );
}

/* ───────────────────────────────────────── the ridge, as geometry ──

   Rungs climbing left to right inside a fixed 472×46 viewBox. The SVG is
   drawn at width:100% with the box unchanged, so it scales uniformly with the
   drawer (512px on desktop, the whole screen under 900px) and every number
   below stays a constant. The trace carries pathLength="100", which turns the
   draw into a straight percentage — see the CSS.

   THE BOX IS TIGHTER THAN THE CLIMBER, ON PURPOSE. Its pulsing halo is ~26px
   across and the climb itself spends 27 of the 46, so a box that contained the
   halo at both ends would be ~60px — 14px of a 512px drawer's head bought to
   hold air at the two rungs where the halo is not. `.ascent__ridge` is
   `overflow:visible` instead and the halo paints over the margin above and the
   label row below, both of which are empty where it lands; the BAND still
   clips, so nothing escapes the dark plate.

   THE RUNG COUNT IS NO LONGER FIXED. A prospect's ascent is three rungs (Who,
   Type, Demo); an active client's is five (…Money, Week, Plan) — so the four
   endpoints below are the two ends of the SAME climb, and every rung in
   between is interpolated across them rather than hand-placed. */

const RIDGE_X0 = 59;
const RIDGE_X1 = 413;
const RIDGE_Y0 = 33;
const RIDGE_Y1 = 6;
const BASE_Y = 45;

/** `n` rungs, evenly spaced across the ridge's fixed span. */
function rungGeometry(n: number): { x: number[]; y: number[] } {
  if (n <= 1) return { x: [RIDGE_X0], y: [RIDGE_Y0] };
  const x = Array.from({ length: n }, (_, i) => RIDGE_X0 + ((RIDGE_X1 - RIDGE_X0) * i) / (n - 1));
  const y = Array.from({ length: n }, (_, i) => RIDGE_Y0 + ((RIDGE_Y1 - RIDGE_Y0) * i) / (n - 1));
  return { x, y };
}

/** Where the climber sits for a progress fraction in [0,1]. */
function climberAt(p: number, rungX: number[], rungY: number[]): { x: number; y: number } {
  const span = Math.min(Math.max(p, 0), 1) * (rungX.length - 1);
  const i = Math.min(Math.floor(span), rungX.length - 2);
  const t = span - i;
  return {
    x: rungX[i] + (rungX[i + 1] - rungX[i]) * t,
    y: rungY[i] + (rungY[i + 1] - rungY[i]) * t,
  };
}

/* ─────────────────────────────────────────────────── steps ──

   Who and Type are common to both paths and keep step numbers 1 and 2 either
   way, so picking Prospect or Active on step 2 never renumbers the step you
   are standing on — only what step 3 turns out to be, and whether there is a
   4 and a 5 at all. */

type Step = 1 | 2 | 3 | 4 | 5;
type StepDef = { n: Step; label: string; optional: boolean };

const STEP_DEFS_PROSPECT: StepDef[] = [
  { n: 1, label: 'Who', optional: false },
  { n: 2, label: 'Type', optional: false },
  { n: 3, label: 'Demo', optional: true },
];

const STEP_DEFS_ACTIVE: StepDef[] = [
  { n: 1, label: 'Who', optional: false },
  { n: 2, label: 'Type', optional: false },
  { n: 3, label: 'Money', optional: false },
  /* Not optional since 22 Nov 2026: *how many days a week* is the answer a plan
     is chosen against. Which days and what time are still optional inside it. */
  { n: 4, label: 'Week', optional: false },
  { n: 5, label: 'Plan', optional: true },
];


/* ──────────────────────────────────────── the demo step's slot grid ──

   A demo is a ONE-TIME booking on a real date, not a standing slot — so this
   grid is keyed by an actual calendar day rather than a recurring weekday, and
   it books straight onto `scheduled_session` (`bookSession`) rather than onto
   `client_schedule_slot` the way the Week step's picks do.

   `isoWeekday` already answers 0 = Monday … 6 = Sunday — `working_hours`'s own
   convention — so, unlike `slotsForDay` above, a real date needs no `- 1`
   translation to look up its working-hours row. */

/** How long a demo runs. Fixed and unasked, so adding a prospect stays fast. */
const DEMO_DURATION_MINUTES = 30;

/** The next `count` calendar dates, at local midnight, starting from `from`. */
function nextDates(count: number, from: number): number[] {
  const start = startOfDay(from);
  return Array.from({ length: count }, (_, i) => start + i * DAY_MS);
}

/** A day-midnight and a minute-of-day → the local instant, never by addition —
 *  see `lib/clients/booking.ts`'s `atLocal` for why arithmetic on minutes is
 *  the wrong tool anywhere daylight saving exists. */
function instantAt(dayAt: number, minute: number): number {
  const d = new Date(dayAt);
  d.setHours(0, 0, 0, 0);
  d.setMinutes(minute);
  return d.getTime();
}

function demoSlotsForDate(dateAt: number, hours: WorkingHourWire[]) {
  return halfHours(hours, isoWeekday(dateAt), DEMO_DURATION_MINUTES)
    .map(m => ({ minute: m, time: hhmm(m), label: formatMinute(m), at: instantAt(dateAt, m) }));
}

/** The database's own clash rule (`scheduled_session`'s review note):
 *  `a.start < b.end AND a.end > b.start`. */
function demoSlotTaken(at: number, durationMinutes: number, sessions: UpcomingSessionWire[]): boolean {
  const end = at + durationMinutes * 60_000;
  return sessions.some(s => at < s.endsAt && end > s.scheduledAt);
}

/* ─────────────────────────────────────────────────── phone helpers ── */

function cleanPhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = digits.slice(1);
  /* A number pasted from WhatsApp or a contact card arrives as `+91 98410 22119`,
     which is `919841022119` once the plus and the spaces go. Read as a national
     number it displayed "91984 10221" and the band said *free to add* about a
     stranger. Twelve or more digits that open with 91 are the country code; ten
     digits that open with 91 are a real mobile prefix and are left alone. */
  if (digits.length >= 12 && digits.startsWith('91')) digits = digits.slice(2);
  /* And never more than ten: an eleventh digit used to be held and never shown,
     so the field and the request disagreed about the number. */
  return digits.slice(0, 10);
}

function displayPhone(raw: string): string {
  const digits = cleanPhone(raw);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)} ${digits.slice(5, 10)}`;
}

/* ─────────────────────────────────────────────────── client-type data ──

   No `both` any more (decided with the trainer): `client.client_type` is one
   of the two, never a third thing, and the database enforces it — a gym pack
   sold to an independent client is `422 PACK_OWNER_MISMATCH`. Asking it as its
   own question on step 2, before either price list is drawn, is the UI saying
   the same thing the column already does: a client is one or the other. */

const CLIENT_TYPE_INFO: Record<'independent' | 'gym', { label: string; sub: string; tag: string; tagClass: string }> = {
  independent: {
    label: 'Independent',
    sub: 'They collect. Your own price list.',
    tag: 'no split',
    tagClass: 'tag tag--ok',
  },
  gym: {
    label: 'Gym',
    sub: "The counter collects. The gym's list, and one question: their share.",
    tag: 'asks for a share',
    tagClass: 'tag tag--warn',
  },
};

const CLIENT_TYPES = ['independent', 'gym'] as const;

const STATUS_INFO: Record<'prospect' | 'active', { label: string; sub: string }> = {
  prospect: {
    label: 'Prospect',
    sub: "Hasn't committed yet — offer a one-time demo, nothing else.",
  },
  active: {
    label: 'Active client',
    sub: 'Ready to start — set up their pack, weekly slots and a plan.',
  },
};

const STATUSES = ['prospect', 'active'] as const;

/* ───────────────────────────────────── leaving to set a price list, and back ──

   Step 2 can only draw packs a trainer has already defined, and the screen that
   defines them is `/business/packages` — a different route, which means
   leaving a half-filled form. So the form goes with them.

   `sessionStorage` and not a query string: the draft is a name and a phone
   number, and a phone number does not belong in a URL that lands in history,
   in a shared link or in a server log. It is per-TAB and it dies with the tab,
   which is exactly the lifetime of "I am in the middle of adding someone".

   Both shells come back to `/clients/new` — the route, even when the trainer
   left from the roster's drawer. A drawer is local state on `Clients.tsx` with
   nothing in the URL to reopen it, and the route IS the same flow: the same
   component, the same steps, the same draft. See `AddClientFlow`'s header
   for why there is one implementation and two shells. */

const DRAFT_KEY = 'incline.add-client.draft';

/** Marks a Business visit as a detour out of this flow, so that screen can draw
 *  the way back. A fixed value rather than a `?next=` path — nothing here reads
 *  a redirect target out of a URL. */
export const PACKS_DETOUR = 'new-client';

interface Draft {
  name: string;
  phone: string;
  dob: string;
  /** V43. Absent in a draft written before gender was asked. */
  gender?: Gender | null;
  /** Only the active path ever detours to Business, so a restored draft is
   *  always active — kept anyway so a stale draft written before this shape
   *  changed still parses (see `parseDraft`). */
  status: 'prospect' | 'active' | null;
  deliveryMode: 'floor' | 'remote';
  trainerSplit: number;
  clientType: 'independent' | 'gym' | null;
  /** The pack they picked. Re-checked against the live list on the way back in
   *  — the whole point of the detour is that the price list changed while they
   *  were away, so a retired pack must not survive as a selection. */
  packId: string | null;
}

/**
 * The draft, read through `useSyncExternalStore`.
 *
 * NOT a mount effect and NOT a lazy `useState` initialiser, and the reason is
 * the one `Today.tsx`'s filter chips already record: the effect is a second
 * render pass that React's own lint rule rejects, and the initialiser reads
 * `sessionStorage` during a render this component is SERVER-rendered for, which
 * is a hydration mismatch on the first paint. `getServerSnapshot` answers null,
 * `getSnapshot` reads the real value on the very next render, and the raw
 * string is cached because the contract requires a stable reference.
 *
 * Nothing ever writes the draft while this component is mounted — the write is
 * the last thing that happens before it navigates away — so there is nothing to
 * subscribe TO, and the unsubscribe is the whole of the subscription.
 */
let draftCache: string | null = null;
let draftRead = false;

function subscribeDraft(): () => void {
  return () => {};
}

function draftSnapshot(): string | null {
  if (!draftRead) {
    draftRead = true;
    try {
      draftCache = sessionStorage.getItem(DRAFT_KEY);
    } catch {
      /* Private mode, or a quota. A draft that cannot be read is a form that
         starts empty — never a screen that fails to load. */
      draftCache = null;
    }
  }
  return draftCache;
}

function serverDraftSnapshot(): string | null {
  return null;
}

/**
 * Park the form. Invalidates the cache on the way out, which is the half that
 * is easy to miss: `/clients/new` → `/business` → `/clients/new` is a SOFT
 * navigation, so this module is never re-evaluated and `draftSnapshot` would
 * otherwise go on answering the `null` it cached on the first visit — a draft
 * written and never read.
 */
function writeDraft(draft: Draft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* No draft is still a working detour — the trainer retypes. Failing to save
       must never fail to navigate. */
  }
  draftRead = false;
  draftCache = null;
}

/** Consumed. Marked READ rather than unread, so the next mount in this tab gets
 *  the known-empty answer without a second trip to storage. */
function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* Nothing to do and nothing to say — the cache below is what the next read
       answers from either way. */
  }
  draftRead = true;
  draftCache = null;
}

function parseDraft(raw: string): Draft | null {
  try {
    const d = JSON.parse(raw) as Partial<Draft>;
    if (typeof d.name !== 'string' || typeof d.phone !== 'string') return null;
    return {
      name: d.name,
      phone: d.phone,
      /* A draft written before the date of birth was asked has none. */
      dob: typeof d.dob === 'string' ? d.dob : '',
      gender: asGender(d.gender),
      /* Always active in practice (only that path detours to Business), but a
         draft written before this field existed has none — read as active
         rather than refused, since that is the only path it could have been. */
      status: d.status === 'prospect' ? 'prospect' : 'active',
      deliveryMode: d.deliveryMode === 'remote' ? 'remote' : 'floor',
      trainerSplit:
        typeof d.trainerSplit === 'number' && d.trainerSplit >= 0 && d.trainerSplit <= 100
          ? d.trainerSplit
          : 60,
      clientType:
        d.clientType === 'independent' || d.clientType === 'gym' ? d.clientType : null,
      packId: typeof d.packId === 'string' ? d.packId : null,
    };
  } catch {
    return null;
  }
}

/* ──────────────────────────────────────────────── a price list, as rows ── */

/**
 * "₹750 a session · 60 days to use it" — what the name does NOT already say.
 *
 * `packSubtitle` and not a fourth spelling of the per-session figure: setup's
 * table, the price list and this row are three places one trainer reads one
 * number, and `lib/setup/options.ts` opens by describing what two spellings of
 * one answer cost. The session COUNT is deliberately not here — `autoName`
 * writes *8 sessions* and *Single session*, so leading with the count printed
 * "Single session · single session", which is the name apologising for itself.
 */
function packDetail(pack: Pack): string {
  return [packSubtitle(pack), pack.validityDays ? `${pack.validityDays} days to use it` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * One price list, priced. Read-only on purpose — *Continue* creates the client
 * and the pack is sold on the day they pay, so this answers "what can I offer
 * them" without adding a fifth thing to get wrong before the record exists.
 *
 * `ListRow` and NOT `KeyValueRow`, which is the measurement this screen made:
 * `.kv` is a nowrap key beside a nowrap figure — right for *The gym's share* /
 * *30%*, and a pack is a NAME, a sentence about it and an amount. Drawn as a
 * `.kv` it ran **20px past its card at 390 and 50px at 360**, clipped rather
 * than scrolled because `.main` is `overflow:hidden`, so `documentElement`
 * reported no overflow at all. `/me/plan`'s *Coming up* took the same
 * measurement and the same answer: `.lrow__t` and `.lrow__s` ellipsise, so the
 * row needs no media query at either width.
 *
 * `ListRows` supplies the `role="listbox"` — see that component's own note on
 * why it must not be worn by rows that are statements rather than options.
 * These are statements, so the rows take neither `href` nor `onClick` and the
 * wrapper is a plain `<Card flush>`.
 */
function PriceList({
  packs,
  label,
  pickedId,
  onPick,
}: {
  packs: Pack[];
  label: string;
  pickedId: string | null;
  /** Null clears. Picking in one list clears the other — see `pickPack`. */
  onPick: (id: string | null) => void;
}) {
  return (
    <Card flush>
      {/* `role="group"` and NOT `ListRows`, whose `role="listbox"` is for the
          LINK form only — that component's own header says so, and a listbox
          holding buttons tells a reader they can arrow through a selection
          that does not exist. A list of buttons is a list of buttons. */}
      <div role="group" aria-label={label}>
        {packs.map(pack => {
          const on = pickedId === pack.id;
          return (
            <ListRow
              key={pack.id}
              /* `selected` is `aria-pressed` on the button form, which §04
                 already paints — the fill plus the 2px accent bar — and which
                 is this codebase's settled answer for an exclusive row set:
                 `/packages`' work-mode row and step 4's template list both
                 make it, and `Chip`'s own note gives the reason. Re-pressing
                 the pressed row clears it, so a step that still carries a Skip
                 can be un-answered. */
              selected={on}
              onClick={() => onPick(on ? null : pack.id)}
              avatar={<span className={`rad${on ? ' rad--on' : ''}`} aria-hidden="true" />}
              title={pack.name}
              sub={packDetail(pack)}
              right={<ListRowNumber>{rupees(pack.amount)}</ListRowNumber>}
            />
          );
        })}
      </div>
    </Card>
  );
}

/**
 * THE INVITE, ON THE LAST STEP (22 Nov 2026).
 *
 * Consent is the client accepting this invite, and until they do a trainer may run two sessions and record no
 * health details, profile or notes. So the flow ends by offering it: WhatsApp from the trainer's own number, or a
 * QR code if the client is standing there. Optional here — the setup checklist and Today keep asking until it is done.
 */
function InviteNow({ clientId, name, phone }: { clientId: string; name: string; phone: string }) {
  const first = name.split(' ')[0] || 'them';
  return (
    <div style={{ ['--i' as string]: 9 }}>
      <Sec k="Consent" n="before the 3rd session" />
      <p className="small" style={{ color: 'var(--tx-ink-3)', margin: '0 0 10px' }}>
        Send {first} their invite now. They accept it on their phone, and that is their consent to train. Until then you
        can run 2 sessions and record no health details or notes.
      </p>
      <InviteButton clientId={clientId} clientName={name} phone={phone} label="Send invite on WhatsApp" variant="secondary" />
    </div>
  );
}

/* ─────────────────────────────────────────────────── main component ── */

/**
 * The four-step *add a client* flow, and the ONLY implementation of it.
 *
 * There used to be two. `AddClientDrawer` opened from the roster's button and
 * `NewClient` was the `/clients/new` route, ~800 lines each, the same four
 * steps, the same four handlers and the same three server actions — and they
 * had already drifted, which is what a second copy always does:
 *
 *   the page rendered `{' %}'}` — a literal ` %}` after the split field
 *   un-picking a time slot on the page wrote `time: ''` rather than removing
 *     the key, and `handleStep3Continue` then POSTed the empty string
 *   the page had NO way back to a finished step, at any width
 *   its `doPhoneCheck` carried a dead `.find()` that could only return false
 *   applying a template landed on `/clients` instead of the client just made
 *
 * None of those is in the drawer, and every one of them reached a trainer. So
 * the flow is one component and the two surfaces are two SHELLS around it —
 * the call `PackSheet` already makes for setup and `/packages` ("the same
 * question asked at two moments"), and `CertificationPicker` for the setup
 * step and the profile tab.
 *
 * `shell` is the only thing that differs, and it differs in four places: the
 * dialog wrapper, Escape, what the ✕ means, and whether the title is an `<h1>`.
 */
/* The route's foot buttons (the setup frame's `.stf__go` and `.stf__skip`). Components rather than helpers called
   during render, so the handlers they carry are only ever touched on a press. */
function FrameGo({ busy, onClick, children }: { busy: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="stf__go" data-ready={busy ? undefined : ''} disabled={busy} onClick={onClick}>
      {children}
    </button>
  );
}

function FrameSkip({ busy, onClick, children }: { busy: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className="stf__skip" disabled={busy} onClick={onClick}>{children}</button>;
}

export function AddClientFlow({
  data,
  shell,
  onClose,
}: {
  data: NewClientData;
  /** `drawer` — inside a dialog with a scrim. `page` — the `/clients/new` route. */
  shell: 'drawer' | 'page';
  /** The drawer's dismiss. A page has nowhere to close TO, so it navigates. */
  onClose?: () => void;
}) {
  const router = useRouter();

  /* Leaving without finishing. The drawer dismisses; the route goes back to the
     roster it was opened from. Everything that used to call `onClose` directly
     calls this, so neither shell has a dead control. */
  const cancel = useCallback(() => {
    if (onClose) onClose();
    else router.push('/clients');
  }, [onClose, router]);

  /* form state */
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  /* `YYYY-MM-DD`, from a native date input. Asked WITH the phone so the 18+ rule
     (MUST-22) is checked before a client row exists, and the age is shown back so
     "verified" is something the trainer can see. `dobError` is the sentence under
     the field and `dobAge` the quiet confirmation; both are set in handlers, never
     in render, because checking an age reads the clock. */
  const [dob, setDob] = useState('');
  const [dobError, setDobError] = useState<string | null>(null);
  const [dobAge, setDobAge] = useState<number | null>(null);
  /* V43 (22 Nov 2026): asked with the date of birth, required, never guessed from the name. */
  const [gender, setGender] = useState<Gender | null>(null);
  const [genderError, setGenderError] = useState<string | null>(null);
  const dobRef = useRef<HTMLInputElement>(null);
  /* Where the calendar opens while the field is empty: the day somebody turns 18, so
     the first view is the youngest valid month and not today. */
  const [adultAt] = useState(() => adultCutoff(Date.now()));
  const [phoneCheck, setPhoneCheck] = useState<'idle' | 'checking' | 'ok' | 'on-roster' | 'blocked'>('idle');
  const [rosterMatch, setRosterMatch] = useState<{ id: string; name: string } | null>(null);
  const [dismissedRosterWarn, setDismissedRosterWarn] = useState(false);
  /* The number asked to join through the trainer's join link and is waiting (23 Nov 2026). A caution, not a
     refusal: adding by hand closes the request, approving it keeps the consent they already gave. */
  const [joinMatch, setJoinMatch] = useState<{ id: string; name: string } | null>(null);
  const [dismissedJoinWarn, setDismissedJoinWarn] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<'floor' | 'remote'>('floor');
  /* Prospect or active — step 2's first question. Never sent to the server:
     it only decides which steps this drawer shows next (Demo, or Money → Week
     → Plan). No default, same reasoning as `clientType` below. */
  const [status, setStatus] = useState<'prospect' | 'active' | null>(null);
  /* independent | gym — `client.client_type`, asked explicitly and with no
     default (R18): a default is how a gym member ends up silently booked as
     the trainer's own. */
  const [clientType, setClientType] = useState<'independent' | 'gym' | null>(null);
  /* The one pack they are buying, or none. A single id and not a set, because
     the answer is "which pack" — two live packs on one client is the state
     `PackPanel` exists to prevent, and the server closes the older one on the
     second sale rather than holding both. */
  const [packId, setPackId] = useState<string | null>(null);
  const [trainerSplit, setTrainerSplit] = useState<number>(
    data.trainer.gymSharePercent !== null ? 100 - data.trainer.gymSharePercent : 60,
  );
  /* The demo slot picked on step 3 of the prospect path — an instant, or none
     if they mean to skip it. */
  const [demoAt, setDemoAt] = useState<number | null>(null);
  /* V48 · the prospect path's lead: where they came from and what they asked about (step 2, optional), and when to
     get back to them (step 3, optional, beside the demo). Never sent for an active client. */
  const [leadSource, setLeadSource] = useState<LeadSource | null>(null);
  const [leadPack, setLeadPack] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState<string | null>(null);
  /* The day the flow opened, read once (no `Date.now()` in render, trap 20); the presets count from it. */
  const [openedOn] = useState(() => todayIso(Date.now()));
  const [createdClientId, setCreatedClientId] = useState<string | null>(null);
  /* Minted when the flow opens (api-contract Clients A5, A7, Programs A5, Today
     A1): a retried Continue, Sell, Apply or Book replays the same id and the
     server answers with the row the first attempt made, so nothing is made
     twice. */
  const [ids] = useState(() => ({
    client: newId(),
    pack: newId(),
    plan: newId(),
    demo: newId(),
  }));
  /* One plan id per program picked (18 Nov 2026): a retried Apply of the same
     program replays its id, and picking another program after an answer was
     lost is a new plan (which replaces the first, R50) rather than the first
     plan's id sent with a different program — which the server refuses, 409
     ID_CONFLICT. */
  const planIds = useRef(new Map<string, string>());
  const planIdFor = (templateId: string) => {
    let id = planIds.current.get(templateId);
    if (!id) {
      id = planIds.current.size === 0 ? ids.plan : newId();
      planIds.current.set(templateId, id);
    }
    return id;
  };
  /** `schedule.version` from the create, then from each save — step 3's If-Match. */
  const [scheduleVersion, setScheduleVersion] = useState<string | null>(null);
  /**
   * What the server currently holds for the five things steps 1 and 2 write.
   *
   * Three jobs, and each one is a bug that existed without it. It answers
   * "has anything changed since I saved" so a Back-then-Continue costs no
   * request; it is how the phone check knows the client's OWN number, which
   * otherwise comes back `CLIENT_PHONE_EXISTS` and warns a trainer that the
   * person they just added is already on their roster; and `packId` is how the
   * picker knows a pack has been SOLD, which is the one thing on these two
   * steps that a second press cannot simply overwrite.
   */
  const [committed, setCommitted] = useState<{
    name: string;
    phone: string;
    dob: string;
    gender: Gender;
    deliveryMode: 'floor' | 'remote';
    clientType: 'independent' | 'gym';
    packId: string | null;
    /** V48 — the prospect's source and interest as saved, so a Back-then-Continue patches only a change. */
    leadSource?: LeadSource | null;
    leadPack?: string | null;
  } | null>(null);
  /** The furthest rung reached. Rungs and Back walk anywhere at or below it. */
  const [maxStep, setMaxStep] = useState<Step>(1);
  /* Days a week — the Week step's one required answer (22 Nov 2026). Saved on
     its own as `sessionsPerWeek`, never derived from the slots picked. */
  const [perWeek, setPerWeek] = useState<number | null>(null);
  const [weekdays, setWeekdays] = useState<Set<number>>(new Set());
  const [selectedSlots, setSelectedSlots] = useState<Record<number, string>>({});
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* Which way the stage should enter from. A step reached by *going back* — the
     done rungs allow it — slides in from the left, so the body agrees with the
     direction the trace and the climber just travelled. State and not a ref:
     it is read during render, which is exactly what a ref may not be. */
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');

  const phoneCheckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  /* WHO OPENED THIS, read during render — before the effect below moves focus to
     the name field. A drawer that closes should hand focus back to *Add client*;
     it left it on <body>, so a keyboard user re-walked the roster. */
  const [opener] = useState<Element | null>(() =>
    typeof document === 'undefined' ? null : document.activeElement,
  );

  /* focus name on open */
  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  /* Coming back from *Business › Packages*. The draft is applied DURING a
     render — React's documented way of adjusting state when an input changes,
     and the same call `Schedule.tsx` makes for `?new=1` — so the half-filled
     form never paints empty for a frame on its way to being restored. It lands
     on step 2, which is the step the trainer left from and now has a price list
     on it. */
  const draftRaw = useSyncExternalStore(subscribeDraft, draftSnapshot, serverDraftSnapshot);
  const [appliedDraft, setAppliedDraft] = useState<string | null>(null);

  if (draftRaw && draftRaw !== appliedDraft) {
    setAppliedDraft(draftRaw);
    const draft = parseDraft(draftRaw);
    if (draft) {
      setName(draft.name);
      setPhone(draft.phone);
      setDob(draft.dob);
      setGender(draft.gender ?? null);
      /* Only the active path ever detours to Business (Money is the one step
         with a "set up your packs" empty state), so this is always active in
         practice — `parseDraft` already reads a missing/legacy value that way. */
      setStatus(draft.status);
      setClientType(draft.clientType);
      setDeliveryMode(draft.deliveryMode);
      setTrainerSplit(draft.trainerSplit);
      /* Validated against the list as it stands NOW: the trainer left to
         change this price list, so the pack they had picked may have been
         retired while they were gone. */
      const still = data.packs.some(
        pk => pk.id === draft.packId && (pk.owner === 'gym' ? draft.clientType === 'gym' : draft.clientType === 'independent'),
      );
      setPackId(still ? draft.packId : null);
      setStep(3);
      setMaxStep(3);
    }
  }

  /* And the draft is CONSUMED, so a trainer who finishes this client and adds a
     second one in the same tab does not inherit the first one's name. The
     snapshot is already cached, so clearing the key cannot change what this
     render read. */
  useEffect(() => clearDraft(), []);

  /* Escape, and ONLY in the drawer. Escape dismisses a dialog; on a route it
     would navigate away from a half-filled form on a keypress nobody aimed at
     a dismissible thing. */
  useEffect(() => {
    if (shell !== 'drawer') return;
    const onKey = (e: KeyboardEvent) => {
      /* An open calendar owns Escape and Tab: it closes ITSELF, not this drawer, and its
         portal lives outside `.adrawer` on purpose (`data-popup`). */
      if (document.querySelector('[data-popup]')) return;
      if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
      /* THE TRAP. The drawer says `aria-modal`, and nothing made it so: Tab left
         Cancel for the page behind it (nine Tabs to the rail, confirmed live). It
         wraps inside the dialog instead, and pulls focus back in if it ever sits
         outside. */
      if (e.key !== 'Tab') return;
      const root = document.querySelector<HTMLElement>('.adrawer');
      if (!root) return;
      const items = [
        ...root.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shell, cancel]);

  /* Hand focus back to whatever opened the drawer when it goes. */
  useEffect(() => {
    if (shell !== 'drawer') return;
    return () => { (opener as HTMLElement | null)?.focus?.(); };
  }, [shell, opener]);

  /* phone validation — debounced; state is reset in onChange, not in the effect */
  const doPhoneCheck = useCallback(async (rawPhone: string) => {
    const digits = cleanPhone(rawPhone);
    if (digits.length < 10) return;
    /* Their own number, on a Back to step 1. Asking would answer
       `CLIENT_PHONE_EXISTS` — truthfully, about the row this flow just wrote —
       and the screen would warn the trainer that the person they are editing is
       already on their roster. A request that can only produce a lie is a
       request not worth making. */
    if (committed && digits === committed.phone) {
      setPhoneCheck('ok');
      setRosterMatch(null);
      return;
    }
    setPhoneCheck('checking');
    setRosterMatch(null);
    setJoinMatch(null);
    try {
      const result = await checkPhone(digits);
      if (!result.available) {
        if (result.code === 'PHONE_ALREADY_YOURS') {
          setPhoneCheck('on-roster');
          setRosterMatch(result.clientId ? { id: result.clientId, name: result.clientName ?? 'them' } : null);
        } else {
          setPhoneCheck('blocked');
        }
      } else {
        setPhoneCheck('ok');
        setRosterMatch(null);
        setJoinMatch(result.joinRequestId ? { id: result.joinRequestId, name: result.joinRequestName ?? 'They' } : null);
      }
    } catch {
      setPhoneCheck('idle');
    }
  }, [committed]);

  /* trigger the debounced check whenever phone changes */
  useEffect(() => {
    if (phoneCheckTimer.current) clearTimeout(phoneCheckTimer.current);
    if (cleanPhone(phone).length >= 10) {
      phoneCheckTimer.current = setTimeout(() => { void doPhoneCheck(phone); }, 500);
    }
    return () => {
      if (phoneCheckTimer.current) clearTimeout(phoneCheckTimer.current);
    };
  }, [phone, doPhoneCheck]);

  /* derived */
  const showSplit = clientType === 'gym' && deliveryMode === 'floor';
  const gymShare = 100 - trainerSplit;

  /* The two price lists, split by whose they are. Already ordered and already
     filtered to active by `getNewClientData`. */
  const ownPacks = useMemo(() => data.packs.filter(p => p.owner === 'trainer'), [data.packs]);
  const gymPacks = useMemo(() => data.packs.filter(p => p.owner === 'gym'), [data.packs]);

  /* Which ONE list Money draws — `clientType` is already fixed by step 2 (Type)
     by the time Money renders, so there is no third "both" case any more. */
  const showOwn = clientType === 'independent';
  const showGym = clientType === 'gym';
  const gymLabel = data.trainer.gymName ?? 'The gym';
  const shownPackCount = (showOwn ? ownPacks.length : 0) + (showGym ? gymPacks.length : 0);

  /* The pick, resolved against what is ON SCREEN rather than against the whole
     price list. Everything downstream reads THIS and never `packId`, so a
     selection that has stopped being visible — `clientType` changed on a Back
     to step 2, the pack was retired during the detour — can never be the thing
     that gets sold. */
  const picked = useMemo(() => {
    if (!packId) return null;
    const pack = data.packs.find(pk => pk.id === packId);
    if (!pack) return null;
    return (pack.owner === 'gym' ? showGym : showOwn) ? pack : null;
  }, [packId, data.packs, showGym, showOwn]);

  const pickPack = useCallback((id: string | null) => setPackId(id), []);

  /* Changing independent/gym on step 2 drops a pick the new type cannot show,
     in the handler rather than in an effect: an effect would paint one frame
     with a gym pack selected under a list that no longer contains it. */
  const chooseClientType = useCallback((type: 'independent' | 'gym') => {
    setClientType(type);
    setPackId(prev => {
      if (!prev) return null;
      const pack = data.packs.find(pk => pk.id === prev);
      if (!pack) return null;
      return (pack.owner === 'gym') === (type === 'gym') ? prev : null;
    });
  }, [data.packs]);

  /**
   * Park the form and go define a price list.
   *
   * Not automatic on the click that picks a mode, and that is a deliberate
   * reading of "redirect them": the pick is how a trainer LOOKS at a list, and
   * a look that throws the screen away is a control nobody presses twice. The
   * empty state says what is missing and its button is the redirect, one press
   * away and named.
   */
  const goDefinePacks = useCallback(() => {
    writeDraft({ name, phone, dob, gender, status, deliveryMode, trainerSplit, clientType, packId });
    /* The drawer has to close before the route under it changes, or the dialog
       is left open over the screen it navigated to. */
    onClose?.();
    router.push(`/business/packages?from=${PACKS_DETOUR}`);
  }, [name, phone, dob, gender, status, deliveryMode, trainerSplit, clientType, packId, onClose, router]);

  /* Plans are filtered by DAYS A WEEK (22 Nov 2026) — the programming answer —
     and not by how many weekdays got an hour, which is the calendar's. Apply
     takes no schedule any more, and a slot with no program day takes the next
     day in sequence, so a 3-day plan on a 3-a-week client with no slots yet is
     a plan the server takes. */
  const eligibleTemplates =
    perWeek !== null
      ? data.templates.filter(t => (t.dayLabels?.length ?? 0) === perWeek)
      : data.templates;

  /* The demo picker's 14 real dates, snapshotted once at mount — not
     recomputed every render, which would slide "today" out of the list the
     instant the clock ticked past midnight mid-session. */
  const [demoDates] = useState(() => nextDates(14, Date.now()));
  /* The booking panel's strip (5 Dec 2026): seven of the fourteen at a time, and the one whose hours are shown. */
  /* Read once with the dates: a slot already behind the clock today is not offered. */
  const [demoOpenedAt] = useState(() => Date.now());
  /* It opens on the first day with a free half-hour, not on today: late in the evening today has nothing left, and
     a picker that opens on "nothing open" reads as a diary with no room. */
  const [demoDayAt, setDemoDayAt] = useState(() => demoDates.find(d =>
    demoSlotsForDate(d, data.workingHours).some(sl => sl.at > demoOpenedAt && !demoSlotTaken(sl.at, DEMO_DURATION_MINUTES, data.sessions)),
  ) ?? demoDates[0]);
  const [demoStrip, setDemoStrip] = useState(() => (demoDates.indexOf(demoDayAt) >= 7 ? 7 : 0));

  /* ── what the band says ────────────────────────────────────────────────
     The head's whole argument is that a trainer filling four steps wants to
     watch the person appear. So the title IS the name once there is one, and
     the line under it is whatever the number is currently doing. */
  const trimmed = name.trim();
  const digits = cleanPhone(phone);
  const seatId = createdClientId ?? trimmed;

  /* Belt to `doPhoneCheck`'s braces: the request is skipped there, and any state
     left over from before the edit is overruled here at render time, so the band
     and the warning agree with each other on the very first frame. */
  const phoneIsOwn = committed !== null && digits === committed.phone;

  const band = useMemo((): { text: React.ReactNode; tone?: 'ok' | 'warn' | 'bad'; key: string } => {
    if (createdClientId) return { key: 'made', tone: 'ok', text: 'On your roster · finishing the setup', };
    /* Short, and deliberately NOT the field's own hint. It used to read *Start
       with the name they already go by*, which needs 263px of a 254px line at
       390 — so it ellipsised on the one state a trainer sees before they have
       typed anything — and the field 100px below it already says *Use the name
       they are already known by*. The nuance belongs to the field; the band
       says which end to start. */
    if (!trimmed) return { key: 'noname', text: 'Start with their name' };
    if (digits.length < 10) return { key: 'nonum', text: `Needs a 10-digit number · ${digits.length}/10` };
    if (phoneCheck === 'checking') return { key: 'chk', text: `Checking +91 ${displayPhone(phone)}…` };
    if (phoneCheck === 'ok') return { key: 'ok', tone: 'ok', text: `+91 ${displayPhone(phone)} · free to add` };
    if (phoneCheck === 'on-roster') return { key: 'dupe', tone: 'warn', text: `+91 ${displayPhone(phone)} · already on your roster` };
    if (phoneCheck === 'blocked') return { key: 'no', tone: 'bad', text: `+91 ${displayPhone(phone)} · cannot be added` };
    return { key: 'have', text: `+91 ${displayPhone(phone)}` };
    /* No `phoneIsOwn` branch, and that is not an omission: `committed` is only
       ever set alongside `createdClientId`, so the first line above has already
       returned by the time it could be true. A branch that cannot be reached is
       a branch that misleads the next reader about what this memo answers. */
  }, [createdClientId, trimmed, digits, phone, phoneCheck]);

  /* The step list for the path chosen — Who and Type are shared, so this only
     changes what step 3 onward looks like. Active is the shape shown before a
     choice is made: the common case, and no shorter than the prospect one. */
  const stepDefs = status === 'prospect' ? STEP_DEFS_PROSPECT : STEP_DEFS_ACTIVE;
  const { x: rungX, y: rungY } = useMemo(() => rungGeometry(stepDefs.length), [stepDefs.length]);
  const ridgePath = useMemo(() => rungX.map((x, i) => `${x},${rungY[i]}`).join(' '), [rungX, rungY]);

  /* Progress is the fraction of the ridge that is behind you: rung 1 is the
     start line, not one quarter done. */
  const progress = (step - 1) / (stepDefs.length - 1);
  const climber = climberAt(progress, rungX, rungY);

  /* ── STEP NAVIGATION — BOTH WAYS, AND THAT IS THE CHANGE ─────────────────
   *
   * This used to be `goBack`, and it refused two things. It refused any forward
   * move, so a trainer who went back to fix a name had to press Continue
   * through every step to return — and it refused *Who* and *Money* outright
   * once the client existed, on the reasoning that "the server has them". True,
   * and the wrong conclusion: the server has them and `PUT /v1/clients/{id}`
   * takes them back, so the answer is an edit rather than a wall. The rungs for
   * those two were drawn as plain text with no handler, which is the dead
   * control this codebase keeps deleting.
   *
   * The one rule left is `maxStep`: a step is reachable once it has been
   * reached. Skipping ahead to *Plan* from step 1 would put a trainer on a
   * screen that assigns a program to a client who does not exist yet.
   */
  const goStep = (target: Step) => {
    if (target === step || target > maxStep) return;
    setError(null);
    setDir(target < step ? 'back' : 'fwd');
    setStep(target);
  };

  const goTo = (target: Step) => {
    setDir('fwd');
    setStep(target);
    setMaxStep(prev => (target > prev ? target : prev));
  };

  /**
   * Picking Prospect after having already reached Money, Week or Plan under
   * Active shortens the ridge out from under wherever you were standing — so
   * this clamps both `step` and `maxStep` down to the prospect path's last
   * rung. Anything already saved (a pack sold, a schedule written) stays
   * saved; only where the drawer is NOW moves. The other direction
   * (prospect → active) never needs clamping — five rungs hold three's worth
   * of progress with room to spare.
   */
  const chooseStatus = useCallback((next: 'prospect' | 'active') => {
    setStatus(next);
    if (next !== 'prospect') return;
    const cap = STEP_DEFS_PROSPECT[STEP_DEFS_PROSPECT.length - 1].n;
    setMaxStep(prev => (prev > cap ? cap : prev));
    setStep(prev => (prev > cap ? cap : prev));
  }, []);

  /** Check the date of birth and put the answer on screen. Returns whether it passed. */
  const validateDob = (value: string): boolean => {
    if (!value) {
      setDobAge(null);
      setDobError('Enter their date of birth.');
      return false;
    }
    const result = checkBirthDate(value, Date.now());
    if (!result.ok) {
      setDobAge(null);
      setDobError(result.message);
      return false;
    }
    setDobError(null);
    setDobAge(result.age);
    return true;
  };

  /* step 1 — and on a return visit it SAVES rather than merely advancing. */
  const handleStep1Continue = async () => {
    if (!name.trim()) { setError('Enter their name.'); return; }
    if (digits.length < 10) { setError('Enter a 10-digit phone number.'); return; }
    if (!phoneIsOwn) {
      if (phoneCheck === 'checking') { setError('Still checking this number — wait a moment.'); return; }
      if (phoneCheck === 'blocked') { setError('That number cannot be added.'); return; }
    }
    setError(null);
    if (!validateDob(dob)) { dobRef.current?.focus(); return; }
    if (!gender) { setGenderError('Pick one. "Prefer not to say" is fine.'); return; }

    /* Nothing committed yet: the row is created at the end of step 2, so step 1
       is still only a form and Continue is still only a navigation. */
    if (!createdClientId || !committed) { goTo(2); return; }

    /* A no-op save is a no-op — `/settings/profile/work` states the rule and it
       matters more here, because Back-then-Continue is how a trainer CHECKS
       what they typed, and checking should not cost a write. */
    if (trimmed === committed.name && digits === committed.phone && dob === committed.dob && gender === committed.gender) { goTo(2); return; }

    if (submitting) return;
    setSubmitting(true);
    try {
      await updateClientDetails(createdClientId, { name: trimmed, phone: digits, dateOfBirth: dob, gender });
      setCommitted({ ...committed, name: trimmed, phone: digits, dob, gender });
      goTo(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save. Nothing changed.');
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * step 2 (Type) — creates the client, on the FIRST time through.
   *
   * Who a prospect is training with is still `client.client_type`, so the
   * client is made here rather than after Money: a prospect never reaches
   * Money at all, and the row has to exist before step 3 can book a demo
   * against it. Nothing about a pack rides on this write any more — that is
   * Money's own step now, and only the active path ever runs it.
   */
  const handleTypeContinue = async () => {
    if (!status) { setError('Choose prospect or active client.'); return; }
    if (!clientType) { setError('Choose independent or gym.'); return; }
    setError(null);
    /* A pack picked from the other list before the type changed is not what they asked about now. */
    const packList = clientType === 'gym' ? gymPacks : ownPacks;
    const leadPackNow = leadPack && packList.some(p => p.id === leadPack) ? leadPack : null;

    if (!createdClientId || !committed) {
      if (submitting) return;
      setSubmitting(true);
      try {
        const created = await createClient({
          id: ids.client,
          name: name.trim(),
          phone: digits,
          dateOfBirth: dob,
          gender: gender!,
          clientType,
          status,
          deliveryMode,
          leadSource: status === 'prospect' ? leadSource : null,
          interestedPackId: status === 'prospect' ? leadPackNow : null,
        });
        setCreatedClientId(created.id);
        setScheduleVersion(created.scheduleVersion);
        setCommitted({
          name: trimmed, phone: digits, dob, gender: gender!, deliveryMode, clientType, packId: null,
          leadSource: status === 'prospect' ? leadSource : null,
          leadPack: status === 'prospect' ? leadPackNow : null,
        });
        goTo(3);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Something went wrong.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    /* A return visit — `status` never left the browser, so the only field
       that could have changed is `clientType`, and only that is worth a
       write. */
    const sourceMoved = status === 'prospect' && leadSource !== (committed.leadSource ?? null);
    const packMoved = status === 'prospect' && leadPackNow !== (committed.leadPack ?? null);
    if (clientType === committed.clientType && !sourceMoved && !packMoved) { goTo(3); return; }
    if (submitting) return;
    setSubmitting(true);
    try {
      await updateClientDetails(createdClientId, {
        ...(clientType !== committed.clientType ? { clientType } : {}),
        ...(sourceMoved ? { leadSource } : {}),
        ...(packMoved ? { interestedPackId: leadPackNow } : {}),
      });
      setCommitted(prev => (prev ? { ...prev, clientType, leadSource, leadPack: leadPackNow } : prev));
      goTo(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save. Nothing changed.');
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * step 3, active path (Money) — the client always exists by now, so this is
   * always the "second time round" shape the old step 2 only reached on a
   * return visit: nothing here may create a client, and a sale is offered
   * exactly once — selling a second pack CLOSES the first server-side (the
   * state `PackPanel` exists to prevent), so the picker states a sold pack
   * afterwards rather than re-arming.
   */
  const handleMoneyContinue = async () => {
    if (!createdClientId || !committed || submitting) return;
    setError(null);
    const sellNow = committed.packId === null && picked !== null;
    if (!sellNow) { goTo(4); return; }

    setSubmitting(true);
    try {
      const sale = await sellPack(createdClientId, {
        id: ids.pack,
        packId: picked!.id,
        trainerSharePercent: showSplit && picked!.owner === 'gym' ? trainerSplit : undefined,
      });
      if (sale.ok) setCommitted(prev => (prev ? { ...prev, packId: picked!.id } : prev));
      else setError(sale.message ?? 'That pack did not go through. Nothing else changed.');
      goTo(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * step 3, prospect path (Demo) — a real date and time, booked by hand onto
   * `scheduled_session` exactly the way `BookPanel` books one: no pack, no
   * weekly slot, no program. Skipping is just `goToClient` (below) with
   * nothing sent.
   */
  const handleBookDemo = async () => {
    if (!createdClientId || demoAt === null || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await bookSession({
        requestId: ids.demo,
        clientId: createdClientId,
        scheduledAt: demoAt,
        durationMinutes: DEMO_DURATION_MINUTES,
        // A demo is a trial: delivered free, never charged, and drawn as one on
        // the schedule. Booked as the default `pack`, a prospect with no pack got
        // a session nothing would pay for and Mark done called it unpaid.
        billing: 'trial',
      });
      if (!result.ok) { setError(result.message ?? 'The booking did not go through. Nothing changed.'); return; }
      await finishProspect();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  /* step 4, active path only (Week) */
  const handleWeekContinue = async () => {
    if (!createdClientId || !scheduleVersion || submitting) return;
    if (perWeek === null) { setError('How many days a week will they train? Pick a number.'); return; }
    if (weekdays.size > perWeek) {
      setError(`${weekdays.size} days are ticked for ${perWeek} a week. Untick ${weekdays.size - perWeek}, or change the number.`);
      return;
    }
    /* A DAY WITH NO HOUR IS REFUSED, NOT DROPPED. `weekdays` is the days the trainer
       ticked and `selectedSlots` the hours they gave, and this only read the second —
       so a ticked Friday with no time saved a two-day week in silence, and step 5
       then offered a three-day plan whose apply would 400 with a sentence that never
       reaches the browser. Say which day, and what to do about it. */
    const unset = Array.from(weekdays)
      .filter((wd) => selectedSlots[wd] === undefined)
      .sort((a, b) => a - b)
      .map((wd) => WEEKDAYS.find((w) => w.n === wd)?.label ?? '');
    if (unset.length > 0) {
      setError(
        `${unset.join(' and ')} ${unset.length === 1 ? 'has' : 'have'} no time yet. Pick one, or untick the day.`,
      );
      return;
    }
    /* Program days in week order (R45): the first slot books Day 1. */
    const slots = Object.entries(selectedSlots)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([wd, time], idx) => ({ weekday: Number(wd), start: time, programDay: idx + 1 })) satisfies WeeklySlot[];

    /* Always saved now: days a week is required, so there is always something
       this step owes the server — even a week with no slots in it. */
    setSubmitting(true);
    setError(null);
    try {
      const saved = await saveSchedule(createdClientId, scheduleVersion, { deliveryMode, sessionsPerWeek: perWeek, slots });
      setScheduleVersion(saved.version);
      setCommitted(prev => (prev ? { ...prev, deliveryMode } : prev));
      goTo(5);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  /* step 4 */
  const handleApplyTemplate = async () => {
    if (!createdClientId || !selectedTemplateId || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await applyTemplate(selectedTemplateId, { id: planIdFor(selectedTemplateId), clientId: createdClientId });
      onClose?.();
      router.push(`/clients/${createdClientId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setSubmitting(false);
    }
  };

  /* Finishing lands on the client just created — on BOTH surfaces. The route
     used to push `/clients`, which dropped the trainer back on the roster to
     hunt for the row they had just made. */
  const goToClient = () => {
    onClose?.();
    if (createdClientId) router.push(`/clients/${createdClientId}`);
  };

  /* The prospect path's last press, whichever it is (V48): a follow-up picked on step 3 is saved first, so the
     client lands on Today on the right day. A failed save keeps the trainer here with the reason rather than
     dropping a date they chose. */
  const finishProspect = async () => {
    if (createdClientId && followUp) {
      try {
        await updateClientDetails(createdClientId, { nextFollowUpOn: followUp });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'The follow-up did not save.');
        return;
      }
    }
    goToClient();
  };

  /* ── render ──
     `.acflow` is the class BOTH shells carry and the one the phone rules and
     the coarse-pointer targets hang off; `.adrawer` adds only the dialog's own
     box. The band / body / foot classes keep their `adrawer__*` names because
     that is where they were written and measured — renaming fifteen verified
     rules to buy a prefix is churn on a surface that is already right. */

  /* The drawer's dark plate. The route draws its own frame (`pageFrame` below) and never renders this. */
  const ascent = (
        <header className="ascent">

          {/* line one · the client assembling */}
          <div className="ascent__who">
            <span
              className="ascent__seat"
              data-filled={trimmed ? '1' : '0'}
              aria-hidden="true"
              style={trimmed ? { background: avatarToken(seatId) } : undefined}
            >
              {trimmed && <span className="ascent__ini" key={initials(trimmed)}>{initials(trimmed)}</span>}
            </span>

            <span className="ascent__id">
              {/* A span: `aria-label` on `role="dialog"` names the drawer. The route's `<h1>` is in `pageFrame`. */}
              <span className="ascent__name">{trimmed || 'Add a client'}</span>
              <span className="ascent__sub" data-tone={band.tone} aria-live="polite">
                <span key={band.key}>{band.text}</span>
              </span>
            </span>

            <span className="ascent__count" aria-hidden="true">
              <b>{String(step).padStart(2, '0')}</b>/{String(stepDefs.length).padStart(2, '0')}
            </span>

            {/* One control, two meanings, and the name says which: the dialog
                dismisses, the route goes back to the roster. */}
            <button
              className="ascent__x"
              type="button"
              aria-label={shell === 'drawer' ? 'Close' : 'Cancel and go back to the roster'}
              onClick={cancel}
            >
              <XIcon />
            </button>
          </div>

          {/* line two · the ridge */}
          <svg
            className="ascent__ridge"
            viewBox="0 0 472 46"
            role="img"
            aria-label={`Step ${step} of ${stepDefs.length}: ${stepDefs[step - 1].label}`}
            style={{ ['--p' as string]: progress }}
          >
            <line className="ridge__base" x1="0" y1={BASE_Y} x2="472" y2={BASE_Y} />
            {rungX.map((x, i) => (
              <line key={`d${x}`} className="ridge__drop" x1={x} y1={rungY[i] + 7} x2={x} y2={BASE_Y} />
            ))}

            <polyline className="ridge__track" points={ridgePath} />
            <polyline className="ridge__trace" points={ridgePath} pathLength={100} />

            {rungX.map((x, i) => {
              const done = i + 1 < step;
              return (
                <g key={`n${x}`}>
                  <circle className="ridge__node" data-on={done ? '1' : '0'} cx={x} cy={rungY[i]} r={done ? 6.5 : 4.5} />
                  <path
                    className="ridge__tick"
                    d={`M${x - 3.1} ${rungY[i]} l2.2 2.3 l4.1 -4.6`}
                  />
                </g>
              );
            })}

            {/* the climber — glides between rungs, so the head animates the
                progression rather than redrawing it */}
            <g
              className="ridge__climber"
              style={{ transform: `translate(${climber.x}px, ${climber.y}px)` }}
            >
              <circle className="ridge__halo" r="10" />
              <circle className="ridge__disc" r="5" />
            </g>
          </svg>

          {/* line three · the rungs */}
          {/* `.ascent__rungs`' own CSS hardcodes `repeat(4, 1fr)` — true for
              every step count until this flow branched. The inline style
              overrides it for the two counts that now exist. */}
          <div
            className="ascent__rungs"
            role="list"
            aria-label="Onboarding steps"
            style={{ gridTemplateColumns: `repeat(${stepDefs.length}, 1fr)` }}
          >
            {stepDefs.map(s => {
              const done = s.n < step;
              const active = s.n === step;
              /* Any step already REACHED, in either direction — see `goStep`.
                 It used to be `done && !(createdClientId && s.n <= 2)`, which
                 drew *Who* and *Money* as inert text for the whole second half
                 of the flow. */
              const canClick = !active && s.n <= maxStep;
              const cls = `rung${done ? ' rung--done' : ''}${active ? ' rung--active' : ''}`;
              const inner = (
                <>
                  {s.label}
                  {s.optional && <span className="rung__opt">opt</span>}
                </>
              );

              return canClick ? (
                <button
                  key={s.n}
                  className={cls}
                  type="button"
                  role="listitem"
                  onClick={() => goStep(s.n)}
                  aria-label={`Go to ${s.label}`}
                >
                  {inner}
                </button>
              ) : (
                <span key={s.n} className={cls} role="listitem" aria-current={active ? 'step' : undefined}>
                  {inner}
                </span>
              );
            })}
          </div>
        </header>
  );

  const errorBanner = error ? (
    <div className="why why--warn" role="alert" style={{ padding: '8px 12px' }}>
      <p style={{ margin: 0 }}>{error}</p>
    </div>
  ) : null;

  /* The steps themselves — one copy, drawn inside either shell's stage. */
  const stepBody = (
          <>

            {/* STEP 1 — WHO */}
            {step === 1 && (
              <>
                <div style={{ ['--i' as string]: 0 }}>
                  <Sec k="Their name" />
                  <div className="fld">
                    <input
                      id="nc-name"
                      ref={nameRef}
                      className="ctl"
                      value={name}
                      onChange={e => setName(e.target.value)}
                      placeholder="e.g. Arjun Subramanian"
                      autoComplete="off"
                      aria-label="Their name"
                      onKeyDown={e => { if (e.key === 'Enter') handleStep1Continue(); }}
                    />
                    <p className="fld__h">Use the name they are already known by.</p>
                  </div>
                </div>

                <div style={{ ['--i' as string]: 1 }}>
                  <Sec k="Phone number" />
                  <div className="fld">
                    <div className="affix">
                      <span
                        className="ctl ctl--said"
                        style={{
                          width: 52,
                          borderRadius: 'var(--tx-r2) 0 0 var(--tx-r2)',
                          borderRight: 0,
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        +91
                      </span>
                      <input
                        id="nc-phone"
                        className="ctl"
                        value={displayPhone(phone)}
                        onChange={e => {
                          const v = e.target.value;
                          setPhone(v);
                          if (cleanPhone(v).length < 10) {
                            setPhoneCheck('idle');
                            setRosterMatch(null);
                          }
                        }}
                        placeholder="98410 22119"
                        inputMode="numeric"
                        autoComplete="tel"
                        aria-label="Phone number"
                        onKeyDown={e => { if (e.key === 'Enter') void handleStep1Continue(); }}
                      />
                    </div>
                    <p className="fld__h">Their number is how you find them.</p>
                  </div>
                </div>

                {/* phone warnings */}
                {phoneCheck === 'on-roster' && !dismissedRosterWarn && !phoneIsOwn && (
                  <div className="why why--warn" style={{ padding: '12px 14px', ['--i' as string]: 2 }}>
                    <p className="why__k" style={{ marginBottom: 4 }}>Already on your roster</p>
                    <p>
                      {rosterMatch
                        ? <><b>{rosterMatch.name}</b> has this number. </>
                        : <>Someone on your roster has this number. </>}
                      Two records for one person split their pack and their
                      history in half — and two people do share a phone, so this
                      is a caution, not a refusal.
                    </p>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      {rosterMatch && (
                        <Button
                          href={`/clients/${rosterMatch.id}`}
                          variant="secondary"
                          size="sm"
                          onClick={onClose}
                        >
                          Open {rosterMatch.name.split(' ')[0]}&apos;s file
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDismissedRosterWarn(true)}
                      >
                        It&apos;s a different person
                      </Button>
                    </div>
                  </div>
                )}

                {phoneCheck === 'ok' && joinMatch && !dismissedJoinWarn && !phoneIsOwn && (
                  <div className="why why--warn" style={{ padding: '12px 14px', ['--i' as string]: 2 }}>
                    <p className="why__k" style={{ marginBottom: 4 }}>They asked to join</p>
                    <p>
                      <b>{joinMatch.name}</b> sent a request from your join link with this number. Approving it
                      keeps what they told you and the consent they gave, and opens their portal. Adding them here
                      closes that request, and they will need your invite link instead.
                    </p>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      <Button href="/clients/joining" variant="secondary" size="sm" onClick={onClose}>
                        Open their request
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setDismissedJoinWarn(true)}>
                        Add them here instead
                      </Button>
                    </div>
                  </div>
                )}

                {phoneCheck === 'blocked' && !phoneIsOwn && (
                  <div className="why why--warn" style={{ padding: '12px 14px', ['--i' as string]: 2 }}>
                    <p className="why__k" style={{ marginBottom: 4 }}>This number cannot be added</p>
                    <p>
                      The number belongs to a trainer account or another trainer&apos;s
                      client — it cannot be on two rosters at once.
                    </p>
                  </div>
                )}

                {/* ── DATE OF BIRTH — and the 18+ rule (MUST-22), checked HERE.
                    Asked beside the phone because a client row is created at the end
                    of step 2 and an under-18 person must never reach that press. A
                    native date input: a phone gets its own picker, a desk gets
                    typing. It is REQUIRED on this flow (the server allows none, but a
                    rule that cannot be checked is not a rule), validated as soon as a
                    plausible year is typed, and the age is shown back so "verified"
                    is something a trainer can see. The refusal says WHEN they turn 18.
                    The server refuses `CLIENT_UNDER_18` too — this only moves the
                    sentence ahead of the round trip. */}
                <div style={{ ['--i' as string]: 3 }}>
                  <Sec k="Date of birth" n={dobAge !== null ? `${dobAge} years old` : undefined} />
                  <div className="fld">
                    <DateField
                      id="nc-dob"
                      inputRef={dobRef}
                      label="Date of birth"
                      block
                      value={dob}
                      min="1900-01-01"
                      max={adultAt}
                      openAt={adultAt}
                      invalid={Boolean(dobError)}
                      describedBy="nc-dob-h"
                      onChange={v => {
                        setDob(v);
                        /* The field says '' until the year is four digits and the day is
                           a real one, so a year typed on the way to 1990 is never judged
                           as 0019; once it is a date, say what we make of it. */
                        if (v) validateDob(v);
                        else { setDobAge(null); setDobError(null); }
                      }}
                      onBlur={(v, state) => {
                        if (state === 'ok') validateDob(v);
                        else if (state === 'invalid') { setDobAge(null); setDobError('That is not a date.'); }
                        else if (state === 'incomplete') { setDobAge(null); setDobError('Enter the day, month and year.'); }
                      }}
                      onEnter={() => void handleStep1Continue()}
                    />
                    {dobError ? (
                      <p id="nc-dob-h" className="fld__e" role="alert">{dobError}</p>
                    ) : (
                      <p id="nc-dob-h" className="fld__h">Clients must be 18 or over.</p>
                    )}
                  </div>
                </div>

                {/* GENDER (V43, 22 Nov 2026) — asked, never inferred from a name; "Prefer not to say" is an answer. */}
                <div style={{ ['--i' as string]: 4 }}>
                  <Sec k="Gender" n={gender ? GENDERS.find(g => g.value === gender)?.label : 'pick one'} />
                  <div className="wk" role="group" aria-label="Gender" aria-describedby={genderError ? 'nc-gender-e' : undefined}>
                    {GENDERS.map(g => (
                      <Chip
                        key={g.value}
                        pressed={gender === g.value}
                        onClick={() => { setGender(g.value); setGenderError(null); }}
                        style={gender === g.value
                          ? { background: 'var(--tx-accent-soft)', borderColor: 'var(--tx-accent-line)', color: 'var(--tx-accent-text)' }
                          : undefined}
                      >
                        {g.label}
                      </Chip>
                    ))}
                  </div>
                  {genderError && <p id="nc-gender-e" className="fld__e" role="alert">{genderError}</p>}
                </div>

              </>
            )}

            {/* STEP 2 — TYPE */}
            {step === 2 && (
              <>
                <div style={{ ['--i' as string]: 0 }}>
                  <Sec k="Where do they stand" n={status ? STATUS_INFO[status].label : 'pick one'} />
                  <div className="lgl" role="group" aria-label="Prospect or active client">
                    {STATUSES.map(s => {
                      const info = STATUS_INFO[s];
                      const active = status === s;
                      return (
                        <button
                          key={s}
                          className="lrow"
                          type="button"
                          aria-pressed={active}
                          onClick={() => chooseStatus(s)}
                        >
                          <span className={`rad${active ? ' rad--on' : ''}`} />
                          <span className="lrow__m">
                            <span className="lrow__t">{info.label}</span>
                            <span className="lrow__s">{info.sub}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ ['--i' as string]: 1 }}>
                  <Sec k="Independent or gym" n={clientType ? CLIENT_TYPE_INFO[clientType].label : 'pick one'} />
                  <div className="lgl" role="group" aria-label="Independent or gym client">
                    {CLIENT_TYPES.map(ct => {
                      const info = CLIENT_TYPE_INFO[ct];
                      const active = clientType === ct;
                      return (
                        <button
                          key={ct}
                          className="lrow"
                          type="button"
                          aria-pressed={active}
                          onClick={() => chooseClientType(ct)}
                        >
                          <span className={`rad${active ? ' rad--on' : ''}`} />
                          <span className="lrow__m">
                            <span className="lrow__t">{info.label}</span>
                            <span className="lrow__s">{info.sub}</span>
                          </span>
                          <span className={info.tagClass}>{info.tag}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="small" style={{ marginTop: 6 }}>
                    Never both — a gym client buys from the counter&apos;s list, an
                    independent one from yours, and this decides which.
                  </p>
                </div>

                {/* ── WHERE THEY CAME FROM, WHAT THEY ASKED ABOUT (V48) — a prospect only, both optional, one tap
                    each. The source is what the funnel will count; the pack is what the follow-up call opens with. */}
                {status === 'prospect' && (
                  <>
                    <div style={{ ['--i' as string]: 2 }}>
                      <Sec k="Where did they hear about you" n={leadSource ? LEAD_SOURCES.find(x => x.id === leadSource)?.label : 'optional'} />
                      <div className="cflead__chips" role="group" aria-label="Where did they hear about you">
                        {LEAD_SOURCES.filter(x => x.id !== 'join_link').map(x => (
                          <Chip key={x.id} pressed={leadSource === x.id} onClick={() => setLeadSource(leadSource === x.id ? null : x.id)}>
                            {x.label}
                          </Chip>
                        ))}
                      </div>
                    </div>
                    {(clientType === 'gym' ? gymPacks : ownPacks).length > 0 && (
                      <div style={{ ['--i' as string]: 3 }}>
                        <Sec k="Interested in" n={leadPack ? data.packs.find(p => p.id === leadPack)?.name : 'optional'} />
                        <div className="cflead__chips" role="group" aria-label="Interested in">
                          {(clientType === 'gym' ? gymPacks : ownPacks).map(p => (
                            <Chip key={p.id} pressed={leadPack === p.id} onClick={() => setLeadPack(leadPack === p.id ? null : p.id)}>
                              {p.name}
                            </Chip>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div className="why" style={{ padding: '10px 14px', ['--i' as string]: 4 }}>
                  <p className="why__k" style={{ marginBottom: 2 }}>
                    {createdClientId ? 'Continue saves what you changed' : 'Continue creates the client'}
                  </p>
                  <p style={{ margin: 0 }}>
                    {status === 'prospect'
                      ? 'A prospect skips packs, the weekly plan and a program — the next step offers a one-time demo instead.'
                      : 'An active client moves on to their pack, weekly slots and a program — all three still leave-for-later.'}
                  </p>
                </div>
              </>
            )}

            {/* STEP 3, PROSPECT PATH — DEMO */}
            {step === 3 && status === 'prospect' && (
              <>
                <div style={{ ['--i' as string]: 0 }}>
                  <Sec k="Book a demo?" n={demoAt !== null ? 'one picked' : 'optional'} />
                  <p className="small" style={{ marginTop: -4 }}>
                    A single {DEMO_DURATION_MINUTES}-minute session, no pack and
                    no weekly plan — just a date on your diary. Skip if they are
                    not ready to try one yet.
                  </p>
                </div>

                {/* THE DEMO, AS THE BOOKING PANEL PICKS A TIME (5 Dec 2026): seven day cards with what is still open on
                    each, then that day's free half-hours under Morning / Afternoon / Evening. A slot that clashes with a
                    booked session, or is already behind the clock today, is not offered. */}
                {(() => {
                  const freeOn = (dateAt: number) => demoSlotsForDate(dateAt, data.workingHours)
                    .filter(sl => sl.at > demoOpenedAt && !demoSlotTaken(sl.at, DEMO_DURATION_MINUTES, data.sessions));
                  const strip = demoDates.slice(demoStrip, demoStrip + 7);
                  const times = freeOn(demoDayAt);
                  const hasHours = demoSlotsForDate(demoDayAt, data.workingHours).length > 0;
                  const dayName = WEEKDAYS_LONG[isoWeekday(demoDayAt)];
                  const pickedMinute = demoAt !== null && startOfDay(demoAt) === demoDayAt
                    ? Math.round((demoAt - demoDayAt) / 60_000)
                    : null;
                  const moveStrip = (to: number) => {
                    setDemoStrip(to);
                    setDemoDayAt(demoDates[to]);
                  };
                  return (
                    <div style={{ ['--i' as string]: 1 }}>
                      <DayTimePicker
                        title="Day"
                        hint={demoStrip === 0 ? 'Next 7 days' : 'The week after'}
                        days={strip.map((at, i) => {
                          const all = demoSlotsForDate(at, data.workingHours);
                          return {
                            at,
                            label: demoStrip === 0 && i === 0 ? 'Today' : WEEKDAYS_LONG[isoWeekday(at)].slice(0, 3),
                            date: new Date(at).getDate(),
                            open: freeOn(at).length,
                            note: all.length === 0 ? 'Off' : demoAt !== null && startOfDay(demoAt) === at ? 'picked' : undefined,
                            muted: all.length === 0,
                          };
                        })}
                        dayAt={demoDayAt}
                        onDay={setDemoDayAt}
                        onPrevWeek={demoStrip > 0 ? () => moveStrip(0) : undefined}
                        onNextWeek={demoStrip === 0 ? () => moveStrip(7) : undefined}
                        stepLabels={['Next 7 days', 'The week after']}
                        caption={<>Time · {times.length === 0 ? 'nothing' : times.length} open on {dayName}</>}
                        times={times.map(sl => ({ minute: sl.minute, label: sl.label, group: DAY_PART_LABEL[partOf(sl.minute)] }))}
                        minute={pickedMinute}
                        onTime={m => {
                          const at = instantAt(demoDayAt, m);
                          setDemoAt(demoAt === at ? null : at);
                        }}
                        empty={hasHours
                          ? `Nothing free on ${dayName}. Try another day.`
                          : `No working hours on ${dayName}.`}
                      />
                    </div>
                  );
                })()}
                {/* ── OR WHEN TO GET BACK TO THEM (V48) — for the prospect who is not ready for a demo, and for the
                    one who is: the day they land on Today's queue. Optional; saved with whichever press ends the
                    flow. */}
                <div style={{ ['--i' as string]: demoDates.length + 1 }}>
                  <Sec k="When to follow up" n={followUp ? shortDay(followUp) : 'optional'} />
                  <div className="cflead__chips" role="group" aria-label="When to follow up">
                    {[
                      { label: 'Tomorrow', days: 1 },
                      { label: 'In 3 days', days: 3 },
                      { label: 'In a week', days: 7 },
                    ].map(p => {
                      const on = addDaysIso(openedOn, p.days);
                      return (
                        <Chip key={p.days} pressed={followUp === on} onClick={() => setFollowUp(followUp === on ? null : on)}>
                          {p.label}
                        </Chip>
                      );
                    })}
                  </div>
                  <p className="small" style={{ marginTop: 6 }}>
                    They show on Today that day, with Call and WhatsApp a tap away.
                  </p>
                </div>
                {createdClientId && (
                  <InviteNow clientId={createdClientId} name={trimmed} phone={`+91${digits}`} />
                )}
              </>
            )}

            {/* STEP 3, ACTIVE PATH — MONEY */}
            {step === 3 && status !== 'prospect' && (
              <>
                {/* ── THE PRICE LIST STEP 2 ALREADY NAMED ─────────────────────
                    One list, never both (R18) — `clientType` was fixed a step
                    ago. A list with nothing on it is the case that leaves this
                    screen — see `goDefinePacks`. */}
                <div style={{ ['--i' as string]: 0 }}>
                  <Sec
                    k="What you can sell them"
                    n={picked ? '1 picked' : `${shownPackCount} pack${shownPackCount === 1 ? '' : 's'}`}
                  />
                  <p className="small" style={{ marginTop: -4, marginBottom: 10 }}>
                    Selling {showGym ? <>{gymLabel}&apos;s</> : 'your own'} packs to this client.
                  </p>

                  {/* SOLD. The picker does not come back, and the sentence
                      says why rather than leaving a disabled list to be pressed
                      at — a second sale would close this one and leave a dead
                      package with a pending invoice against it. */}
                  {committed?.packId && (
                    <Card>
                      <KeyValueRow
                        k={
                          <>
                            {data.packs.find(pk => pk.id === committed.packId)?.name ?? 'A pack'}
                            <span className="small" style={{ marginLeft: 8 }}>sold with this client</span>
                          </>
                        }
                        valueClassName="mono"
                      >
                        {rupees(data.packs.find(pk => pk.id === committed.packId)?.amount ?? 0)}
                      </KeyValueRow>
                    </Card>
                  )}
                  {committed?.packId && (
                    <p className="small" style={{ marginTop: 8 }}>
                      Already on their file. Change it from their own page — swapping it
                      here would close this one and leave the invoice behind.
                    </p>
                  )}

                  {!committed?.packId && showOwn && (
                    ownPacks.length > 0 ? (
                      <PriceList
                        packs={ownPacks}
                        label="Your own packs"
                        pickedId={packId}
                        onPick={pickPack}
                      />
                    ) : (
                      <Card bare>
                        <EmptyState
                          inCard
                          icon={<PackIcon size={22} />}
                          title="Your price list is empty"
                          body="Nothing to sell them yet. Define what you charge — a session pack, a monthly fee, a single — and come back; this client is kept exactly as you left it."
                          action={
                            <Button variant="primary" size="sm" onClick={goDefinePacks}>
                              Set up your packs <ArrowIcon />
                            </Button>
                          }
                        />
                      </Card>
                    )
                  )}

                  {!committed?.packId && showGym && (
                    gymPacks.length > 0 ? (
                      <PriceList
                        packs={gymPacks}
                        label={`${gymLabel}'s packs`}
                        pickedId={packId}
                        onPick={pickPack}
                      />
                    ) : (
                      <Card bare>
                        <EmptyState
                          inCard
                          icon={<PackIcon size={22} />}
                          title={`Nothing from ${gymLabel} yet`}
                          body="The counter's prices are not on file. Add what they charge and you can pick it on the day this client pays; nothing you have typed here is lost."
                          action={
                            <Button variant="primary" size="sm" onClick={goDefinePacks}>
                              Set up the gym&apos;s packs <ArrowIcon />
                            </Button>
                          }
                        />
                      </Card>
                    )
                  )}

                  {/* ── WHAT THE PICK COMMITS TO, AND THE WAY OUT OF IT ───────
                      A pressed row can be pressed again to clear it and nobody
                      guesses that. The sentence beside it is the consequence in
                      the future tense: the sale does not happen here, it
                      happens on Continue, and this is the last moment it is
                      still free to change. */}
                  {!committed?.packId && picked && (
                    <div
                      className="small"
                      style={{
                        marginTop: 8,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{ flex: '1 1 220px' }}>
                        Continue starts them on <b>{picked.name}</b> · {rupees(picked.amount)}.
                      </span>
                      <Button variant="ghost" size="sm" onClick={() => pickPack(null)}>
                        Clear
                      </Button>
                    </div>
                  )}
                  {!committed?.packId && !picked && shownPackCount > 0 && (
                    <p className="small" style={{ marginTop: 8 }}>
                      Pick one, or leave it — a pack can be sold on the day they pay.
                    </p>
                  )}
                </div>

                <div style={{ ['--i' as string]: 1 }}>
                  <Sec k="Where they train" />
                  <div className="wk">
                    {(['floor', 'remote'] as const).map(mode => (
                      <Chip
                        pressed={deliveryMode === mode}
                        key={mode}
                        onClick={() => setDeliveryMode(mode)}
                        style={
                          deliveryMode === mode
                            ? { background: 'var(--tx-accent-soft)', borderColor: 'var(--tx-accent-line)', color: 'var(--tx-accent-text)' }
                            : undefined
                        }
                      >
                        {mode === 'floor' ? 'In Person' : 'Online'}
                      </Chip>
                    ))}
                    <span className="small" style={{ marginLeft: 6 }}>decides whether there is a share to ask for</span>
                  </div>
                </div>

                {showSplit && (
                  <div style={{ ['--i' as string]: 2 }}>
                    <Sec k="The split" n={`${trainerSplit} / ${gymShare}`} />
                    <Card>
                      <KeyValueRow k={<>What <b>you</b> keep</>}>
                        <input
                          className="ctl ctl--num"
                          style={{ width: 64, height: 30 }}
                          value={trainerSplit}
                          min={0}
                          max={100}
                          type="number"
                          aria-label="Percent you keep"
                          onChange={e => setTrainerSplit(Math.max(0, Math.min(100, Number(e.target.value))))}
                        />
                        {' %'}
                      </KeyValueRow>
                      <KeyValueRow k="The gym&apos;s share, therefore" valueClassName="ink3">{gymShare}%</KeyValueRow>
                    </Card>
                  </div>
                )}

                <div className="why" style={{ padding: '10px 14px', ['--i' as string]: 3 }}>
                  <p className="why__k" style={{ marginBottom: 2 }}>
                    {committed?.packId === null && picked ? 'Continue sells the pack' : 'Continue moves on'}
                  </p>
                  <p style={{ margin: 0 }}>
                    {trimmed || 'They'} is already on your roster — nothing here can
                    add them twice. The week and the plan are still the two steps
                    you can leave for later.{' '}
                    {committed?.packId === null && picked
                      ? <>It puts <b>{picked.name}</b> on their file.</>
                      : 'The pack itself can still be sold on the day they pay.'}
                  </p>
                </div>
              </>
            )}

            {/* STEP 4 — WEEK: days a week (required), then which days and when (optional) */}
            {step === 4 && (
              <>
                <div style={{ ['--i' as string]: 0 }}>
                  <DaysPerWeekField value={perWeek} onChange={setPerWeek} />
                </div>
                <WeekFields
                  look="cards"
                  hours={data.workingHours}
                  clients={data.clients}
                  except={createdClientId}
                  max={perWeek}
                  weekdays={weekdays}
                  onWeekdays={setWeekdays}
                  slots={selectedSlots}
                  onSlots={setSelectedSlots}
                />
              </>
            )}

            {/* STEP 5 — PLAN */}
            {step === 5 && (
              <>
                {eligibleTemplates.length === 0 ? (
                  <EmptyState
                    icon={<><PackIcon size={22} /></>}
                    title="No programs yet"
                    body={perWeek !== null
                      ? `No plans with ${perWeek} day${perWeek > 1 ? 's' : ''} match. Assign one later from their file, or pick exercises as you go when you log a session.`
                      : 'Build a template and apply it here. You can also assign one later.'}
                    action={<><Button href="/programs/templates" variant="secondary" onClick={onClose}>
                      Go to programs
                    </Button></>}
                    style={{ minHeight: 240, ['--i' as string]: 0 }}
                  />
                ) : (
                  <div style={{ ['--i' as string]: 0 }}>
                    <Sec
                      k="Choose a plan"
                      n={
                        perWeek !== null
                          ? `${perWeek} day${perWeek > 1 ? 's' : ''} a week · plans that fit`
                          : `${eligibleTemplates.length} available`
                      }
                    />
                    <div className="lgl">
                      {eligibleTemplates.map(t => {
                        const active = selectedTemplateId === t.id;
                        return (
                          <button
                            key={t.id}
                            className="lrow"
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSelectedTemplateId(active ? null : t.id)}
                          >
                            <span className={`rad${active ? ' rad--on' : ''}`} />
                            <span className="lrow__m">
                              <span className="lrow__t">{t.name}</span>
                              {(t.goal || t.description) && (
                                <span className="lrow__s">{t.goal ?? t.description}</span>
                              )}
                            </span>
                            {t.dayLabels && <Tag>{t.dayLabels.length} days</Tag>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {createdClientId && (
                  <InviteNow clientId={createdClientId} name={trimmed} phone={`+91${digits}`} />
                )}
              </>
            )}
          </>
  );

  const drawerFoot = (
        <div className="adrawer__foot">
          {step === 1 && (
            <>
              <Button
                variant="primary"
                className="adfoot__go"
                disabled={submitting}
                onClick={() => void handleStep1Continue()}
              >
                {submitting ? 'Saving…' : <>{createdClientId ? 'Save and continue' : 'Continue'} <ArrowIcon /></>}
              </Button>
              <Button variant="ghost" onClick={cancel}>
                Cancel
              </Button>
            </>
          )}

          {step === 2 && (
            <>
              <Button
                variant="primary"
                className="adfoot__go"
                disabled={submitting || !status || !clientType}
                onClick={() => void handleTypeContinue()}
              >
                {submitting
                  ? 'Saving…'
                  : <>{createdClientId ? 'Save and continue' : 'Continue'} <ArrowIcon /></>}
              </Button>
              <Button variant="ghost" disabled={submitting} onClick={() => goStep(1)}>
                Back
              </Button>
            </>
          )}

          {step === 3 && status === 'prospect' && (
            <>
              {demoAt !== null && (
                <Button
                  variant="primary"
                  className="adfoot__go"
                  disabled={submitting}
                  onClick={() => void handleBookDemo()}
                >
                  {submitting ? 'Booking…' : <>Book demo &amp; finish <ArrowIcon /></>}
                </Button>
              )}
              <Button variant="ghost" disabled={submitting} onClick={() => goStep(2)}>
                Back
              </Button>
              <Button
                variant="ghost"
                disabled={submitting}
                onClick={() => {
                  if (submitting) return;
                  setSubmitting(true);
                  void finishProspect().finally(() => setSubmitting(false));
                }}
              >
                {demoAt !== null ? 'Skip the demo' : 'Finish'}
              </Button>
            </>
          )}

          {step === 3 && status !== 'prospect' && (
            <>
              <Button
                variant="primary"
                className="adfoot__go"
                disabled={submitting}
                onClick={() => void handleMoneyContinue()}
              >
                {submitting ? 'Saving…' : <>Continue <ArrowIcon /></>}
              </Button>
              <Button variant="ghost" disabled={submitting} onClick={() => goStep(2)}>
                Back
              </Button>
            </>
          )}

          {step === 4 && (
            <>
              <Button
                variant="primary"
                className="adfoot__go"
                disabled={submitting}
                onClick={() => void handleWeekContinue()}
              >
                {submitting ? 'Saving…' : <>Continue <ArrowIcon /></>}
              </Button>
              <Button variant="ghost" disabled={submitting} onClick={() => goStep(3)}>
                Back
              </Button>
            </>
          )}

          {step === 5 && (
            <>
              {eligibleTemplates.length > 0 && selectedTemplateId && (
                <Button
                  variant="primary"
                  className="adfoot__go"
                  disabled={submitting}
                  onClick={() => void handleApplyTemplate()}
                >
                  {submitting ? 'Applying…' : <>Apply and finish <ArrowIcon /></>}
                </Button>
              )}
              <Button variant="ghost" disabled={submitting} onClick={() => goStep(4)}>
                Back
              </Button>
              <Button
                variant="ghost"
                disabled={submitting}
                onClick={goToClient}
              >
                {selectedTemplateId ? 'Skip for now' : 'Finish'}
              </Button>
            </>
          )}

          <span className="adfoot__esc"><kbd>Esc</kbd> closes</span>
        </div>
  );

  /* ═══ THE ROUTE'S FRAME (5 Dec 2026) — the setup flow's step frame, on a page ═══════════════════════════════════

     The drawer keeps its dark ascent plate; the route moved to the frame the redesigned setup steps use
     (`SetupFrame`, `.stf` / `.stn`): the steps as progress segments with the way out, the step's question as the
     page's `<h1>`, the form beside a sticky "live" card of the client as they fill in, and a pinned foot with Back,
     a note and the primary. The card is the ascent's argument kept — a trainer filling these steps watches the
     person appear — drawn as the file they are about to open instead of a ridge. Step bodies are the drawer's,
     unchanged. */
  const pageStep = stepDefs[step - 1];
  const pageHead = ((): { h: string; sub: string } => {
    if (step === 1) return { h: 'Who are you adding?', sub: 'Their name, number, date of birth and gender. Clients must be 18 or over.' };
    if (step === 2) return { h: 'Where do they stand?', sub: 'A prospect is still deciding. An active client is starting — and buys from your list or the gym’s.' };
    if (step === 3 && status === 'prospect') return { h: 'Book a demo, or a day to call back', sub: 'Both optional. They are already on your roster as a prospect.' };
    if (step === 3) return { h: 'What are they buying?', sub: 'Sell a pack now, or on the day they pay.' };
    if (step === 4) return { h: 'How often will they train?', sub: 'Days a week picks which plans fit. Which days, and when, can wait.' };
    return { h: 'Start them on a plan', sub: 'Optional — you can assign one later from their file.' };
  })();

  const pageNote = ((): string => {
    if (step === 1) return createdClientId ? 'On your roster — Continue saves what you changed' : 'Nothing is saved until step 2';
    if (step === 2) return createdClientId ? 'Continue saves what you changed' : 'Continue adds them to your roster';
    if (step === 3 && status === 'prospect') return 'Finish keeps them as a prospect';
    if (step === 3) return 'A pack can be sold later too';
    if (step === 4) return 'Which days and times are optional';
    return 'Finish opens their file';
  })();

  /* The foot's buttons per step, as JSX and not as an object of handlers: the same presses the drawer's foot makes,
     in the setup frame's order — Back, the note, an optional skip, the primary. */
  const goLabel = (label: string) => <>{label}<span className="stf__to"> <span aria-hidden="true">→</span></span></>;
  const finishProspectNow = () => {
    if (submitting) return;
    setSubmitting(true);
    void finishProspect().finally(() => setSubmitting(false));
  };
  const backTo: Step | null = step === 1 ? null : ((step - 1) as Step);
  const pageActions = (() => {
    if (step === 1) {
      return <FrameGo busy={submitting} onClick={() => void handleStep1Continue()}>{submitting ? 'Saving…' : goLabel(createdClientId ? 'Save and continue' : 'Continue')}</FrameGo>;
    }
    if (step === 2) {
      return (
        <FrameGo busy={submitting || !status || !clientType} onClick={() => void handleTypeContinue()}>
          {submitting ? 'Saving…' : goLabel(createdClientId ? 'Save and continue' : 'Add and continue')}
        </FrameGo>
      );
    }
    if (step === 3 && status === 'prospect') {
      return demoAt !== null ? (
        <>
          <FrameSkip busy={submitting} onClick={finishProspectNow}>Skip the demo</FrameSkip>
          <FrameGo busy={submitting} onClick={() => void handleBookDemo()}>{submitting ? 'Booking…' : 'Book demo and finish'}</FrameGo>
        </>
      ) : <FrameGo busy={submitting} onClick={finishProspectNow}>{submitting ? 'Saving…' : 'Finish'}</FrameGo>;
    }
    if (step === 3) return <FrameGo busy={submitting} onClick={() => void handleMoneyContinue()}>{submitting ? 'Saving…' : goLabel('Continue')}</FrameGo>;
    if (step === 4) return <FrameGo busy={submitting} onClick={() => void handleWeekContinue()}>{submitting ? 'Saving…' : goLabel('Continue')}</FrameGo>;
    return eligibleTemplates.length > 0 && selectedTemplateId ? (
      <>
        <FrameSkip busy={submitting} onClick={goToClient}>Skip for now</FrameSkip>
        <FrameGo busy={submitting} onClick={() => void handleApplyTemplate()}>{submitting ? 'Applying…' : 'Apply and finish'}</FrameGo>
      </>
    ) : <FrameGo busy={submitting} onClick={goToClient}>Finish</FrameGo>;
  })();

  /* What the card says, row by row. A row nobody has answered yet is drawn as a placeholder, not left out, so the
     card is the same shape from the first keystroke and its emptiness is the list of what is left. */
  const previewRows = ((): { k: string; v: string | null }[] => {
    const genderText = gender ? GENDERS.find(g => g.value === gender)?.label ?? null : null;
    const rows: { k: string; v: string | null }[] = [
      { k: 'Age', v: dobAge !== null ? `${dobAge}` : null },
      { k: 'Gender', v: genderText },
      { k: 'Status', v: status ? STATUS_INFO[status].label : null },
      { k: 'Buys from', v: clientType ? (clientType === 'gym' ? `${gymLabel} · gym` : 'You · independent') : null },
    ];
    if (status === 'prospect') {
      rows.push(
        { k: 'Heard via', v: leadSource ? LEAD_SOURCES.find(x => x.id === leadSource)?.label ?? null : null },
        { k: 'Interested in', v: leadPack ? data.packs.find(p => p.id === leadPack)?.name ?? null : null },
        { k: 'Demo', v: demoAt !== null ? `${dayStamp(demoAt)} · ${formatMinute(Math.round((demoAt - startOfDay(demoAt)) / 60_000))}` : null },
        { k: 'Follow up', v: followUp ? shortDay(followUp) : null },
      );
    } else {
      const times = Object.entries(selectedSlots)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([wd, t]) => {
          const [h, m] = t.split(':').map(Number);
          return `${WEEKDAYS.find(w => w.n === Number(wd))?.label ?? ''} ${formatMinute(h * 60 + m)}`;
        });
      const tpl = selectedTemplateId ? data.templates.find(t => t.id === selectedTemplateId) : null;
      rows.push(
        { k: 'Pack', v: picked ? `${picked.name} · ${rupees(Number(picked.amount))}` : null },
        { k: 'Week', v: perWeek !== null ? `${perWeek} day${perWeek === 1 ? '' : 's'} a week` : null },
        { k: 'Times', v: times.length ? times.join(', ') : null },
        { k: 'Plan', v: tpl?.name ?? null },
      );
    }
    return rows;
  })();

  const pageFrame = (
    <div className="acflow acflow--page ncp">
      <header className="ncp__top">
        <ol
          className="stf__parts ncp__parts"
          aria-label={`Step ${step} of ${stepDefs.length}: ${pageStep.label}`}
          style={{ gridTemplateColumns: `repeat(${stepDefs.length}, minmax(0, 120px))` }}
        >
          {stepDefs.map(s => {
            const state = s.n === step ? 'now' : s.n < step || s.n <= maxStep ? 'done' : undefined;
            const inner = (
              <>
                <i />
                <span>{s.label}{s.optional && <small> · optional</small>}</span>
              </>
            );
            return (
              <li key={s.n} data-s={state} aria-current={s.n === step ? 'step' : undefined}>
                {s.n !== step && s.n <= maxStep ? (
                  <button type="button" className="ncp__rung" onClick={() => goStep(s.n)} disabled={submitting} aria-label={`Go to ${s.label}`}>
                    {inner}
                  </button>
                ) : (
                  <div className="ncp__rung">{inner}</div>
                )}
              </li>
            );
          })}
        </ol>
        {/* A phone's top row: where you are, in words, beside the way out — the segments drop under it. */}
        <span className="ncp__now" aria-hidden="true">
          <b>{step}/{stepDefs.length}</b> {pageStep.label}{pageStep.optional ? ' · optional' : ''}
        </span>
        <span className="stf__right">
          <button type="button" className="stf__later ncp__cancel" onClick={cancel}>Cancel</button>
        </span>
      </header>

      <div className="ncp__body">
        <div className="stn ncp__grid">
          <div className="ncp__form">
            <p className="stn__k">
              Step {step} of {stepDefs.length} · {pageStep.label}{pageStep.optional ? ' · optional' : ''}
            </p>
            <h1 className="stn__h">{pageHead.h}</h1>
            <p className="stn__sub">{pageHead.sub}</p>
            {errorBanner && <div className="ncp__err">{errorBanner}</div>}
            <div className="adstage ncp__stage" key={step} data-dir={dir}>{stepBody}</div>
          </div>

          <aside className="stn__side ncp__side" aria-label="The client, as they fill in" data-empty={trimmed ? undefined : ''} data-step={step}>
            <p className="stn__live"><i aria-hidden="true" />{createdClientId ? 'On your roster' : 'Their file, live'}</p>
            <div className="stn__card ncp__card">
              <div className="stn__band" />
              <span
                className={trimmed ? 'av stn__av' : 'stn__av'}
                style={trimmed ? { background: avatarToken(seatId) } : undefined}
                aria-hidden="true"
              >
                {trimmed ? initials(trimmed) : '?'}
              </span>
              <b className={trimmed ? undefined : 'stn__ph'}>{trimmed || 'Their name'}</b>
              <span className="ncp__phone" data-tone={band.tone} aria-live="polite">
                {digits.length > 0 ? band.text : <span className="stn__ph">+91 · their number</span>}
              </span>
              <dl className="ncp__rows">
                {previewRows.map(r => (
                  <div key={r.k}>
                    <dt>{r.k}</dt>
                    <dd className={r.v ? undefined : 'stn__ph'}>{r.v ?? '—'}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <p className="stn__fine">
              {createdClientId
                ? 'Each Continue from here saves as you go. Back edits what is already saved.'
                : 'Nothing is written until Continue on step 2 adds them to your roster.'}
            </p>
          </aside>
        </div>
      </div>

      <footer className="stf__foot ncp__foot">
        <button
          type="button"
          className="stf__back"
          disabled={backTo === null || submitting}
          onClick={() => { if (backTo !== null) goStep(backTo); }}
        >
          Back
        </button>
        <span className="stf__note">{pageNote}</span>
        {pageActions}
      </footer>
    </div>
  );

  /* ── the two shells ── */

  if (shell === 'drawer') {
    return (
      <>
        {/* The scrim is the dialog's second way out, and it is the drawer's
            alone: a route has no outside to click. */}
        <button
          className="scrim scrim--soft"
          type="button"
          aria-label="Close drawer"
          tabIndex={-1}
          onClick={cancel}
        />
        <div className="adrawer acflow" role="dialog" aria-modal="true" aria-label="Add a client">
          {ascent}
          {errorBanner && <div style={{ padding: '12px 20px 0' }}>{errorBanner}</div>}
          <div className="adrawer__body">
            <div className="adstage" key={step} data-dir={dir}>{stepBody}</div>
          </div>
          {drawerFoot}
        </div>
      </>
    );
  }

  /* The route. `.main` is a flex column with `overflow:hidden`, so a child that
     takes the remaining track gives the body its scroller and the foot its
     floor for free — the same three-part box the dialog has, without being one.
     No scrim and no `aria-modal`: the tab bar and the rail stay live, because
     this IS a destination and the shell around it is not covered. */
  return pageFrame;
}
