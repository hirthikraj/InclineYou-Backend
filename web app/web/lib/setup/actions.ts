'use server';

import type { PlaceHit } from '@/lib/places/types';
import {
  completeSetup,
  createPack,
  getHours,
  getPacks,
  getSetupState,
  modesWithGymFloor,
  patchProfile,
  patchWorkingHours,
  retirePack,
  SetupApiError,
  type PackInput,
} from './api';
import { DEFAULT_DAYS, DEFAULT_WINDOWS, type HourWindow, mergeWindows, sameWindows } from './hours';
import { asGender, asWorkMode } from './options';
import { clearSkipped, dropSkipped, markSkipped } from './skipped';
import { destinationAfter, isAnswered, isOptional, type SetupStep } from './steps';

/**
 * One action per step, and every one of them writes before it returns a
 * destination.
 *
 * This is the shape the online-only decision forces, and it is better than the
 * phone's for one reason worth naming: **a step that says it saved has saved.**
 * The phone holds eight answers in `expo-secure-store` and PATCHes them in one
 * call at the end, which is correct there — the flow has to work with no signal
 * — but it means the server learns nothing until `finish()`, and a trainer who
 * abandons at step 6 has told the server nothing at all. Here each step is its
 * own committed write, so abandoning at step 6 leaves five answers on the
 * account and the rail reads them back on any device.
 *
 * Every action returns `{ ok, next }` rather than redirecting. The client
 * component owns the navigation because it also owns the message slot: a
 * `redirect()` thrown from in here on success and an error returned on failure
 * would be two different control flows for one button.
 */
export type StepResult =
  | { ok: true; next: string }
  | { ok: false; error: SerializedError };

/**
 * `SetupApiError` crossing the action boundary.
 *
 * A class instance does not survive serialisation, so the three fields
 * `writeMessage` branches on are sent as data and rebuilt on the other side.
 */
export interface SerializedError {
  status: number | null;
  detail: string | null;
}

function failure(error: unknown): { ok: false; error: SerializedError } {
  if (error instanceof SetupApiError) {
    return { ok: false, error: { status: error.status, detail: error.detail } };
  }
  return { ok: false, error: { status: 0, detail: null } };
}

/** Answering a step retires any record that it was skipped. They are exclusive. */
async function answered(step: SetupStep): Promise<void> {
  await clearSkipped(step);
}

/* ───────────────────────────────────────────────────────────── the steps ── */

/**
 * Step 1 — the name, the gender, and V33's headline.
 *
 * **Three fields, one write.** They are one screen and one Continue, so sending
 * them as three PATCHes would mean a headline that saved while the name did not,
 * on a step whose entire promise is that it is the one thing we keep.
 *
 * **Two of the three are mandatory and one is not**, which is why the signature
 * reads the way it does. `name` and `gender` are both refused when absent — the
 * flow keeps exactly one step and this is all of it. `headline` is optional
 * inside the mandatory step and keeps its empty default; `''` is sent
 * deliberately and clears the column, the correct meaning of emptying the field
 * and saving, and the same rule the list steps follow.
 *
 * **`gender` is validated against the vocabulary rather than passed through.**
 * The column is filtered on, so an id the catalogue does not contain is a
 * trainer who will never appear in a search and will never be told why.
 */
export async function saveName(
  name: string,
  headline = '',
  gender: string | null = null,
): Promise<StepResult> {
  const trimmed = name.trim().slice(0, 60);
  // A client cannot accept an invite from a blank name, and the server ignores a
  // blank `name` rather than clearing it — so an empty value here would look
  // like a successful save and change nothing.
  if (trimmed.length === 0) {
    return { ok: false, error: { status: 400, detail: 'Your name is the one thing we can’t skip.' } };
  }
  const parsedGender = asGender(gender);
  if (!parsedGender) {
    return {
      ok: false,
      error: { status: 400, detail: 'Pick one — “Prefer not to say” is a real answer.' },
    };
  }
  try {
    // 80 is `TrainerService.MAX_HEADLINE`, and over it the server refuses the
    // WHOLE patch — which on this step would take the name down with it. Cut
    // here so a pasted headline can never cost a trainer their name.
    await patchProfile({
      name: trimmed,
      gender: parsedGender,
      headline: headline.trim().slice(0, 80),
    });
    await answered('name');
    return await onward('name');
  } catch (error) {
    return failure(error);
  }
}

