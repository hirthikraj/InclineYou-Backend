import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { JetBrains_Mono, Onest } from 'next/font/google';

import { NoFlashScript } from '@/components/shell/NoFlashScript';

import './styles/webapp.css';
import './styles/app.css';

/**
 * The three families §01 names. Self-hosted by `next/font` rather than linked
 * from Google, so the first paint carries no third-party request and the
 * fallback metrics are computed rather than guessed — a font swapping in late
 * on a dense table is a whole screen reflowing.
 *
 * The variables are wired into the tokens below rather than applied as classes,
 * because every rule in webapp.css reads `--tx-font`, `--tx-brand` or
 * `--tx-mono` and none of them knows what next/font is.
 */
/*
 * ONEST, FOR TEXT AND DISPLAY (2 Dec 2026). It replaced Instrument Sans, which
 * had been picked on 26 Nov as the Today reference's face and was not it: the
 * reference's `y` has a CURVED, u-shaped tail and every face tried then
 * (Instrument, Geist, Inter, Inter Tight, Hanken, Schibsted) has a straight
 * one. Re-matched by setting the reference's own line in sixteen faces at its
 * measured width; Onest matched the y, the single-storey g, the round bowls and
 * the subtitle's spacing. It is also the more readable face at UI sizes: a
 * taller x-height and open apertures, drawn for screens. Tabular figures are
 * present (`tnum`: 1111 and 0000 set the same width), which the diary and the
 * money book depend on. Variable, 100–900, so every weight in the CSS is real.
 * One family for text and display, as before; the mono stays JetBrains.
 */
const sans = Onest({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--f-sans' });
const mono = JetBrains_Mono({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--f-mono' });

export const metadata: Metadata = {
  title: 'InclineYou',
  description: 'The app for personal trainers who coach in person',
};

/**
 * `viewportFit` for the notch, and no `maximumScale`: pinch-zoom is the one
 * accommodation every low-vision user has on every site, and turning it off to
 * stop iOS zooming a focused input is a trade nobody should make. The inputs
 * that would trigger that zoom are 16px already.
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0A0B0D',   // the dark frame, so the phone's browser bar continues the header
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  // The per-request CSP nonce `proxy.ts` set. Reading it is also what makes every page render dynamically, which is the
  // only way Next can stamp the nonce on its own scripts.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html
      lang="en"
      /* Dark is the product's default and the theme every frame is drawn in.
         It is set here rather than sniffed so the server and the client agree
         on the first paint. §01's light palette is real and reachable — the
         account menu switches it, and `NO_FLASH` below re-applies the choice
         before paint. Dark stays the default and the server's answer. */
      data-theme="dark"
      /* The theme is re-applied from localStorage before hydration, so this one
         attribute legitimately differs between the server's HTML and the
         client's DOM. Without this React logs a mismatch on every page a
         trainer loads in light. It suppresses the warning for THIS element's
         own attributes only; children still hydrate strictly. */
      suppressHydrationWarning
      className={`${sans.variable} ${mono.variable}`}
    >
      <body>
        {/* Re-applies a remembered light theme before the first paint. Inline and
            first: anything bundled arrives after the dark paint it exists to
            prevent, and the whole screen would snap on every load. A component
            of its own so React 19 does not warn when the layout renders in the
            browser — `NoFlashScript` says why, and why not `next/script`. */}
        <NoFlashScript nonce={nonce} />
        {children}
      </body>
    </html>
  );
}
