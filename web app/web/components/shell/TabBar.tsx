'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import type { DeckSession } from '@/lib/today/deck';
import { useDismiss } from '@/lib/ui/dismiss';
import { closeOpenSurface, useExclusiveSurface } from '@/lib/ui/surface';
import { rupees } from '@/lib/today/time';
import { loadLauncherFigures, type LauncherFigures } from '@/lib/shell/actions';
import {
  BAR, HIDDEN_FROM_BAR, PRIMARY,
  type Destination, type RailBadge, type RailCounts, type RailKey,
  activePageKey, groupPages, moreBadge,
} from './nav';
import { Check, Dots6, Plus } from './Icons';
import { AddSheet } from './AddSheet';
import { useNavFlags, visiblePages } from './NavFlags';
import { Avatar } from '@/web-components/ui/Avatar';

/**
 * THE RAIL, AT 390px — three destinations, a raised +, and a door to the other two.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * WHY THIS EXISTS AT ALL, GIVEN THE RAIL'S WHOLE ARGUMENT
 *
 * `Rail.tsx` opens with it: "the app's navigation drawer is a whole screen you
 * have to open; here it is furniture you never open", and the heuristic audit
 * calls that "the single largest recognition win in the port". Ten destinations
 * permanently visible.
 *
 * The rail does not fit a phone at any length. `.app` is a grid of `248px + 1fr`,
 * so on a 390px screen the rail took 248 of them and left 142px for the whole day
 * — not a degraded screen, an unusable one. Something had to give, and there were
 * only three candidates: put the rail behind a hamburger, shrink it to 64px of
 * icons, or keep some of it visible and put the rest one tap away.
 *
 * The first is the phone's drawer, re-created, which is the thing the audit
 * credits this half with deleting. The second spends 16% of the width on a column
 * whose labels are gone and whose tooltips do not exist under a finger. The third
 * keeps the recognition win where it is worth most and pays for it only in the
 * six destinations a trainer opens least — and `nav.tsx` explains why the four
 * that stay are not a fresh choice: they are the phone's four. Its own correction
 * there is worth reading before touching this file — same four destinations, a
 * different order and two different words, both on purpose.
 *
 * ── AND THE SHEET IS NOT A SECOND NAVIGATION SYSTEM ──────────────────────────
 *
 * Everything in it comes from the same list the rail draws, plus today's pins and
 * the account — so the sheet cannot offer a destination the rail does not, and
 * cannot miss one it does. The one thing it adds is the account, because the
 * rail's foot is inside the half that is hidden, and **sign-out was already the
 * one thing the shell could not do**; leaving it behind a `display:none` would put
 * a trainer on a shared gym phone back where `AccountMenu.tsx` found them.
 *
 * *Team* is in that account group and not among the destinations, which is where
 * `AccountMenu.tsx` puts it in the rail — same shelf, both widths.
 *
 * ── AND THE CENTRE + IS NOT A FIFTH DESTINATION ──────────────────────────────
 *
 * `NavBar.tsx` on the phone states the rule this copies: "the centre + is not a
 * fifth tab and never takes the selected state — it opens a sheet and the tab you
 * were on is still the tab you are on". So it is the one control in the bar that
 * is not a `<Link>`, it carries no `aria-current`, and it is the only one that
 * ignores the label pattern below: a labelled 46px FAB would push the two tabs to
 * its right under their minimum width, which is the app's reason and holds here
 * for the same arithmetic.
 *
 * It sits between slots 2 and 3, which is where the phone puts it, so a trainer's
 * thumb finds it in the same place on both halves.
 *
 * **Five slots, and the + is RAISED.** A centre action only looks centred if what
 * flanks it is symmetrical, so the bar is `Today · Schedule · (+) · Clients ·
 * More`: two tabs, the action, a tab and the door. `nav.tsx`'s `BAR_ORDER` is
 * where that order is decided and why it is not the rail's.
 *
 * *Programs* and *Business* are what came off, and `nav.tsx`'s `BAR` carries the
 * argument plus the one thing it cost — the pending badge is the only `alert` in the
 * shell, so it is summed into the dot on *More* rather than lost.
 * `HIDDEN_FROM_BAR` is read by the sheet below, so a destination the bar drops is
 * a destination the sheet gains, by construction rather than by two people
 * remembering.
 *
 * **Raised, not inline.** It sits ~13px above the bar's top edge with a ring in
 * the bar's own background colour, so it reads as sitting ON the bar rather than
 * in it — which is what "not a fifth tab" looks like when the row is otherwise
 * four identical columns. It costs 13px of the day scrolling underneath it, which
 * is why `.body` carries extra bottom padding under 900px; and it is the reason
 * `.tabs` cannot take `overflow:hidden`, ever.
 *
 * ── WHAT THE BAR DELIBERATELY DOES NOT DO ────────────────────────────────────
 *
 * It does not hide on scroll. A bar that slides away buys back 56px and costs the
 * trainer the ability to point at where they are going; on a screen whose whole
 * job is triage, the queue is what scrolls and the destinations are what stay.
 * And it is `<nav>` rather than `role="tablist"` — these are page loads, not tab
 * panels, and a tablist promises arrow-key movement between panels that do not
 * exist.
 */

