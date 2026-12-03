'use client';

import { useEffect, useMemo, useState, useTransition, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { saveEntry } from '@/lib/assessments/actions';
import { readingAllowed, readingInputMode, readingRule } from '@/lib/assessments/bounds';
import { signed, trim, type AnswerEntry, type AssessmentDetailWire } from '@/lib/assessments/detail';
import { dayLabel, instantLabel } from '@/lib/assessments/day';
import { asksHealth, type QuestionWire } from '@/lib/assessments/vocab';
import { TopBar } from '@/components/shell/TopBar';
import { Button } from '@/web-components/ui/Button';
import { Card, CardBody, CardHead } from '@/web-components/ui/Card';
import { ChoiceList } from '@/web-components/ui/ChoiceList';
import { Crumbs } from '@/web-components/ui/Crumbs';
import { Message } from '@/web-components/ui/Message';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { Scale } from '@/web-components/ui/Scale';
import { Textarea } from '@/web-components/ui/Textarea';
import { Info } from './Icons';

/**
 * TAKE AN ASSESSMENT — the trainer, in the session, with the tape in their hand.
 *
 * In v1 there is no client portal, so nothing comes back on its own: the
 * trainer measures and asks, and this is where it is written down. It is
 * `MUST-21`, the write path the whole assessment screen set was waiting for,
 * and `/today`'s *Assessment due* chip and row both lead here.
 *
 * ── ONE FORM, NOT A STEPPER ─────────────────────────────────────────────────
 *
 * The client's own check-in (`components/portal/checkin`) walks one ask at a
 * time because a client is alone with a phone. The trainer is the opposite:
 * they hold every reading at once, take them in the order the tape goes round
 * a body, and need to see the whole sheet to know what is left. So it is one
 * page, top to bottom, in the form's own order.
 *
 * ── TWO SAVES, ONE WRITE ────────────────────────────────────────────────────
 *
 * *Save for later* keeps the draft and stays here; *Done* finishes it and goes
 * to the assessment page. Both are the same `PUT …/entry` and both replace the
 * WHOLE entry, which is why `version` is tracked: every save returns the new
 * one and the next save sends it, so saving repeatedly needs no reload, while a
 * second tab that saved in between is a 412 that names itself rather than a
 * silent overwrite of real measurements.
 *
 * A DONE assessment opens here too, prefilled, as *Correct readings* — a
 * reading exists nowhere else, so this is the only way one is ever corrected.
 */

type Draft = { rating: number | null; text: string; ids: string[]; other: string };

const OTHER_ID = '__other';
const BLANK: Draft = { rating: null, text: '', ids: [], other: '' };

/** The spoken form of the catalogue's drawn unit — a reader says "kilograms", not "kg". */
const SPOKEN: Record<string, string> = {
  kg: 'kilograms',
  cm: 'centimetres',
  '%': 'percent',
  reps: 'repetitions',
  seconds: 'seconds',
  'out of 10': 'out of ten',
};

export function Take({
  data,
  from = null,
  gender = null,
  today,
}: {
  data: AssessmentDetailWire;
  from?: string | null;
  /** `client.gender`, read on the server — the only source of a pronoun. */
  gender?: string | null;
  /** `yyyy-MM-dd` on India's calendar, from the server, so *was due* prints the same on both renders. */
  today: string;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const done = data.state === 'done';
  const client = data.client;
  const first = client ? client.name.split(' ')[0] : null;

  const [version, setVersion] = useState(data.version);
  const [readings, setReadings] = useState<Record<string, string>>(
    () => Object.fromEntries(Object.entries(data.entry.readings).map(([k, v]) => [k, String(v)])),
  );
  const [answers, setAnswers] = useState<Record<string, Draft>>(() => {
    const out: Record<string, Draft> = {};
    for (const q of data.asked.questions) out[q.id] = fromEntry(q, data.entry.answers[q.id]);
    return out;
  });
  const [error, setError] = useState<{ message: string; stale: boolean } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const detailHref = from
    ? `/clients/${from}/assessments/${data.id}`
    : `/clients/assessments/${data.id}`;

  function submit(complete: boolean) {
    setError(null);
    setSaved(null);

    const body: Record<string, number> = {};
    for (const m of data.asked.measurements) {
      const raw = (readings[m.key] ?? '').trim();
      if (raw === '') continue;
      const n = Number(raw);
      if (!readingAllowed(m, n)) {
        setError({ message: `${m.label}: enter ${readingRule(m)}.`, stale: false });
        document.getElementById(`take-${m.key}`)?.focus();
        return;
      }
      body[m.key] = n;
    }
    const entry: Record<string, AnswerEntry> = {};
    for (const q of data.asked.questions) {
      const a = toEntry(q, answers[q.id] ?? BLANK);
      if (a) entry[q.id] = a;
    }

    start(async () => {
      const res = await saveEntry(data.id, version, { readings: body, answers: entry, complete }, data.clientId);
      if (!res.ok || !res.data) {
        setError({ message: res.message ?? 'That did not save.', stale: res.code === 'PRECONDITION_FAILED' });
        return;
      }
      setVersion(res.data.version);
      if (complete) {
        router.push(detailHref);
        return;
      }
      setSaved(done ? 'Correction saved.' : 'Saved. You can keep going.');
    });
  }

  const ms = data.asked.measurements;
  const qs = data.asked.questions;
  const empty = ms.length === 0 && qs.length === 0;

  /* THE LAST READING OF EACH TAPE — the newest point that is not this check-in's own. It is what a trainer
     reads the tape against while the client is still standing there: a waist 6 cm off last month's is a
     tape in the wrong place, and the moment to notice is before *Done*, not on the results page. */
  const last = useMemo(() => {
    const out = new Map<string, { value: number; at: number }>();
    for (const h of data.history) {
      const prior = h.points.filter((p) => p.assessmentId !== data.id);
      const p = prior[prior.length - 1];
      if (p) out.set(h.key, { value: p.value, at: p.at });
    }
    return out;
  }, [data.history, data.id]);

  const taken = ms.filter((m) => (readings[m.key] ?? '').trim() !== '').length;
  const answered = qs.filter((q) => toEntry(q, answers[q.id] ?? BLANK) !== null).length;
  const total = ms.length + qs.length;
  const share = total === 0 ? 0 : (taken + answered) / total;

  /* FOCUS MODE: one ask on the screen at a time, big, for a phone held in one hand while the other holds the
     tape. The same answers and the same save — it only changes how many asks are drawn at once. Every
     measurement in the form's order, then every question. */
  const [focus, setFocus] = useState(false);
  const [at, setAt] = useState(0);
  const step = Math.min(at, Math.max(total - 1, 0));

  useEffect(() => {
    if (!focus) return;
    const m = ms[step];
    if (m) document.getElementById(`take-${m.key}`)?.focus();
  }, [focus, step, ms]);

  /* ENTER MOVES ON. The trainer reads a tape, types it, and the next box is the next place round the body —
     the form's own order. The last box hands over to the first question, or stops. In focus mode it is the
     next step. */
  function next(e: KeyboardEvent<HTMLInputElement>, i: number) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (focus) {
      setAt(Math.min(i + 1, total - 1));
      return;
    }
    const nextKey = ms[i + 1]?.key;
    if (nextKey) document.getElementById(`take-${nextKey}`)?.focus();
    else (document.querySelector('.asmt__qs input') as HTMLInputElement | null)?.focus();
  }

  /** One tape: its name and last reading, the box, and what the box says under it. */
  function row(m: Asked, i: number) {
    const raw = (readings[m.key] ?? '').trim();
    const n = Number(raw);
    const bad = raw !== '' && !readingAllowed(m, n);
    const was = last.get(m.key);
    const moved = was ? signed(n - was.value) : null;
    return (
      <li key={m.key} className="asmt__row">
        <div className="asmt__lbl">
          <label htmlFor={`take-${m.key}`} className="asmt__name">
            {m.label}
            <span className="vh"> in {SPOKEN[m.unit] ?? m.unit}</span>
          </label>
          <span className="asmt__last">
            {was
              ? `Last: ${trim(was.value)}${m.unit ? ` ${m.unit}` : ''} on ${instantLabel(was.at)}`
              : 'No reading before this one'}
          </span>
        </div>
        <div className="asmt__in">
          <span className={bad ? 'affix asmt__affix is-bad' : 'affix asmt__affix'}>
            {/* `suppressHydrationWarning`, as on `SearchField`: a phone browser's autofill and password managers
                write their own attributes onto a bare number box before React hydrates (seen on iPhone Chrome,
                3 Dec 2026), and the server's HTML never had them. It silences this one element's attributes
                only; its value and children are still checked. */}
            <input
              suppressHydrationWarning
              id={`take-${m.key}`}
              className="ctl ctl--num"
              inputMode={readingInputMode(m)}
              autoComplete="off"
              enterKeyHint={i < total - 1 ? 'next' : 'done'}
              disabled={busy}
              aria-invalid={bad || undefined}
              aria-describedby={`take-${m.key}-s`}
              value={readings[m.key] ?? ''}
              onChange={(e) => setReadings({ ...readings, [m.key]: e.target.value })}
              onKeyDown={(e) => next(e, i)}
            />
            <span className="affix__p" aria-hidden="true">
              {m.unit || '·'}
            </span>
          </span>
          <span id={`take-${m.key}-s`} className={bad ? 'asmt__state is-bad' : 'asmt__state'}>
            {bad
              ? `Enter ${readingRule(m)}`
              : raw === ''
                ? 'Not taken yet'
                : moved
                  ? `${moved}${m.unit && moved !== 'no change' ? ` ${m.unit}` : ''} since last`
                  : 'Taken'}
          </span>
        </div>
      </li>
    );
  }

  function ask(q: QuestionWire) {
    return (
      <Ask
        key={q.id}
        q={q}
        draft={answers[q.id] ?? BLANK}
        busy={busy}
        onDraft={(d) => setAnswers({ ...answers, [q.id]: d })}
      />
    );
  }

  const due = dueLine(data.dueOn, today, done);
  const obj = objectOf(gender, first);

  return (
    <>
      <TopBar
        crumb={client ? `Clients · ${client.name}` : 'Clients · Assessments'}
        title={data.name}
        titleHref={detailHref}
      />
      <main className="main body--flush asmv asmt" id="main-content">
        {/* THE PHONE'S HEADER: a sheet, not a page — the way out is the ×, and the shell's own bars are put
            away under 620px (`app.css`) so the tapes get the screen. */}
        <header className="asmt__mh">
          <Link className="asmt__x" href={detailHref} aria-label="Close without saving">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </Link>
          <div className="asmt__mt">
            <h1 className="asmt__mtt">{done ? `Correct ${data.name}` : data.name}</h1>
            {client && (
              <p className="asmt__mts">
                {client.name}
                {due && <> · {due}</>}
              </p>
            )}
          </div>
          {!empty && (
            <button
              type="button"
              className="asmt__fm"
              aria-pressed={focus}
              onClick={() => setFocus(!focus)}
            >
              {focus ? 'All at once' : 'Focus mode'}
            </button>
          )}
        </header>

        <PageHeader
          className="ph--asmv asmt__ph"
          crumbs={
            <Crumbs
              className="asmv__crumbs"
              items={[
                { label: 'Assessments', href: '/clients/assessments' },
                { label: data.name, href: detailHref },
                { label: done ? 'Correct' : 'Take' },
              ]}
            />
          }
          title={done ? `Correct ${data.name}` : data.name}
          sub={
            client ? (
              <span>
                {done ? 'Correcting' : 'For'} <b className="asmt__who">{client.name}</b>
                {due && <> · {due}</>}
                {!done && <> · in a session with you</>}
              </span>
            ) : undefined
          }
        />

        <div className="asmv__body">
          {error && (
            <Message tone="err" alert>
              {error.message}
              {error.stale && (
                <>
                  {' '}
                  <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
                    Reload
                  </Button>
                </>
              )}
            </Message>
          )}
          {saved && <Message tone="ok">{saved}</Message>}
          {empty && (
            <Message tone="warn">
              This assessment asks for nothing — its form has no measurements and no questions.
              Edit the template and book a new one.
            </Message>
          )}

          {/* HEALTH DATA, SAID BEFORE IT IS TYPED. Blood pressure, resting heart rate, visceral fat and the
              *did anything hurt* question are health data under the DPDP Act, in the catalogue by the product
              owner's decision. The client's portal says so; this is the trainer's half of the same sentence,
              and it carries the screen's other two promises with it. */}
          {!empty && (
            <Message className="asmt__notice" icon={<Info />}>
              {asksHealth(data.asked) && (
                <>
                  Some of these are health readings. <b>Ask {first ?? 'your client'} first.</b>{' '}
                </>
              )}
              <span className="asmt__long">Leave anything blank you don’t take. Nothing here is sent to {obj}.</span>
              <span className="asmt__short">Leave anything blank. Nothing is sent to {obj}.</span>
            </Message>
          )}

          {focus && total > 0 && (
            <section className="asmt__focus" aria-label={`Ask ${step + 1} of ${total}`}>
              <p className="asmt__fstep">
                {step + 1} of {total}
                {ms[step] && <> · {GROUP_TITLE[ms[step].group] ?? ms[step].group}</>}
              </p>
              {ms[step] ? (
                <ul className="asmt__rows">{row(ms[step], step)}</ul>
              ) : (
                <div className="asmt__qs">{ask(qs[step - ms.length])}</div>
              )}
              <div className="asmt__fnav">
                <Button variant="secondary" onClick={() => setAt(step - 1)} disabled={step === 0}>
                  Back
                </Button>
                <Button variant="secondary" onClick={() => setAt(step + 1)} disabled={step >= total - 1}>
                  Next
                </Button>
              </div>
            </section>
          )}

          {!focus && (
          <div className="asmv__cols asmt__cols">
            {ms.length > 0 && (
              <Card className="asmv__card asmt__card">
                <CardHead className="asmt__hd" title="Measurements">
                  <p className="asmt__hint">Press Enter to move to the next one</p>
                </CardHead>
                {byGroup(ms).map((g) => (
                  <section key={g.group} className="asmt__grp" aria-label={g.group}>
                    <h3 className="asmt__grpt">{GROUP_TITLE[g.group] ?? g.group}</h3>
                    <ul className="asmt__rows">
                      {g.rows.map(({ m, i }) => row(m, i))}
                    </ul>
                  </section>
                ))}
              </Card>
            )}

            {qs.length > 0 && (
              <Card className="asmv__card asmt__card">
                <CardHead title={qs.length === 1 ? 'Question' : 'Questions'} />
                <CardBody>
                  <div className="asmt__list asmt__qs">
                    {qs.map((q) => ask(q))}
                  </div>
                </CardBody>
              </Card>
            )}
          </div>
          )}
        </div>

        {/* THE BAR STAYS PUT while the sheet scrolls: what is left and the three ways out, where a thumb or a
            mouse already is after the last tape. */}
        <footer className="asmt__foot">
          <div className="asmt__prog">
            <p className="asmt__count">
              {ms.length > 0 && (
                <>
                  {taken} of {ms.length} {ms.length === 1 ? 'measurement' : 'measurements'}
                </>
              )}
              {ms.length > 0 && qs.length > 0 && ' · '}
              {qs.length > 0 && (
                <>
                  {answered} of {qs.length} {qs.length === 1 ? 'question' : 'questions'}
                </>
              )}
            </p>
            <span className="asmt__bar" aria-hidden="true">
              <i style={{ width: `${Math.round(share * 100)}%` }} />
            </span>
          </div>
          <div className="asmt__acts">
            <Button variant="ghost" href={detailHref}>
              Cancel
            </Button>
            {!done && (
              <Button variant="secondary" onClick={() => submit(false)} disabled={busy || empty}>
                Save for later
              </Button>
            )}
            <Button variant="primary" onClick={() => submit(true)} disabled={busy || empty}>
              {busy ? 'Saving…' : done ? 'Save correction' : 'Done'}
            </Button>
          </div>
        </footer>
      </main>
    </>
  );
}

/** The catalogue's group, as this sheet heads it — the girths are taken in the order the tape goes down a body. */
const GROUP_TITLE: Record<string, string> = { Girths: 'Girths, top to bottom' };

type Asked = AssessmentDetailWire['asked']['measurements'][number];

/** The form's measurements in runs of one group, in the form's own order, each keeping its place in the whole. */
function byGroup(ms: Asked[]): { group: string; rows: { m: Asked; i: number }[] }[] {
  const out: { group: string; rows: { m: Asked; i: number }[] }[] = [];
  ms.forEach((m, i) => {
    const tail = out[out.length - 1];
    if (tail && tail.group === m.group) tail.rows.push({ m, i });
    else out.push({ group: m.group, rows: [{ m, i }] });
  });
  return out;
}

/** *was due 23 Nov* · *due today* · *due 30 Nov*; a done one says nothing about when it was owed. */
function dueLine(dueOn: string, today: string, done: boolean): string | null {
  if (done || !dueOn) return null;
  if (dueOn === today) return 'due today';
  return dueOn < today ? `was due ${dayLabel(dueOn)}` : `due ${dayLabel(dueOn)}`;
}

/** *him* / *her* from `client.gender` and nothing else; otherwise the first name, never a guess. */
function objectOf(gender: string | null, first: string | null): string {
  if (gender === 'male') return 'him';
  if (gender === 'female') return 'her';
  return first ?? 'the client';
}

/** One question, in the control its kind calls for. */
function Ask({
  q,
  draft,
  busy,
  onDraft,
}: {
  q: QuestionWire;
  draft: Draft;
  busy: boolean;
  onDraft: (d: Draft) => void;
}) {
  if (q.kind === 'rating') {
    return (
      <div className="asmt__rate">
        {/* `Scale` only speaks its label (aria), so the question is drawn here. */}
        <p className="asmt__q">{q.text}</p>
        <Scale
          name={q.id}
          label={q.text}
          top={q.scale ?? 10}
          value={draft.rating}
          onChange={(n) => onDraft({ ...draft, rating: n })}
        />
      </div>
    );
  }
  if (q.kind === 'yesno') {
    return (
      <div className="asmt__rate">
        <p className="asmt__q">{q.text}</p>
        <ChoiceList
          name={q.id}
          label={q.text}
          className="chl--pair"
          value={draft.ids}
          onChange={(ids) => onDraft({ ...draft, ids })}
          options={[
            { id: 'yes', text: 'Yes' },
            { id: 'no', text: 'No' },
          ]}
        />
      </div>
    );
  }
  if (q.kind === 'text') {
    return (
      <Textarea
        label={q.text}
        rows={3}
        disabled={busy}
        value={draft.text}
        onChange={(e) => onDraft({ ...draft, text: e.target.value })}
      />
    );
  }
  if (q.kind !== 'choice') {
    /* A kind this build does not know draws as a written answer rather than
       crashing the sheet — the stored form is the assessment's own copy. */
    return (
      <Textarea
        label={q.text}
        rows={3}
        disabled={busy}
        value={draft.text}
        onChange={(e) => onDraft({ ...draft, text: e.target.value })}
      />
    );
  }
  return (
    <div className="asmt__rate">
      <p className="asmt__q">{q.text}</p>
        <ChoiceList
          name={q.id}
          label={q.text}
          multiple={q.allowMultiple}
          value={draft.ids}
          onChange={(ids) => onDraft({ ...draft, ids })}
          options={q.options ?? []}
          other={
            q.allowCustom
              ? {
                  id: OTHER_ID,
                  label: 'Something else',
                  value: draft.other,
                  placeholder: 'In your own words',
                  onChange: (other) => onDraft({ ...draft, other }),
                }
              : undefined
          }
        />
    </div>
  );
}

/** A stored answer → the draft the controls edit. */
function fromEntry(q: QuestionWire, a: AnswerEntry | undefined): Draft {
  if (!a) return BLANK;
  if (q.kind === 'yesno') return { ...BLANK, ids: a.yes === undefined ? [] : [a.yes ? 'yes' : 'no'] };
  if (q.kind === 'rating') return { ...BLANK, rating: a.rating ?? null };
  if (q.kind === 'text') return { ...BLANK, text: a.text ?? '' };
  const ids = a.optionIds ?? [];
  return { ...BLANK, ids: a.text ? [...ids, OTHER_ID] : ids, other: a.text ?? '' };
}

/** A draft → the stored shape, or null when nothing was answered (nothing is sent for it). */
function toEntry(q: QuestionWire, d: Draft): AnswerEntry | null {
  if (q.kind === 'yesno') return d.ids[0] ? { yes: d.ids[0] === 'yes' } : null;
  if (q.kind === 'rating') return d.rating === null ? null : { rating: d.rating };
  if (q.kind === 'text') return d.text.trim() ? { text: d.text.trim() } : null;
  const ids = d.ids.filter((id) => id !== OTHER_ID);
  const custom = q.allowCustom && d.ids.includes(OTHER_ID) ? d.other.trim() : '';
  if (ids.length === 0 && !custom) return null;
  return { ...(ids.length > 0 ? { optionIds: ids } : {}), ...(custom ? { text: custom } : {}) };
}
