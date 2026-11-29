'use server';

import { revalidatePath } from 'next/cache';

import { api, ApiError } from '@/lib/http/client';
import type { AllowlistEntry, AllowlistResult, RemoveResult } from './types';

const PATH = '/admin/allowlist';

/** adm-a2 — add a number. Ten digits or with +91; the server normalises and has the last word on the shape. */
export async function addToAllowlist(phone: string, note: string): Promise<AllowlistResult> {
  const digits = phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return { ok: false, message: 'Indian mobile numbers are 10 digits and start with 6, 7, 8 or 9.' };
  }
  try {
    const entry = await api<AllowlistEntry>('/v1/admin/allowlist', {
      method: 'POST',
      body: { phone: digits, note: note.trim() || null },
    });
    revalidatePath(PATH);
    return { ok: true, entry };
  } catch (e) {
    return { ok: false, message: refusal(e, 'That number wasn’t added.') };
  }
}

/** adm-a3 — pause, or let back in. Pausing also signs that trainer out of every browser. */
export async function setAllowlistStatus(id: string, status: 'active' | 'paused'): Promise<AllowlistResult> {
  return patch(id, { status });
}

/** adm-a3 — the admin's own note about who this is. Empty clears it. */
export async function setAllowlistNote(id: string, note: string): Promise<AllowlistResult> {
  return patch(id, { note: note.trim() || null });
}

/** adm-a4 — take a number off the list. Its account stays; it just can’t sign in as a trainer any more. */
export async function removeFromAllowlist(id: string): Promise<RemoveResult> {
  try {
    await api<void>(`/v1/admin/allowlist/${encodeURIComponent(id)}`, { method: 'DELETE' });
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: refusal(e, 'That number wasn’t removed.') };
  }
}

async function patch(id: string, body: Record<string, unknown>): Promise<AllowlistResult> {
  try {
    const entry = await api<AllowlistEntry>(`/v1/admin/allowlist/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    revalidatePath(PATH);
    return { ok: true, entry };
  } catch (e) {
    return { ok: false, message: refusal(e, 'That didn’t save. Nothing changed.') };
  }
}

function refusal(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) throw e;
  if (e.status === null) return 'We couldn’t reach the server. Nothing changed.';
  if (e.problem.code === 'ALLOWLIST_DUPLICATE') return 'That number is already on the list.';
  if (e.status === 401) return 'Your session expired. Sign in again.';
  if (e.status === 404) return 'That number is no longer on the list. Reload the page.';
  return e.problem.detail ?? fallback;
}