/* ───────────────────────────────────────────────────────────── the bar ── */

/**
 * Where the + goes: after slot 2.
 *
 * `Math.ceil(tabs.length / 2)` in `NavBar.tsx`, and here it is 2 of 3 rather than
 * 2 of 4 — because *More* is the fourth column of this row even though it is not a
 * destination. Two tabs, the action, then a tab and the door: symmetrical to the
 * eye, which is the whole reason the + is in the middle.
 *
 * It is a constant rather than `Math.ceil(BAR.length / 2)` because it is a fact
 * about the ROW (four columns around a centre), not about the list — deriving it
 * would silently re-centre the + the day `HIDDEN_FROM_BAR` changes by one.
 */
const SPLIT = 2;

function Dot({ badge }: { badge?: RailBadge }) {
  if (!badge) return null;
  // Empty text is the "there is something here" mark — see `moreBadge`. A figure
  // renders as a figure; a badge with nothing in it renders as a dot.
  const bare = badge.text === '';
  return (
    <span
      className={`tabs__n${badge.tone ? ` tabs__n--${badge.tone}` : ''}${bare ? ' tabs__n--dot' : ''}`}
      aria-label={badge.label}
      role="status"
    >
      {badge.text}
    </span>
  );
}

function Tab({
  dest,
  current,
  badge,
}: {
  dest: Destination;
  current: RailKey;
  badge?: RailBadge;
}) {
  return (
    <Link
      className="tabs__i"
      href={dest.href}
      onClick={closeOpenSurface}
      {...(dest.key === current ? { 'aria-current': 'page' as const } : {})}
    >
      <span className="tabs__ic">
        {dest.icon}
        <Dot badge={badge} />
      </span>
      {/*
        THE LABEL IS ALWAYS DRAWN, never only under the selected tab.
        An icon-only bar is recall — the trainer has to remember which glyph is
        the money book — and recognition over recall is the one heuristic this
        whole shell is built on. Five labels at 10px fit 320px with room; the
        alternative saves nothing anybody needed.
      */}
      <span className="tabs__t">{dest.label}</span>
    </Link>
  );
}

