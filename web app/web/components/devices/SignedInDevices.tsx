'use client';

import { useState, useTransition } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import type { Message } from '@/lib/auth/copy';
import { signOutDevice, signOutOtherDevices } from '@/lib/devices/actions';
import type { Device } from '@/lib/devices/api';
import { dateLabel, describeDevice, lastSeenLabel } from '@/lib/devices/describe';
import { Glyph } from '@/components/shell/Icons';
import { Button } from '@/web-components/ui/Button';
import { Tag } from '@/web-components/ui/Tag';

/**
 * SIGNED-IN DEVICES — every browser this account is signed in on, each with *Sign out*, and *Sign out everywhere else*
 * (UC-AUTH-10 for a trainer, UC-CP-38 for a client; the same routes and the same component for both).
 *
 * The reason it exists is the shared machine: a gym's front-desk computer, a borrowed phone. Before it, a trainer who had
 * left a session open somewhere could end it only by changing their number or closing their account.
 *
 * This browser is marked and has no button: signing out HERE is the account menu's *Sign out*, which also clears every
 * cookie of the sitting. A device signed out from this list stops working on its next request.
 */
export function SignedInDevices({ initial }: { initial: Device[] | null }) {
  const [devices, setDevices] = useState(initial);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Read once, when the list mounts: the idle tags only need day precision.
  const [now] = useState(() => Date.now());

  if (!devices) {
    return <p className="small">We couldn’t load your devices just now. Reload the page in a moment.</p>;
  }

  const others = devices.filter((d) => !d.current);
  // This browser first, then the rest by most recent use (the server's order).
  const ordered = [...devices.filter((d) => d.current), ...others];

  function act(key: string, write: () => ReturnType<typeof signOutOtherDevices>, done: string) {
    setMessage(null);
    setBusy(key);
    start(async () => {
      const result = await write();
      setBusy(null);
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      if (result.devices) setDevices(result.devices);
      setMessage({ tone: 'ok', icon: 'check', lead: done, rest: 'It stops working the next time it is used.' });
    });
  }

  const idle = (d: Device) => (d.current ? 0 : Math.floor((now - d.lastSeenAt) / DAY));
  const stale = others.filter((d) => idle(d) >= STALE_DAYS).length;

  return (
    <div>
      <ul className="devs" aria-label="Signed-in devices">
        {ordered.map((d) => {
          const days = idle(d);
          return (
            <li key={d.id} className={`devs__row${d.current ? ' devs__row--here' : ''}`}>
              <span className="devs__ic" aria-hidden="true">
                {isPhone(d.userAgent) ? <PhoneGlyph /> : <LaptopGlyph />}
              </span>
              <div className="devs__what">
                <b>
                  {describeDevice(d.userAgent)}
                  {d.current && <Tag tone="ok">This browser</Tag>}
                  {days >= STALE_DAYS && <Tag tone="warn">Not used for {days} days</Tag>}
                </b>
                <span className="small">
                  {d.current ? 'Active now' : lastSeenLabel(d.lastSeenAt)} · signed in {dateLabel(d.issuedAt)}
                </span>
              </div>
              {!d.current && (
                <Button
                  size="sm"
                  disabled={pending}
                  loading={busy === d.id}
                  onClick={() => act(d.id, () => signOutDevice(d.id), `${describeDevice(d.userAgent)} is signed out.`)}
                >
                  Sign out
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      {message || pending ? <MessageSlot message={message} /> : null}

      <div className="devs__foot">
        <p className="small">
          {others.length === 0
            ? 'You’re not signed in anywhere else. '
            : stale > 0
              ? `${stale} ${stale === 1 ? 'hasn’t' : 'haven’t'} been used for ${STALE_DAYS} days or more. If you don’t recognise one, sign it out. `
              : 'If you don’t recognise one, sign it out. '}
          Browsers only: the phone app has its own sign-out.
        </p>
        {others.length > 1 && (
          <Button
            variant="secondary"
            className="devs__all"
            disabled={pending}
            loading={busy === 'others'}
            onClick={() => act('others', signOutOtherDevices, 'Every other device is signed out.')}
          >
            Sign out everywhere else
          </Button>
        )}
      </div>
    </div>
  );
}

const DAY = 24 * 60 * 60 * 1000;
/** A browser idle this long gets a tag, and the foot counts it. */
const STALE_DAYS = 2;

function isPhone(userAgent: string | null): boolean {
  return /Android|iPhone|iPad|Mobile/.test(userAgent ?? '');
}

function LaptopGlyph() {
  return (
    <Glyph size={16}>
      <rect x="5" y="5" width="14" height="10" rx="1.5" />
      <path d="M3 19h18" />
    </Glyph>
  );
}

function PhoneGlyph() {
  return (
    <Glyph size={16}>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 17.5h2" />
    </Glyph>
  );
}
