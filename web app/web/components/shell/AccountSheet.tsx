'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';

import { initials } from '@/lib/today/time';
import { formatPhone } from '@/lib/auth/policy';
import { useDismiss } from '@/lib/ui/dismiss';
import { useExclusiveSurface } from '@/lib/ui/surface';
import { signOut } from '@/lib/auth/actions';
import { ThemeSwitch } from '@/web-components/ui/ThemeSwitch';
import { ACCOUNT, type RailKey } from './nav';
import { Out } from './Icons';

/**
 * THE ACCOUNT, ON A PHONE, BEHIND THE INITIALS IN THE TOP BAR (2 Dec 2026).
 *
 * It was the foot of the sheet behind *More*: two and a half screens of scrolling
 * under the section pages, so *Sign out* was the last thing on the longest surface
 * in the app, and *More* mixed places to go with the account. Places stay in
 * *More*; the account moves to the avatar, which is where the desk's rail keeps it
 * too (`AccountMenu` in the rail's foot) — the same rows, from `ACCOUNT`.
 *
 * The avatar only exists under 900px (app.css hides `.top__me` above it): at a
 * desk the rail's foot is the account, and two doors to one menu on one screen
 * is the duplication `nav.tsx` keeps refusing.
 *
 * A CONTEXT, NOT A PROP, because `TopBar` is mounted by ~50 screens and none of
 * them knows the trainer's name. The shell does, once. A bar outside the shell —
 * the component library, the client portal — has no provider and so draws no
 * avatar, which is right: the portal's account is its *Me* tab.
 */
type Account = { trainerName: string; trainerPhone: string | null; current: RailKey };

const AccountContext = createContext<Account | null>(null);

export function AccountProvider({ value, children }: { value: Account; children: React.ReactNode }) {
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function PhoneAccountButton() {
  const account = useContext(AccountContext);
  const [open, setOpenState] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    if (!next) trigger.current?.focus({ preventScroll: true });
  }, []);
  /* Portalled into `.app`, the box every other sheet is positioned in — the bar
     sits outside `.main`, and a sheet inside the bar would be clipped to it. */
  const [host, setHost] = useState<HTMLElement | null>(null);
  /* One shell surface at a time (`lib/ui/surface.ts`): the tab bar sits above
     this sheet, and *More* or the + pressed now replaces it instead of rising
     over it. */
  useExclusiveSurface(open, () => setOpenState(false));

  if (!account) return null;
  const name = account.trainerName || 'Your account';
  return (
    <>
      <button
        ref={trigger}
        className="top__me"
        type="button"
        aria-label={`Your account, ${name}`}
        data-testid="account-menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setHost(document.querySelector<HTMLElement>('.app'));
          setOpen(!open);
        }}
      >
        <span className="av av--sm" style={{ background: 'var(--tx-av-4)' }} aria-hidden="true">
          {initials(account.trainerName || 'X')}
        </span>
      </button>
      {open && host && createPortal(<AccountSheet id={id} account={account} onClose={() => setOpen(false)} />, host)}
    </>
  );
}

function AccountSheet({ id, account, onClose }: { id: string; account: Account; onClose: () => void }) {
  const { closing, dismiss, ref: panel } = useDismiss<HTMLDivElement>(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss();
      }
    };
    document.addEventListener('keydown', onKey);
    /* `preventScroll` for TabBar's measured reason: the sheet mounts off-screen
       on its way up, and a plain focus() scrolls the shell to chase it. */
    panel.current?.querySelector<HTMLElement>('a,button')?.focus({ preventScroll: true });
    return () => document.removeEventListener('keydown', onKey);
  }, [dismiss, panel]);

  const name = account.trainerName || 'Your account';
  const phone = account.trainerPhone ? formatPhone(account.trainerPhone) : null;
  return (
    <>
      <button
        className={`scrim scrim--top${closing ? ' scrim--out' : ''}`}
        type="button"
        aria-label="Close"
        onClick={dismiss}
      />
      <div
        className={`sheet sheet--acct${closing ? ' sheet--out' : ''}`}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label="Your account"
        ref={panel}
      >
        <div className="sheet__grip" aria-hidden="true" />
        <div className="sheet__b">
          <div className="sheet__acct">
            <span className="av" style={{ background: 'var(--tx-av-4)' }} aria-hidden="true">
              {initials(account.trainerName || 'X')}
            </span>
            <span>
              <b>{name}</b>
              {phone && <i>{phone}</i>}
            </span>
          </div>
          {ACCOUNT.map((d) => (
            <Link
              key={d.key}
              className="sheet__i sheet__i--two"
              href={d.href}
              onClick={onClose}
              {...(d.key === account.current ? { 'aria-current': 'page' as const } : {})}
            >
              {d.icon}
              <span className="sheet__l sheet__l--two">
                <b>{d.label}</b>
                <i>{d.purpose}</i>
              </span>
            </Link>
          ))}
          {/* The theme switch came with it: a phone under gym strip-lights is where
              the light changes most (TabBar's old note on why it was in the sheet). */}
          <div className="sheet__row">
            <span>Theme</span>
            <ThemeSwitch />
          </div>
          {/* No confirm, the sheet's old reason: two taps away from any screen, with
              the cost named in the line under it rather than in a step. */}
          <form action={signOut}>
            <button className="sheet__i sheet__i--danger" type="submit" data-testid="sign-out">
              <Out size={17} />
              <span className="sheet__l">Sign out</span>
            </button>
          </form>
          <p className="sheet__note">
            Getting back in needs a fresh code on WhatsApp. Nothing on your account changes.
          </p>
        </div>
      </div>
    </>
  );
}
