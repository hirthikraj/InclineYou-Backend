import 'server-only';

import { api, ApiError } from '@/lib/http/client';
import type { AllowlistEntry } from './types';

/**
 * `GET /v1/admin/allowlist` — every live number, newest first. `null` means the caller is not an admin (the server answers
 * 404 for anybody else, so the page answers 404 too); a server it cannot reach throws, for the page's own error state.
 */
export async function getAllowlist(): Promise<AllowlistEntry[] | null> {
  try {
    return (await api<{ items: AllowlistEntry[] }>('/v1/admin/allowlist')).items;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return null;
    throw e;
  }
}
