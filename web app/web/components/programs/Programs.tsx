'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';


import type { BuilderData, CertifiedWire, ShelfData } from '@/lib/programs/api';
import {
  certifiedChoices,
  createFromTemplate,
  createTemplate,
  type StartChoice,
} from '@/lib/programs/actions';
import { GOALS } from '@/lib/programs/blueprint';
import { useToast } from '@/lib/toast/store';
import { TopBar } from '@/components/shell/TopBar';
import { Builder } from './Builder';
import { CertifiedCard } from './CertifiedCard';
import { CloseIcon, PlusIcon } from './Icons';
import { ProgramSwitcher } from './ProgramSwitcher';
import { Shelf } from './Shelf';
import { ShelfSwitch, TemplatesHeader } from './SectionHead';
import { useForClient } from '@/lib/programs/for-client';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { TextField } from '@/web-components/ui/Field';
import { FormGroup } from '@/web-components/ui/FormGroup';
import { Message } from '@/web-components/ui/Message';
import { ModalHost } from '@/web-components/ui/Modal';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { SearchSelect } from '@/web-components/ui/SearchSelect';
import { Textarea } from '@/web-components/ui/Textarea';
import { DockPanel } from '@/web-components/ui/DockPanel';

/**
 * `/programs` AND `/programs/:id` — one screen, two states.
 *
 * "The list and the builder are one screen" is the information architecture's
 * own row for this route, and what the page this replaces did not do: it had
 * three template chips in a toolbar and no way to see six programs, their shape,
 * or who was on them.
 *
 * With a program open the BUILDER owns the page — header and plane, the whole
 * width — because everything the header says belongs to the draft it is holding.
 *
 * With nothing open this file used to draw the shelf beside an empty pane. It
 * draws the shelf as a FULL-WIDTH TABLE instead: measured at 1440, the pane was
 * 976 x 717 holding the sentence *Pick a program to open it.* while the list it
 * was beside had 400px, and a list-detail split whose detail half is a whole
 * separate route can never fill. `Shelf`'s own header block carries the
 * argument; `app.css` had already made it for the phone.
 */
