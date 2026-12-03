
import { hasConsent } from '@/lib/clients/setup';
import { avatarToken, initials } from '@/lib/today/time';
import type { ClientDetailWire, ClientPackageWire } from '@/lib/clients/client-api';
import { currentPack, packBalance } from '@/lib/clients/packs';
import { packBand } from '@/lib/today/deck';
import { fileStatus } from '@/lib/clients/file-status';
import { TAG_LABEL, TAG_TONE } from '@/lib/clients/roster';

import { CalendarIcon, MessageIcon, PhoneIcon, dateStr } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Crumbs } from '@/web-components/ui/Crumbs';
import { RowMenu } from '@/web-components/ui/RowMenu';

/**
 * THE FILE'S HEADER.
 *
 * Who they are, how to reach them in one tap, and the two numbers a trainer
 * opens a client file to find out.
 *
 * ── WHATSAPP HERE IS A CONVERSATION, NOT A NUDGE ────────────────────────────
 *
 * `POST /v1/clients/{id}/nudge` renders a message, writes a `nudge_log` row and
 * hands back a `wa.me` link — and the phone computes a once-per-client-per-7-days
 * cooldown from that table (`app/src/nudges/rules.ts`). So routing this button
 * through it would spend a trainer's weekly reminder on "are we on for Tuesday",
 * and the real overdue-payment reminder three days later would be silently
 * capped. This is a plain `wa.me` link that logs nothing. The money book's
 * *Remind* is the one that nudges, and it should stay the only one.
 *
 * ── AND THE NUMBER IS WRITTEN OUT, NOT JUST LINKED ──────────────────────────
 *
 * `+91 98765 43210` in the sub-line, because a trainer on a gym desktop reads it
 * off the screen and dials it on the phone in their hand at least as often as
 * they click it.
 */

/** `9876543210` → `98765 43210`. Anything that is not ten digits is left alone. */
/** E.164 on the wire (`+919876500003`); the ten digits a trainer reads, split 5 · 5. */
export function prettyPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  return digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : phone;
}

/** What `wa.me` and `tel:` want: country code, no punctuation. */
export function dialable(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;   // E.164 already carries the 91
}

const STATUS_LABEL: Record<string, string> = {
  active: 'Active',
  paused: 'Paused',
  invited: 'Invited',
  archived: 'Archived',
};

const STATUS_TAG: Record<string, string> = {
  active: 'tag--ok',
  invited: 'tag--info',
  paused: 'tag--warn',
  archived: '',
};

/**
 * ── 2 DEC 2026: NO FIGURES IN THE HEADER ANY MORE ───────────────────────────
 *
 * The two plates (*6/12 sessions left*, *₹3,000 overdue*) left with the header revamp: the money is a badge
 * on the Payments tab on every tab, and the Overview's pack card and needs list carry both at depth. What is
 * left here is the verbs. The measurement below is why they still render twice.
 *
 * ── AND ON A PHONE THE FIGURES AND THE VERBS LEAVE THE PINNED HEADER ────────
 *
 * MEASURED at 390×844. `.ph` is `flex:0 0 auto` outside `.body`'s scroller, so
 * everything in it is pinned at every scroll position — which is right for the
 * name and the tab strip and wrong for the rest of what was in it:
 *
 *     .ph on /clients/:id                348px
 *     first content pixel                y=394
 *     what the trainer is left with      397px — 47% of the screen
 *
 * Against `/today`'s y=46 and `/settings`' y=135, this one screen had decided it
 * needed a third of the app to itself, permanently. The back link, the name with
 * its two tags and the tabs are ~150px and are the part that has to survive a
 * scroll: they are WHERE AM I and WHERE CAN I GO. The two figures, the four
 * verbs and the pin hint are things a trainer reads ONCE on arrival and then
 * scrolls past — so they go into the scroller and take their 200px with them.
 *
 * THE DESK IS UNTOUCHED, and that is what forces the shape of this. On a 1440px
 * header the figures and the verbs share ONE flex row with the avatar and the
 * name (`.ph__row`), so they cannot simply be moved out of it without redrawing
 * the desktop header. Instead this block is rendered TWICE — once inside
 * `.ph__row` where the desk wants it, once as the first child of `.body` where
 * the phone wants it — and `.cfd--desk` / `.cfd--phone` `display:none` the copy
 * that is not this width's. That is `Programs.tsx`'s own call for the shelf and
 * its switcher, made here for the same reason and with the same cost: the losing
 * copy leaves the accessibility tree with its buttons, so nothing is announced
 * or tab-stopped twice.
 */