/** Step 2. A band id, never a number of years. */
export async function saveExperience(band: string): Promise<StepResult> {
  try {
    await patchProfile({ experienceBand: band });
    await answered('experience');
    return await onward('experience');
  } catch (error) {
    return failure(error);
  }
}

/**
 * Steps 3, 4 and 5 — the three list answers.
 *
 * One action rather than three: the write is identical and the only difference
 * is which column it lands in, so three copies of it would be three places for
 * the `clearSkipped` call to be forgotten in.
 *
 * An EMPTY list is sent deliberately and clears the column. That is the correct
 * meaning of un-picking every chip and pressing Continue, and it is why the
 * caller must not silently drop an empty array.
 */
export async function saveList(
  step: 'specialities' | 'certifications' | 'languages',
  ids: string[],
): Promise<StepResult> {
  // 25 is `TrainerService.MAX_LIST`; over it the server answers 400 for the
  // whole PATCH. Trimmed here so a paste-happy custom entry cannot lose the
  // other twenty-five answers with it.
  const clean = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean))).slice(0, 25);
  try {
    await patchProfile({ [step]: clean });
    if (clean.length > 0) await answered(step);
    return await onward(step);
  } catch (error) {
    return failure(error);
  }
}

/**
 * Step 6. The working week.
 *
 * One `PATCH /v1/working-hours` naming only the weekdays whose answer changed — a
 * trainer who resumes this step and edits nothing writes nothing. Each named day
 * is replaced wholesale by the server, and a day the picker unticked goes in
 * with `windows: []`, which is how a rest day is spelled.
 */
export async function saveHours(perDay: HourWindow[][]): Promise<StepResult> {
  const merged = Array.from({ length: 7 }, (_, d) => mergeWindows(perDay[d] ?? []));
  // No hours on any day is a skip spelled out. Writing an empty week here
  // would close all seven days, which is a different and much louder answer
  // than "I did not answer this" — and `seedDefaultWorkingHours` would then
  // refuse to seed, because it stands down the moment any row exists.
  if (merged.every((w) => w.length === 0)) {
    return {
      ok: false,
      error: { status: 400, detail: 'Give at least one day some hours, or skip the step.' },
    };
  }

  try {
    const stored = await getHours();
    const changes: { weekday: number; windows: HourWindow[] }[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const before = mergeWindows(stored.filter((h) => h.weekday === weekday));
      if (sameWindows(before, merged[weekday])) continue;
      changes.push({ weekday, windows: merged[weekday] });
    }
    if (changes.length > 0) await patchWorkingHours(changes);
    await answered('hours');
    return await onward('hours');
  } catch (error) {
    return failure(error);
  }
}

/**
 * Step 7 · how you work. Asked first on that screen, because it decides which
 * price lists exist.
 *
 * A defaults hint, never a gate: who actually collects, and the gym's share, are
 * still decided per client at add-client time. Saved on its own rather than with
 * the packs, because a gym package added before the gym has a name is a price
 * nobody can attribute — the Money screen would have nothing to head the group
 * with.
 */
export async function saveWorkMode(
  mode: string,
  gymName: string,
  /** `undefined` leaves the stored link alone; `null` unlinks (a typed gym); a place links it. */
  gymPlace?: PlaceHit | null,
): Promise<StepResult> {
  const parsed = asWorkMode(mode);
  if (!parsed) {
    return { ok: false, error: { status: 400, detail: 'Pick one — it decides which price lists to set up.' } };
  }
  const sellsGym = parsed === 'gym' || parsed === 'both';
  const trimmed = gymName.trim();
  if (sellsGym && trimmed.length === 0) {
    return {
      ok: false,
      error: { status: 400, detail: 'The gym needs a name before its packages can be attributed to it.' },
    };
  }
  try {
    // `workMode` is not a field on the v1.1 profile, so the answer is the gym
    // itself: "On my own" with a gym on file is the trainer leaving it (an empty
    // name clears the name and the place link together), and a gym is a name.
    //
    // The server takes `gymName` OR `gymPlace`, never both — a picked place names
    // itself, and a typed name unlinks. And a gym needs `gym_floor` among the
    // training modes (`GYM_NEEDS_FLOOR` otherwise), so a trainer who never ticked
    // it is not refused: it is added in the same save, as Gym share's `saveGym` (`lib/profile/actions.ts`) does
    // on Packages.
    if (!sellsGym) {
      await patchProfile({ gymName: '' });
    } else if (gymPlace) {
      await patchProfile({ gymPlace, trainingModes: await modesWithGymFloor() });
    } else {
      await patchProfile({ gymName: trimmed, trainingModes: await modesWithGymFloor() });
    }
    return { ok: true, next: '' };
  } catch (error) {
    return failure(error);
  }
}