export function Programs({
  data,
  open,
  recommended = [],
  certifiedCount,
  now,
  forClientName = null,
  headline = null,
  inUse = null,
}: {
  data: ShelfData;
  /** The template being built, when the URL names one. */
  open: BuilderData | null;
  /** The three most-used certified programs, for the first-run branch ONLY.
   *  Fetched by the page only when the shelf is empty — a trainer with six
   *  programs must not pay for a catalogue this screen will not draw. */
  recommended?: CertifiedWire[];
  certifiedCount?: number | null;
  /** The server's clock, for *edited today*. `Shelf`'s `now` prop says why it
   *  cannot be read during render. */
  now: number;
  /** The client being chosen for, by first name (`?client=`), when the page knows it. */
  forClientName?: string | null;
  /** The section header's figures, off the clients' copies; null when that read failed. */
  headline?: { on: number; off: number } | null;
  /** Clients on a running or paused copy of each template, by template id; null when that read failed. */
  inUse?: Record<string, number> | null;
}) {
  /* `?new=1` — the InclineYou shelf's phone foot (*New template*) lands here with the dialog open. */
  const askedNew = useSearchParams().get('new') === '1';
  const [creating, setCreating] = useState(() => askedNew);
  const forClient = useForClient();
  /* THE LIST'S QUERY, HELD HERE because the FIELD is drawn here — on the tab
     strip's row rather than inside the list's own header. `Shelf` takes it as
     `search` and then draws no field of its own; see that prop's note. It is
     not in the URL for `AGENTS.md`'s standing reason: the URL carries what is
     FETCHED, and a filter over rows the page already holds is state. */
  const [query, setQuery] = useState('');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const templates = open ? open.templates : data.templates;

  /* THE SHELF BEHIND THE PROGRAM'S NAME, and it is built here rather than
     inside the builder because this file owns the shelf's data and the builder
     is handed it as an opaque node. It is the only way back to the other
     programs from an open one — `ProgramSwitcher`'s own header carries the
     argument. */
  /* WHETHER THE SHEET IS OPEN IS LIFTED HERE, and it is not a preference.
     `PhoneProgram`'s Escape ladder stands down on a `covered` prop that only
     `Builder` can set, and this sheet is built in this file and handed to the
     builder as an opaque node — so the one component that can see the sheet
     open cannot tell the one component that has to know. Held here, passed
     down, and the switcher writes it.

     Without it: open a day, tap the program name, press Escape, and the DAY
     closes under a sheet that stays. Measured. */
  const switcher = open ? (
    <ProgramSwitcher
      name={open.template.name}
      count={templates.length}
      onOpenChange={setSwitcherOpen}
    >
      <Shelf
        variant="sheet"
        templates={templates}
        selectedId={open.template.id}
        onNew={() => setCreating(true)}
        now={now}
      />
    </ProgramSwitcher>
  ) : null;

  return (
    <>
      {/* THE BAR SAYS THE SECTION AND IS THE WAY BACK TO IT.
          `screenTitle` cannot derive either, and the way it fails is silent: it
          splits the crumb on `/` AND `·` and takes the last segment, which is
          right for `Clients / Meera K` and wrong for every program in the
          catalogue, because a trainer's naming convention IS those two
          characters — `Upper / Lower · 4 day` came out as *"4 day"*, and nine of
          nine seeded names carry a `·`.

          PASSING THE PROGRAM'S NAME WAS THE FIRST FIX AND IT WAS HALF WRONG.
          It stopped the bar naming the shape and started it naming what the
          switcher 46px below already names — and MEASURED at 390px neither copy
          was complete: 208px in the bar, 184px in the switcher, of a string
          needing 244. Two truncations of one name.

          So the name stays with the switcher, where it is a control, and the bar
          takes the one thing nothing else on this screen says: which section
          this is. `.ph--builder` hides the tab strip and `HIDDEN_FROM_BAR` keeps
          Programs out of the bar's five slots, so *Programs* was unsaid and the
          shelf was unreachable in one tap. `titleHref` makes the word its own
          destination. The crumb keeps the full path for the desk, where the bar
          draws no title at all and the path is a path. */}
      <TopBar
        crumb={open ? `Fitness · Templates · ${open.template.name}` : 'Fitness · Templates'}
        title={open ? 'Templates' : 'Programs'}
        titleHref={open ? '/programs/templates' : undefined}
      />

      <main className="main body--flush pg" id="main-content">
        {/* COMING FROM A CLIENT'S PLAN: said once, with the way back. The page used to open on the shelf
            with no mention of who the plan was for. */}
        {forClient && (
          <p className="pg__for" role="status">
            <span>
              Choosing a plan for {forClientName ?? 'a client'}. Open a template and it is ready to assign
              {forClientName ? ` to ${forClientName}` : ''}.
            </span>
            <Button href={`/clients/${forClient}/program`} variant="ghost" size="sm">
              Back to their plan
            </Button>
          </p>
        )}
        {open ? (
          <Builder
            template={open.template}
            clients={open.clients}
            names={open.names}
            switcher={switcher}
            switcherOpen={switcherOpen}
          />
        ) : templates.length === 0 ? (
          /* FIRST RUN — the whole width, because it holds three cards. The
             list-detail split is a shape for choosing between programs, and
             there are none. */
          <FirstRun
            recommended={recommended}
            certifiedCount={certifiedCount}
            onNew={() => setCreating(true)}
          />
        ) : (
          <>
            <TemplatesHeader
              headline={headline}
              fallbackSub={shelfLine(templates)}
              templates={templates}
              forClient={forClient}
            />
            <ShelfSwitch
              current="mine"
              mineCount={templates.length}
              certifiedCount={certifiedCount ?? null}
              what="Yours to assign and edit."
              query={query}
              onQuery={setQuery}
              forClient={forClient}
            />

            <Shelf
              variant="table"
              templates={templates}
              selectedId={null}
              onNew={() => setCreating(true)}
              now={now}
              search={{ query, onQuery: setQuery }}
              forClientName={forClientName}
              inUse={inUse}
            />
          </>
        )}

        {creating && (
          <NewProgram templates={templates} onClose={() => setCreating(false)} />
        )}
      </main>
    </>
  );
}