export function TabBar({
  current,
  tabs,
  counts = {},
  pins = [],
  firstRun = false,
}: {
  current: RailKey;
  /** Kept for the callers; the account now lives in `AccountSheet.tsx`. */
  trainerName: string;
  trainerPhone?: string | null;
  /**
   * A FLAT BAR OF N TABS, for the client portal — no centre +, no *More*.
   *
   * Absent, the bar is the trainer's: three tabs around a raised action with a
   * door to the two destinations it dropped, and every argument in this file's
   * header applies to it unchanged.
   *
   * Present, it is `CLIENT_PRIMARY`'s four, drawn flat. Three things follow, and
   * each is why this is a parameter rather than a second component:
   *
   *   · **No +.** A trainer CREATES — clients, sessions, exercises, payments —
   *     and a client creates exactly one thing, a workout, started from the one
   *     button Home is arranged around. `nav.tsx`'s `CLIENT_PRIMARY` carries
   *     the argument, and `NavBar.tsx` on the phone reached it first: it draws
   *     no + for the client role at all.
   *   · **No *More*.** There is nothing behind it. `HIDDEN_FROM_BAR` exists
   *     because five labelled slots plus a raised action is six targets on a
   *     390px screen; four labelled slots and no action is four, which fits
   *     320px with room. That is the "four tabs, no more" rule paying for
   *     itself a second time.
   *   · **No `SPLIT`.** That constant is a fact about a row with a centre
   *     action in it, and this row has none — deriving a midpoint here would
   *     put a gap in the middle of four tabs for no reason.
   *
   * `Tab` itself is untouched and shared, which is the point: one `.tabs__i`,
   * one `aria-current`, one always-drawn label, one badge.
   */
  tabs?: Destination[];
  counts?: RailCounts;
  pins?: DeckSession[];
  firstRun?: boolean;
}) {
  // The same rule the rail applies, for the same reason: a bar claiming *Clients
  // 22* beside *Add your first client* is the defect one level out. The exercise
  // library's count used to survive `firstRun` here because it was true on day
  // one; the library is a tab inside Programs now and counts itself.
  const shown: RailCounts = firstRun ? {} : counts;
  const behind = moreBadge(shown);

  const sheetId = useId();
  const addId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const [open, setOpenState] = useState(false);
  /*
   * TWO SHEETS, ONE AT A TIME, and this is a single piece of state rather than two
   * booleans on purpose: two would allow *More* and the + to be open together —
   * sheet on sheet, both anchored to the same bottom edge, the second one
   * mounting over the first's grip. `null` is the closed state of both.
   */
  const [added, setAdded] = useState(false);

  /**
   * Closing returns focus to the trigger, which is `AccountMenu.tsx`'s reasoning
   * unchanged: the button is the last thing in the bar's tab order, and a
   * keyboard user who presses Escape in an overlay that then unmounts is
   * returned to the top of the document.
   *
   * A sheet that survives a navigation is a sheet covering the screen it just
   * took you to, so every row inside it closes on click — the click rather than
   * an effect on the pathname, because the sheet unmounts before the new page
   * renders either way and the click is the moment the trainer decided.
   */
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    if (next) setAdded(false);
    if (!next) trigger.current?.focus();
  }, []);

  const setAdd = useCallback((next: boolean) => {
    setAdded(next);
    if (next) setOpenState(false);
    if (!next) addTrigger.current?.focus();
  }, []);

  /* And one at a time across the whole shell (`lib/ui/surface.ts`): either of
     these opening closes the account sheet, the bell or search, and any of those
     opening closes these — with the plain setters, so focus stays with the
     surface that is arriving. */
  useExclusiveSurface(open, () => setOpenState(false));
  useExclusiveSurface(added, () => setAdded(false));

  /**
   * EACH SHEET'S OWN WAY OUT, BORROWED BY THE BUTTON THAT OPENED IT.
   *
   * Both buttons are toggles, and a toggle that closes by flipping a boolean
   * unmounts the box — which is the one dismissal that skips the exit
   * transition, and it is the one a thumb reaches for most. The sheets run
   * `useDismiss`, so each hands its `dismiss` up here on mount and the button
   * calls that instead of `setOpen(false)`.
   *
   * A ref and not state: this changes on mount and unmount, and re-rendering
   * the bar because a sheet appeared is a render of five tabs for nothing.
   * `?? setOpen(false)` is the honest fallback rather than a guard — if a sheet
   * ever renders without registering, the button still closes it, just without
   * the 180ms.
   *
   * The callbacks are `useCallback`ed because each is in the child's effect
   * dependency list, and a fresh identity every render would re-register on
   * every keystroke anywhere in the shell.
   */
  const moreOut = useRef<(() => void) | null>(null);
  const addOut = useRef<(() => void) | null>(null);
  const moreReady = useCallback((fn: () => void) => { moreOut.current = fn; }, []);
  const addReady = useCallback((fn: () => void) => { addOut.current = fn; }, []);
  const closeMore = useCallback(() => {
    if (moreOut.current) moreOut.current();
    else setOpen(false);
  }, [setOpen]);
  const closeAdd = useCallback(() => {
    if (addOut.current) addOut.current();
    else setAdd(false);
  }, [setAdd]);

  // Whether the current screen is one of the ones behind *More* — Programs,
  // Business, Settings and Team. Without it the bar has no selected slot at all on
  // those pages, which reads as "you are nowhere". `BAR` and not `PRIMARY`: the
  // test is "does the bar draw a tab for where I am", and it does not draw one for
  // the two primaries it dropped.
  const inMore = !BAR.some((d) => d.key === current);
  const moreLabel = HIDDEN_FROM_BAR.includes(current)
    ? (PRIMARY.find((d) => d.key === current)?.label ?? 'More')
    : 'More';

  /* The client's bar. Returned before any of the trainer's state is used —
     the hooks above still run, which is what the rules of hooks require, and
     nothing they hold is read on this path. */
  if (tabs) {
    return (
      <nav className="tabs" aria-label="Sections">
        {tabs.map((d) => (
          <Tab key={d.key} dest={d} current={current} badge={shown[d.key as keyof RailCounts]} />
        ))}
      </nav>
    );
  }

  return (
    <>
      <nav className="tabs" aria-label="Sections">
        {BAR.slice(0, SPLIT).map((d) => (
          <Tab key={d.key} dest={d} current={current} badge={shown[d.key as keyof RailCounts]} />
        ))}

        {/*
          THE CENTRE ACTION. A `<button>` in a `<nav>` labelled *Sections*, which
          is a small lie about its parent and the lesser of the two available: the
          alternative is a second landmark for one control, and a bar that looks
          like one row to the eye should be one row to a reader.

          No label, no `aria-current`, and `aria-label="Add"` is the app's own
          accessible name for it. `.tabs__t` is absent rather than empty — an empty
          span still takes the row's line-height and lifted the FAB 12px above its
          neighbours' glyphs.
        */}
        <button
          className="tabs__i tabs__i--add"
          type="button"
          ref={addTrigger}
          aria-label={added ? 'Close' : 'Add'}
          aria-haspopup="dialog"
          aria-expanded={added}
          aria-controls={added ? addId : undefined}
          onClick={() => (added ? closeAdd() : setAdd(true))}
        >
          <span className="fab">
            <Plus size={22} />
          </span>
        </button>

        {BAR.slice(SPLIT).map((d) => (
          <Tab key={d.key} dest={d} current={current} badge={shown[d.key as keyof RailCounts]} />
        ))}

        <button
          className="tabs__i"
          type="button"
          ref={trigger}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? sheetId : undefined}
          {...(inMore ? { 'aria-current': 'page' as const } : {})}
          data-testid="more-menu"
          onClick={() => (open ? closeMore() : setOpen(true))}
        >
          <span className="tabs__ic">
            <Dots6 />
            <Dot badge={behind} />
          </span>
          {/* THE SLOT SAYS WHERE YOU ARE (2 Dec 2026). Inside Business or Fitness it
              reads that section's name, lit, instead of a lit *More* that told a
              trainer on Payments nothing. The grid glyph never changes, so it is
              still recognisably the same button; only the word under it does. */}
          <span className="tabs__t" key={moreLabel}>{moreLabel}</span>
        </button>
      </nav>

      {added && <AddSheet id={addId} onClose={() => setAdd(false)} onReady={addReady} />}

      {open && (
        <MoreSheet
          id={sheetId}
          current={current}
          counts={shown}
          pins={firstRun ? [] : pins}
          onClose={() => setOpen(false)}
          onReady={moreReady}
        />
      )}
    </>
  );
}

