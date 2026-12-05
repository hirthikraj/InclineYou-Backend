'use server';

/**
 * GETTING A SESSION READY (V64) — the upcoming page's writes: the client's yes, a load for this session only, and
 * the trainer's own checklist. Each answers the server's sentence on a refusal; the page revalidates itself.
 */

import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/http/client';

export type PrepResult = { ok: true } | { ok: false; message: string };

async function write(sessionId: string, path: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown, what = 'That change'): Promise<PrepResult> {
  try {
    await api(`/v1/sessions/${encodeURIComponent(sessionId)}${path}`, body === undefined ? { method } : { method, body });
    revalidatePath(`/sessions/${sessionId}`);
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false, message: error.problem.detail ?? `${what} didn't save.` };
    return { ok: false, message: `${what} didn't save — the server couldn't be reached.` };
  }
}

export async function confirmSession(sessionId: string, confirmed: boolean): Promise<PrepResult> {
  return write(sessionId, '/confirm', 'POST', { confirmed }, 'The confirmation');
}

/** `load` null clears it, back to the program's. */
export async function setSessionTarget(sessionId: string, plannedFrom: string, load: number | null): Promise<PrepResult> {
  const path = `/targets/${encodeURIComponent(plannedFrom)}`;
  return load == null ? write(sessionId, path, 'DELETE', undefined, 'The target') : write(sessionId, path, 'PUT', { load }, 'The target');
}

export async function addChecklistItem(sessionId: string, id: string, body: string): Promise<PrepResult> {
  return write(sessionId, '/checklist', 'POST', { id, body }, 'The line');
}

export async function tickChecklistItem(sessionId: string, itemId: string, done: boolean): Promise<PrepResult> {
  return write(sessionId, `/checklist/${encodeURIComponent(itemId)}`, 'PATCH', { done }, 'The tick');
}

export async function removeChecklistItem(sessionId: string, itemId: string): Promise<PrepResult> {
  return write(sessionId, `/checklist/${encodeURIComponent(itemId)}`, 'DELETE', undefined, 'The line');
}