/**
 * THE SUBTITLE'S SENTENCE, on the same LIFETIME count as the Used column
 * (`assignedCount`): a blueprint is *used* once it has been copied to a client,
 * whether or not that client is still on the copy.
 *
 * It is a plain string rather than a node because `.ph__sub` is one line of
 * 12.5px prose and every attempt to mark a clause inside it reads as a control.
 */
function shelfLine(templates: ShelfData['templates']): string {
  const idle = templates.filter(t => t.assignedCount === 0).length;
  const first = `${templates.length} template${templates.length === 1 ? '' : 's'}`;

  /* Zero is not said — see the call-site's note. And with nothing used at all
     the clause says so outright rather than counting every row. */
  if (idle === 0) return first;
  return idle === templates.length ? `${first}, none used yet` : `${first} · ${idle} not used yet`;
}

/**
 * FIRST RUN — and this is the highest-return screen in the section.
 *
 * It used to say *Nothing on the shelf yet* and offer one button: write a
 * program. That asks a trainer to do twenty minutes of work before the product
 * has done any for them, on the first screen they ever open here — and every
 * competitor in the category now ships a pre-built library precisely because
 * that first twenty minutes is where trainers stop.
 *
 * So the primary path is a program that already works, drawn as three real cards
 * a trainer can read and copy. **Write your own stays**, as a labelled control on
 * the same screen and never behind a link: somebody who came to write their own
 * must not have to decline a recommendation first.
 *
 * With no catalogue to offer — the read failed, or nothing is certified yet — it
 * falls back to exactly the screen it replaces, because a headline promising
 * programs above an empty grid is worse than the honest empty state.
 */
