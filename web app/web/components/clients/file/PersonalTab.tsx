'use client';

import { SESSION_REMINDERS_SENDING } from '@/lib/launch';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { Lock } from '@/components/shell/Icons';
import type { ClientDetailWire, ClientMessageWire, ClientNoteWire, PortalWire } from '@/lib/clients/client-api';
import { formatPhone } from '@/lib/auth/policy';
import { saveAbout } from '@/lib/clients/contact-actions';
import { ageFrom, birthDateStr } from '@/lib/clients/physical';
import { adultCutoff } from '@/lib/clients/adult';
import {
  archiveClient,
  deleteClient,
  pauseClient,
  resumeClient,
  unarchiveClient,
  type ArchiveReason,
  type StatusWriteResult,
} from '@/lib/clients/status-actions';
import {
  addNote,
  deleteNote,
  saveNote,
  setNotePinned,
  setNoteShared,
  undeleteNote,
} from '@/lib/clients/notes-actions';
import { inviteClient, revokeInvite } from '@/lib/clients/invite-actions';
import { defaultArchiveReason } from '@/lib/clients/lead';
import { savePortalPrefs } from '@/lib/clients/portal-actions';
import { whatsappUrl } from '@/lib/clients/billing';
import type { InviteCreatedWire } from '@/lib/clients/invite-types';
import { InviteSheet } from '@/components/clients/InviteSheet';
import { ConsentBanner, ConsentLock } from '@/components/clients/ConsentNotice';
import { hasConsent } from '@/lib/clients/setup';
import { GENDERS, genderLabel } from '@/lib/clients/gender';
import { relativePast, rupees } from '@/lib/today/time';
import { useToast } from '@/lib/toast/store';
import { ARCHIVE_REASONS } from '@/components/clients/Clients';

import { MessagesCard } from './MessagesCard';
import { dateStr } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Checkbox } from '@/web-components/ui/Checkbox';
import { DateField } from '@/web-components/ui/DateField';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Markup } from '@/web-components/ui/Markup';
import { MarkupField } from '@/web-components/ui/MarkupField';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { Select } from '@/web-components/ui/Select';
import { Switch } from '@/web-components/ui/Switch';
import { Tag, type TagTone } from '@/web-components/ui/Tag';
import { TextField } from '@/web-components/ui/Field';
import { Message } from '@/web-components/ui/Message';
import { newId } from '@/lib/ids';

/**
 * PROFILE — WHO THEY ARE, WHAT YOU KNOW ABOUT THEM, AND THEIR DOOR INTO THE PORTAL (3 Dec 2026 reference pass).
 *
 * Left: *About* (the record, six facts in one card with one Edit) and *Your notes*. Right: the client portal and the
 * lines sent into it. Across the foot: pause, archive or delete, as three rows of one card, ordered by how reversible
 * they are.
 *
 * ── WHAT THE REFERENCE DREW AND THIS DOES NOT ───────────────────────────────────────────────────────────────────────
 * Its *Health and safety* card (injuries, medical conditions, medication, emergency contact, *Send intake assessment*)
 * is left out on purpose. The record has no such columns, and `client-api.ts` records why there never will be: a field
 * that tells a medical note apart makes the client record a health record under the DPDP Act 2023. A note is free text
 * and the product does not read it; health items live only in an assessment's catalogue (the owner's 23 Sep 2026
 * exception), and nowhere here.
 *
 * ── PRONOUNS COME FROM `client.gender` AND NOWHERE ELSE ─────────────────────────────────────────────────────────────
 * Never from a name. No gender given, or *prefer not to say*, reads *they*.
 *
 * ── NOTHING SENDS ───────────────────────────────────────────────────────────────────────────────────────────────────
 * *Resend portal link on WhatsApp* opens a wa.me chat from the trainer's own number with the sign-in link drafted; the
 * trainer presses send. Portal messages are read in the portal and never go to WhatsApp.
 */

/* ──────────────────────────────────────────────────────────── voice ── */

export interface Voice {
  /** he / she / they */
  sub: string;
  Sub: string;
  /** his / her / their */
  pos: string;
  Pos: string;
  /** him / her / them */
  obj: string;
  /** “he’s” / “they’re” — the contraction after `sub`. */
  is: string;
  /** a verb's third-person ending, for “sees” / “see”. */
  s: string;
}

export function voiceOf(gender: string | null | undefined): Voice {
  if (gender === 'female') return { sub: 'she', Sub: 'She', pos: 'her', Pos: 'Her', obj: 'her', is: 'she’s', s: 's' };
  if (gender === 'male') return { sub: 'he', Sub: 'He', pos: 'his', Pos: 'His', obj: 'him', is: 'he’s', s: 's' };
  return { sub: 'they', Sub: 'They', pos: 'their', Pos: 'Their', obj: 'them', is: 'they’re', s: '' };
}