/**
 * The header's pack verb, or null when the pack asks for nothing (2 Dec 2026). A healthy pack draws no verb —
 * *Add sessions* on every file was a button for a question nobody had — and a single session's own sale is
 * never a pack. Exported because `NeedsCard` must know whether the header holds the screen's lime.
 */
export function headerPackVerb(
  client: ClientDetailWire,
  packages: ClientPackageWire[],
  now: number,
): { label: string; href: string } | null {
  const balance = packBalance(packages);
  const left = balance.left;
  const pack = currentPack(packages);
  const daysToEnd = pack?.endDate ? Math.floor((new Date(pack.endDate).getTime() - now) / 86_400_000) : null;
  const ending = pack !== null && left !== null && packBand(left, daysToEnd) !== null;
  const lastEnded = !pack && packages.some((p) => !p.sessionId);
  const prospect = (client.status ?? '').toLowerCase() === 'prospect';
  if (ending || lastEnded) return { label: 'Renew pack', href: `/clients/${client.id}/payments?renew=1` };
  if (balance.count === 0 && (client.status === 'active' || prospect)) {
    return { label: 'Sell a pack', href: `/clients/${client.id}/payments` };
  }
  return null;
}

export function HeaderDetail({
  client,
  packages,
  now,
}: {
  client: ClientDetailWire;
  /** The client's current packs (L5 `scope=current`), amountDue computed on the server. */
  packages: ClientPackageWire[];
  /** The server's instant, so *late* is read against the same clock the card uses. */
  now: number;
}) {
  const phone = client.phone ? dialable(client.phone) : null;
  /* A PROSPECT WITH NOTHING BOUGHT AND NOTHING OWED (23 Nov 2026): the two figures read *— No pack* and
     *₹0 Pending*, two slots saying nothing on the screen a trainer opens to turn them into a client, and the
     Overview's checklist already says *Sell a pack*. Drawn again the moment there is a pack or money. */
  const prospect = (client.status ?? '').toLowerCase() === 'prospect';
  /* …and no Report until there is a session to report on: a prospect's card is refused as too thin anyway. */
  const report = !(prospect && client.stats.sessionsDone === 0);

  /* THE PACK VERB, only when the pack asks for one — and LIME, as the reference draws it (2 Dec 2026, owner's
     call). It is the screen's one lime: while it shows, the Overview's first job takes the ink plate instead
     (`NeedsCard` asks `headerPackVerb` the same question). */
  const packVerb = headerPackVerb(client, packages, now);

  return (
    <div className="ph__acts">
      {/* Icon-only, because these two are the pair a trainer already knows by shape. Both carry their label to
          the accessibility tree. WhatsApp here is a conversation, not a nudge — see the note at the top. */}
      <a
        className="btn btn--secondary btn--icon"
        href={phone ? `https://wa.me/${phone}` : undefined}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled={phone ? undefined : true}
        title={phone ? `WhatsApp ${client.name}` : 'No number on file'}
        aria-label={phone ? `WhatsApp ${client.name}` : 'No number on file'}
      >
        <MessageIcon />
      </a>
      <a
        className="btn btn--secondary btn--icon"
        href={phone ? `tel:+${phone}` : undefined}
        aria-disabled={phone ? undefined : true}
        title={phone ? `Call ${client.name}` : 'No number on file'}
        aria-label={phone ? `Call ${client.name}` : 'No number on file'}
      >
        <PhoneIcon />
      </a>
      <Button href={`/schedule?new=1&client=${client.id}`} variant="secondary">
        <CalendarIcon />
        Book
      </Button>
      {packVerb && (
        <Button href={packVerb.href} variant="primary">
          {packVerb.label}
        </Button>
      )}
      {/* The rest of the file's verbs live behind ⋯, as the reference has them: the client's progress card
          (locked before consent — the page it opens explains and carries the invite) and the profile. */}
      <RowMenu
        label={client.name}
        className="btn btn--secondary btn--icon"
        items={[
          ...(report
            ? [{
                key: 'report',
                label: hasConsent(client.membershipStatus) ? 'Progress report' : 'Progress report · after consent',
                href: `/clients/${client.id}/report`,
              }]
            : []),
          { key: 'profile', label: 'Profile and notes', href: `/clients/${client.id}/information` },
          { key: 'payments', label: 'Payments', href: `/clients/${client.id}/payments` },
        ]}
      />
    </div>
  );
}

