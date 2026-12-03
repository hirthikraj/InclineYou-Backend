'use server';

import { revalidatePath } from 'next/cache';

import { ClientDetailApiError, patchClient } from './client-api';

/**
 * THE GOAL, ON THE PLAN TAB (V54, 3 Dec 2026).
 *
 * One `PATCH /v1/clients/{id}` carrying the wording and its line together — the why, the day, up to three measures —
 * so a goal and the target written for it can never land half-saved. The server stamps who set it and when, and
 * refuses a line with no goal, a health measure as a target, and anything at all before the client has consented.
 */
export interface GoalInput {
  goal: string | null;
  why: string | null;
  targetOn: string | null;
  targets: { key: string; target: number }[];
}

export interface GoalWriteResult {
  ok: boolean;
  message?: string;
}

export async function saveGoal(clientId: string, version: string, input: GoalInput): Promise<GoalWriteResult> {
  const goal = input.goal?.trim() || null;
  try {
    await patchClient(
      clientId,
      goal === null
        ? { goal: null }
        : {
            goal,
            goalWhy: input.why?.trim() || null,
            goalTargetOn: input.targetOn || null,
            goalTargets: input.targets.length ? input.targets : null,
          },
      version,
    );
    revalidatePath(`/clients/${clientId}`, 'layout');
    return { ok: true };
  } catch (error) {
    if (error instanceof ClientDetailApiError) {
      if (error.code === 'PRECONDITION_FAILED') {
        return { ok: false, message: 'This client was changed somewhere else. Reload the page and try again.' };
      }
      if (error.code === 'CONSENT_REQUIRED') {
        return { ok: false, message: 'Their goal can be written once they accept your invite.' };
      }
      if (error.detail) return { ok: false, message: error.detail };
      if (error.status === null) return { ok: false, message: 'Could not reach the server. Nothing changed.' };
      if (error.status === 401 || error.status === 403) return { ok: false, message: 'Your session expired. Sign in again.' };
    }
    return { ok: false, message: 'It did not save. Nothing changed.' };
  }
}