const DAY_MS = 86_400_000;

/** `18 Oct · 41 days ago`, and the relative word alone inside the week. */
function seenStr(at: number, now: number): string {
  const days = Math.floor((now - at) / DAY_MS);
  if (days < 7) return relativePast(at, now);
  return `${dateStr(at)} · ${days} days ago`;
}

const ACTIVITY = [
  { value: 'sedentary', label: 'Sedentary' },
  { value: 'light', label: 'Light' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'active', label: 'Active' },
  { value: 'very_active', label: 'Very active' },
];

/* ──────────────────────────────────────────────────────────── about ── */

/**
 * SIX FACTS, ONE EDIT, ONE SAVE.
 *
 * Contact and physical used to be two cards with two Edit buttons; the reference makes them one, so one form saves
 * them in one PATCH (`saveAbout`) — two would race on the version. Weight is not here: a body is measured in an
 * assessment and nowhere else. Height and activity wait for consent; birth day and gender are the business record and
 * are editable before it (V43). The number is how a client on the portal signs in, so it is locked while they are on.
 */
function AboutCard({ client, now, first, voice }: { client: ClientDetailWire; now: number; first: string; voice: Voice }) {
  const consented = hasConsent(client.membershipStatus);
  const onPortal = client.portal.state === 'accepted' || client.portal.state === 'paused';
  const phone10 = client.phone ? client.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') : '';
  const start = () => ({
    name: client.name,
    phone: phone10,
    dob: client.dateOfBirth ?? '',
    gender: client.gender ?? '',
    height: client.heightCm == null ? '' : String(client.heightCm),
    activity: client.activityLevel ?? '',
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const editId = `cfpf-about-${client.id}`;

  /* The server owns these values; a save revalidates the layout, so the boxes follow what came back (adjusted
     during render, React's documented shape, rather than in an effect). */
  const [seen, setSeen] = useState(client.version);
  if (seen !== client.version) {
    setSeen(client.version);
    setDraft(start());
  }

  const was = start();
  const changed = (k: keyof ReturnType<typeof start>) => draft[k] !== was[k];
  const dirty = (Object.keys(was) as (keyof typeof was)[]).some(changed);
  const age = ageFrom(client.dateOfBirth ?? null, now);
  const adultAt = adultCutoff(now);

  function close() {
    setEditing(false);
    queueMicrotask(() => document.getElementById(editId)?.focus());
  }
  function cancel() {
    setDraft(start());
    setError(null);
    close();
  }
  function submit() {
    if (!dirty || pending) return;
    setError(null);
    run(async () => {
      const r = await saveAbout(client.id, client.version, {
        ...(changed('name') ? { name: draft.name } : {}),
        ...(changed('phone') ? { phone: draft.phone } : {}),
        ...(changed('dob') ? { dateOfBirth: draft.dob } : {}),
        ...(changed('gender') ? { gender: draft.gender === '' ? null : draft.gender } : {}),
        ...(consented && changed('height') ? { heightCm: draft.height } : {}),
        ...(consented && changed('activity') ? { activityLevel: draft.activity } : {}),
      });
      if (r.ok) close();
      else setError(r.message ?? 'It did not save. Nothing changed.');
    });
  }

  const set = (k: keyof typeof draft) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const activityLabel = ACTIVITY.find((o) => o.value === client.activityLevel)?.label ?? client.activityLevel;
  const blank = (t = 'Not set') => <span className="cfpf__blank">{t}</span>;

  return (
    <Card
      as="section"
      title={`About ${first}`}
      className="cfpf__about"
      flush={!editing}
      actions={
        editing ? undefined : (
          <Button id={editId} variant="secondary" size="sm" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )
      }
    >
      {editing ? (
        <form
          className="cfpf__form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !pending) {
              e.stopPropagation();
              cancel();
            }
          }}
        >
          <div className="cfpf__fg">
            <TextField
              label="Full name"
              value={draft.name}
              autoFocus
              autoComplete="off"
              maxLength={120}
              disabled={pending}
              onChange={(e) => set('name')(e.target.value)}
            />
            <TextField
              label="Mobile"
              hint={onPortal ? `${voice.Sub} sign${voice.s} in with it, so it can’t change while ${voice.is} on the portal.` : 'Ten digits, no country code.'}
              value={draft.phone}
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={15}
              numeric
              disabled={pending || onPortal}
              onChange={(e) => set('phone')(e.target.value)}
            />
            <div>
              <p className="fld__l" aria-hidden="true">Birthday</p>
              <DateField
                id={`cfpf-dob-${client.id}`}
                label="Birthday"
                block
                value={draft.dob}
                min="1900-01-01"
                max={adultAt}
                openAt={adultAt}
                disabled={pending}
                describedBy={`cfpf-dob-h-${client.id}`}
                onChange={set('dob')}
              />
              <p id={`cfpf-dob-h-${client.id}`} className="fld__h">Clients must be 18 or over.</p>
            </div>
            <Select
              label="Gender"
              value={draft.gender}
              disabled={pending}
              options={[{ value: '', label: 'Not set' }, ...GENDERS]}
              onChange={(e) => set('gender')(e.target.value)}
            />
            <TextField
              label="Height"
              hint={consented ? 'In centimetres.' : `Waits for ${first}’s consent.`}
              value={draft.height}
              inputMode="decimal"
              numeric
              autoComplete="off"
              disabled={pending || !consented}
              onChange={(e) => set('height')(e.target.value)}
            />
            <Select
              label="Activity level"
              hint={consented ? `Outside ${voice.pos} sessions.` : `Waits for ${first}’s consent.`}
              value={draft.activity}
              disabled={pending || !consented}
              options={[{ value: '', label: 'Not set' }, ...ACTIVITY]}
              onChange={(e) => set('activity')(e.target.value)}
            />
          </div>
          <div className="cffm">
            <Button type="submit" variant="primary" loading={pending} disabled={!dirty}>
              Save changes
            </Button>
            <Button variant="ghost" disabled={pending} onClick={cancel}>
              Cancel
            </Button>
          </div>
          {error && (
            <Message tone="err" alert style={{ marginTop: 11 }}>
              {error}
            </Message>
          )}
        </form>
      ) : (
        <dl className="cfpf__facts">
          <div className="cfpf__fact">
            <dt>Full name</dt>
            <dd>{client.name}</dd>
          </div>
          <div className="cfpf__fact">
            <dt>Mobile</dt>
            <dd className="mono">{client.phone ? formatPhone(client.phone) : blank('Not added')}</dd>
          </div>
          <div className="cfpf__fact">
            <dt>Birthday</dt>
            <dd>{client.dateOfBirth ? birthDateStr(client.dateOfBirth) : blank()}</dd>
            {client.dateOfBirth && age !== null && <dd className="cfpf__sub">{age} years old</dd>}
          </div>
          <div className="cfpf__fact">
            <dt>Gender</dt>
            <dd>{genderLabel(client.gender) ?? blank()}</dd>
          </div>
          <div className="cfpf__fact">
            <dt>Height</dt>
            <dd>{!consented ? <ConsentLock /> : client.heightCm == null ? blank() : `${client.heightCm} cm`}</dd>
          </div>
          <div className="cfpf__fact">
            <dt>Activity level</dt>
            <dd>{!consented ? <ConsentLock /> : client.activityLevel == null ? blank() : activityLabel}</dd>
            {consented && client.activityLevel != null && <dd className="cfpf__sub">Outside {voice.pos} sessions</dd>}
          </div>
        </dl>
      )}
    </Card>
  );
}