/**
 * The two tags beside a client's name — the roster's verdict (*Lapsed*, *At risk*) and how they train — read once
 * for the desk header and the phone's (`MobileHeader`), so the two can never name the same person differently.
 */
export function fileTags(client: ClientDetailWire, packages: ClientPackageWire[], now: number) {
  const derived = fileStatus(client, packages, now);
  const mode = client.schedule.deliveryMode;
  return {
    statusLabel: derived ? TAG_LABEL[derived.tag] : (STATUS_LABEL[client.status] ?? client.status),
    statusTag: derived ? TAG_TONE[derived.tag] : (STATUS_TAG[client.status] ?? ''),
    modeLabel:
      mode === 'floor' ? 'In Person' : mode === 'remote' ? 'Online' : mode === 'home_visit' ? 'Home visit' : null,
    modeTag: mode === 'floor' ? 'tag--floor' : 'tag--remote',
  };
}

export function Header({
  client,
  packages,
  now,
}: {
  client: ClientDetailWire;
  packages: ClientPackageWire[];
  now: number;
}) {
  const sessionCount = client.stats.sessionsDone;
  /* The money and the pack count moved to `HeaderDetail` with the figures that
     draw them — this half of the header is identity only. */
  /* THE ROSTER'S VERDICT, not the membership status. The roster says *At risk* and why;
     this used to say a green *Active* for the same person. `fileStatus` is the roster's
     own derivation, and an archived client (which has none) keeps the plain status word. */
  const { statusLabel, statusTag, modeLabel, modeTag } = fileTags(client, packages, now);

  return (
    <>
      {/* THE WAY BACK UP, AS A BREADCRUMB (2 Dec 2026). The desk's top bar stopped drawing its crumb with the
          sidebar revamp, so the file says *Clients / {name}* itself, the console screens' pattern. Not on a
          phone: below 900 the bar's title is already the link back to the roster (`.cfback` hides it there). */}
      <div className="cfback">
        <Crumbs items={[{ label: 'Clients', href: '/clients' }, { label: client.name }]} />
      </div>

      <div className="ph__row" style={{ alignItems: 'center' }}>
        <span
          className="av av--lg"
          style={{ background: avatarToken(client.id), flexShrink: 0 }}
          aria-hidden="true"
        >
          {initials(client.name)}
        </span>

        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="ph__t">
            {client.name}
            <span className={`tag ${statusTag}`} style={{ marginLeft: 10, verticalAlign: 'middle' }}>
              {statusLabel}
            </span>
            {modeLabel && (
              <span className={`tag ${modeTag}`} style={{ marginLeft: 6, verticalAlign: 'middle' }}>
                {modeLabel}
              </span>
            )}
          </h1>
          <p className="ph__sub">
            {client.phone && `+91 ${prettyPhone(client.phone)} · `}
            {/* The tenure is the one fragment here that is never acted on, and on
                a phone it is what pushes this line to two — 390px leaves the sub
                ~300px and the three fragments want ~340. The number is dialled and
                the session count is checked; *joined 4 Feb* is read once, on a tab
                that is one tap away. So the desk keeps it and the phone drops it,
                and the row loses the 12px the second line cost. */}
            {/* *Joined* is the trainer's word for a client who said yes (review, 26 Nov 2026):
                a prospect or anyone yet to accept their invite was only *added*. Joined is
                dated by the acceptance, added by the row. Paused had accepted, so it joined. */}
            <span className="cfjoin">
              {hasConsent(client.membershipStatus)
                ? `joined ${dateStr(client.portal?.acceptedAt ?? client.createdAt)}`
                : `added ${dateStr(client.createdAt)}`}
              {' · '}
            </span>
            {sessionCount} session{sessionCount === 1 ? '' : 's'} logged
          </p>
        </div>

        {/* THE DESK'S COPY, and it stays inside `.ph__row` because that row is
            the desktop header: avatar, name, figures, verbs, one line. The
            phone's copy is mounted by `ClientFile` as the first child of the
            scroller — `HeaderDetail`'s own block argues the split. */}
        <div className="cfd cfd--desk">
          <HeaderDetail
            client={client}
            packages={packages}
            now={now}
          />
        </div>
      </div>
    </>
  );
}