/** Step 7 · one entry on a price list. Written as it is added, not at the end. */
export async function addPack(input: PackInput): Promise<StepResult> {
  if (!(input.amount > 0)) {
    return { ok: false, error: { status: 400, detail: 'A pack needs a price.' } };
  }
  if (input.type !== 'monthly' && !((input.sessions ?? 0) > 0)) {
    return { ok: false, error: { status: 400, detail: 'How many sessions is in this pack?' } };
  }
  try {
    await createPack(input);
    await answered('packs');
    return { ok: true, next: '' };
  } catch (error) {
    return failure(error);
  }
}

/** Takes a price off the list — by status, never by delete. */
export async function removePack(packId: string): Promise<StepResult> {
  try {
    const pack = (await getPacks()).find((p) => p.id === packId);
    if (!pack) return { ok: true, next: '' };
    await retirePack(pack);
    return { ok: true, next: '' };
  } catch (error) {
    return failure(error);
  }
}

/** Step 7 · Continue. Nothing to write that the two actions above have not. */
export async function leavePacks(): Promise<StepResult> {
  try {
    return await onward('packs');
  } catch (error) {
    return failure(error);
  }
}

/**
 * Step 8. The UPI ID, and the end of the flow.
 *
 * Two requests since v1.1 — the UPI ID PATCHes, then `POST …/setup/complete`
 * stamps the flow — and the ORDER is the safety: the answer lands first, so a
 * failure of the stamp leaves a saved UPI ID and a trainer who presses Done again
 * (the stamp is idempotent). The other order could stamp a profile whose last
 * answer never arrived, putting a trainer on `/setup/done` with nothing saved.
 */
export async function finishWithUpi(upiId: string): Promise<StepResult> {
  try {
    await patchProfile({ upiVpa: upiId.trim() });
    await answered('payment');
    // No longer the last step (6 Nov 2026), so it no longer stamps the flow by
    // itself — `onward` does, if nothing is owed after it.
    return await onward('payment');
  } catch (error) {
    return failure(error);
  }
}

/* ────────────────────────────────────────────── skipping, and finishing ── */

/**
 * Passing on a step.
 *
 * Seven of the eight now, and the one refusal left is step 1. The guard is not
 * defensive — `isOptional` is the same predicate the rail and the foot read, so
 * a Skip that reached here for `name` would mean a button was drawn that should
 * not have been, and answering 400 is how that gets noticed.
 */
