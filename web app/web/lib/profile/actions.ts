'use server';

import { revalidatePath } from 'next/cache';

import type { PlaceHit } from '@/lib/places/types';
import { patchWorkingHours } from '@/lib/setup/api';
import { SetupApiError } from '@/lib/setup/errors';
import { mergeWindows, sameWindows, type HourWindow } from '@/lib/setup/hours';
import { EXPERIENCE_BANDS, asWorkMode } from '@/lib/setup/options';
import {
  getIdentity,
  getWorkingWeek,
  patchIdentity,
  ProfileApiError,
  workModeOf,
  type CertificationDetail,
  type CoachedPlace,
  type Identity,
  type IdentityPatch,
} from './api';
import { cleanCertifications, cleanDetails, MAX_STUDYING } from './certifications';
import { looksLikeEmail } from '@/lib/account/rules';
import { MAX_BIO, MAX_CITY, MAX_HEADLINE, MAX_NAME, looksLikeYouTube } from './identity';
import { cleanList } from './lists';
import { MAX_SPECIALITY_NOTE } from './specialities';
import { LANGUAGE_LEVELS } from './languages';
import {
  MAX_SOCIAL_LINK,
  looksLikeFacebook,
  looksLikeGoogleListing,
  looksLikeInstagram,
  looksLikeVideo,
  looksLikeWebsite,
  looksLikeYouTubeChannel,
} from './social';
import { MAX_GYM_NAME, cleanArea, looksLikeUrl } from './work';

/**
 * The writes behind `/settings/profile` — **one per tab, and each sends only
 * its own fields.**
 *
 * That is the whole reason there are seven functions rather than one. Every field
 * on `UpdateRequest` is nullable and means *leave it alone*, so a tab that
 * PATCHes four keys cannot disturb a fifth it never drew. If both tabs sent the
 * whole profile, the Identity tab would be writing back a certification list it
 * read on page load — and a trainer with two tabs open, or a phone that edited
 * drawer 2a in between, would have the older of the two silently win. That is
 * not a hypothetical for four of the five tabs: certifications, experience,
 * specialities and languages are V8 columns the phone edits over this same
 * endpoint.
 *
 * **Within a tab it is still one button, never autosave.** A bio that saved as
 * it was typed would store a half-written sentence a few times a minute, and
 * chips that wrote on toggle would fire a request per click. One button, one
 * request, one message.
 *
 * Both return the saved `Identity` rather than `void`: the server canonicalises
 * the video URL and de-duplicates the list, so what the trainer typed and what
 * is now stored are different strings, and a form that kept showing the paste
 * would be showing something that is no longer the record.
 */
export type SaveResult =
  | { ok: true; identity: Identity }
  | { ok: false; message: string };

export interface IdentityInput {
  name: string;
  headline: string;
  bio: string;
  introVideoUrl: string;
  /* The redesigned Identity tab's (4 Dec 2026). Absent leaves each alone, so an older caller writes only the four. */
  city?: string;
  gender?: string;
  email?: string;
  numberOnPage?: boolean;
}

