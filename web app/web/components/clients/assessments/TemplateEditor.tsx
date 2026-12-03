'use client';

import { useMemo, useState, useTransition } from 'react';
import type { ReactNode } from 'react';

import {
  createTemplate,
  saveTemplate,
  type TemplateDraft,
} from '@/lib/assessments/actions';
import {
  KIND_LABEL,
  KIND_ORDER,
  blankQuestion,
  forKind,
  moved,
  type AnswerKind,
  type CatalogWire,
  type QuestionWire,
  type TemplateWire,
} from '@/lib/assessments/vocab';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { Checkbox } from '@/web-components/ui/Checkbox';
import { ListRow } from '@/web-components/ui/ListRow';
import { MarkupField } from '@/web-components/ui/MarkupField';
import { Message } from '@/web-components/ui/Message';
import { Modal, ModalHost } from '@/web-components/ui/Modal';
import { Select } from '@/web-components/ui/Select';
import { SwitchRow } from '@/web-components/ui/Switch';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { TextField } from '@/web-components/ui/Field';
import { useDismiss } from '@/lib/ui/dismiss';
import { usePhone } from '@/lib/ui/phone';
import { ScreenSheet } from '@/web-components/ui/ScreenSheet';
import { Bin, Plus, Trend } from './Icons';
import { QuestionBody, QuestionBuilder } from '@/components/assessments/QuestionBuilder';
import { Chevron, ChevronDown, ChevronUp } from '@/components/shell/Icons';

/**
 * THE ASSESSMENT EDITOR — one dialog, the whole blueprint, one save.
 *
 * ── WHY IT IS A DIALOG AND NOT A ROUTE ──────────────────────────────────────
 *
 * `WorkoutBuilder` drew this line and it falls the same way here: the week
 * sheet refuses a modal because the board it serves is what the trainer is
 * filling and a scrim takes it away. Nothing on the Templates tab is being
 * filled — it is a shelf of blueprints — so the scrim covers the shelf and the
 * dialog IS the screen.
 *
 * ── AND IT DOES NOT AUTOSAVE ────────────────────────────────────────────────
 *
 * The week sheet has no Save button, which is right for a template that already
 * exists on a shelf. An assessment written from nothing has no row anywhere
 * until the trainer says so, autosaving would put half-written check-ins on the
 * shelf, and *Cancel* has to be able to mean *forget this*. One Save; a dirty
 * close asks.
 *
 * ── THE WHOLE DRAFT IS HELD HERE AND WRITTEN AS A UNIT ──────────────────────
 *
 * `saveTemplate` is a whole-body replace and there is deliberately no PATCH of
 * one block — the mock's own handler carries the argument: two granularities of
 * write against one jsonb blob is how a half-saved template happens.
 *
 * ── TWO BLOCKS, AND A SWITCH IS NOT AN EMPTY LIST ───────────────────────────
 *
 * Measurements and questions each carry `{on, …}`. A measurements block
 * switched OFF still remembers the fifteen tapes, so switching it back on does
 * not make the trainer choose again — which is why the count stays in the head
 * of a block that is off, and why `Fold` draws those as two different states.
 *
 * ── THERE WAS A THIRD, AND IT IS NOT DEFERRED ───────────────────────────────
 *
 * *Progress photos* was built here on 19 Sep 2026 and removed the same day.
 * **No progress photos** is a standing product rule, filed beside *no BMI
 * category* and *no health-risk band*: a photograph of somebody's body is a
 * consent problem of a different kind from a tape reading, and there is no
 * image store anywhere in this product to put one in. A block drawn over a
 * feature that does not exist is the audio-note defect this codebase already
 * names — a control over something that is not there — so it went out of the
 * model as well as out of this dialog, rather than being switched off.
 */
/* ── PHONE OR DESK ─────────────────────────────────────────────────────────────
   One draft, two surfaces: the 640px `Modal` above 620px, a `ScreenSheet` with
   drill-in screens below. `usePhone` (lib/ui/phone.ts) says why a JS media query
   is safe here and nowhere a page draws on arrival. */

/** Which screen the phone editor is showing. The desk ignores it. */
type Screen =
  | { kind: 'summary' }
  | { kind: 'review' }
  | { kind: 'question'; id: string; from: 'summary' | 'review' };

/** What each answer type asks of the client — the line under *Write your own*'s four types. */
const KIND_HINT: Record<AnswerKind, string> = {
  yesno: 'Answered yes or no.',
  rating: 'Answered on a scale of 1 to 10. You can change the scale after adding it.',
  text: 'Answered in their own words.',
  choice: 'They pick from answers you write. You’ll write the answers next.',
};

