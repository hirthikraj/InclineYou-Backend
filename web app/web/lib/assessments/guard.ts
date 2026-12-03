import 'server-only';

import { redirect } from 'next/navigation';

import { getToken } from '@/lib/auth/session';
import { getMe } from '@/lib/clients/api';
import type { Query } from './address';
import type { AssessmentDetailWire } from './detail';
import { bodyRecordOf, type BodyRecord } from './body';
import type { AssessmentWire, ScheduleWire, TemplateWire } from './vocab';
import {
  AssessmentsApiError,
  getAssessment,
  getClientAssessments,
  getAssessments,
  getClientSchedules,
  getTemplates,
  getAssessmentTemplates,
  type AssessmentsData,
  type TemplatesData,
} from './api';

export type AssessmentsResult =
  | { ok: true; data: AssessmentsData }
  | { ok: false; kind: 'unreachable' }
  | { ok: false; kind: 'refused'; status: number };

export type TemplatesResult =
  | { ok: true; data: TemplatesData }
  | { ok: false; kind: 'unreachable' }
  | { ok: false; kind: 'refused'; status: number };

export async function requireAssessments(q: Query): Promise<AssessmentsResult> {
  if (!(await getToken())) redirect('/sign-in');

  try {
    return { ok: true, data: await getAssessments(q) };
  } catch (error) {
    if (error instanceof AssessmentsApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return error.status === null
        ? { ok: false, kind: 'unreachable' }
        : { ok: false, kind: 'refused', status: error.status };
    }
    throw error;
  }
}

export async function requireAssessmentTemplates(): Promise<TemplatesResult> {
  if (!(await getToken())) redirect('/sign-in');

  try {
    return { ok: true, data: await getAssessmentTemplates() };
  } catch (error) {
    if (error instanceof AssessmentsApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return error.status === null
        ? { ok: false, kind: 'unreachable' }
        : { ok: false, kind: 'refused', status: error.status };
    }
    throw error;
  }
}

export type AssessmentResult =
  | { ok: true; data: AssessmentDetailWire; now: number; trainerName: string | null }
  | { ok: false; kind: 'unreachable' }
  | { ok: false; kind: 'refused'; status: number };

/**
 * `/clients/assessments/:id`, guarded the way its two siblings are.
 *
 * A 404 is REFUSED rather than special-cased, and that is deliberate: this
 * screen is reached from a list and from a link somebody may have kept, and a
 * check-in deleted since is exactly the second case. `Unavailable` already
 * draws a refusal with its status and a way back to the list, which is the
 * whole of what a *no such check-in* screen would say.
 */
export async function requireAssessment(id: string): Promise<AssessmentResult> {
  if (!(await getToken())) redirect('/sign-in');

  try {
    /* The trainer's name is only for the client PDF's "Coached by" line, so a
       failed read leaves it out rather than taking the screen down. */
    const [data, me] = await Promise.all([getAssessment(id), getMe().catch(() => null)]);
    return { ok: true, data, now: Date.now(), trainerName: me?.name?.trim() || null };
  } catch (error) {
    if (error instanceof AssessmentsApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return error.status === null
        ? { ok: false, kind: 'unreachable' }
        : { ok: false, kind: 'refused', status: error.status };
    }
    throw error;
  }
}

/**
 * The client file's check-ins tab.
 *
 * `null` ON FAILURE RATHER THAN AN EMPTY LIST, and the tab draws the
 * difference. `/clients/:id/progress` establishes that a second read must not
 * take a tab down with it — but an empty array where the read failed is the
 * page saying *this client has never been asked for a measurement*, which is
 * the one sentence a screen must not invent. So the failure is a value.
 */
export async function loadClientAssessments(clientId: string): Promise<AssessmentWire[] | null> {
  if (!(await getToken())) redirect('/sign-in');
  try {
    return await getClientAssessments(clientId);
  } catch (error) {
    if (error instanceof AssessmentsApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return null;
    }
    throw error;
  }
}

/** The client file's cycles. `null` on failure — see `loadClientAssessments`. */
export async function loadClientSchedules(clientId: string): Promise<ScheduleWire[] | null> {
  if (!(await getToken())) redirect('/sign-in');
  try {
    return await getClientSchedules(clientId);
  } catch (error) {
    if (error instanceof AssessmentsApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return null;
    }
    throw error;
  }
}

/** The shelf, for the client file's *Assign* sheet. `null` on failure, like its siblings. */
export async function loadTemplates(): Promise<TemplateWire[] | null> {
  if (!(await getToken())) redirect('/sign-in');
  try {
    return await getTemplates();
  } catch (error) {
    if (error instanceof AssessmentsApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return null;
    }
    throw error;
  }
}

/**
 * THE BODY FOR THE PROGRESS TAB — an overview, not the comparison (that is the Assessments tab's).
 *
 * The newest returned assessment of each form, plus the newest few overall, read in detail: each detail's
 * history covers every reading of its form's measurements, so this handful is the whole record. Capped, because
 * a weekly form over a year is fifty assessments and the newest one already carries all fifty readings.
 * `null` on failure, like its siblings: no measurements where the read fell over is a fact the tab must not invent.
 */
const BODY_DETAIL_CAP = 6;

export async function loadBodyRecord(clientId: string): Promise<BodyRecord | null> {
  if (!(await getToken())) redirect('/sign-in');
  try {
    const done = (await getClientAssessments(clientId))
      .filter((a) => a.state === 'done' && a.completedAt !== null)
      .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    if (done.length === 0) return bodyRecordOf([], 0, null);
    const picked: AssessmentWire[] = [];
    const forms = new Set<string>();
    for (const a of done) {
      if (picked.length >= BODY_DETAIL_CAP) break;
      if (!forms.has(a.templateId) || picked.length < 2) {
        forms.add(a.templateId);
        picked.push(a);
      }
    }
    const details = await Promise.all(picked.map((a) => getAssessment(a.id)));
    return bodyRecordOf(details, done.length, { id: done[0].id, at: done[0].completedAt as number });
  } catch (error) {
    if (error instanceof AssessmentsApiError) {
      if (error.status === 401 || error.status === 403) redirect('/sign-in');
      return null;
    }
    throw error;
  }
}