export async function saveIdentity(input: IdentityInput): Promise<SaveResult> {
  const name = input.name.trim().slice(0, MAX_NAME);
  // A client cannot accept an invite from a blank name, and the server IGNORES a
  // blank `name` rather than clearing it — so an empty value would report a
  // successful save and change nothing. Said here rather than let through.
  if (name.length === 0) {
    return { ok: false, message: 'Your name is the one thing we can’t skip.' };
  }

  if (input.email !== undefined && input.email.trim() && !looksLikeEmail(input.email.trim())) {
    return { ok: false, message: 'That email doesn’t look right — it should look like name@example.com.' };
  }

  const video = input.introVideoUrl.trim();
  // Answered before the request, because "that isn't a YouTube link" is a
  // sentence this half can write correctly and a round trip cannot improve on.
  // The server is still the authority — this only catches the obvious case.
  if (video.length > 0 && !looksLikeYouTube(video)) {
    return {
      ok: false,
      message: 'That doesn’t look like a YouTube link. Paste the link from the video’s Share button.',
    };
  }

  try {
    const identity = await patchIdentity({
      name,
      /*
       * Sent even when empty — `''` CLEARS the column, which is the correct
       * meaning of emptying a field and pressing Save, and the same rule the
       * setup list steps follow. Omitting them would make this screen able to
       * add a bio and never able to remove one.
       *
       * Cut to the caps rather than sent long: the server refuses an over-long
       * bio for the whole PATCH, which here would take the trainer's NAME down
       * with it. The textarea caps at the same number, so this is the belt to
       * its braces.
       */
      headline: input.headline.trim().slice(0, MAX_HEADLINE),
      bio: input.bio.trim().slice(0, MAX_BIO),
      introVideoUrl: video,
      ...(input.city !== undefined ? { city: input.city.trim().slice(0, MAX_CITY) } : {}),
      ...(input.gender !== undefined ? { gender: input.gender } : {}),
      ...(input.email !== undefined ? { email: input.email.trim() } : {}),
      ...(input.numberOnPage !== undefined ? { numberOnPage: input.numberOnPage } : {}),
    });
    // The account menu and every screen that greets the trainer by name read
    // `/v1/trainers/me`. Without this a renamed trainer keeps the old name in
    // the shell until a hard reload.
    revalidatePath('/', 'layout');
    return { ok: true, identity };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

/**
 * The Certifications tab's save.
 *
 * `cleanCertifications` runs here and not only in the picker, because this is
 * the last point before the column and the toggle is not the only way a list
 * can arrive — a stale tab, a replayed action, a future importer. It also does
 * the thing the caps argument turns on: over `MAX_CERTIFICATIONS` the server
 * refuses the PATCH outright rather than truncating, and a refusal is a whole
 * lost save rather than a shortened one.
 *
 * An empty list is sent, not skipped. Clearing every chip and pressing Save is
 * a real instruction — the server reads `[]` as *clear it* — and a version that
 * quietly declined to write an empty list could add a certification and never
 * remove the last one.
 */
export async function saveCertifications(
  ids: string[],
  /**
   * V56, from the redesigned tab. Each key is sent only when the tab changed it, so a backend that predates V56 (strict
   * binding: an unknown key is a 400) still saves a plain list edit. `details` is sent whole and pruned to the list here.
   */
  more: { details?: Record<string, CertificationDetail>; studyingFor?: string; studyingExpected?: string } = {},
): Promise<SaveResult> {
  try {
    const list = cleanCertifications(ids);
    const details = more.details ? cleanDetails(more.details, list) : undefined;
    const identity = await patchIdentity({
      certifications: list,
      ...(details !== undefined ? { certificationDetails: details } : {}),
      ...(more.studyingFor !== undefined ? { studyingFor: more.studyingFor.trim().slice(0, MAX_STUDYING) } : {}),
      ...(more.studyingExpected !== undefined ? { studyingExpected: more.studyingExpected } : {}),
    });
    // The preview on the Identity tab draws these, and the phone's drawer 2a
    // reads the same column.
    revalidatePath('/', 'layout');
    return { ok: true, identity };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

/**
 * The Experience tab's save.
 *
 * The band is checked against the catalogue rather than sent as typed, because
 * the column is a free 20-character string on the server and nothing downstream
 * would notice a value that is not one of the five until `labelFor` rendered it
 * raw beside a trainer's name — which is precisely the bug the missing
 * `acsm_cpt` label caused, arrived at from the other direction.
 */
/**
 * The redesigned Experience tab's save (V57). The band goes always (the phone reads it); each V57 key only when the tab
 * changed it, so a backend before V57, which refuses an unknown key, still saves a band. With a start year the server
 * sets the band itself.
 */
export async function saveExperience(input: {
  band: string;
  coachingSince?: number | null;
  showSinceYear?: boolean;
  clientsBefore?: number | null;
  coachedPlaces?: CoachedPlace[];
  experienceWith?: string[];
  highlights?: string[];
}): Promise<SaveResult> {
  if (input.band && !EXPERIENCE_BANDS.some((b) => b.id === input.band)) {
    return { ok: false, message: 'Pick one of the five bands.' };
  }
  try {
    const { band, ...rest } = input;
    const patch: IdentityPatch = {};
    if (band && input.coachingSince == null) patch.experienceBand = band;
    for (const [k, v] of Object.entries(rest)) {
      if (v !== undefined) (patch as Record<string, unknown>)[k] = v;
    }
    const identity = await patchIdentity(patch);
    revalidatePath('/', 'layout');
    return { ok: true, identity };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

export async function saveExperienceBand(band: string): Promise<SaveResult> {
  if (!EXPERIENCE_BANDS.some((b) => b.id === band)) {
    return { ok: false, message: 'Pick one of the five bands.' };
  }
  try {
    const identity = await patchIdentity({ experienceBand: band });
    revalidatePath('/', 'layout');
    return { ok: true, identity };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

/**
 * The Specialities tab's save.
 *
 * The cap of five is the picker's to enforce and is deliberately not re-applied
 * here — `lib/profile/lists.ts` gives the reason: it is a rule about what a
 * trainer should say, and silently dropping the sixth would be this file
 * editing an answer nobody asked it to touch. What IS re-applied is the
 * server's own limit, over which the PATCH is refused whole.
 *
 * An empty list is sent, not skipped. Setup refuses to leave this answer blank
 * because it is the first thing a client reads; clearing it afterwards is a
 * real instruction, and Settings is where the flow's own comment says clearing
 * an answer belongs.
 */
export async function saveSpecialities(
  ids: string[],
  /** V58. Sent only when the tab changed one, so a server before V58 (strict binding) still saves the list. */
  notes?: Record<string, string>,
): Promise<SaveResult> {
  try {
    const list = cleanList(ids);
    const kept = notes
      ? Object.fromEntries(list.filter((id) => notes[id]?.trim()).map((id) => [id, notes[id].trim().slice(0, MAX_SPECIALITY_NOTE)]))
      : undefined;
    const identity = await patchIdentity({ specialities: list, ...(kept ? { specialityNotes: kept } : {}) });
    revalidatePath('/', 'layout');
    return { ok: true, identity };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

/** The Languages tab's save. No cap of its own — see `LanguagePicker`. */
export async function saveLanguages(
  ids: string[],
  /** V59. Sent only when the tab changed one, so a server before V59 (strict binding) still saves the list. */
  levels?: Record<string, string>,
): Promise<SaveResult> {
  try {
    const list = cleanList(ids);
    const kept = levels
      ? Object.fromEntries(list.filter((id) => LANGUAGE_LEVELS.some((l) => l.id === levels[id])).map((id) => [id, levels[id]]))
      : undefined;
    const identity = await patchIdentity({ languages: list, ...(kept ? { languageLevels: kept } : {}) });
    revalidatePath('/', 'layout');
    return { ok: true, identity };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

export interface WorkPlaceInput {
  /** `'independent' | 'gym' | 'both'`, or `''` to un-answer it. */
  workMode: string;
  gymName: string;
  /** The picked place, or `null` for a typed gym. Always sent, so a typed edit unlinks. */
  gymPlace: PlaceHit | null;
  mapLink: string;
  trainingModes: string[];
  serviceAreas: string[];
  /** V60. Sent only when given, so a backend before V60 still takes the rest. */
  onlinePlatform?: string;
  onlineAnywhere?: boolean;
}

/**
 * The Work & hours tab's first save — where you work, and how.
 *
 * ── `workMode` IS NO LONGER SENT, AND THE GYM IS THE ANSWER ─────────────────
 *
 * The v1.1 trainer has no `workMode` (it was a defaults hint nothing branched on)
 * and sending it is a 400 for an unknown key. The picker is still on the screen,
 * and what it writes is the gym: *on my own* sends `gymName: ''`, which clears
 * the name and the place link together, and *at a gym* / *both* send the gym.
 * The mode comes back read off the gym (`workModeOf`), except that this hands the
 * trainer's own pick back for the session, so choosing *at a gym* does not flip
 * to *both* the moment the save lands.
 *
 * ── THE GYM GOES AS A NAME OR A PLACE, NEVER BOTH ───────────────────────────
 *
 * The server refuses `gymName` and `gymPlace` in one body, because a picked place
 * names itself and a typed name unlinks. So a picked gym sends only `gymPlace`
 * and a typed one only `gymName`. And a gym needs `gym_floor` among the training
 * modes (`GYM_NEEDS_FLOOR` otherwise), so it is added in the same save when the
 * trainer has not ticked it — the form then adopts the server's record and shows
 * it ticked, which is the honest reading of "I work at a gym".
 *
 * ── IT CAN CLEAR THE GYM, AND THAT IS NOT A SIDE EFFECT ─────────────────────
 *
 * A trainer moving from *at a gym* to *on my own* loses the gym on their profile.
 * The panel says so above the button before it happens. What must never happen is
 * the quiet version — keeping a hidden gym name because the fields are no longer
 * on screen, so a client reads a gym the trainer does not work at.
 *
 * The other three are pure profile: nothing in InclineYou branches on `mapLink`,
 * `trainingModes` or `serviceAreas`, exactly like V33's identity block.
 */
export async function saveWorkPlace(input: WorkPlaceInput): Promise<SaveResult> {
  const mode = input.workMode.trim();
  // Checked against the catalogue rather than sent as typed, the same call
  // `saveExperienceBand` makes: nothing stores the mode any more, but the screen
  // that reads it back should not be handed a fourth value.
  if (mode !== '' && asWorkMode(mode) === null) {
    return { ok: false, message: 'Pick one of the three, or clear the answer.' };
  }

  const independent = mode === 'independent';
  // The gym fields are not on screen for an independent trainer, so what is in
  // their state is whatever was loaded. Cleared explicitly rather than sent
  // back: see the note above.
  const gymName = independent ? '' : input.gymName.trim().slice(0, MAX_GYM_NAME);
  const mapLink = independent ? '' : input.mapLink.trim();

  // Answered here because "that isn't a link" is a sentence this half can write
  // correctly and a round trip cannot improve on. The server is still the
  // authority — this only catches the trainer who pasted their address.
  if (mapLink.length > 0 && !looksLikeUrl(mapLink)) {
    return {
      ok: false,
      message:
        'That doesn’t look like a link. Paste the one from the map’s Share button — it starts with https://',
    };
  }

  const modes = cleanList(input.trainingModes);
  const namesAGym = gymName !== '';

  try {
    const identity = await patchIdentity({
      /*
       * Sent whole, empty values included. `''` and `[]` CLEAR, which is the
       * correct meaning of un-answering, and a version that skipped them could
       * add a map link and never remove one.
       */
      ...(namesAGym && input.gymPlace
        ? { gymPlace: input.gymPlace }
        : { gymName }),
      mapLink,
      trainingModes: namesAGym && !modes.includes('gym_floor') ? [...modes, 'gym_floor'] : modes,
      // Free text rather than ids, so each one is normalised before the server
      // de-duplicates — "HSR  Layout" and "HSR Layout" are one area.
      serviceAreas: cleanList(input.serviceAreas.map(cleanArea)),
      ...(input.onlinePlatform !== undefined ? { onlinePlatform: input.onlinePlatform } : {}),
      ...(input.onlineAnywhere !== undefined ? { onlineAnywhere: input.onlineAnywhere } : {}),
    });
    // The gym heads the gym group on the Money screen and decides whether the
    // Packages screen draws a gym price list.
    revalidatePath('/', 'layout');
    return {
      ok: true,
      identity: {
        ...identity,
        // The trainer's own pick, while it agrees with the gym on file.
        workMode:
          identity.gymName !== '' && (mode === 'gym' || mode === 'both')
            ? mode
            : workModeOf(identity.gymName),
      },
    };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

export interface GymInput {
  /** `''` turns Gym share off: the gym and its map link are cleared. */
  gymName: string;
  /** The picked directory place; null for a typed gym. */
  gymPlace: PlaceHit | null;
  mapLink: string;
}

/**
 * THE GYM, FROM THE GYM SHARE PAGE (4 Dec 2026) — the one place a trainer sets, changes or turns off their gym.
 *
 * Work & hours used to own it and the Packages page had a second field; both are read-only now. The rules are
 * `saveWorkPlace`'s: a picked place goes as `gymPlace`, a typed name as `gymName`, never both; a gym needs `gym_floor`
 * among the training modes, so it is added when missing (read from the stored record — this save does not draw the
 * modes); and clearing the gym clears the map link with it. Turning Gym share off deletes nothing in the book:
 * pay terms, payouts and gym packs stay, and come back with the gym.
 */
export async function saveGym(input: GymInput): Promise<SaveResult> {
  const gymName = input.gymName.trim().slice(0, MAX_GYM_NAME);
  const on = gymName !== '' || input.gymPlace !== null;
  const mapLink = on ? input.mapLink.trim() : '';
  if (mapLink.length > 0 && !looksLikeUrl(mapLink)) {
    return {
      ok: false,
      message: 'That doesn’t look like a link. Paste the one from the map’s Share button — it starts with https://',
    };
  }
  try {
    const current = await getIdentity();
    const modes = cleanList(current.trainingModes);
    const identity = await patchIdentity({
      ...(on && input.gymPlace ? { gymPlace: input.gymPlace } : { gymName: on ? gymName : '' }),
      mapLink,
      ...(on && !modes.includes('gym_floor') ? { trainingModes: [...modes, 'gym_floor'] } : {}),
    });
    // The layout reads the gym for the Business pane's *Gym share* row.
    revalidatePath('/', 'layout');
    return { ok: true, identity: { ...identity, workMode: workModeOf(identity.gymName) } };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

export interface SocialInput {
  instagramUrl: string;
  youtubeUrl: string;
  /** V61. Each sent only when given, so a backend before V61 still takes the first two. */
  googleReviewsUrl?: string;
  websiteUrl?: string;
  facebookUrl?: string;
}

/**
 * The Social links tab's save — V35, and the only fields on this profile that
 * point OFF this product.
 *
 * ── BOTH SENT WHOLE, EMPTY INCLUDED ─────────────────────────────────────────
 *
 * `''` CLEARS, the same contract every other tab here relies on. A trainer who
 * has changed handles has to be able to remove the old one, and a version that
 * skipped blanks could add a link and never take one away — the failure mode
 * that would leave a client tapping through to a dead account.
 *
 * ── AND WHY THE TWO CHECKS BELOW ARE HERE AND NOT ONLY ON THE SERVER ────────
 *
 * `SocialLink.java` is the parser and stays the authority. These two catch the
 * pastes whose refusal this half can word better than a round trip can: a link
 * to one reel instead of an account, and — the likely one — the intro VIDEO
 * pasted into the channel field, which is a real string the trainer has, one
 * tab away from the field that wants it.
 */
export async function saveSocialLinks(input: SocialInput): Promise<SaveResult> {
  const instagram = input.instagramUrl.trim();
  const youtube = input.youtubeUrl.trim();

  if (instagram.length > 0 && !looksLikeInstagram(instagram)) {
    return {
      ok: false,
      message:
        'That doesn’t look like an Instagram profile. Your handle on its own works — @yourname.',
    };
  }
  if (youtube.length > 0 && !looksLikeYouTubeChannel(youtube)) {
    return {
      ok: false,
      message: looksLikeVideo(youtube)
        ? 'That is a link to one video. This field wants your channel — the Identity tab has a place for a video.'
        : 'That doesn’t look like a YouTube channel. Your handle on its own works — @yourname.',
    };
  }

  const google = input.googleReviewsUrl?.trim();
  const website = input.websiteUrl?.trim();
  const facebook = input.facebookUrl?.trim();
  if (google && !looksLikeGoogleListing(google)) {
    return { ok: false, message: 'That isn’t a Google link. Open your listing on Google Maps, tap Share, and paste that link.' };
  }
  if (website && !looksLikeWebsite(website)) {
    return { ok: false, message: 'That doesn’t look like a web address. It reads like yourname.in.' };
  }
  if (facebook && !looksLikeFacebook(facebook)) {
    return { ok: false, message: 'That doesn’t look like a Facebook page. Paste your page’s link, not a post.' };
  }

  try {
    const identity = await patchIdentity({
      // Cut to the cap rather than sent long, the same belt-and-braces as the
      // bio: the server refuses an over-long value for the WHOLE patch, which
      // here would take the other link down with it.
      instagramUrl: instagram.slice(0, MAX_SOCIAL_LINK),
      youtubeUrl: youtube.slice(0, MAX_SOCIAL_LINK),
      ...(google !== undefined ? { googleReviewsUrl: google.slice(0, MAX_SOCIAL_LINK) } : {}),
      ...(website !== undefined ? { websiteUrl: website.slice(0, MAX_SOCIAL_LINK) } : {}),
      ...(facebook !== undefined ? { facebookUrl: facebook.slice(0, MAX_SOCIAL_LINK) } : {}),
    });
    // The Identity tab's preview card draws both handles.
    revalidatePath('/', 'layout');
    return { ok: true, identity };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

export type WeekResult = { ok: true } | { ok: false; message: string };

/**
 * The Work & hours tab's second save — the working week.
 *
 * ── IT IS A SEPARATE ACTION, NOT A SEPARATE BUTTON ──────────────────────────
 *
 * This and `saveWorkPlace` are two records, in two tables, over two protocols,
 * with two failure modes — which is why they are two functions. It is NOT why
 * they were briefly two buttons: `WorkPanel` has one Save, calls whichever of
 * these two the trainer's edits actually require, and writes the partial
 * failure out properly instead of designing around it. A trainer does not know
 * that their gym's name and their Tuesday morning live in different tables.
 *
 * **`WorkPanel` only calls this when the week half is dirty, and that is a
 * correctness rule rather than an optimisation.** `WeekPicker` shows one set of
 * windows standing for every day, so writing the week back untouched would
 * flatten a Saturday that genuinely differs. The guard below is the second
 * line of that defence, not the first.
 *
 * ── ONE PATCH, ONLY THE DAYS THAT CHANGED ────────────────────────────────────
 *
 * `PATCH /v1/working-hours` replaces exactly the weekdays it names and leaves the
 * rest alone, so the days whose stored answer already equals the new one are
 * simply not listed — pressing Save on an untouched week is zero writes, and a
 * Saturday that genuinely differs is never rewritten by a save that did not touch
 * it. A day the picker unticked is listed with `windows: []`, which is a rest day.
 * The server checks every rule before its first write, so an overlap or a window
 * that runs backwards refuses the whole request and changes nothing.
 */
export async function saveWorkingWeek(
  days: number[],
  windows: HourWindow[],
): Promise<WeekResult> {
  const merged = mergeWindows(windows);
  /*
   * Refused rather than written. In setup this shape means "I did not answer",
   * and Skip for now is there to say so; here there is no Skip, and writing it would
   * close all seven days — which is a much louder claim than an unanswered
   * question, and the one that leaves add-client with no slots to offer and the
   * day ribbon with no ground to draw on.
   */
  if (days.length === 0 || merged.length === 0) {
    return {
      ok: false,
      message:
        'A week needs at least one day and one window — clients’ sessions are booked out of these.',
    };
  }

  try {
    const stored = await getWorkingWeek();
    const changes: { weekday: number; windows: HourWindow[] }[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const before = mergeWindows(stored.filter((h) => h.weekday === weekday));
      const after = days.includes(weekday) ? merged : [];
      if (sameWindows(before, after)) continue;
      changes.push({ weekday, windows: after });
    }
    await patchWorkingHours(changes);
    // Every screen drawn on the working windows: the day ribbon, the schedule's
    // ground, and add-client's slot list.
    revalidatePath('/today');
    revalidatePath('/schedule');
    revalidatePath('/settings/profile/work');
    return { ok: true };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

/**
 * The working week, DAY BY DAY — what the Work & hours tab's weekly editor
 * saves. `perDay[0]` is Monday … `perDay[6]` Sunday; an empty day is a rest day.
 *
 * Only weekdays whose merged windows differ from what is stored are sent, so a
 * day the trainer did not touch is never rewritten.
 */
export async function saveWorkingDays(perDay: HourWindow[][]): Promise<WeekResult> {
  const merged = Array.from({ length: 7 }, (_, d) => mergeWindows(perDay[d] ?? []));
  if (merged.every((w) => w.length === 0)) {
    return {
      ok: false,
      message: 'Give at least one day some hours — clients’ sessions are booked out of these.',
    };
  }

  try {
    const stored = await getWorkingWeek();
    const changes: { weekday: number; windows: HourWindow[] }[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const before = mergeWindows(stored.filter((h) => h.weekday === weekday));
      if (sameWindows(before, merged[weekday])) continue;
      changes.push({ weekday, windows: merged[weekday] });
    }
    if (changes.length > 0) await patchWorkingHours(changes);
    revalidatePath('/today');
    revalidatePath('/schedule');
    revalidatePath('/settings/profile/work');
    return { ok: true };
  } catch (error) {
    return { ok: false, message: messageFor(error) };
  }
}

/** Re-read after a failed save, so the form can offer the stored value back. */
export async function reloadIdentity(): Promise<Identity | null> {
  try {
    return await getIdentity();
  } catch {
    return null;
  }
}

/**
 * A refusal, as a sentence.
 *
 * The server's own `detail` wins wherever it wrote one — `lib/packs/api.ts`
 * records what happens when it is not read: *"A pack needs a price"* reaching
 * the log and never the trainer. The cases below are the ones with no detail.
 */
function messageFor(error: unknown): string {
  /*
   * TWO ERROR CLASSES, ONE SENTENCE WRITER.
   *
   * The working-week save writes through `lib/setup/api.ts`, which throws
   * `SetupApiError`, while everything else on this screen throws
   * `ProfileApiError`. They carry the same two fields for the same two reasons
   * and neither is a subclass of the other, so this reads the shape rather than
   * the name. Without it a rejected push would fall through to *"That didn't
   * save"* and drop the server's own reason — the exact defect `lib/packs/api.ts`
   * records, where *"A pack needs a price"* reached the log and never the
   * trainer.
   */
  if (error instanceof ProfileApiError || error instanceof SetupApiError) {
    if (error.detail) return error.detail;
    if (error.status === null) {
      return 'Couldn’t reach the server. Nothing was saved — your changes are still here.';
    }
    if (error.status === 401 || error.status === 403) {
      return 'Your session expired. Sign in again.';
    }
    if (error.status === 429) {
      return 'Too many saves in a minute. Wait a moment and try again.';
    }
  }
  return 'That didn’t save. Try again in a moment.';
}