export async function skipStep(step: SetupStep): Promise<StepResult> {
  if (!isOptional(step)) {
    return { ok: false, error: { status: 400, detail: 'That step cannot be skipped.' } };
  }
  try {
    await markSkipped(step);
    const state = await getSetupState();
    // Skipping the last step owed ends the flow, and ending the flow means
    // stamping it complete — `onward`'s rule, which no longer assumes the last
    // step is `payment`.
    const next = destinationAfter(step, state);
    return next === '/setup/done' ? await finishSetup(next) : { ok: true, next };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Stamps the flow finished.
 *
 * "Finish the rest later" IS finishing setup — the remainder moves to the
 * completion meter, which is the whole argument of frame 6a. Without the stamp
 * the partial profile would sit here and the server would ask for setup again on
 * every fresh sign-in, which is the one thing the flow must not do to somebody
 * who has already given it their name.
 */
/**
 * Where a saved step goes next — and, when nothing is owed after it, the END of the
 * flow, which means stamping it complete.
 *
 * Until 6 Nov 2026 only the UPI step stamped the flow, because it was always the
 * last of the eight. The money steps now come straight after the name, and the four
 * profile questions last, so whichever step a trainer finishes on has to be able to
 * end it. Without the stamp `/setup/done` would be reached and the server would ask
 * for setup again on the next sign-in.
 */
async function onward(step: SetupStep): Promise<StepResult> {
  const next = destinationAfter(step, await getSetupState());
  return next === '/setup/done' ? finishSetup(next) : { ok: true, next };
}

export async function finishSetup(next = '/setup/done'): Promise<StepResult> {
  try {
    await seedDefaultWorkingHours();
    await completeSetup();
    await dropSkipped();
    return { ok: true, next };
  } catch (error) {
    return failure(error);
  }
}

/**
 * THE DEFAULT WEEK, FOR A TRAINER WHO SKIPPED THE HOURS STEP (22 Nov 2026).
 *
 * The hours step promised "a default week is seeded when the flow finishes" and nothing did — the function its comments
 * named did not exist anywhere — so a trainer who skipped it reached the diary with no hours at all. This is that seed:
 * Mon–Sat, 6–11 AM and 5–9 PM, the same `DEFAULT_DAYS` / `DEFAULT_WINDOWS` the step opens with, so skipping saves
 * exactly what the screen was showing.
 *
 * It STANDS DOWN the moment any row exists: a trainer who answered the step — or set hours in Settings, or on the phone —
 * keeps theirs untouched. It runs in `finishSetup`, which every way out of the flow goes through (Continue on the last
 * step, Skip on the last step, *Finish later*, the pre-flight's two buttons, step 1's own finish). Best effort: a failed
 * seed must not trap somebody in setup, so it is swallowed — the diary then has no hours, which is what it had before.
 */
async function seedDefaultWorkingHours(): Promise<void> {
  try {
    const stored = await getHours();
    if (stored.length > 0) return;
    await patchWorkingHours(DEFAULT_DAYS.map((weekday) => ({ weekday, windows: DEFAULT_WINDOWS })));
  } catch {
    /* best effort — see above */
  }
}

/**
 * *Skip to home* — leave the flow from wherever you are and open the app.
 *
 * The same write "Finish the rest later" makes on 4b, from the seven steps
 * instead of from the pre-flight, and it lands on `/today` rather than
 * `/setup/done`: a trainer who pressed *Skip to home* asked for the app, and
 * showing them a completion meter first is answering a different request. The
 * meter is still where they arrive from Continue, and the profile card on
 * `/today` carries the remainder from then on.
 *
 * ── THE GUARD IS THE WHOLE FLOW'S ONE RULE, ENFORCED ONCE ────────────────────
 *
 * The completion stamp is what stops the server asking for setup again, so this is
 * the only door out of the flow — and a trainer who walked through it without a
 * name would have an account that can never send an invite and would never be
 * asked for one again. Every caller already hides the button until step 1 is
 * answered; this is the copy of that rule that cannot be forgotten at a
 * call-site, and it re-reads the state from the server rather than trusting a
 * prop.
 */
export async function skipToHome(): Promise<StepResult> {
  try {
    if (!isAnswered('name', await getSetupState())) {
      return {
        ok: false,
        error: { status: 400, detail: 'Your name and gender first — everything after that can wait.' },
      };
    }
    return await finishSetup('/today');
  } catch (error) {
    return failure(error);
  }
}

/**
 * *Skip to home* from step 1 itself, where the answer is on the screen rather
 * than on the account yet.
 *
 * One action and not two calls from the browser: a `saveName` followed by a
 * `skipToHome` is two round trips with a window between them where the name has
 * landed and the flow has not been stamped, and a tab closed in that window
 * leaves the trainer being asked for setup again on their next sign-in — which
 * is the one thing this flow must not do to somebody who has already answered.
 */
export async function finishFromName(
  name: string,
  headline = '',
  gender: string | null = null,
): Promise<StepResult> {
  const saved = await saveName(name, headline, gender);
  if (!saved.ok) return saved;
  return finishSetup('/today');
}
