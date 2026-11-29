'use client';

import { NO_FLASH } from '@/web-components/ui/theme';

/**
 * The root layout's before-paint theme script, as an element React will not complain about.
 *
 * ── WHY NOT A BARE `<script>` IN THE LAYOUT ───────────────────────────────────
 *
 * Whenever React renders the root layout in the browser rather than hydrating it — a `notFound()` (e.g.
 * `/admin/allowlist` for a non-admin) is one way — React 19 logs *"Encountered a script tag while rendering React
 * component"*: a script React inserts never runs, and React says so.
 *
 * ── WHY NOT `next/script` `beforeInteractive` ────────────────────────────────
 *
 * In Next 16 it is written into `<body>` as `self.__next_s.push(…)` and run by Next's runtime, i.e. AFTER the first
 * paint — the dark flash this script exists to prevent (checked 29 Nov 2026 by reading the HTML).
 *
 * So the server renders a real `text/javascript` script, which the browser runs while parsing, before paint; the
 * browser's own render gives the same element an inert `type`, which React does not warn about and would not run
 * anyway. The one attribute that differs is what `suppressHydrationWarning` is for. (The same fix next-themes ships.)
 *
 * `nonce` is the request's CSP nonce (`proxy.ts`), without which the policy blocks this script. The browser hides a nonce
 * from the DOM after parsing, so the client render sees none — also covered by `suppressHydrationWarning`.
 */
export function NoFlashScript({ nonce }: { nonce?: string }) {
  return (
    <script
      nonce={nonce}
      suppressHydrationWarning
      type={typeof window === 'undefined' ? 'text/javascript' : 'text/x-inclineyou-no-flash'}
      dangerouslySetInnerHTML={{ __html: NO_FLASH }}
    />
  );
}
