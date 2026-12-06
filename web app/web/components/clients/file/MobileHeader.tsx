'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { ClientDetailWire, ClientPackageWire } from '@/lib/clients/client-api';
import { hasConsent } from '@/lib/clients/setup';
import { avatarToken, initials, rupees } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { RowMenu } from '@/web-components/ui/RowMenu';

import { dialable, fileTags, headerPackVerb, prettyPhone } from './Header';
import { CalendarIcon, MessageIcon, PhoneIcon, dateStr, num } from './shared';

/**
 * THE CLIENT FILE'S HEADER ON A PHONE (2 Dec 2026, from the mobile reference).
 *
 * The desk header is chrome: `.ph`, pinned above the scroller. On a phone that cost half the screen at every
 * scroll position, which the old split answered by moving the verbs into the scroller and keeping the name and
 * the tabs pinned. The reference answers it the way a phone app does, and this is that:
 *
 * 1. The WHOLE header scrolls — name and tags, the meta line, three tiles (Message · Call · Book), the lime pack
 *    verb full width, the pinned note — so a trainer who opens the file reads all of it once.
 * 2. The tabs follow it and STICK to the top when it has gone.
 * 3. At that moment a compact bar fades in above the tabs: a small avatar, the name, the status with the money
 *    that matters (*Lapsed · ₹3,000 overdue*), and the three verbs as icons — *who is this, and can I reach them*
 *    without scrolling back up.
 *
 * The bar's height is reserved in the flow from the start (the sticky block carries a negative top margin equal
 * to it, and the bar is invisible and inert until it sticks), so nothing below jumps when it appears.
 * `.ph` is hidden on a phone (`.ph--cf`), so this is the only header there, with the only `<h1>`.
 */
export function MobileHeader({
  client,
  packages,
  now,
  pinned,
  tabs,
}: {
  client: ClientDetailWire;
  packages: ClientPackageWire[];
  now: number;
  pinned: ReactNode;
  tabs: ReactNode;
}) {
  const sentinel = useRef<HTMLSpanElement>(null);
  const stick = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  /* STUCK = the sticky block has reached the top of the scroller. Its natural top is the sentinel's minus the
     bar's height (the negative margin), so it sticks once the sentinel is within one bar of the scroller's top.
     A scroll listener, not an IntersectionObserver, because the threshold moves with the bar's height and a
     rAF-throttled read of two rects is cheaper than re-creating an observer per resize. */
  useEffect(() => {
    const mark = sentinel.current;
    const scroller = mark?.closest('.body');
    if (!mark || !scroller) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const bar = stick.current?.firstElementChild?.getBoundingClientRect().height ?? 56;
      setStuck(mark.getBoundingClientRect().top <= scroller.getBoundingClientRect().top + bar + 1);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const { statusLabel, statusTag, modeLabel, modeTag } = fileTags(client, packages, now);
  const packVerb = headerPackVerb(client, packages, now);
  const phone = client.phone ? dialable(client.phone) : null;
  const sessions = client.stats.sessionsDone;
  const prospect = (client.status ?? '').toLowerCase() === 'prospect';
  const report = !(prospect && sessions === 0);

  /* The compact bar's second line: the status, and the money when there is some — red once late, amber before,
     the colours the Payments tab's badge uses. */
  const owed = packages.reduce((sum, p) => sum + num(p.amountDue), 0);
  /* By calendar DAY (29 Nov 2026): `new Date('2026-11-29')` is midnight UTC, 05:30 in India, so from then on the due
     date itself read *Overdue* while the card said "due today". Due today is not late. */
  const today = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const late = packages.some((p) => num(p.amountDue) > 0 && p.dueDate !== null && p.dueDate.slice(0, 10) < today);
  const line = owed > 0 ? `${statusLabel} · ${rupees(owed)} ${late ? 'overdue' : 'owed'}` : statusLabel;

  const wa = phone ? `https://wa.me/${phone}` : undefined;
  const tel = phone ? `tel:+${phone}` : undefined;
  const book = `/schedule?new=1&client=${client.id}`;

  return (
    <>
      <div className="cfm">
        <div className="cfm__id">
          <span className="av av--lg cfm__av" style={{ background: avatarToken(client.id) }} aria-hidden="true">
            {initials(client.name)}
          </span>
          <div className="cfm__who">
            <h1 className="cfm__n">{client.name}</h1>
            <div className="cfm__tags">
              <span className={`tag ${statusTag}`}>{statusLabel}</span>
              {modeLabel && <span className={`tag ${modeTag}`}>{modeLabel}</span>}
            </div>
          </div>
          <RowMenu
            label={client.name}
            className="btn btn--ghost btn--icon cfm__more"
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

        <p className="cfm__sub">
          {client.phone && <span className="cfm__ph">+91 {prettyPhone(client.phone)}</span>}
          {client.phone && ' · '}
          {hasConsent(client.membershipStatus)
            ? `joined ${dateStr(client.portal?.acceptedAt ?? client.createdAt)}`
            : `added ${dateStr(client.createdAt)}`}
          {` · ${sessions} session${sessions === 1 ? '' : 's'}`}
        </p>

        {/* Three tiles, icon over word: the pair a trainer knows by shape, labelled here because a phone has the
            width for it, and *Book*. WhatsApp is a conversation, never a nudge (`Header.tsx`). */}
        <div className="cfm__tiles">
          <a
            className="btn btn--secondary cfm__tile"
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={phone ? undefined : true}
          >
            <MessageIcon />
            Message
          </a>
          <a className="btn btn--secondary cfm__tile" href={tel} aria-disabled={phone ? undefined : true}>
            <PhoneIcon />
            Call
          </a>
          <a className="btn btn--secondary cfm__tile" href={book}>
            <CalendarIcon />
            Book
          </a>
        </div>

        {packVerb && (
          <Button href={packVerb.href} variant="primary" size="lg" wide className="cfm__pack">
            {packVerb.label}
          </Button>
        )}

        {pinned}
      </div>

      <span ref={sentinel} className="cfm__sent" aria-hidden="true" />
      <div ref={stick} className="cfm__stick" data-stuck={stuck || undefined}>
        <div className="cfm__bar" inert={!stuck}>
          <span className="av av--sm cfm__bav" style={{ background: avatarToken(client.id) }} aria-hidden="true">
            {initials(client.name)}
          </span>
          <span className="cfm__bwho">
            <b>{client.name}</b>
            <span className={owed > 0 ? (late ? 'cfm__bl cfm__bl--late' : 'cfm__bl cfm__bl--owed') : 'cfm__bl'}>
              {line}
            </span>
          </span>
          <span className="cfm__bacts">
            <a className="btn btn--ghost btn--icon" href={wa} target="_blank" rel="noopener noreferrer"
              aria-label={phone ? `WhatsApp ${client.name}` : 'No number on file'} aria-disabled={phone ? undefined : true}>
              <MessageIcon />
            </a>
            <a className="btn btn--ghost btn--icon" href={tel}
              aria-label={phone ? `Call ${client.name}` : 'No number on file'} aria-disabled={phone ? undefined : true}>
              <PhoneIcon />
            </a>
            <a className="btn btn--ghost btn--icon" href={book} aria-label={`Book ${client.name}`}>
              <CalendarIcon />
            </a>
          </span>
        </div>
        {tabs}
      </div>
    </>
  );
}
