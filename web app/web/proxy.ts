import { NextResponse, type NextRequest } from 'next/server';

/**
 * The Content Security Policy, with a fresh nonce per request (pre-launch review, 29 Nov 2026).
 *
 * Before this the web sent no security headers in production at all: any site could frame a trainer's screen and steer a
 * click onto *Delete client* or *Confirm payment*, and an injected script would have had nothing to stop it. The static
 * headers (HSTS, nosniff, Referrer-Policy, X-Frame-Options) are in `next.config.ts`; this file is only the part that has to
 * change per request.
 *
 * ── HOW THE NONCE REACHES THE PAGE ───────────────────────────────────────────
 *
 * Next reads the CSP on the REQUEST and stamps the nonce on every script it renders, which only happens while rendering
 * dynamically — so the root layout reads `x-nonce` (that read is what makes every page dynamic; nearly all were
 * `force-dynamic` already) and hands it to `NoFlashScript`, the one inline script of our own.
 *
 * ── WHY EACH DIRECTIVE ───────────────────────────────────────────────────────
 *
 * - `script-src 'nonce-…' 'strict-dynamic'`: only scripts Next rendered with this request's nonce, and what they load.
 *   Development adds `'unsafe-eval'` (React's dev error overlay; never in production).
 * - `style-src 'unsafe-inline'`: React `style={…}` attributes are everywhere in this app. No nonce here on purpose — a
 *   nonce in style-src makes browsers ignore `'unsafe-inline'`, and every inline style would break.
 * - `img-src https:`: a team logo may be a remote URL; images cannot run code. `blob:` is the report card preview.
 * - `frame-ancestors 'self'`: the design library frames `/frame/[id]`, its own pages; nobody else may frame us.
 * - `connect-src 'self'`: the browser talks to Next and nothing else (the architecture's rule). In development that also
 *   covers the hot-reload socket, which is same-origin.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'self'",
    // The portal's push service worker (`/sw.js`). Without this it falls back to script-src, where 'strict-dynamic'
    // makes 'self' ignored and the registration would be refused.
    "worker-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // No `upgrade-insecure-requests`: every resource is same-origin and relative, production is https behind HSTS and
    // Caddy's redirect, and on a plain-http stack (the CI end-to-end run) it would rewrite every asset to https and break.
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not static files, image optimisation, the favicon, or a link prefetch (which renders no document).
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