function FirstRun({
  recommended,
  certifiedCount,
  onNew,
}: {
  recommended: CertifiedWire[];
  certifiedCount?: number | null;
  onNew: () => void;
}) {
  return (
    <>
      {/* Same pair as the shelf branch. Both actions here are offered again,
          larger and in reading order, inside `.cert__first` below — so on a
          phone they are a 34px row restating what the screen already says. */}
      <PageHeader
        title="Templates"
        sub="What your clients do, written once and assigned many times"
        actions={<><Button variant="secondary" onClick={onNew}>
            <PlusIcon />
            Build from scratch
          </Button>
          {recommended.length > 0 && (
            <Button href="/programs/certified" variant="primary">
              Browse InclineYou templates
            </Button>
          )}</>}
        className="ph--pglist ph--pgshelf"
      />

      <div className="split__r">
        <div className="cert__first">
          {recommended.length === 0 ? (
            <div className="cert__firstm">
              <h2 className="h5">Nothing on the shelf yet</h2>
              <p className="small">
                A workout plan is a blueprint: days, weeks and the exercises in them. You write it once
                and give each client their own copy of it — editing the blueprint afterwards never
                touches anybody who is already training on one.
              </p>
              <Button variant="primary" size="lg" onClick={onNew}>
                <PlusIcon />
                Write your first plan
              </Button>
            </div>
          ) : (
            <>
              <div className="cert__firstm">
                <h2 className="h5">Start from a plan that already works</h2>
                <p className="small">
                  {certifiedCount ?? recommended.length} blueprints written and reviewed by
                  certified trainers. Copy one and it is yours — rename it, swap exercises, change
                  the weeks. Nothing you do to your copy reaches anybody else&rsquo;s.
                </p>
              </div>

              <ul className="cert__grid" role="list">
                {recommended.map(row => (
                  <li key={row.id}>
                    <CertifiedCard row={row} />
                  </li>
                ))}
              </ul>

              <Button href="/programs/certified" variant="secondary" size="lg">
                See all {certifiedCount ?? recommended.length} templates
              </Button>

              <div className="cert__or">or</div>

              <Button variant="secondary" size="lg" onClick={onNew}>
                <PlusIcon />
                Write your own from scratch
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/* ─────────────────────────────────────────── the new-program form ── */

/**
 * ONE ROW OF THE *START FROM* LIST — the name, and the line under it.
 *
 * The second line is the whole reason the picker is not a `<select>`, and the
 * three facts on it are the three a trainer actually decides on:
 *
 * · **How often it trains.** Said as *workouts a week* rather than *days*,
 *   because a day on a blueprint is an ordinal SLOT (the first law) and
 *   *3 days a week* invites the reading this section spends four screens
 *   refusing — that the blueprint knows which weekday. A workout is a thing
 *   that happens; a slot is a position in a list.
 * · **How long it runs.** Weeks, because that is how a block is sold.
 * · **How often it has been used** — on the trainer's OWN programs only, the
 *   lifetime copies onto clients that the shelf's Used column draws. An
 *   InclineYou template says nothing about use (18 Oct 2026), the same as its
 *   own shelf, so its line is the first two facts alone.
 *
 * `keywords` carries the goal and the description into the search: a trainer
 * hunting for *the fat loss one* should not have to remember that they called
 * it *Six-week reset*.
 */
function choiceOption(c: StartChoice) {
  const workouts = `${c.days} workout${c.days === 1 ? '' : 's'} a week`;
  const weeks = `${c.weeks} week${c.weeks === 1 ? '' : 's'}`;
  const used =
    c.source !== 'own' ? null : c.used === 0 ? 'not used yet' : `used ${c.used} time${c.used === 1 ? '' : 's'}`;

  return {
    value: `${c.source}:${c.id}`,
    label: c.name,
    meta: used ? `${workouts} · ${weeks} · ${used}` : `${workouts} · ${weeks}`,
    keywords: `${c.goal ?? ''} ${c.description ?? ''}`,
  };
}

/**
 * Five answers, three of them the shape, and two of them optional — or one
 * answer, when the trainer starts from a blueprint that already exists.
 *
 * The day count and the week count are asked HERE rather than left to the
 * builder's toolbar because they are the first thing a trainer knows about a
 * block — "a four-week, three-day upper/lower" is how one is described out loud
 * — and because a template created with neither writes NULL to both columns,
 * which is the state the day list has to be guessed back from.
 *
 * ── START FROM, AND WHY IT IS THE FIRST CONTROL ─────────────────────────────
 *
 * The most-used action on this whole section is *Duplicate* — trainers build
 * one good program and tweak it — and the certified catalogue exists because
 * the first twenty minutes of writing one from nothing is where trainers stop.
 * Both of those were reachable only from a row of a list the trainer had
 * already left by the time they pressed *New program*. So the question *do you
 * want to start from one of these* is asked before the name, which is the
 * order the decision is actually made in: what am I making, then what is it
 * called.
 *
 * **Choosing one takes the shape with it.** The copy arrives with its
 * exercises already laid out on its own days, so the day and week controls
 * stand down and the dialog reads out what is coming instead —
 * `createFromTemplate`'s own note carries the argument, and the builder is
 * where a shape is changed, because that is where the rows are.
 *
 * ── WHY IT LOOKS LIKE A SHELF ROW AT THE BOTTOM ─────────────────────────────
 *
 * Everything this dialog asks for is drawn on ONE row of the shelf — the name,
 * the day count, the goal, the seven-cell shape and `N wk` — and the shelf is
 * the screen the trainer is standing on when they press *New program*. So the
 * foot of the form is that row, live: the name as they type it, the cells
 * filling as they press a day count, `Nobody on this yet` where the count will
 * be. It is the one place in the product where a form can show the thing it is
 * about before it exists, and it costs nothing but the classes the row already
 * has.
 *
 * ── THE DAY COUNT IS CHIPS AND THE WEEK COUNT IS A FIELD ────────────────────
 *
 * Not a symmetry worth having. `1…7` is the whole of the answer space, closed,
 * and worth seeing at once: recognition rather than recall, one press rather
 * than open-read-choose-close. The weeks are 1 to 52, and a chip row of the
 * four common answers with an *Other* behind them made a trainer running a
 * fourteen-week peak press twice to say a number they already knew.
 */
function NewProgram({
  templates,
  onClose: closeNow,
}: {
  /** The trainer's own shelf, for the *Start from* list. Already in the
   *  browser — the screen is holding it to draw the list behind this dialog,
   *  and a second read of it is a second answer to one question. */
  templates: ShelfData['templates'];
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [goal, setGoal] = useState<string>('');
  const [days, setDays] = useState(3);
  const [weeks, setWeeks] = useState(8);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { show } = useToast();

  /* ── start from ──
     `''` is *an empty program*, which is the default and is not a template
     that happens to be empty — it is the absence of one, and the two write to
     different endpoints. */
  const [fromId, setFromId] = useState('');
  /* Lifted out of the picker so `ModalHost` can stand its Escape down while
     the list is up — one press, one rung, the ladder `PhoneProgram` draws. */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [catalogue, setCatalogue] = useState<StartChoice[]>([]);
  /* WHAT THE LAST SELECTION PUT IN THE THREE TEXT FIELDS, so switching
     templates replaces what a template wrote and never what the trainer
     typed. Without it, picking a second template silently discards a
     description somebody was half-way through. */
  /* THE EXIT: the dialog plays its leave transition, then unmounts. Skipped under reduced motion. */
  const [leaving, setLeaving] = useState(false);
  const onClose = () => {
    if (leaving) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return closeNow();
    setLeaving(true);
    window.setTimeout(closeNow, 180);
  };
  const [seed, setSeed] = useState({ name: '', description: '', goal: '' });

  const own: StartChoice[] = templates.map(t => ({
    id: t.id,
    source: 'own' as const,
    name: t.name,
    goal: t.goal,
    description: t.description,
    weeks: t.weeks ?? 1,
    days: t.trainingDays.length,
    exercises: t.exercises.length || t.exerciseCount,
    /* LIFETIME — the shelf's Used column: a program four clients finished
       last winter is one a trainer reaches for. */
    used: t.assignedCount,
  }));

  useEffect(() => {
    /* ON OPEN, ONCE. The catalogue is forty rows the shelf behind this dialog
       never asked for, and most visits to `/programs` never open this. A
       refusal is not drawn: the group is simply absent and the trainer starts
       from an empty program, which is what they came here to do. */
    let live = true;
    void certifiedChoices().then(result => {
      if (live && result.ok) setCatalogue(result.value);
    });
    return () => {
      live = false;
    };
  }, []);

  const choices = [...own, ...catalogue];
  const from = choices.find(c => `${c.source}:${c.id}` === fromId) ?? null;

  function chooseFrom(value: string) {
    const next = choices.find(c => `${c.source}:${c.id}` === value) ?? null;
    setFromId(value);
    /* Empty, or exactly what the last selection wrote: replace. Anything else
       is the trainer's and is kept. */
    setName(v => (!v.trim() || v === seed.name ? next?.name ?? '' : v));
    setDescription(v => (!v.trim() || v === seed.description ? next?.description ?? '' : v));
    setGoal(v => (!v || v === seed.goal ? next?.goal ?? '' : v));
    setSeed({
      name: next?.name ?? '',
      description: next?.description ?? '',
      goal: next?.goal ?? '',
    });
    if (next) setNameError(null);
  }

  /* THE PRIMARY IS NEVER GREYED OUT, and that is the setup flow's call rather
     than `SaveRow`'s. `SaveRow` draws no button at all when nothing is dirty,
     because a profile tab with no edits has nothing to say; here the trainer
     has opened a dialog in order to press this button, and a control that
     cannot be pressed cannot tell them why. Pressing it with no name is how
     they find out — the answer lands on the FIELD, which is where the fix is,
     rather than in a toast (a toast never carries a field error). */
  const [nameError, setNameError] = useState<string | null>(null);

  /* Escape, the focus trap, the focus return and the scrim's click are
     `ModalHost`'s — this screen used to carry its own `keydown` listener and
     its own scrim, which is the three-copies-of-a-behaviour this component
     exists to end. */

  async function submit() {
    if (busy) return;
    if (!name.trim()) {
      setNameError('Give this template a name.');
      document.getElementById('np-name')?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const result = from
      ? await createFromTemplate({
          source: from.source,
          templateId: from.id,
          name,
          goal: goal || null,
          description: description || null,
        })
      : await createTemplate({
          name,
          goal: goal || null,
          description: description || null,
          weeks,
          trainingDays: Array.from({ length: days }, (_, i) => i + 1),
          dayLabels: Object.fromEntries(
            Array.from({ length: days }, (_, i) => [String(i + 1), '']),
          ),
        });
    setBusy(false);
    if (result.ok) {
      /* The dialog closes on the navigation and the shelf row it made is off
         to the left of a screen the trainer is not looking at — they are in
         the builder, on an empty board. The card is what says the row exists.
         Copied from something, the board is NOT empty, and the card says the
         other half instead: what came with it, and that the original is
         untouched. */
      show({
        tone: 'ok',
        title: <>{result.value.name} created</>,
        body: from ? (
          <>
            A copy of {from.name}, with its {from.exercises} exercise
            {from.exercises === 1 ? '' : 's'}. The original is untouched.
          </>
        ) : (
          <>It is on your shelf. Not used yet.</>
        ),
      });
      router.push(`/programs/${result.value.id}`);
    } else setError(result.message);
  }

  /* THE FIVE CHIPS, PLUS WHATEVER IS ACTUALLY SET. `goal` is free text on the
     wire and the five labels are this screen's shorthand for it — the seeded
     catalogue alone holds *General fitness* and *Post-injury return*, neither
     of which is one of them. Drawn as five fixed chips, a template's own goal
     came across, sat in the payload, and showed as NOTHING pressed: a value
     the trainer could neither see nor clear, which is the failure the profile
     pickers record ("a picker draws every id it was GIVEN, not every id it
     knows") and the schedule's `lengthChoices` answers the same way — the
     stored value becomes a chip of its own. */
  const goalChips = [
    ...GOALS.map(g => g.label),
    ...(goal && !GOALS.some(g => g.label === goal) ? [goal] : []),
  ];

  const shownDays = from ? from.days : days;
  const shownWeeks = from ? from.weeks : weeks;
  const named = name.trim();
  /* THE SUGGESTION IS BUILT FROM WHAT IS ALREADY PRESSED — the goal (or
     *Full body*) and the day count — so it is never a name for a program the
     form does not describe. It stands down once anything is typed. */
  const suggestion = `${goal || 'Full body'} · ${days} day${days === 1 ? '' : 's'}`;
  /* AN EXAMPLE WEEK FOR THE NOTE, one per day count: the point is that the
     slots are paired with weekdays later, and three slots read against
     Mon · Wed · Fri says it faster than a sentence about slots does. */
  const exampleWeek = ['Mon', 'Mon · Thu', 'Mon · Wed · Fri', 'Mon · Tue · Thu · Fri',
    'Mon to Fri', 'Mon to Sat', 'every day'][Math.max(0, Math.min(6, shownDays - 1))];
  const WEEK_PRESETS = [4, 6, 8, 12];
  const setWeeksClamped = (n: number) => setWeeks(Math.max(1, Math.min(52, n)));

  return (
    <ModalHost
      /* A dialog mid-write is not one a stray click on the scrim may take
         away: the press has already left, and there is nothing to close back
         to until the server answers. */
      onClose={() => {
        if (!busy) onClose();
      }}
      /* The whole frame, not `.main`. This modal claims the app is inert and
         the rail is part of the app. */
      cover="frame"
      /* Not the ✕, which is the first focusable thing in the head. */
      initialFocus="#np-name"
      covered={pickerOpen}
    >
      <div
        className="pg__dialog pg__dialog--np"
        data-leaving={leaving ? '' : undefined}
        role="dialog"
        aria-modal="true"
        aria-label="New program template"
      >
        <DockPanel.Head
          className="pg__newhd"
          title="New program template"
          sub="Set its shape now. You'll add the workouts in the builder next."
          actions={
            <Button
              variant="ghost"
              iconOnly
              label="Close"
              onClick={onClose}
              disabled={busy}
              title={undefined}
              icon={<CloseIcon />}
            />
          }
        />

        {/* TWO COLUMNS: what the trainer answers, and the template those
            answers make. The right side is a picture, not a second form —
            nothing in it can be pressed. On a phone it drops under the form. */}
        <div className="np__grid">
          <DockPanel.Body className="pg__newbody np__form">
            {/* THE PICKER IS A `SearchSelect` AND NOT A `Select`: a search
                box, a second line and a heading that is not itself pickable are
                three things a native `<option>` cannot carry. */}
            <SearchSelect
              label="Start from"
              searchLabel="Search templates"
              noun="templates"
              placeholder="Nothing: an empty template"
              value={fromId}
              onChange={chooseFrom}
              /* THE POPUP OWNS ESCAPE WHILE IT IS UP — `ModalHost`'s `covered`. */
              onOpenChange={setPickerOpen}
              options={[
                {
                  value: '',
                  label: 'Nothing: an empty template',
                  meta: 'Days and weeks are yours to set. Nothing in it yet.',
                  keywords: 'empty blank scratch new nothing',
                },
              ]}
              groups={[
                { label: 'Your templates', options: own.map(choiceOption) },
                { label: 'InclineYou templates', options: catalogue.map(choiceOption) },
              ]}
              hint={
                from
                  ? `A copy, yours to edit. Nothing you do to it reaches ${
                      from.source === 'own' ? 'the original' : 'anybody else'
                    }.`
                  : undefined
              }
            />

            <div className="np__name">
              <TextField
                id="np-name"
                label="Name"
                value={name}
                placeholder="e.g. Push / pull / legs"
                autoComplete="off"
                error={nameError}
                onChange={e => {
                  setName(e.target.value);
                  /* Clear a refusal the moment it stops being true. */
                  if (nameError) setNameError(null);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') void submit();
                }}
              />
              {!named && !from && (
                <button
                  type="button"
                  className="np__suggest"
                  onClick={() => {
                    setName(suggestion);
                    setNameError(null);
                    document.getElementById('np-name')?.focus();
                  }}
                >
                  Use &ldquo;{suggestion}&rdquo;
                </button>
              )}
            </div>

            <Textarea
              label={
                <>
                  Who it&rsquo;s for <span className="fld__opt">optional</span>
                </>
              }
              value={description}
              rows={2}
              placeholder="e.g. Clients with a few months of training who want size."
              onChange={e => setDescription(e.target.value)}
            />

            <FormGroup
              heading={
                <>
                  Goal <span className="fld__opt">optional</span>
                </>
              }
            >
              <div className="tools">
                {goalChips.map(label => (
                  <Chip
                    pressed={goal === label}
                    key={label}
                    onClick={() => setGoal(goal === label ? '' : label)}
                  >
                    {label}
                  </Chip>
                ))}
              </div>
            </FormGroup>

            {from ? (
              /* THE SHAPE IS THE BLUEPRINT'S AND IT IS READ OUT, NOT ASKED.
                 Drawn as facts rather than as disabled controls — a greyed-out
                 control is one a trainer presses and then has to puzzle over. */
              <div className="pg__newfrom">
                <span className="fld__l">Shape</span>
                <p className="pg__newfromm">
                  <b>
                    {from.days} day{from.days === 1 ? '' : 's'} a week
                  </b>{' '}
                  ·{' '}
                  <b>
                    {from.weeks} week{from.weeks === 1 ? '' : 's'}
                  </b>{' '}
                  ·{' '}
                  <b>
                    {from.exercises} exercise{from.exercises === 1 ? '' : 's'}
                  </b>{' '}
                  already laid out
                </p>
                <span className="fld__h">
                  Change the days, the weeks and every row of it in the builder,
                  where you can see what you are moving.
                </span>
              </div>
            ) : (
              <>
                {/* ONE TRACK, SEVEN CELLS: the whole answer space, closed, at a
                    glance — a radio group drawn as a segmented ruler. */}
                <div className="np__pick">
                  <span className="fld__l" id="np-days-l">
                    Training days a week
                  </span>
                  <div className="np__seg" role="radiogroup" aria-labelledby="np-days-l">
                    {[1, 2, 3, 4, 5, 6, 7].map(n => (
                      <button
                        type="button"
                        key={n}
                        role="radio"
                        aria-checked={days === n}
                        aria-label={`${n} day${n === 1 ? '' : 's'} a week`}
                        className="np__segc"
                        onClick={() => setDays(n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                {/* THE LENGTH IS A STEPPER WITH FOUR COMMON ANSWERS BESIDE IT:
                    one press for the usual block, and − / + for a fourteen-week
                    peak without typing. 1 to 52, the builder's range. */}
                <div className="np__pick">
                  <span className="fld__l" id="np-weeks-l">
                    Length
                  </span>
                  <div className="np__len">
                    <div className="np__step" role="group" aria-labelledby="np-weeks-l">
                      <button
                        type="button"
                        className="np__stepb"
                        aria-label="One week fewer"
                        disabled={weeks <= 1}
                        onClick={() => setWeeksClamped(weeks - 1)}
                      >
                        <span aria-hidden="true">−</span>
                      </button>
                      <output className="np__stepv" aria-live="polite">
                        {weeks} week{weeks === 1 ? '' : 's'}
                      </output>
                      <button
                        type="button"
                        className="np__stepb"
                        aria-label="One week more"
                        disabled={weeks >= 52}
                        onClick={() => setWeeksClamped(weeks + 1)}
                      >
                        <span aria-hidden="true">+</span>
                      </button>
                    </div>
                    <div className="np__presets">
                      {WEEK_PRESETS.map(n => (
                        <button
                          type="button"
                          key={n}
                          className="np__preset"
                          aria-pressed={weeks === n}
                          onClick={() => setWeeks(n)}
                        >
                          {n} wks
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {error && (
              <Message tone="err" alert>
                {error}
              </Message>
            )}
          </DockPanel.Body>

          <aside className="np__look" aria-label="How it'll look">
            <p className="np__lookk">How it&rsquo;ll look</p>
            <div className="np__card">
              <div className="np__cardtop">
                <b className={named ? 'np__cardn' : 'np__cardn np__cardn--empty'}>
                  {named || 'Untitled template'}
                </b>
                <span className="np__cardtag">Not used yet</span>
              </div>
              <p className="np__cardm">
                {shownDays} day{shownDays === 1 ? '' : 's'} a week · {shownWeeks} week
                {shownWeeks === 1 ? '' : 's'}
                {goal ? ` · ${goal}` : ''}
              </p>
              {/* A picture of the length, one segment a week. */}
              <span className="np__weeks" aria-hidden="true">
                {Array.from({ length: Math.min(shownWeeks, 52) }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
            </div>

            <p className="np__lookh">
              Each week has {shownDays} training day{shownDays === 1 ? '' : 's'}
            </p>
            {/* THE BUILDER'S OWN NAMES — `Day 1`, `Day 2` — so the board the
                trainer lands on next has the columns this promised. */}
            <div className="np__days" aria-hidden="true">
              {Array.from({ length: shownDays }, (_, i) => (
                <span key={i} className="np__day">
                  Day {i + 1}
                </span>
              ))}
            </div>
            <p className="np__note">
              These aren&rsquo;t weekdays. When you assign it, you match each day
              to the client&rsquo;s own schedule, for example {exampleWeek}.
            </p>
          </aside>
        </div>

        <DockPanel.Foot className="np__foot">
          <span className="np__need" aria-live="polite">
            {named ? '' : 'Give it a name to continue.'}
          </span>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {/* NEVER DISABLED: pressed with no name, the refusal lands on the
              field, which is where the fix is. Muted until then, so it reads
              as not-yet rather than as go. */}
          <Button
            variant="primary"
            className={named ? undefined : 'np__go--wait'}
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy
              ? from
                ? 'Copying…'
                : 'Creating…'
              : from
                ? 'Copy and start building'
                : 'Create and start building'}
          </Button>
        </DockPanel.Foot>
      </div>
    </ModalHost>
  );
}