export function TemplateEditor({
  template,
  catalog,
  starters = [],
  onClose,
}: {
  /** The blueprint being edited, or null for a new one. */
  template: TemplateWire | null;
  catalog: CatalogWire | null;
  /**
   * The trainer's own templates, offered as *Start from* on a NEW one. Copying
   * one fills the draft with its measurements and questions; nothing links the
   * copy back to it, so editing either never touches the other.
   */
  starters?: TemplateWire[];
  onClose: (saved: boolean) => void;
}) {
  const [name, setName] = useState(template?.name ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [measurements, setMeasurements] = useState(
    template?.measurements ?? { on: true, keys: [] as string[] },
  );
  const [questions, setQuestions] = useState(
    template?.questions ?? { on: true, items: [] as QuestionWire[] },
  );
  /* Offered to clients on the portal under *Start a new one*. A trainer's own form starts private; the weekly one ships on. */
  const [clientCanStart, setClientCanStart] = useState(template?.clientCanStart ?? false);

  /* WHICH BLOCK IS OPEN, AND ONLY ONE OF THEM IS.
     Both bodies open at once is a twenty-one-row measurement picker above a
     question builder — about 1,300px of dialog, with the Save button that ends
     it somewhere past all of it. It opens on the MEASUREMENTS, new or existing: in v1 the trainer takes
     the assessment with a tape in hand, so the tapes are the substance and the questions the addendum. It
     opened a new template on a bank of eleven questions and *Add them all*, which is the wrong first
     thing to be offered. */
  const [tab, setTab] = useState<'measurements' | 'questions'>('measurements');
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const touch = () => setDirty(true);
  const named = name.trim() !== '';

  const phone = usePhone();
  /* The phone sheet slides out before it unmounts (`useDismiss`); on a desk there is
     no element for the hook to watch, so it closes at once, as the dialog always has. */
  const { closing, dismiss: leave, dismissThen, ref: sheetRef } = useDismiss<HTMLDivElement>(() => onClose(false));
  const [screen, setScreen] = useState<Screen>({ kind: 'summary' });
  const [dir, setDir] = useState<'forward' | 'back' | null>(null);
  const [showDesc, setShowDesc] = useState(Boolean(template?.description));
  const [starterId, setStarterId] = useState('');

  const go = (next: Screen) => { setDir('forward'); setScreen(next); };
  const back = () => {
    setDir('back');
    setScreen(screen.kind === 'question' && screen.from === 'review' ? { kind: 'review' } : { kind: 'summary' });
  };

  /* START FROM ONE OF YOUR OWN. Most new templates are an existing one with a
     change or two, so a new draft can be filled from any template on the shelf:
     its measurements, its questions (fresh copies, so editing them here cannot
     reach the original) and its description where this one has none. The name is
     only filled while still empty, and *Blank* empties the content again. */
  function startFrom(id: string) {
    setStarterId(id);
    touch();
    const from = starters.find((t) => t.id === id);
    if (!from) {
      setMeasurements({ on: true, keys: [] });
      setQuestions({ on: true, items: [] });
      return;
    }
    setMeasurements({ on: from.measurements.on, keys: [...from.measurements.keys] });
    setQuestions({
      on: from.questions.on,
      items: from.questions.items.map((q) => ({ ...q, options: q.options.map((o) => ({ ...o })) })),
    });
    if (!description.trim() && from.description) { setDescription(from.description); setShowDesc(true); }
    if (!name.trim()) setName(`${from.name} (copy)`);
  }

  const startField = !template && starters.length > 0 ? (
    <Select
      label="Start from"
      hint="Copy one of your templates and change what you need, or start blank."
      value={starterId}
      onChange={(e) => startFrom(e.target.value)}
      options={[
        { value: '', label: 'Blank' },
        ...starters.map((t) => ({ value: t.id, label: t.name })),
      ]}
    />
  ) : null;

  /* The catalogue, grouped the way the picker draws it. Built once: it is a
     fixed list of twenty-one rows and re-grouping it on every keystroke in the
     name field is work nobody asked for. */
  const groups = useMemo(() => {
    if (!catalog) return [];
    return catalog.groups
      .map((g) => ({ label: g, rows: catalog.measurements.filter((m) => m.group === g) }))
      .filter((g) => g.rows.length > 0);
  }, [catalog]);

  const byKey = useMemo(
    () => new Map((catalog?.measurements ?? []).map((m) => [m.key, m])),
    [catalog],
  );

  const chosenQuestionIds = new Set(questions.items.map((q) => q.id));
  const bank = (catalog?.questions ?? []).filter((q) => !chosenQuestionIds.has(q.id));

  function save() {
    setError(null);
    const draft: TemplateDraft = { name, description, measurements, questions, clientCanStart };
    startSave(async () => {
      const result = template
        ? await saveTemplate(template.id, template.version, draft)
        : await createTemplate(draft);
      if (!result.ok) {
        setError(result.message ?? 'That did not save.');
        return;
      }
      dismissThen(() => onClose(true));
    });
  }

  function close() {
    if (dirty) { setAsking(true); return; }
    leave();
  }

  /* Escape steps back a screen on the phone before it closes anything. */
  const dismiss = () => (phone && screen.kind !== 'summary' ? back() : close());

  return (
    <ModalHost
      onClose={dismiss}
      /* `frame`, not `main`: this dialog is 640px of form and the rail beside it
         is a set of destinations that would take the half-written draft with
         them. The scrim over the whole app says that plainly. */
      cover="frame"
      /* The name field, not the close button — `ModalHost`'s own note: the
         default is right for a confirm, whose first control is its cancel, and
         wrong for a form. */
      /* On a phone, the sheet's HEADING: focusing the name field raises the keyboard over
         half the screen before the trainer has seen the template they opened. */
      initialFocus={phone ? '.scrsh__t' : '#asm-name'}
      covered={asking}
    >
      {phone ? (
        <PhoneEditor
          isNew={!template}
          saving={saving}
          error={error}
          screen={screen}
          dir={dir}
          go={go}
          back={back}
          close={close}
          save={save}
          startField={startField}
          name={name}
          setName={(v) => { setName(v); touch(); }}
          description={description}
          setDescription={(v) => { setDescription(v); touch(); }}
          showDesc={showDesc}
          setShowDesc={setShowDesc}
          clientCanStart={clientCanStart}
          setClientCanStart={(v) => { setClientCanStart(v); touch(); }}
          measurements={measurements}
          setMeasurements={(m) => { setMeasurements(m); touch(); }}
          questions={questions}
          setQuestions={(q) => { setQuestions(q); touch(); }}
          groups={groups}
          byKey={byKey}
          library={catalog?.questions ?? []}
          tab={tab}
          setTab={setTab}
          closing={closing}
          sheetRef={sheetRef}
        />
      ) : (
      <Modal
        sheet
        title={template ? 'Edit template' : 'New assessment template'}
        sub="Pick what to measure and what to ask. You can reuse it for any client."
        width={960}
        className="asm-ed asm-ed2"
        foot={
          <>
            {/* WHY CREATE IS GREYED, said where the button is — a disabled button that does not say why is a
                puzzle. The server still refuses a blank name; this only says it first. */}
            <span className="asm-ed2__hint">
              {named ? asksLine(measurements.keys.length, questions.items.length) : `Give it a name to ${template ? 'save' : 'create'} it.`}
            </span>
            <Button variant="ghost" onClick={close} disabled={saving}>Cancel</Button>
            <Button variant="primary" onClick={save} disabled={saving || !named}>
              {saving ? 'Saving…' : template ? 'Save changes' : 'Create template'}
            </Button>
          </>
        }
      >
        {/* `alert`, so a refusal is announced: Create is pinned at the foot, below a body that scrolls. */}
        {error && <Message tone="err" alert>{error}</Message>}

        <div className="asm-ed2__grid">
          <div className="asm-ed2__main">
            <div className={startField ? 'asm-ed2__top' : undefined}>
              <TextField
                id="asm-name"
                label="Name"
                value={name}
                maxLength={120}
                placeholder="e.g. Month 3 review"
                onChange={(e) => { setName(e.target.value); touch(); }}
              />
              {startField}
            </div>

            {/* THE CLIENT READS THIS. The reference calls it *Note to yourself*, but the portal prints a template's
                description under its name where a client starts it, so the label says who sees it. `MarkupField`
                because the reader is the client — `ui/Markup.tsx`. */}
            <MarkupField
              label="Description (optional · your clients see it)"
              hideLabel={false}
              value={description}
              onChange={(v) => { setDescription(v); touch(); }}
              placeholder="What it’s for, and anything to remember when you take it."
              className="mt3"
            />

            <SwitchRow
              className="mt3 asm-ed2__sw"
              checked={clientCanStart}
              onChange={(on) => { setClientCanStart(on); touch(); }}
              title="Clients can fill this in themselves"
              example="It appears in their portal to start any time. Good for weekly check-ins. Turning it off hides it; ones already started stay."
            />

            <div className="asm-ed2__tabs">
              <Segment label="What it asks for" mode="single">
                <SegmentButton mode="single" pressed={tab === 'measurements'} onClick={() => setTab('measurements')} count={measurements.keys.length}>
                  Measurements
                </SegmentButton>
                <SegmentButton mode="single" pressed={tab === 'questions'} onClick={() => setTab('questions')} count={questions.items.length}>
                  Questions
                </SegmentButton>
              </Segment>
            </div>

            {tab === 'measurements' ? (
              <>
                {/* A BLOCK SWITCHED OFF STILL HOLDS ITS PICKS (`Fold`'s old rule), so it says so and offers them back. */}
                {!measurements.on && measurements.keys.length > 0 && (
                  <SwitchRow
                    className="asm-ed2__off"
                    checked={false}
                    onChange={(on) => { setMeasurements({ ...measurements, on }); touch(); }}
                    title="Collect measurements"
                    example={`Switched off. The ${measurements.keys.length} picked are kept and come back when it is on.`}
                  />
                )}
                <MeasureList
                  groups={groups}
                  keys={measurements.keys}
                  onChange={(keys) => { setMeasurements({ on: keys.length > 0 ? true : measurements.on, keys }); touch(); }}
                />
              </>
            ) : (
              <>
                {!questions.on && questions.items.length > 0 && (
                  <SwitchRow
                    className="asm-ed2__off"
                    checked={false}
                    onChange={(on) => { setQuestions({ ...questions, on }); touch(); }}
                    title="Ask questions"
                    example={`Switched off. The ${questions.items.length} written are kept and come back when it is on.`}
                  />
                )}
                <QuestionBuilder
                  items={questions.items}
                  bank={bank}
                  onChange={(items) => { setQuestions({ on: items.length > 0 ? true : questions.on, items }); touch(); }}
                />
              </>
            )}
          </div>

          <AsksFor
            byKey={byKey}
            measurements={measurements}
            questions={questions}
            onRemoveKey={(k) => { setMeasurements({ ...measurements, keys: measurements.keys.filter((x) => x !== k) }); touch(); }}
            onRemoveQuestion={(id) => { setQuestions({ ...questions, items: questions.items.filter((q) => q.id !== id) }); touch(); }}
            onOpenQuestion={() => setTab('questions')}
          />
        </div>
      </Modal>
      )}

      {asking && (
        /* A SECOND DIALOG OVER THE FIRST, and `covered` above is the other half
           of it: two `ModalHost`s both bind Escape in capture and the OUTER one
           answers first, so without it a press meant to dismiss this question
           would close the editor and take the draft with it. Trap 49. */
        <ModalHost onClose={() => setAsking(false)} cover="frame">
          <Modal
            title="Close without saving?"
            confirm={{ label: 'Discard it', danger: true, onClick: () => { setAsking(false); leave(); } }}
            cancel={{ label: 'Keep editing', onClick: () => setAsking(false) }}
          >
            <p style={{ margin: 0 }}>
              Nothing here has been written yet. Closing now leaves the assessment as it was.
            </p>
          </Modal>
        </ModalHost>
      )}
    </ModalHost>
  );
}

/* ══════════════════════════════════════════════════ the measurement picker ══ */

interface Def { key: string; label: string; group: string; unit: string; charted: boolean }

/** `6 measurements · 2 questions`, or `Nothing asked yet`. */
function asksLine(m: number, q: number): string {
  const parts = [
    m > 0 ? `${m} ${m === 1 ? 'measurement' : 'measurements'}` : null,
    q > 0 ? `${q} ${q === 1 ? 'question' : 'questions'}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Nothing asked yet';
}

/**
 * THE CATALOGUE AS ONE CHECKLIST (3 Dec 2026, from the reference).
 *
 * Every measurement on one list under its group's heading, a chip per group to narrow it, and a tick per row.
 * Ticking APPENDS, so the order on the right — *This template asks for* — is the order the trainer chose, which is
 * the order they take the tape round somebody; the catalogue's order never overrules it. *Charted* marks the six
 * with a metric, the ones the client's progress chart draws.
 */
function MeasureList({
  groups,
  keys,
  onChange,
}: {
  groups: { label: string; rows: Def[] }[];
  keys: string[];
  onChange: (next: string[]) => void;
}) {
  const [only, setOnly] = useState<string | null>(null);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);

  if (groups.length === 0) {
    /* The catalogue is a LENIENT read — `lib/assessments/api.ts` says why — so this is a real state. */
    return (
      <p className="small" style={{ margin: 0 }}>
        The measurement catalogue could not be loaded, so nothing can be added right now. Whatever this assessment
        already collects is untouched.
      </p>
    );
  }

  const shown = only ? groups.filter((g) => g.label === only) : groups;
  const toggle = (k: string) => onChange(keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k]);

  return (
    <div className="asm-ml">
      <div className="asm-ml__chips" role="group" aria-label="Show measurements from">
        <Chip pressed={only === null} onClick={() => setOnly(null)} className="asm-ml__chip">
          All <span className="asm-ml__n">{total}</span>
        </Chip>
        {groups.map((g) => (
          <Chip key={g.label} pressed={only === g.label} onClick={() => setOnly(only === g.label ? null : g.label)} className="asm-ml__chip">
            {g.label} <span className="asm-ml__n">{g.rows.length}</span>
          </Chip>
        ))}
      </div>

      <div className="asm-ml__box">
        {shown.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h4 className="asm-ml__gh">{g.label} · {g.rows.length}</h4>
            <ul className="asm-ml__l">
              {g.rows.map((row) => (
                <li key={row.key}>
                  <Checkbox
                    className="asm-ml__row"
                    checked={keys.includes(row.key)}
                    onChange={() => toggle(row.key)}
                    label={
                      <>
                        <span className="asm-ml__lb">
                          {row.label}
                          {row.charted && <span className="asm-ml__cs">Charted over time</span>}
                        </span>
                        {row.charted && (
                          <span className="asm-ml__ch"><Trend size={12} />Charted</span>
                        )}
                        <span className="asm-ml__u">{row.unit || '—'}</span>
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="asm-ml__foot">Charted measurements are drawn on the client’s progress chart over time.</p>
    </div>
  );
}

/**
 * WHAT IS BEING ASKED, IN ORDER — the dialog's right-hand pane.
 *
 * The question a trainer opens a template with is *what am I already asking for*, and a checklist of twenty-odd rows
 * with six ticked somewhere down it answers that only by being read end to end. So the picks collect here, in the
 * order they were added, each removable. A key the catalogue no longer has is drawn as itself rather than hidden:
 * ugly, honest and removable.
 */
function AsksFor({
  byKey,
  measurements,
  questions,
  onRemoveKey,
  onRemoveQuestion,
  onOpenQuestion,
  hideQuestions = false,
}: {
  byKey: Map<string, Def>;
  measurements: { on: boolean; keys: string[] };
  questions: { on: boolean; items: QuestionWire[] };
  onRemoveKey: (k: string) => void;
  onRemoveQuestion: (id: string) => void;
  onOpenQuestion: (id: string) => void;
  /** The phone's Review draws its questions as a reorderable list of its own, so this pane leaves them out. */
  hideQuestions?: boolean;
}) {
  const m = measurements.keys;
  const q = questions.items;
  const empty = m.length === 0 && q.length === 0;

  return (
    <aside className="asm-ed2__side" aria-label="This template asks for">
      <p className="asm-ed2__sl">This template asks for</p>
      {/* BOTH COUNTS ONCE ANYTHING IS ASKED, zero included — the reference's *1 measurement · 0 questions*. */}
      <p className="asm-ed2__st">
        {empty
          ? 'Nothing yet'
          : `${m.length} ${m.length === 1 ? 'measurement' : 'measurements'} · ${q.length} ${q.length === 1 ? 'question' : 'questions'}`}
      </p>

      {empty ? (
        <p className="asm-ed2__empty">
          Tick measurements or write questions on the left. They’ll collect here in the order you add them.
        </p>
      ) : (
        <>
          {m.length > 0 && (
            <div className={measurements.on ? 'asm-ed2__blk' : 'asm-ed2__blk asm-ed2__blk--off'}>
              <p className="asm-ed2__bh">
                Measurements{!measurements.on && <span> · switched off</span>}
              </p>
              <ol className="asm-ed2__ol">
                {m.map((k) => {
                  const def = byKey.get(k);
                  return (
                    <li key={k}>
                      <span className="asm-ed2__it">
                        {def?.label ?? k}
                        <span className="asm-ed2__iu">{def ? def.unit : 'not in the catalogue'}</span>
                      </span>
                      <button type="button" className="asm-ed2__x" aria-label={`Stop collecting ${def?.label ?? k}`} onClick={() => onRemoveKey(k)}>
                        <XGlyph />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          {q.length > 0 && !hideQuestions && (
            <div className={questions.on ? 'asm-ed2__blk' : 'asm-ed2__blk asm-ed2__blk--off'}>
              <p className="asm-ed2__bh">
                Questions{!questions.on && <span> · switched off</span>}
              </p>
              <ol className="asm-ed2__ol">
                {q.map((item, i) => (
                  <li key={item.id}>
                    <button type="button" className="asm-ed2__it asm-ed2__it--q" onClick={() => onOpenQuestion(item.id)} title="Edit it">
                      {item.text || `Question ${i + 1}, not written yet`}
                      <span className="asm-ed2__iu">{KIND_LABEL[item.kind]}</span>
                    </button>
                    <button type="button" className="asm-ed2__x" aria-label={`Remove ${item.text || `question ${i + 1}`}`} onClick={() => onRemoveQuestion(item.id)}>
                      <XGlyph />
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </aside>
  );
}

function XGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

/* ═════════════════════════════════════════════════════ the question builder ══ */


/* ═════════════════════════════════════════════════════ the phone editor ══ */

/**
 * THE SAME TEMPLATE ON A PHONE, AS ONE SHEET (3 Dec 2026, from its reference).
 *
 * It replaced five drill-in screens. Everything is on one scrolling sheet in the desk dialog's order — name, start
 * from, who can start it, then Measurements | Questions — and the foot is pinned: the counts, *Review N* and Create,
 * so the verb is in reach however far down the checklist the trainer is. Two screens are left to drill into:
 *
 *   REVIEW     what the template asks for, in order — the desk's right-hand pane, which a phone has no room beside.
 *   QUESTION   one question's wording, type and answers (`QuestionBody`), reached from Review, from *Your
 *              questions*, or straight after writing a Multiple choice one, whose answers are still to be written.
 *
 * Questions are *Write your own* (wording and one of four types, then Add) and the library as a checklist: ticking a
 * library question asks it, unticking stops asking it. Ticking anything turns its block on, so a block's switch is
 * only drawn when it is off and still holds picks.
 */
function PhoneEditor(p: {
  isNew: boolean;
  saving: boolean;
  error: string | null;
  screen: Screen;
  dir: 'forward' | 'back' | null;
  go: (s: Screen) => void;
  back: () => void;
  close: () => void;
  save: () => void;
  startField: ReactNode;
  name: string;
  setName: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  showDesc: boolean;
  setShowDesc: (v: boolean) => void;
  clientCanStart: boolean;
  setClientCanStart: (v: boolean) => void;
  measurements: { on: boolean; keys: string[] };
  setMeasurements: (m: { on: boolean; keys: string[] }) => void;
  questions: { on: boolean; items: QuestionWire[] };
  setQuestions: (q: { on: boolean; items: QuestionWire[] }) => void;
  groups: { label: string; rows: Def[] }[];
  byKey: Map<string, Def>;
  library: QuestionWire[];
  tab: 'measurements' | 'questions';
  setTab: (t: 'measurements' | 'questions') => void;
  closing: boolean;
  sheetRef: React.Ref<HTMLDivElement>;
}) {
  const { screen, measurements: m, questions: qs } = p;
  const keys = m.keys;
  const items = qs.items;
  const named = p.name.trim() !== '';
  const picks = keys.length + items.length;

  const setKeys = (next: string[]) => p.setMeasurements({ on: next.length > 0 ? true : m.on, keys: next });
  const setItems = (next: QuestionWire[]) => p.setQuestions({ on: next.length > 0 ? true : qs.on, items: next });

  const counts = `${keys.length} ${keys.length === 1 ? 'measurement' : 'measurements'} · ${items.length} ${items.length === 1 ? 'question' : 'questions'}`;
  const foot = (
    <>
      <div className="asm-pf">
        <span className="asm-pf__t">
          <b>{counts}</b>
          <span>{named ? (p.isNew ? 'Ready to create.' : 'Ready to save.') : `Give it a name to ${p.isNew ? 'create' : 'save'} it.`}</span>
        </span>
        {picks > 0 && (
          <button type="button" className="asm-pf__rv" onClick={() => p.go({ kind: 'review' })}>
            Review {picks}
          </button>
        )}
      </div>
      <Button variant="primary" size="lg" wide onClick={p.save} disabled={p.saving || !named}>
        {p.saving ? 'Saving…' : p.isNew ? 'Create template' : 'Save changes'}
      </Button>
    </>
  );

  /* ── ONE QUESTION ────────────────────────────────────────────────────── */
  if (screen.kind === 'question') {
    const i = items.findIndex((x) => x.id === screen.id);
    const q = items[i];
    if (q) {
      const patch = (next: Partial<QuestionWire>) => setItems(items.map((x) => (x.id === q.id ? { ...x, ...next } : x)));
      return (
        <ScreenSheet closing={p.closing} surfaceRef={p.sheetRef} className="asm-ph" title={`Question ${i + 1}`} screen={`q-${q.id}`} direction={p.dir}
          backLabel={screen.from === 'review' ? 'Back to the review' : 'Back to the template'} onBack={p.back}
          action={<Button variant="secondary" size="sm" onClick={p.back}>Done</Button>}>
          <TextField
            id={`asm-q-${q.id}`}
            label="Question"
            value={q.text}
            placeholder="What do you want to ask?"
            onChange={(e) => patch({ text: e.target.value })}
          />
          <div className="mt3">
            <Select
              label="Answer type"
              value={q.kind}
              onChange={(e) => patch(forKind(q, e.target.value as AnswerKind))}
              options={KIND_ORDER.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
            />
          </div>
          <div className="mt3">
            <QuestionBody q={q} ordinal={i + 1} onPatch={patch} />
          </div>
          <div className="asm-ph__end">
            <Button variant="danger" wide onClick={() => { setItems(items.filter((x) => x.id !== q.id)); p.back(); }}>
              <Bin />
              Remove this question
            </Button>
          </div>
        </ScreenSheet>
      );
    }
    /* The question went (removed elsewhere); fall through to the sheet. */
  }

  /* ── REVIEW ──────────────────────────────────────────────────────────── */
  if (screen.kind === 'review') {
    return (
      <ScreenSheet closing={p.closing} surfaceRef={p.sheetRef} className="asm-ph asm-ph--rv" title="Review" screen="review" direction={p.dir}
        backLabel="Back to the template" onBack={p.back}
        action={<Button variant="secondary" size="sm" onClick={p.back}>Done</Button>}>
        <AsksFor
          byKey={p.byKey}
          measurements={m}
          questions={qs}
          onRemoveKey={(k) => p.setMeasurements({ ...m, keys: keys.filter((x) => x !== k) })}
          onRemoveQuestion={(id) => p.setQuestions({ ...qs, items: items.filter((x) => x.id !== id) })}
          onOpenQuestion={(id) => p.go({ kind: 'question', id, from: 'review' })}
          hideQuestions={items.length > 1}
        />
        {items.length > 1 && (
          <>
            <p className="asm-ed2__bh" style={{ marginTop: 18 }}>Questions · tap one to edit it</p>
            <div className="asm-ph__rows" role="list" aria-label="Question order">
              {items.map((q, i) => (
                <div key={q.id} className="asm-ph__qr" role="listitem">
                  <ListRow title={q.text || 'Untitled question'} sub={`${i + 1} · ${KIND_LABEL[q.kind]}`}
                    onClick={() => p.go({ kind: 'question', id: q.id, from: 'review' })} />
                  <Button variant="ghost" size="sm" iconOnly label={`Move question ${i + 1} up`}
                    icon={<ChevronUp size={16} />} disabled={i === 0}
                    onClick={() => setItems(moved(items, i, i - 1))} />
                  <Button variant="ghost" size="sm" iconOnly label={`Move question ${i + 1} down`}
                    icon={<ChevronDown size={16} />} disabled={i === items.length - 1}
                    onClick={() => setItems(moved(items, i, i + 1))} />
                </div>
              ))}
            </div>
          </>
        )}
      </ScreenSheet>
    );
  }

  /* ── THE SHEET ───────────────────────────────────────────────────────── */
  const libraryIds = new Set(p.library.map((q) => q.id));
  const own = items.filter((q) => !libraryIds.has(q.id));

  return (
    <ScreenSheet
      closing={p.closing}
      surfaceRef={p.sheetRef}
      className="asm-ph asm-ph--one"
      title={p.isNew ? 'New template' : 'Edit template'}
      screen="summary"
      direction={p.dir}
      dismiss="close"
      backLabel="Close"
      onBack={p.close}
      foot={foot}
    >
      {p.error && <Message tone="err" alert>{p.error}</Message>}

      <TextField
        id="asm-name"
        label="Name"
        value={p.name}
        maxLength={120}
        placeholder="e.g. Month 3 review"
        onChange={(e) => p.setName(e.target.value)}
      />
      {p.startField && <div className="mt3 asm-ph__start">{p.startField}</div>}

      {p.showDesc ? (
        <MarkupField
          label="Description (optional · your clients see it)"
          hideLabel={false}
          value={p.description}
          onChange={p.setDescription}
          placeholder="What it’s for, and anything to remember when you take it."
          className="mt3"
        />
      ) : (
        <Button variant="ghost" size="sm" className="mt2 asm-ph__desc" onClick={() => p.setShowDesc(true)}>
          <Plus size={14} />
          Add a description
        </Button>
      )}

      <SwitchRow
        className="mt3 asm-ed2__sw"
        checked={p.clientCanStart}
        onChange={p.setClientCanStart}
        title="Clients can fill it in"
        example="Shows in their portal to start any time"
      />

      <div className="asm-ed2__tabs">
        <Segment label="What it asks for" mode="single">
          <SegmentButton mode="single" pressed={p.tab === 'measurements'} onClick={() => p.setTab('measurements')} count={keys.length}>
            Measurements
          </SegmentButton>
          <SegmentButton mode="single" pressed={p.tab === 'questions'} onClick={() => p.setTab('questions')} count={items.length}>
            Questions
          </SegmentButton>
        </Segment>
      </div>

      {p.tab === 'measurements' ? (
        <>
          {!m.on && keys.length > 0 && (
            <SwitchRow className="asm-ed2__off" checked={false} onChange={(on) => p.setMeasurements({ ...m, on })}
              title="Collect measurements" example={`Switched off. The ${keys.length} picked are kept and come back when it is on.`} />
          )}
          <MeasureList groups={p.groups} keys={keys} onChange={setKeys} />
        </>
      ) : (
        <>
          {!qs.on && items.length > 0 && (
            <SwitchRow className="asm-ed2__off" checked={false} onChange={(on) => p.setQuestions({ ...qs, on })}
              title="Ask questions" example={`Switched off. The ${items.length} written are kept and come back when it is on.`} />
          )}
          <WriteOwn
            onAdd={(q) => {
              setItems([...items, q]);
              /* A multiple-choice question is not finished until it has answers, so it opens straight away. */
              if (q.kind === 'choice') p.go({ kind: 'question', id: q.id, from: 'summary' });
            }}
          />

          {own.length > 0 && (
            <>
              <p className="asm-ph__lh">Your questions</p>
              <div className="asm-ph__rows">
                {own.map((q) => (
                  <ListRow key={q.id} title={q.text || 'Untitled question'} sub={KIND_LABEL[q.kind]}
                    right={<Chevron size={16} />}
                    onClick={() => p.go({ kind: 'question', id: q.id, from: 'summary' })} />
                ))}
              </div>
            </>
          )}

          {p.library.length > 0 && (
            <>
              <p className="asm-ph__lh">Or pick from your library</p>
              <ul className="asm-ml__box asm-ml__l asm-ph__lib">
                {p.library.map((q) => {
                  const on = items.some((x) => x.id === q.id);
                  return (
                    <li key={q.id}>
                      <Checkbox
                        className="asm-ml__row"
                        align="start"
                        checked={on}
                        onChange={() => setItems(on ? items.filter((x) => x.id !== q.id) : [...items, { ...q, options: q.options.map((o) => ({ ...o })) }])}
                        label={
                          <span className="asm-ph__libt">
                            <span>{q.text}</span>
                            <span className="asm-ph__libk">{KIND_LABEL[q.kind]}</span>
                          </span>
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </ScreenSheet>
  );
}

/** *Write your own*: the wording, one of four answer types, and Add. */
function WriteOwn({ onAdd }: { onAdd: (q: QuestionWire) => void }) {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<AnswerKind>('yesno');
  const add = () => {
    const q = blankQuestion(`q_new_${Date.now().toString(36)}`, kind);
    onAdd({ ...q, text: text.trim() });
    setText('');
  };
  return (
    <div className="asm-wo">
      <p className="asm-wo__h">Write your own</p>
      <TextField
        id="asm-wo-text"
        label="Your question"
        hideLabel
        value={text}
        maxLength={200}
        placeholder="What do you want to ask?"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="asm-wo__k" role="radiogroup" aria-label="Answer type">
        {KIND_ORDER.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k}
            className={kind === k ? 'asm-wo__b asm-wo__b--on' : 'asm-wo__b'} onClick={() => setKind(k)}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <p className="asm-wo__hint">{KIND_HINT[kind]}</p>
      <Button variant="secondary" wide onClick={add} disabled={text.trim() === ''}>Add question</Button>
    </div>
  );
}
