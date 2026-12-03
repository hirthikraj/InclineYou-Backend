'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

import type { ExerciseWire, LibraryMeta } from '@/lib/exercises/api';
import { createCustomExercise } from '@/lib/exercises/actions';
import { useDismiss } from '@/lib/ui/dismiss';
import { CARDIO, MUSCLE_GROUPS, muscleLabel } from '@/lib/exercises/muscles';
import { Button } from '@/web-components/ui/Button';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { BodyMap } from './BodyMap';
import { ChevronRightIcon, LOG_TYPE_WORDS, PlusIcon, XIcon } from './ExerciseLibrary';

/**
 * CREATE EXERCISE — the same questions the library answers about every movement.
 *
 * The form used to ask for a name, two dropdowns labelled *Primary* and *Secondary*
 * and a list of steps. The labels were wrong (*Primary* saved the body part, *Secondary*
 * saved the muscle), the muscle list ignored the body part (Chest and Quads saved
 * together), equipment was fifty-one raw lowercase strings in one list, and nothing
 * asked how the movement is COUNTED — so a plank or a farmer's walk was silently saved
 * as weight and reps.
 *
 * Since 3 Dec 2026 it is drawn in the library's own look: cards on the canvas, the
 * library's pills, and the muscles picked ON THE BODY — the same figure the library
 * filters with and the exercise panel shows. A tap marks the main muscle (strong lime)
 * or, with *Also works* chosen, a muscle it also works (light lime); the body part is
 * the main muscle's own, so it is no longer a question. Cardio is the whole-body
 * button under the figure, and every muscle is in a list below it for a keyboard or a
 * forearm too small to tap. Then the kit, level and how it is counted, then the steps;
 * movement, form cues, common mistakes, safety, other names and extra kit are one
 * disclosure down.
 *
 * Name is the only required answer. A draft needs nothing else, for the reason it
 * always did: a trainer called away three answers in should not lose them.
 */
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const LEVELS = ['beginner', 'intermediate', 'expert'];

type TapMarks = 'main' | 'also';
const COUNTED = ['weight_reps', 'reps', 'time', 'distance', 'weight_time', 'weight_distance'];

