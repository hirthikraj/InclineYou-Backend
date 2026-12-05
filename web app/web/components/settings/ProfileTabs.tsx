'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

import { PageTabs } from '@/components/shell/PageTabs';
import { PROFILE_TABS, profileTabHref, type ProfileTab } from '@/lib/profile/tabs';

/**
 * The profile's tab strip.
 *
 * A client component for one reason: it lives in `layout.tsx`, and a server
 * layout cannot read the pathname — Next gives it to the page, not to the
 * layout above it. Reading it here keeps the strip in the layout, which is what
 * stops it re-mounting on every tab change and taking its own focus with it.
 *
 * The longest matching prefix wins, and the order of the test matters for the
 * same reason it does in `AppShell.currentFor`: `/settings/profile/
 * certifications` starts with `/settings/profile`, so a shorter-first check
 * would light *Identity* on every tab.
 *
 * Each tab carries a dot (4 Dec 2026, from the reference): filled when its section has an answer, hollow while it is
 * empty. It reads `sectionsOf`, the same as the header's count, from the SAVED profile, so it moves on Save.
 */
export function ProfileTabs({ filled }: { filled?: Partial<Record<ProfileTab, boolean>> }) {
  const pathname = usePathname();

  const current: ProfileTab =
    PROFILE_TABS.filter((t) => t.key !== 'identity').find((t) =>
      pathname.startsWith(profileTabHref(t.key)),
    )?.key ?? 'identity';

  // On a phone the strip scrolls sideways and opened at Identity whatever the tab, so Work & hours or Social links was
  // off the edge (5 Dec 2026). Bring the current one into view; `block: 'nearest'` because the strip is always on
  // screen, so nothing moves vertically.
  useEffect(() => {
    document
      .querySelector<HTMLElement>('.pfx-hd [aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' as ScrollBehavior });
  }, [current]);

  return (
    <PageTabs
      tabs={PROFILE_TABS.map((t) => ({
        ...t,
        href: profileTabHref(t.key),
        mark: filled ? (filled[t.key] ? ('done' as const) : ('todo' as const)) : undefined,
      }))}
      current={current}
      label="Your profile"
    />
  );
}
