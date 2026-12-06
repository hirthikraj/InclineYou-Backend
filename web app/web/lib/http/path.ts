/**
 * The one way a backend URL is built from a path (pre-launch review, 29 Nov 2026).
 *
 * Every server action is a public POST, and about a hundred of them put an id they were handed into a path —
 * `/v1/clients/${id}/notes`. An id of `../../admin/allowlist` would have been resolved by `fetch` into another backend
 * route, called with the caller's own token. The backend still authorises that call (so this is defence in depth, not the
 * wall), but no route of ours should be reachable by a path the code did not write. So a path must be under `/v1/`, and
 * its path part may hold no dot segment (plain or percent-encoded), backslash, fragment or whitespace. Real paths never
 * do: our ids are UUIDs and slugs, and query values are encoded by the callers that build them.
 */

const BASE = process.env.INCLINEYOU_API_URL ?? 'http://localhost:8080';

export class UnsafePathError extends Error {
  constructor(path: string) {
    super(`Refusing to call the backend with an unsafe path: ${JSON.stringify(path.slice(0, 120))}`);
    this.name = 'UnsafePathError';
  }
}

export function assertSafePath(path: string): void {
  if (!path.startsWith('/v1/')) throw new UnsafePathError(path);
  if (/[\s\\#]/.test(path)) throw new UnsafePathError(path);
  const pathPart = path.split('?', 1)[0];
  for (const raw of pathPart.split('/')) {
    let seg = raw;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      throw new UnsafePathError(path);
    }
    if (seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\')) throw new UnsafePathError(path);
  }
}

/** `${INCLINEYOU_API_URL}${path}`, once the path has passed {@link assertSafePath}. */
export function backendUrl(path: string): string {
  assertSafePath(path);
  return `${BASE}${path}`;
}