/* ──────────────────────────────────────────────────────────── notes ── */

/**
 * THE IDEAS ARE QUESTIONS, NOT TEXT. A press puts the question in the box's placeholder and the caret in the box; it
 * never seeds the draft, which would put the product's words inside a note the product has promised not to read.
 * **Nothing here may ever ask for a condition, a medication or an injury.**
 */
function ideasFor(first: string, v: Voice): { chip: string; ask: string }[] {
  return [
    { chip: `How ${v.sub} like${v.s} to train`, ask: `How does ${first} like to train?` },
    { chip: `What ${v.pos} week looks like`, ask: `What does ${v.pos} week actually look like?` },
    { chip: 'Ask next time', ask: 'What should you ask about next time?' },
    { chip: 'Life outside the gym', ask: 'What is changing outside the gym?' },
  ];
}

function NoteItem({
  clientId,
  first,
  voice,
  canShare,
  note,
  busy,
  onBusy,
}: {
  clientId: string;
  first: string;
  voice: Voice;
  canShare: boolean;
  note: ClientNoteWire;
  busy: boolean;
  onBusy: (fn: () => Promise<void>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.body);
  const toast = useToast();
  const edited = note.updatedAt > note.createdAt + 60_000;
  const stamp = edited ? note.updatedAt : note.createdAt;
  const pin = () => onBusy(async () => void (await setNotePinned(clientId, note.id, !note.pinned)));
  const share = () => onBusy(async () => void (await setNoteShared(clientId, note.id, !note.sharedWithClient)));
  const edit = { key: 'edit', label: 'Edit', onSelect: () => setEditing(true) };
  /* Soft, with Undo in the toast: one choice, in the seconds a mis-press is noticed in. */
  const del = {
    key: 'delete',
    label: 'Delete',
    danger: true,
    onSelect: () =>
      onBusy(async () => {
        const r = await deleteNote(clientId, note.id);
        if (!r.ok) return;
        toast.show({
          variant: 'receipt',
          title: 'Note deleted',
          action: { label: 'Undo', onClick: () => void undeleteNote(clientId, note.id) },
        });
      }),
  };
  const save = () =>
    onBusy(async () => {
      await saveNote(clientId, note.id, draft);
      setEditing(false);
    });

  return (
    <li className={`cfpf__n${note.pinned ? ' cfpf__n--pin' : ''}${note.sharedWithClient ? ' cfpf__n--shared' : ''}`}>
      <div className="cfpf__nb">
        <p className="cfpf__nm">
          {dateStr(stamp)}
          {edited && ' · edited'}
          {note.pinned && <b> · Pinned<span className="cfx-l"> to {voice.pos} header</span></b>}
          {note.sharedWithClient && <b className="cfpf__nsh"> · Shared with {first}</b>}
        </p>
        {editing ? (
          <>
            <MarkupField value={draft} onChange={setDraft} onCommit={save} label="Edit this note" />
            <div className="cfpf__nea">
              <Button variant="primary" size="sm" disabled={busy || !draft.trim()} onClick={save}>
                Save
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(note.body);
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <div className="cfpf__nt">
            <Markup value={note.body} />
          </div>
        )}
      </div>
      {!editing && (
        <div className="cfpf__na">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-pressed={note.pinned}
            className="cfpf__nab"
            onClick={pin}
          >
            {note.pinned ? 'Unpin' : 'Pin'}
          </Button>
          {/* Showing is offered while the client can read it; taking it back, whenever it is shown. */}
          {(canShare || note.sharedWithClient) && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              className="cfpf__nab"
              onClick={share}
            >
              {note.sharedWithClient ? 'Stop sharing' : `Share with ${first}`}
            </Button>
          )}
          <RowMenu label="This note" className="cfx-l" items={[edit, del]} />
          {/* On a phone the row is meta, then the note; Pin and Share move into the menu. */}
          <RowMenu
            label="This note"
            className="cfx-s"
            items={[
              { key: 'pin', label: note.pinned ? 'Unpin from header' : 'Pin to header', onSelect: pin },
              ...((canShare || note.sharedWithClient)
                ? [{ key: 'share', label: note.sharedWithClient ? 'Stop sharing' : `Share with ${first}`, onSelect: share }]
                : []),
              edit,
              del,
            ]}
          />
        </div>
      )}
    </li>
  );
}

