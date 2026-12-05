'use client';

import { useTheme } from '@/web-components/ui/theme';

/**
 * LIGHT OR DARK, BEFORE SIGNING IN (5 Dec 2026).
 *
 * The account menu's three-way `ThemeSwitch` is behind a sign-in; this is the same preference (`theme.ts`, one key,
 * one store), reachable from the first screen. Two states, so a switch rather than a group: sun or moon, the thumb
 * on the one painted. A trainer who had picked *Auto* in the menu and presses it here has picked outright.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const dark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark theme"
      title={dark ? 'Switch to light' : 'Switch to dark'}
      className="thtg"
      data-on={dark ? 'dark' : 'light'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      <span className="thtg__thumb" aria-hidden="true" />
      <svg className="thtg__i thtg__i--sun" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <svg className="thtg__i thtg__i--moon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