/** A short list of one-line answers: steps, cues, mistakes. Enter adds a line, Backspace on an empty one removes it. */
function Lines({
  label,
  items,
  onChange,
  placeholder,
  max,
  numbered = false,
  addLabel = 'Add',
}: {
  label: string;
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  max: number;
  numbered?: boolean;
  addLabel?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => setTimeout(() => refs.current[i]?.focus(), 0);
  const add = () => {
    if (items.length >= max) return;
    onChange([...items, '']);
    focus(items.length);
  };
  return (
    <div className="xc-lines">
      <ol className="xc-lines__l">
        {items.map((it, i) => (
          <li key={i}>
            <span className="xc-lines__n" data-num={numbered || undefined} aria-hidden="true">{numbered ? i + 1 : '•'}</span>
            <input
              ref={el => { refs.current[i] = el; }}
              className="ctl"
              type="text"
              aria-label={`${label} ${i + 1}`}
              placeholder={i === 0 ? placeholder : 'Next…'}
              value={it}
              onChange={e => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
              onKeyDown={e => {
                if (e.key === 'Enter') { e.preventDefault(); add(); }
                if (e.key === 'Backspace' && it === '' && items.length > 1) {
                  e.preventDefault();
                  onChange(items.filter((_, j) => j !== i));
                  focus(i - 1);
                }
              }}
            />
            {items.length > 1 && (
              <button type="button" className="btn btn--icon btn--ghost" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
                <XIcon size={12} />
              </button>
            )}
          </li>
        ))}
      </ol>
      {items.length < max && (
        <Button variant="ghost" size="sm" onClick={add}>
          <PlusIcon size={12} />
          {addLabel}
        </Button>
      )}
    </div>
  );
}

export function CreateForm({
  meta,
  onCreated,
  onClose,
}: {
  meta: LibraryMeta;
  onCreated: (ex: ExerciseWire) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [also, setAlso] = useState<string[]>([]);
  const [marks, setMarks] = useState<TapMarks>('main');
  const [equipment, setEquipment] = useState('');
  const [level, setLevel] = useState('');
  const [logType, setLogType] = useState('weight_reps');
  const [steps, setSteps] = useState(['']);
  const [pattern, setPattern] = useState('');
  const [cues, setCues] = useState(['']);
  const [mistakes, setMistakes] = useState(['']);
  const [safety, setSafety] = useState(['']);
  const [aliases, setAliases] = useState(['']);
  const [needs, setNeeds] = useState(['']);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const nameRef = useRef<HTMLInputElement>(null);

  const { closing, dismiss, ref: panelRef } = useDismiss<HTMLDivElement>(onClose);

  /* Focus lands on the panel on a phone (a focused field opens the keyboard over the sheet) and on the name at a desk. */
  useEffect(() => {
    if (window.matchMedia('(min-width:901px)').matches) nameRef.current?.focus();
    else panelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dismiss, panelRef]);

  const known = new Set(meta.muscles.map(m => m.target));
  /* The body part is the main muscle's own — the library never files a muscle under two. */
  const bodyPart = meta.muscles.find(m => m.target === target)?.bodyPart ?? '';
  const grouped = new Set(MUSCLE_GROUPS.flatMap(g => g.targets));
  const others = meta.muscles.filter(m => !grouped.has(m.target) && m.target !== CARDIO).map(m => m.target);
  const groups = [...MUSCLE_GROUPS, ...(others.length ? [{ label: 'Other', targets: others }] : [])];

  /** A tap on the body or the list. Main: one muscle, pressed again to clear. Also works: any number, never the main
      one, and never cardio — no exercise has cardio as a muscle it also works. */
  function tap(t: string) {
    if (!known.has(t)) return;
    if (marks === 'main') {
      if (t === target) { setTarget(''); return; }
      setTarget(t);
      setAlso(a => a.filter(x => x !== t));
      /* the first main muscle moves the taps on to what else it works, which is the next question */
      if (!target && t !== CARDIO) setMarks('also');
      return;
    }
    if (t === target || t === CARDIO) return;
    setAlso(a => (a.includes(t) ? a.filter(x => x !== t) : [...a, t]));
  }

  function save(asDraft: boolean) {
    if (!name.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await createCustomExercise({
        name,
        bodyPart: bodyPart || undefined,
        target: target || undefined,
        secondaryTargets: also.filter(m => m !== target),
        equipment: equipment || undefined,
        level: level || undefined,
        logType,
        description: steps.map(s => s.trim()).filter(Boolean).join('\n\n') || undefined,
        movementPattern: pattern || undefined,
        formCues: cues,
        aliases,
        commonMistakes: mistakes,
        safety,
        equipmentNeeded: needs,
        ...(asDraft ? { status: 'draft' as const } : {}),
      });
      if (result.ok) onCreated(result.exercise);
      else setError(result.error);
    });
  }

  const cardio = target === CARDIO;
  const mapLabel = target || also.length
    ? `Muscles chosen: ${[target && `main ${muscleLabel(target)}`, also.length > 0 && `also ${also.map(muscleLabel).join(', ')}`].filter(Boolean).join('; ')}.`
    : 'Body map: tap a muscle to choose it.';

  return (
    <>
      <button className={`scrim scrim--soft${closing ? ' scrim--out' : ''}`} type="button" aria-label="Close create exercise" onClick={dismiss} />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`panel xl-panel pkx-panel xc-panel${closing ? ' panel--out' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Create a custom exercise"
      >
        <div className="panel__hd">
          <div className="xc-hd">
            <span className="panel__t">Create exercise</span>
            <span className="xc-hd__sub">Only the name is needed. Save it as a draft and finish later.</span>
          </div>
          <Button variant="ghost" iconOnly label="Close" onClick={dismiss} style={{ marginLeft: 'auto' }} title={undefined} icon={<XIcon />} />
        </div>

        <div className="panel__body">
          <form id="create-exercise-form" className="xc" onSubmit={e => { e.preventDefault(); save(false); }}>
            <div className="xc-name">
              <label className="xc-name__l" htmlFor="xc-name">Exercise name</label>
              <input ref={nameRef} className="ctl xc-name__in" id="xc-name" type="text" placeholder="e.g. Landmine press" value={name} maxLength={150} required onChange={e => setName(e.target.value)} />
            </div>

            {/* WHAT IT WORKS — on the body, as the library filters and the exercise panel shows it. */}
            <section className="xc-card exf-map xp-map xc-map" aria-labelledby="xc-map-t">
              <header className="xc-card__hd">
                <h3 id="xc-map-t">What it works</h3>
                <Segment label="A tap marks" mode="single">
                  <SegmentButton mode="single" pressed={marks === 'main'} onClick={() => setMarks('main')}>Main muscle</SegmentButton>
                  <SegmentButton mode="single" pressed={marks === 'also'} onClick={() => setMarks('also')}>Also works</SegmentButton>
                </Segment>
              </header>
              <p className="xc-map__hint" aria-live="polite">
                {marks === 'main' ? 'Tap the muscle it trains most' : cardio ? 'Cardio works the whole body; tap any muscle it also works' : 'Tap every other muscle it works · tap again to remove'}
              </p>

              <BodyMap
                picked={target && !cardio ? [target] : []}
                also={also}
                whole={cardio}
                label={mapLabel}
                tipOf={t => (t === target ? 'Main' : also.includes(t) ? 'Also works' : marks === 'main' ? 'Tap: main' : 'Tap: also works')}
                onPick={tap}
              />

              {known.has(CARDIO) && marks === 'main' && (
                <button type="button" className="exf-cardio" aria-pressed={cardio} onClick={() => tap(CARDIO)}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 12h4l2-5 4 10 2-5h6" />
                  </svg>
                  Cardio
                  <span>whole body</span>
                </button>
              )}

              <dl className="xp-map__key xc-map__key">
                <div>
                  <dt><i className="xp-sw xp-sw--main" />Main</dt>
                  <dd>
                    {target ? (
                      <button type="button" className="exf-pick" onClick={() => setTarget('')} aria-label={`Remove ${muscleLabel(target)}`}>
                        {muscleLabel(target)}
                        <XIcon size={11} />
                      </button>
                    ) : (
                      <span className="xc-none">Not chosen</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt><i className="xp-sw xp-sw--also" />Also works</dt>
                  <dd>
                    {also.length > 0 ? (
                      also.map(t => (
                        <button key={t} type="button" className="exf-pick xc-also" onClick={() => setAlso(also.filter(x => x !== t))} aria-label={`Remove ${muscleLabel(t)}`}>
                          {muscleLabel(t)}
                          <XIcon size={11} />
                        </button>
                      ))
                    ) : (
                      <span className="xc-none">None yet</span>
                    )}
                  </dd>
                </div>
              </dl>

              <details className="exf-muscles">
                <summary>
                  Every muscle, as a list
                  <ChevronRightIcon />
                </summary>
                {groups.map(g => {
                  const ts = g.targets.filter(t => known.has(t) && (marks === 'main' || t !== target));
                  if (ts.length === 0) return null;
                  return (
                    <div key={g.label} className="exf-muscles__g" role="group" aria-label={g.label}>
                      <h3>{g.label}</h3>
                      <div>
                        {ts.map(t => (
                          <button key={t} type="button" className="exf-chip" aria-pressed={marks === 'main' ? t === target : also.includes(t)} onClick={() => tap(t)}>
                            {muscleLabel(t)}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </details>
            </section>

            <section className="xc-card" aria-labelledby="xc-kit-t">
              <header className="xc-card__hd"><h3 id="xc-kit-t">Kit and counting</h3></header>
              <div className="xc-card__b">
                <div className="xc-f">
                  <label className="xc-f__l" htmlFor="xc-eq">Kit</label>
                  <select id="xc-eq" className="ctl" value={equipment} onChange={e => setEquipment(e.target.value)}>
                    <option value="">No kit chosen</option>
                    {meta.equipmentGroups.map(g => (
                      <optgroup key={g.category} label={cap(g.category)}>
                        {g.items.map(i => (
                          <option key={i.key} value={i.value ?? i.name.toLowerCase()}>{i.name}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div className="xc-f">
                  <span className="xc-f__l" id="xc-lv">Level</span>
                  <div className="xc-pills" role="group" aria-labelledby="xc-lv">
                    {/* pressing the chosen one again clears it: the level is optional */}
                    {LEVELS.map(l => (
                      <button key={l} type="button" className="exf-chip" aria-pressed={level === l} onClick={() => setLevel(level === l ? '' : l)}>{cap(l)}</button>
                    ))}
                  </div>
                </div>
                <div className="xc-f">
                  <span className="xc-f__l" id="xc-ct">Counted in</span>
                  <div className="xc-pills" role="radiogroup" aria-labelledby="xc-ct">
                    {COUNTED.map(c => (
                      <button key={c} type="button" role="radio" aria-checked={logType === c} className="exf-chip" onClick={() => setLogType(c)}>
                        {LOG_TYPE_WORDS[c]}
                      </button>
                    ))}
                  </div>
                  <p className="xc-f__h">A plank is counted in time and a farmer’s walk in weight and distance. Weight and reps is the default.</p>
                </div>
              </div>
            </section>

            <section className="xc-card" aria-labelledby="xc-how-t">
              <header className="xc-card__hd"><h3 id="xc-how-t">How to do it</h3><span className="xc-card__n">Enter adds a step</span></header>
              <div className="xc-card__b">
                <Lines label="Step" items={steps} onChange={setSteps} placeholder="e.g. Stand with feet shoulder-width apart" max={12} numbered addLabel="Add step" />
              </div>
            </section>

            <details className="xc-card xc-more">
              <summary>
                <span>
                  More detail
                  <small>Movement, form cues, mistakes, safety, other names, extra kit</small>
                </span>
                <ChevronRightIcon />
              </summary>
              <div className="xc-card__b">
                <div className="xc-f">
                  <label className="xc-f__l" htmlFor="xc-pat">Movement</label>
                  <select id="xc-pat" className="ctl" value={pattern} onChange={e => setPattern(e.target.value)}>
                    <option value="">No pattern chosen</option>
                    {meta.patterns.map(p => <option key={p.id} value={p.id}>{cap(p.id)}</option>)}
                  </select>
                </div>
                <div className="xc-f">
                  <span className="xc-f__l">Form cues</span>
                  <Lines label="Cue" items={cues} onChange={setCues} placeholder="e.g. Shoulder blades back and down" max={10} addLabel="Add cue" />
                </div>
                <div className="xc-f">
                  <span className="xc-f__l">Common mistakes</span>
                  <Lines label="Mistake" items={mistakes} onChange={setMistakes} placeholder="e.g. Bouncing the bar off the chest" max={10} addLabel="Add mistake" />
                </div>
                <div className="xc-f">
                  <span className="xc-f__l">Safety</span>
                  <Lines label="Safety note" items={safety} onChange={setSafety} placeholder="e.g. Use a spotter for heavy sets" max={10} addLabel="Add note" />
                </div>
                <div className="xc-f">
                  <span className="xc-f__l">Also called</span>
                  <Lines label="Name" items={aliases} onChange={setAliases} placeholder="e.g. Flat bench" max={10} addLabel="Add name" />
                </div>
                <div className="xc-f">
                  <span className="xc-f__l">Also needs</span>
                  <Lines label="Item" items={needs} onChange={setNeeds} placeholder="e.g. A bench" max={10} addLabel="Add item" />
                </div>
              </div>
            </details>

            {error && <p className="msg msg--err" role="alert"><span>{error}</span></p>}
          </form>
        </div>

        <div className="panel__foot">
          <Button variant="secondary" onClick={dismiss} disabled={pending}>Cancel</Button>
          {/* SAVE AS DRAFT needs the name and nothing else — the reason the library's Draft filter is not dead chrome. `type="button"`
              on purpose: Enter in the name field submits the form, and that has to stay *Create exercise*. */}
          <Button variant="secondary" onClick={() => save(true)} disabled={pending || !name.trim()} style={{ marginLeft: 'auto' }}>
            Save as draft
          </Button>
          <Button variant="primary" type="submit" form="create-exercise-form" disabled={pending || !name.trim()}>
            {pending ? 'Saving…' : 'Create exercise'}
          </Button>
        </div>
      </div>
    </>
  );
}