/* ─────────────────────────────────────────────────────────── the sheet ── */

/**
 * A bottom sheet, and every one of those three words is a decision.
 *
 * **Bottom**, because it is opened from the bottom bar and a surface that appears
 * at the opposite end of the screen from the finger that summoned it breaks the
 * one spatial relationship a phone has to offer.
 *
 * **Sheet** rather than a full screen, because the day behind it is the reason
 * the trainer is here — the same argument `Palette.tsx` makes about opening over
 * the real deck rather than a blanked one. It caps at 78% of the viewport so
 * there is always some of the day showing above it.
 *
 * **Scrolls its own body**, because on a 320px-tall landscape phone six
 * destinations, five pins and an account do not fit anything.
 */
function MoreSheet({
  id,
  current,
  counts,
  pins,
  onClose,
  onReady,
}: {
  id: string;
  current: RailKey;
  counts: RailCounts;
  pins: DeckSession[];
  onClose: () => void;
  /**
   * Hands the bar a way to dismiss this sheet WITH its exit motion.
   *
   * The *More* button is a toggle, so pressing it while the sheet is open used
   * to call `setOpen(false)` and unmount the box — which is the one path that
   * skipped the animation, and it is the path a thumb takes most. The state
   * stays in `TabBar` (it owns which of the two sheets is open) and the wait
   * lives here (it owns the element), so the button borrows the second.
   */
  onReady?: (dismiss: () => void) => void;
}) {
  /**
   * THE EXIT, AND THE REASON IT IS NOT JUST A CLASS.
   *
   * `.sheet` now rises on a transition and leaves on one, and a transition can
   * only leave while its box is still mounted — so closing is two steps: put
   * the closed state back, then unmount. `useDismiss` is the wait, and it asks
   * the element what is actually running rather than counting: under
   * `prefers-reduced-motion` the stylesheet sets `transition:none`, nothing is
   * running, and the sheet closes on the spot with no timer to get wrong.
   *
   * `dismiss` replaces `onClose` for every way OUT of the sheet — Escape, the
   * scrim, and the bar's own *More* button through `onReady`. It deliberately
   * does NOT replace it on the rows: those are navigations, and holding a
   * scrim over the screen the trainer just asked for is the sheet outstaying
   * the decision that closed it.
   *
   * One ref, not two. The hook needs the element to ask it about transitions
   * and the focus call below needs the same element to find its first control.
   */
  const { closing, dismiss, ref: panel } = useDismiss<HTMLDivElement>(onClose);

  useEffect(() => { onReady?.(dismiss); }, [onReady, dismiss]);

  /* Read here rather than passed down from `AppShell`: `current` is a RailKey and
     names the SECTION, which is all the bar's five tabs ever needed. The sheet's
     section groups mark a PAGE, and no key exists for one. */
  const pathname = usePathname();

  // Escape, and focus into the sheet on the render that created it. Both are the
  // obligations of `aria-modal`, and a modal that keeps focus outside itself is
  // an overlay a keyboard user can tab behind.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss();
      }
    };
    document.addEventListener('keydown', onKey);
    /* `preventScroll`, AND IT IS THE WHOLE BUG REPORT.

       MEASURED BUG, REPORTED as *the background screen is moving when clicking
       More*. The sheet now MOUNTS at `translateY(100%)` — `@starting-style`'s
       pose, 658px below the fold — and this line then asked the browser to put
       the first row where a user could see it. The browser obliged the only way
       it can: it scrolled the nearest scrollport, which is `.app`.

       `.app` is `overflow:hidden`, and **`hidden` still creates a scrollport**.
       There is no scrollbar and a finger cannot drag it, so nothing in the app
       had ever scrolled it and nothing looked scrollable — but `focus()` can,
       and did. MEASURED at 390x700 on `/today`: `.app.scrollTop` went 0 to
       **421.6px**, putting the top bar at `y:-421.6` and the tab bar in the
       middle of the screen. The whole shell slid up behind the sheet and stayed
       there.

       Isolated rather than assumed — the same focus call with and without this
       flag, three times each: without it 421.6px, with it 0.

       It is the RIGHT answer here and not a workaround. The element is not
       off-screen because it is somewhere else; it is off-screen because it is
       240ms into arriving, and it will be in the middle of the viewport when it
       stops. Scrolling the page to chase a box that is already on its way is
       the browser solving a problem that is in the act of solving itself.

       `.app` was hardened as well — webapp.css now says `overflow:clip`, which
       clips exactly as `hidden` did and creates no scrollport at all, so no
       future `focus()` or `scrollIntoView` anywhere in the product can move the
       shell. This flag is the fix; that is the class. */
    panel.current?.querySelector<HTMLElement>('a,button')?.focus({ preventScroll: true });
    return () => document.removeEventListener('keydown', onKey);
  }, [dismiss, panel]);

  /* THE LAUNCHER (2 Dec 2026). The sheet was a column of ~16 rows — the section
     pages, then the pins, then the account, theme and sign out — two and a half
     screens of scrolling. It is places only now (the account is behind the
     initials in the top bar, `AccountSheet.tsx`), each page a tile, and the
     SECTION YOU ARE IN COMES FIRST: on Payments, Business's pages are the first
     row, which is the row nearest the thumb that opened the sheet. Elsewhere
     Business leads, for the reason the old sort gave — the money book is the
     retention hook and already a tap further away on a phone than at a desk. */
  const flags = useNavFlags();
  const reachable = new Set(BAR.map((b) => b.href));

  /* THE MONEY FIGURES, read as the sheet opens (`lib/shell/actions.ts` says why
     not in the layout). Until they land — or if they cannot be read — a tile
     shows its one-line description, so nothing jumps and nothing says ₹0 falsely. */
  const [figures, setFigures] = useState<LauncherFigures | null>(null);
  useEffect(() => {
    let alive = true;
    loadLauncherFigures().then((f) => { if (alive) setFigures(f); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  type Figure = { text: string; tone?: 'alert' | 'strong' };
  const figureFor = (pageKey: string): Figure | null => {
    if (!figures) return null;
    if (pageKey === 'transactions') {
      /* A client's "I've paid" waiting on the trainer outranks the debt: it is the
         one figure here the trainer can clear in a tap. */
      if (figures.toConfirm) return { text: `${figures.toConfirm} to confirm`, tone: 'strong' };
      if (figures.owed > 0) return { text: `${rupees(figures.owed)} owed`, tone: figures.overdue > 0 ? 'alert' : 'strong' };
      return { text: 'Nothing owed' };
    }
    /* "₹14,400 in Dec", not "this month": a tile holds ~18 characters at 390px and
       "₹14,400 this month" is 18, so it ellipsised exactly where the word mattered. */
    if (pageKey === 'overview' && figures.collected > 0) {
      return { text: `${rupees(figures.collected)} in ${new Date().toLocaleString('en-IN', { month: 'short' })}` };
    }
    return null;
  };
  /* Red only when something is past its grace: owed-but-not-late is ink, the
     never-shame rule applied to the trainer's own book. */
  const headFor = (key: RailKey): Figure | null =>
    key === 'biz' && figures && figures.owed > 0
      ? { text: `${rupees(figures.owed)} owed`, tone: figures.overdue > 0 ? 'alert' : undefined }
      : null;

  const lead: RailKey = PRIMARY.some((d) => d.key === current && (d.pages?.length ?? 0) > 1) ? current : 'biz';
  const sections = PRIMARY.filter((d) => (d.pages?.length ?? 0) > 1).sort(
    (a, b) => Number(b.key === lead) - Number(a.key === lead),
  );
  const dropped = PRIMARY.filter((d) => HIDDEN_FROM_BAR.includes(d.key) && (!d.pages || d.pages.length <= 1));

  const section = (d: Destination) => {
    /* A page the bar already reaches (*All clients* is the Clients tab) is not
       drawn twice — except in the section you are standing in, where the full
       set is the honest map of where you can go from here. */
    const pages = visiblePages(d.pages ?? [], flags).filter((p) => d.key === current || !reachable.has(p.href));
    if (pages.length === 0) return null;
    const active = activePageKey(pages, pathname);
    const badge = counts[d.key as keyof RailCounts];
    const head = headFor(d.key);
    return (
      <div key={d.key} className="sheet__g launch" role="group" aria-label={d.label}>
        <p className="launch__h">
          <b>{d.label}</b>
          {head ? (
            <span className={`launch__n${head.tone ? ` launch__n--${head.tone}` : ''}`}>{head.text}</span>
          ) : badge && (
            <span className={`launch__n${badge.tone ? ` launch__n--${badge.tone}` : ''}`} aria-label={badge.label}>
              {badge.text}
            </span>
          )}
        </p>
        {groupPages(pages).map((bucket) => (
          <div key={bucket.group ?? ''} {...(bucket.group ? { role: 'group', 'aria-label': `${d.label}: ${bucket.group}` } : {})}>
            {bucket.group && <p className="sheet__sg" aria-hidden="true">{bucket.group}</p>}
            <div className="launch__tiles">
              {bucket.pages.map((page) => {
                const fig = figureFor(page.key);
                return (
                <Link
                  key={page.key}
                  className={`launch__t${page.off ? ' is-off' : ''}`}
                  href={page.href}
                  onClick={onClose}
                  {...(page.key === active && d.key === current ? { 'aria-current': 'page' as const } : {})}
                >
                  {page.icon}
                  <span className="launch__l">
                    <b>{page.label}</b>
                    {page.off ? (
                      <i>Set up your gym to turn it on</i>
                    ) : fig ? (
                      <i className={`launch__f${fig.tone ? ` launch__f--${fig.tone}` : ''}`}>{fig.text}</i>
                    ) : (
                      page.hint && <i>{page.hint}</i>
                    )}
                  </span>
                </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <>
      <button
        className={`scrim scrim--top${closing ? ' scrim--out' : ''}`}
        type="button"
        aria-label="Close"
        onClick={dismiss}
      />
      <div
        className={`sheet sheet--launch${closing ? ' sheet--out' : ''}`}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label={HIDDEN_FROM_BAR.includes(current) ? `${PRIMARY.find((d) => d.key === current)?.label ?? 'More'} and more` : 'More sections'}
        ref={panel}
      >
        <div className="sheet__grip" aria-hidden="true" />
        <div className="sheet__b">
          {sections.map(section)}
          {dropped.length > 0 && (
            <div className="sheet__g launch">
              <div className="launch__tiles">
                {dropped.map((d) => (
                  <Link
                    key={d.key}
                    className="launch__t"
                    href={d.href}
                    onClick={onClose}
                    {...(d.key === current ? { 'aria-current': 'page' as const } : {})}
                  >
                    {d.icon}
                    <span className="launch__l"><b>{d.label}</b><i>{d.purpose}</i></span>
                  </Link>
                ))}
              </div>
            </div>
          )}
          {pins.length > 0 && (
            <div className="sheet__g">
              <p className="sheet__gk">
                Today<span>{pins.length}</span>
              </p>
              {pins.map((s) => (
                <Link
                  key={s.id}
                  className={`sheet__i sheet__i--pin${s.live ? ' sheet__i--now' : ''}${
                    s.done ? ' sheet__i--done' : ''
                  }`}
                  href={`/clients/${s.clientId}`}
                  onClick={onClose}
                >
                  <Avatar name={s.clientName} id={s.clientId} size="sm" />
                  <span className="sheet__l">{s.clientName}</span>
                  {s.done ? (
                    <span className="rail__pt rail__pt--done">
                      <Check size={12} />
                    </span>
                  ) : s.live ? (
                    <span className="rail__pt rail__pt--now">Now</span>
                  ) : (
                    <span className="rail__pt">
                      {s.time} {s.meridiem}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
