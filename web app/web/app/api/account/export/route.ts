import { getToken } from '@/lib/auth/session';

/**
 * `GET /api/account/export` — "Download everything" (Settings → Account), proxied.
 *
 * The session is an httpOnly cookie the browser cannot attach to `/v1/trainers/me/export`, so this handler is the
 * link, exactly as `/api/payments/export` is for the ledger: it adds the bearer and streams the ZIP straight through
 * with the backend's own name for it. Nothing is buffered here.
 */
export const dynamic = 'force-dynamic';

const BASE = process.env.INCLINEYOU_API_URL ?? 'http://localhost:8080';

export async function GET(request: Request): Promise<Response> {
  const token = await getToken();
  if (!token) {
    return Response.json({ code: 'UNAUTHENTICATED' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${BASE}/v1/trainers/me/export`, {
      headers: { authorization: `Bearer ${token}`, 'x-inclineyou-client': 'web' },
      cache: 'no-store',
      // No timeout: the file streams for as long as it takes. Closing the tab aborts it.
      signal: request.signal,
    });
  } catch {
    return Response.json({ code: 'UNREACHABLE' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }

  const headers = new Headers({ 'Cache-Control': 'no-store' });
  for (const h of ['content-type', 'content-disposition']) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