function NotesCard({
  client,
  notes,
  first,
  voice,
}: {
  client: ClientDetailWire;
  notes: ClientNoteWire[];
  first: string;
  voice: Voice;
}) {
  const [asked, setAsked] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pinNew, setPinNew] = useState(false);
  const [shareNew, setShareNew] = useState(false);
  /* Minted with the composer and kept until the save lands, so a retry answers the note the first press made. */
  const [noteId, setNoteId] = useState(() => newId());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const consented = hasConsent(client.membershipStatus);
  const canShare = client.portal.state === 'accepted' || client.portal.state === 'paused';

  /* Pinned first, then newest: the header strip's contents at the top of the list that owns them. */
  const ordered = [...notes].sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.createdAt - a.createdAt));

  function run(fn: () => Promise<void>) {
    setError(null);
    start(async () => {
      await fn();
    });
  }

  function ask(q: string) {
    setAsked(q);
    queueMicrotask(() => document.querySelector<HTMLElement>('.cfpf__compose [role="textbox"]')?.focus());
  }

  function submit() {
    if (!draft.trim() || pending) return;
    setError(null);
    start(async () => {
      const r = await addNote(client.id, noteId, draft, pinNew, canShare && shareNew);
      if (r.ok) {
        setNoteId(newId());
        setDraft('');
        setPinNew(false);
        setShareNew(false);
        setAsked(null);
      } else setError(r.message ?? 'It did not save.');
    });
  }

  const count = notes.length === 0 ? '' : ` · ${notes.length === 1 ? '1 note' : `${notes.length} notes`}`;
  const shareable = canShare || notes.some((n) => n.sharedWithClient);
  const promise = shareable
    ? <>Private<span className="cfx-l"> to you</span> unless you share one</>
    : 'Only you can read these';

  return (
    <Card
      as="section"
      title="Your notes"
      aside={<span className="small ink3">{consented ? promise : 'Opens after consent'}{count}</span>}
      className={`cfpf__notes${pending ? ' cfpf__notes--busy' : ''}`}
      flush
    >
      {!consented ? (
        /* Notes wait for consent (22 Nov 2026): in practice they hold health details. */
        <EmptyState
          kind="first-run"
          className="cfpf__locked"
          icon={<Lock size={22} />}
          title={`Notes open when ${first} accepts`}
          body={`Notes often end up holding health details, so they wait for ${first}’s consent. Once ${voice.sub} accept${voice.s} the invite, everything you write here stays private until you choose to show it.`}
        />
      ) : (
        <div className="cfpf__compose">
          <MarkupField
            value={draft}
            onChange={setDraft}
            onCommit={submit}
            hideLabel
            placeholder={asked ?? `Something worth remembering about ${first}…`}
            label={`A note about ${client.name}`}
          />
          <div className="cfpf__ideas">
            <span className="cfpf__il">Ideas:</span>
            {ideasFor(first, voice).map((i) => (
              <button
                key={i.chip}
                type="button"
                className={`cfpf__idea${asked === i.ask ? ' cfpf__idea--on' : ''}`}
                aria-pressed={asked === i.ask}
                onClick={() => ask(i.ask)}
              >
                + {i.chip}
              </button>
            ))}
          </div>
          <div className="cfpf__cbar">
            {/* Pin and share are offered at write time once there is something to pin: the note a trainer most wants
                in the header is usually the one they are typing. Share is OFF by default and only for a client who
                can read it. */}
            {draft.trim() && (
              <div className="cfpf__copts">
                <Checkbox label={`Pin to ${voice.pos} header`} checked={pinNew} onChange={(e) => setPinNew(e.target.checked)} />
                {canShare && (
                  <Checkbox label={`Show ${first}`} checked={shareNew} onChange={(e) => setShareNew(e.target.checked)} />
                )}
              </div>
            )}
            <Button variant="secondary" size="sm" disabled={pending || !draft.trim()} loading={pending && !!draft.trim()} onClick={submit}>
              Save note
            </Button>
          </div>
          {error && (
            <Message tone="err" alert style={{ marginTop: 9 }}>
              {error}
            </Message>
          )}
        </div>
      )}

      {consented && ordered.length > 0 && (
        <ul className="cfpf__nl" aria-label={`Notes about ${first}`}>
          {ordered.map((note) => (
            <NoteItem
              key={note.id}
              clientId={client.id}
              first={first}
              voice={voice}
              canShare={canShare}
              note={note}
              busy={pending}
              onBusy={run}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────── portal ── */

const ACCESS: Record<PortalWire['state'], { label: string; tone: TagTone; hint: string }> = {
  not_invited: { label: 'Not invited', tone: 'neutral', hint: 'Can’t see the plan yet.' },
  invited: { label: 'Invited', tone: 'info', hint: 'Waiting for the link to be opened.' },
  expired: { label: 'Expired', tone: 'warn', hint: 'The link ran out. Send a new one.' },
  declined: { label: 'Declined', tone: 'warn', hint: 'You can invite again.' },
  accepted: { label: 'Active', tone: 'ok', hint: '' },
  paused: { label: 'Paused', tone: 'warn', hint: 'Paused while the plan is.' },
  removed: { label: 'Removed', tone: 'neutral', hint: 'No longer has access.' },
};

const SKIPPED: Record<string, string> = {
  trainer_off: 'Reminders were off in your settings.',
  client_opt_out: 'They turned reminders off.',
  client_excluded: 'You excluded them.',
  no_opt_in: 'They haven’t agreed to WhatsApp messages yet.',
  session_changed: 'The session had moved.',
  window_passed: 'It was too late to send.',
};

function reminderNote(r: NonNullable<PortalWire['recentReminders']>[number] | undefined, now: number): string | undefined {
  if (!r) return 'None sent yet.';
  if (r.status === 'skipped') return `Last: skipped. ${SKIPPED[r.skipReason ?? ''] ?? ''}`.trim();
  if (r.status === 'failed') return 'The last one failed to send.';
  if (r.status === 'queued') return 'One is queued.';
  return r.sentAt ? `Last sent ${relativePast(r.sentAt, now)}.` : undefined;
}

function PortalCard({
  client,
  now,
  first,
  voice,
  owed,
}: {
  client: ClientDetailWire;
  now: number;
  first: string;
  voice: Voice;
  owed: number;
}) {
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<InviteCreatedWire | null>(null);
  const [working, setWorking] = useState<'invite' | 'withdraw' | 'prefs' | null>(null);
  const [pending, start] = useTransition();
  const portal = client.portal;
  const info = ACCESS[portal.state] ?? { label: portal.state, tone: 'neutral' as TagTone, hint: '' };
  const live = portal.state === 'invited' || portal.state === 'expired';
  const onPortal = portal.state === 'accepted' || portal.state === 'paused';
  const canInvite = client.status !== 'archived' && (live || portal.state === 'not_invited' || portal.state === 'declined');
  const shows = portal.showMoney ?? true;
  const following = portal.showMoneyOverride == null;
  const stale = portal.lastSeenAt != null && now - portal.lastSeenAt > 14 * DAY_MS;

  function run(kind: 'invite' | 'withdraw' | 'prefs', work: () => Promise<{ ok: boolean; message?: string }>) {
    setError(null);
    setWorking(kind);
    start(async () => {
      const r = await work();
      setWorking(null);
      if (!r.ok) setError(r.message ?? 'That did not save. Nothing changed.');
    });
  }

  function invite() {
    setError(null);
    setWorking('invite');
    start(async () => {
      const r = await inviteClient(client.id);
      setWorking(null);
      if (r.ok) setCreated(r.invite);
      else setError(r.message);
    });
  }

  /* A client on the portal signs in on the ordinary login page with their own number; the link is that page.
     Drafted in a wa.me chat from the trainer's own number — the trainer reads it and presses send. */
  function resend() {
    const text = `Hi ${first}, here is your training portal again: ${window.location.origin}/sign-in\nSign in with this number.`;
    const url = whatsappUrl(client.phone, text);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }

  const moneyNote = !shows
    ? `Hidden from ${voice.obj}`
    : owed > 0
    ? `${voice.Sub} see${voice.s} the ${rupees(owed)} balance`
    : `${voice.Sub} see${voice.s} a balance when one is owed`;

  return (
    <Card
      as="section"
      title={`${voice.Pos} client portal`}
      aside={<Tag tone={info.tone}>{info.label}</Tag>}
      className="cfpf__portal"
      flush
    >
      <dl className="cfpf__rows">
        {!onPortal && (
          <div className="cfpf__row">
            <dt>Status</dt>
            <dd>{canInvite && !client.phone ? 'Add a number first.' : info.hint}</dd>
          </div>
        )}
        {onPortal && (
          <>
            <div className="cfpf__row">
              <dt>Signs in with</dt>
              <dd>{voice.pos} mobile<span className="cfx-l"> number</span></dd>
            </div>
            <div className="cfpf__row">
              <dt>Last opened</dt>
              <dd className={stale ? 'cfpf__warn' : undefined}>
                {portal.lastSeenAt ? seenStr(portal.lastSeenAt, now) : <span className="cfpf__blank">Not yet</span>}
              </dd>
            </div>
            {portal.lastSelfRunAt && (
              <div className="cfpf__row">
                <dt>Last workout alone</dt>
                <dd>{seenStr(portal.lastSelfRunAt, now)}</dd>
              </div>
            )}
            {/* Hidden while nothing sends reminders (lib/launch.ts). */}
            {SESSION_REMINDERS_SENDING && (
              <div className="cfpf__row cfpf__row--sw">
                <dt>
                  Session reminders
                  <span className="cfpf__sub">{reminderNote(portal.recentReminders?.[0], now)}</span>
                </dt>
                <dd>
                  <Switch
                    label={`Send ${first} session reminders on WhatsApp`}
                    checked={!portal.remindersExcluded}
                    disabled={pending}
                    onChange={(next) => run('prefs', () => savePortalPrefs(client.id, client.version, { remindersExcluded: !next }))}
                  />
                </dd>
              </div>
            )}
            <div className="cfpf__row cfpf__row--sw">
              <dt>
                Show what {voice.sub} owe{voice.s}
                <span className="cfpf__sub">
                  {moneyNote}
                  {following ? (
                    ' · your setting'
                  ) : (
                    <>
                      {' · '}
                      <button
                        type="button"
                        className="cfpf__lk"
                        disabled={pending}
                        onClick={() => run('prefs', () => savePortalPrefs(client.id, client.version, { portalShowMoney: null }))}
                      >
                        Use my setting
                      </button>
                    </>
                  )}
                </span>
              </dt>
              <dd>
                <Switch
                  label={`Show ${first} what ${voice.sub} owe${voice.s}`}
                  checked={shows}
                  disabled={pending}
                  onChange={(next) => run('prefs', () => savePortalPrefs(client.id, client.version, { portalShowMoney: next }))}
                />
              </dd>
            </div>
          </>
        )}
      </dl>

      {(portal.state === 'accepted' && client.phone) || canInvite ? (
        <div className="cfpf__pa">
          {portal.state === 'accepted' && client.phone && (
            <Button variant="secondary" wide onClick={resend}>
              <span className="cfx-l">Resend portal link on WhatsApp</span><span className="cfx-s">Resend portal link</span>
            </Button>
          )}
          {canInvite && (
            <>
              <Button
                variant="secondary"
                wide
                loading={working === 'invite'}
                disabled={!client.phone || (pending && working !== 'invite')}
                onClick={invite}
              >
                {live ? 'Send the invite again' : `Invite ${first} to the portal`}
              </Button>
              {live && portal.inviteId && (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={working === 'withdraw'}
                  disabled={pending && working !== 'withdraw'}
                  onClick={() => run('withdraw', () => revokeInvite(portal.inviteId!, client.id))}
                >
                  Withdraw the invite
                </Button>
              )}
            </>
          )}
        </div>
      ) : null}

      {error && (
        <Message tone="err" alert style={{ margin: '0 var(--w-cardpad,16px) 14px' }}>
          {error}
        </Message>
      )}
      {created && client.phone && (
        <InviteSheet
          clientId={client.id}
          clientName={client.name}
          phone={client.phone}
          draft={created.draft}
          link={created.link}
          onClose={() => setCreated(null)}
        />
      )}
    </Card>
  );
}

/* ───────────────────────────────────────────── pause, archive, delete ── */

/**
 * THREE ROWS, IN ORDER OF HOW FAR BACK EACH ONE COMES.
 *
 * Pause and archive are reversible and keep their in-place forms (a back-on date; a reason and a note). Delete is the
 * erasure (`erase_client()`) and only offered once archived — the server refuses it before (`409 CLIENT_NOT_ARCHIVED`)
 * — and then asks for the name typed back. Its title is the one red word on the tab.
 */
function LifeCard({ client, first, voice }: { client: ClientDetailWire; first: string; voice: Voice }) {
  const [action, setAction] = useState<null | 'pause' | 'archive' | 'delete'>(null);
  /* From the lead when it already said why (P-1): "Not interested" archives as not interested, not "Reached their goal". */
  const [reason, setReason] = useState<ArchiveReason>(() => defaultArchiveReason(client.status, client.lead, 'goal_reached'));
  const [note, setNote] = useState('');
  const [backOn, setBackOn] = useState('');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const paused = client.status === 'paused';
  const archived = client.status === 'archived';
  const matches = typed.trim().toLowerCase() === client.name.trim().toLowerCase();

  function write(fn: () => Promise<StatusWriteResult>, then?: () => void) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setAction(null);
        then?.();
      } else setError(r.message ?? 'That did not save. Nothing changed.');
    });
  }
  const back = (id: string) => {
    setAction(null);
    setTyped('');
    queueMicrotask(() => document.getElementById(id)?.focus());
  };
  const pid = `cfpf-pause-${client.id}`;
  const aid = `cfpf-archive-${client.id}`;
  const did = `cfpf-delete-${client.id}`;

  return (
    <Card as="section" title="Pause, archive or delete" className="cfpf__life" flush>
      <ul className="cfpf__ll">
        {!archived && (
          <li className="cfpf__lr">
            <div className="cfpf__lt">
              <b>{paused ? 'Resume' : 'Pause'}<span className="cfx-l"> {first}</span></b>
              <p>
                {paused ? (
                  `${first} is paused. Resuming books ${voice.pos} week again.`
                ) : (
                  <>
                    <span className="cfx-l">Freezes {voice.pos} packs and cancels booked sessions while {voice.is} away. Nothing is lost.</span>
                    <span className="cfx-s">Freezes packs, cancels bookings</span>
                  </>
                )}
              </p>
              {action === 'pause' && (
                <div className="cfpf__lf">
                  <DateField label="Back on (optional)" value={backOn} disabled={pending} onChange={setBackOn} />
                  <Button variant="primary" loading={pending} onClick={() => write(() => pauseClient(client.id, backOn || null))}>
                    Pause {first}
                  </Button>
                  <Button variant="ghost" disabled={pending} onClick={() => back(pid)}>
                    Not now
                  </Button>
                </div>
              )}
            </div>
            {action !== 'pause' && (
              <Button
                id={pid}
                variant="secondary"
                size="sm"
                loading={pending && paused}
                disabled={pending}
                onClick={() => (paused ? write(() => resumeClient(client.id)) : setAction('pause'))}
              >
                {paused ? 'Resume' : 'Pause'}
              </Button>
            )}
          </li>
        )}

        <li className="cfpf__lr">
          <div className="cfpf__lt">
            <b>{archived ? 'Unarchive' : 'Archive'}<span className="cfx-l"> {first}</span></b>
            <p>
              {archived
                ? `Puts ${voice.obj} back on your client list. ${voice.Pos} kept week is booked again.`
                : (
                  <>
                    <span className="cfx-l">Takes {voice.obj} off your client list. You can bring {voice.obj} back any time.</span>
                    <span className="cfx-s">Off your list, can come back</span>
                  </>
                )}
            </p>
            {action === 'archive' && (
              <div className="cfpf__lf">
                <Select
                  label="Why"
                  hideLabel
                  autoFocus
                  value={reason}
                  disabled={pending}
                  options={ARCHIVE_REASONS.map(([value, label]) => ({ value, label }))}
                  onChange={(e) => setReason(e.target.value as ArchiveReason)}
                />
                <TextField
                  label="Note"
                  hideLabel
                  placeholder="Note (optional)"
                  value={note}
                  maxLength={200}
                  disabled={pending}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Button
                  variant="primary"
                  loading={pending}
                  onClick={() => write(() => archiveClient(client.id, reason, note), () => router.push('/clients'))}
                >
                  Archive {first}
                </Button>
                <Button variant="ghost" disabled={pending} onClick={() => back(aid)}>
                  Keep {voice.obj}
                </Button>
              </div>
            )}
          </div>
          {action !== 'archive' && (
            <Button
              id={aid}
              variant="secondary"
              size="sm"
              loading={pending && archived}
              disabled={pending}
              onClick={() => (archived ? write(() => unarchiveClient(client.id)) : setAction('archive'))}
            >
              {archived ? 'Unarchive' : 'Archive'}
            </Button>
          )}
        </li>

        <li className="cfpf__lr">
          <div className="cfpf__lt">
            <b className="cfpf__danger">Delete<span className="cfx-l"> {first}</span></b>
            <p>
              {archived
                ? `Erases ${voice.pos} details and name, programs, assessments, notes, messages and schedule for good. Payments and packs stay in your books as amounts and dates only, shown as “Deleted client”, because tax records have to be kept. This cannot be undone.`
                : (
                  <>
                    <span className="cfx-l">Erases everything about {voice.obj} for good. Archive {voice.obj} first, then delete here.</span>
                    <span className="cfx-s">Archive {voice.obj} first. Deleting is for good.</span>
                  </>
                )}
            </p>
            {action === 'delete' && (
              <div className="cfpf__lf" role="group" aria-label={`Confirm deleting ${client.name}`}>
                <TextField
                  label={`Type "${client.name}" to confirm`}
                  hideLabel
                  placeholder={`Type "${client.name}" to confirm`}
                  autoFocus
                  autoComplete="off"
                  value={typed}
                  disabled={pending}
                  width={260}
                  onChange={(e) => setTyped(e.target.value)}
                />
                <Button
                  variant="danger"
                  loading={pending}
                  disabled={!matches}
                  onClick={() => write(() => deleteClient(client.id, typed.trim()), () => router.push('/clients'))}
                >
                  Delete {first}
                </Button>
                <Button variant="ghost" disabled={pending} onClick={() => back(did)}>
                  Keep {voice.obj}
                </Button>
              </div>
            )}
          </div>
          {action !== 'delete' && (
            <Button id={did} variant={archived ? 'danger' : 'secondary'} size="sm" disabled={!archived || pending} onClick={() => setAction('delete')}>
              Delete
            </Button>
          )}
        </li>
      </ul>
      {error && (
        <Message tone="err" alert style={{ margin: '0 var(--w-cardpad,16px) 14px' }}>
          {error}
        </Message>
      )}
    </Card>
  );
}

/* ──────────────────────────────────────────────────────────── the tab ── */

export function PersonalTab({
  client,
  now,
  notes,
  messages,
  owed = 0,
}: {
  client: ClientDetailWire;
  now: number;
  notes: ClientNoteWire[];
  /** The newest lines to this client; read only for a client who is on the portal. */
  messages: ClientMessageWire[];
  /** What the client owes across packs, for the portal card's *what they see* line. */
  owed?: number;
}) {
  const first = client.name.split(' ')[0];
  const voice = voiceOf(client.gender);
  const consented = hasConsent(client.membershipStatus);
  const onPortal = client.portal.state === 'accepted' || client.portal.state === 'paused';

  return (
    <div className="cfpf">
      {!consented && (
        <ConsentBanner
          clientId={client.id}
          clientName={client.name}
          phone={client.phone}
          membership={client.membershipStatus}
          locked={['height', 'activity level', 'notes']}
          open={['birth day, gender', 'contact details']}
        />
      )}
      <div className="cfpf__main">
        <AboutCard client={client} now={now} first={first} voice={voice} />
        <NotesCard client={client} notes={notes} first={first} voice={voice} />
      </div>
      <div className="cfpf__side">
        <PortalCard client={client} now={now} first={first} voice={voice} owed={owed} />
        {onPortal && <MessagesCard clientId={client.id} first={first} voice={voice} messages={messages} now={now} />}
      </div>
      <LifeCard client={client} first={first} voice={voice} />
    </div>
  );
}
