'use client';

import { useMemo, useState, useTransition, type ReactNode } from 'react';

import type { ClientProgramsData, ClientWire, ProgramWire } from '@/lib/programs/api';
import { dayLabel, instantLabel, istIso } from '@/lib/assessments/day';
import { programsHeadline } from '@/lib/programs/headline';
import { planHref } from '@/lib/programs/plan-origin';
import { programsTabs } from '@/lib/programs/tabs';
import { PageTabs } from '@/components/shell/PageTabs';
import { TopBar } from '@/components/shell/TopBar';
import { Plus } from '@/components/clients/assessments/Icons';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { SearchField } from '@/web-components/ui/SearchField';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { DAY_MS } from '@/lib/today/time';
import { unarchiveClient } from '@/lib/clients/status-actions';

/**
 * `/programs` — **who is training on what** (redrawn from the reference, 3 Dec 2026).
 *
 * A program in this product is the COPY a client is on: `POST /v1/templates/{id}/apply` writes an independent row and
 * nothing reaches back through `template_id`, so this list draws the copies and the shelf of blueprints is the
 * Templates tab. Above the table, the two things a trainer acts on: who has nothing assigned, and whose block ends
 * within three weeks. The filters are state, not the URL — each narrows a payload the browser already holds.
 */
export function ClientPrograms({
  data,
  now,
}: {
  data: ClientProgramsData;
  now: number;
}) {
  const [query, setQuery] = useState('');
  const [view, setView] = useState<ViewKey>('all');
  const [sort, setSort] = useState<SortKey>('ending');
  const [allUnassigned, setAllUnassigned] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const today = istIso(now);

  /* The roster, keyed, so a row can name its own client without scanning. It is the whole list and not the filtered
     one: a programme belonging to somebody who has since been archived still has to draw their name. */
  const byId = useMemo(() => {
    const m = new Map<string, ClientWire>();
    for (const c of data.clients) m.set(c.id, c);
    return m;
  }, [data.clients]);

  /* AN ARCHIVED CLIENT'S PLAN IS STILL ON THE BOOK, AND IT GOES TO THE FOOT. Archiving keeps the plan, so the read still
     answers it; listed with the rest it read as somebody training today. It is split off before any filter and drawn
     under the table, behind *View*. */
  const [rows, archivedRows] = useMemo(() => {
    const on: Copy[] = [];
    const off: Copy[] = [];
    for (const p of data.programs) {
      const client = byId.get(p.clientId) ?? null;
      const r: Copy = { program: p, client, progress: progressOf(p, today) };
      (client?.status === 'archived' ? off : on).push(r);
    }
    return [on, off];
  }, [data.programs, byId, today]);

  const current = useMemo(() => rows.filter((r) => isCurrent(r.program)), [rows]);
  const ending = useMemo(
    () => current.filter((r) => r.progress.ending).sort((a, b) => (a.progress.left ?? 0) - (b.progress.left ?? 0)),
    [current],
  );

  /* WHO HAS NOTHING ASSIGNED: not archived, and no running or paused block. Each with the verb, which carries them into
     the shelf with `?client=` — the other half of the loop the Plan tab opened. */
  const unassigned = useMemo(() => {
    const live = new Set(current.map((r) => r.program.clientId));
    return data.clients
      .filter((c) => c.status !== 'archived' && !live.has(c.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [current, data.clients]);

  /* The chips count against the search, so each figure is a forecast of pressing it. */
  const searched = useMemo(() => rows.filter((r) => matchText(r, query)), [rows, query]);
  const counts: Record<ViewKey, number> = {
    all: searched.filter((r) => isCurrent(r.program)).length,
    ending: searched.filter((r) => isCurrent(r.program) && r.progress.ending).length,
    paused: searched.filter((r) => r.program.status === 'paused').length,
    ended: searched.filter((r) => !isCurrent(r.program)).length,
  };
  /* Paused and Ended are drawn only when there is one, or while one is the filter — most books never hold a paused
     block, and a chip that always answers 0 is noise. */
  const views = VIEWS.filter((v) => v.always || counts[v.key] > 0 || view === v.key);

  const shown = useMemo(
    () => searched.filter((r) => matchView(r, view)).sort(sort === 'az' ? byClient : byEnding),
    [searched, view, sort],
  );
  const archived = useMemo(() => archivedRows.filter((r) => matchText(r, query)), [archivedRows, query]);
  const narrowed = view !== 'all' || query.trim() !== '';

  return (
    <>
      <TopBar crumb="Fitness · Programs" title="Programs" />

      <main className="main body--flush pg pgl" id="main-content">
        <PageHeader
          title="Programs"
          /* THE SENTENCE IS ABOUT PEOPLE, NOT ABOUT ROWS: how much of the roster is training to something at all. */
          sub={headerLine(current, data.clients)}
          className="ph--pglist"
          /* A program is made by assigning a template to somebody, so the verb opens the shelf to pick one; the
             template's own Assign asks who. */
          actions={
            <Button variant="primary" href="/programs/templates">
              <Plus size={15} />
              Assign a program
            </Button>
          }
        >
          <div className="pgl__tabs">
            <PageTabs
              label="Fitness"
              current="programs"
              tabs={programsTabs('programs', { templates: data.templateCount })}
            />
          </div>
        </PageHeader>

        <div className="pgl__body">
          {(unassigned.length > 0 || ending.length > 0) && (
            <div className="pgl__cards">
              {unassigned.length > 0 && (
                <section className="pgl__card pgl__card--warn" aria-labelledby="pgl-nop">
                  <header className="pgl__ch">
                    <h2 id="pgl-nop" className="pgl__ck">
                      Nothing assigned · {unassigned.length}
                    </h2>
                    <p className="pgl__lg">They have no plan to train from.</p>
                  </header>
                  <ul className="pgl__nop" role="list">
                    {(allUnassigned ? unassigned : unassigned.slice(0, 3)).map((c) => (
                      <li key={c.id}>
                        <a className="pgl__who" href={`/clients/${c.id}`}>
                          <Avatar id={c.id} name={c.name} size="sm" />
                          <span className="pgl__wt">
                            <b>{c.name}</b>
                            <span>{standingOf(c, now)}</span>
                          </span>
                        </a>
                        <Button
                          variant="secondary"
                          size="sm"
                          href={`/programs/templates?client=${c.id}`}
                          aria-label={`Assign a plan to ${c.name}`}
                        >
                          <span className="pgl__lg">Assign a plan</span>
                          <span className="pgl__sm">Assign</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                  {unassigned.length > 3 && (
                    <div className="pgl__cf">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setAllUnassigned((v) => !v)}
                        aria-expanded={allUnassigned}
                      >
                        {allUnassigned ? 'Show fewer' : `Show all ${unassigned.length}`}
                      </Button>
                    </div>
                  )}
                </section>
              )}

              {ending.length > 0 && (
                <section className="pgl__card pgl__card--end" aria-labelledby="pgl-end">
                  <header className="pgl__ch">
                    <h2 id="pgl-end" className="pgl__ck">
                      Ending within 3 weeks · {ending.length}
                    </h2>
                    <p>Line up their next block so they don&rsquo;t stall.</p>
                  </header>
                  <ul className="pgl__ends" role="list">
                    {ending.map((r) => (
                      <li key={r.program.id}>
                        <a className="pgl__end" href={planHref(r.program.clientId, r.program.id, 'programs')}>
                          <Avatar id={r.program.clientId} name={r.client?.name ?? 'Client'} size="sm" className="pgl__ea" />
                          <span>{firstName(r.client?.name)}</span>
                          <b>{r.progress.short}</b>
                        </a>
                      </li>
                    ))}
                  </ul>
                  <div className="pgl__cf">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setQuery('');
                        setView(view === 'ending' ? 'all' : 'ending');
                      }}
                      aria-pressed={view === 'ending'}
                    >
                      {view === 'ending' ? 'Show everyone' : 'Show only these'}
                    </Button>
                  </div>
                </section>
              )}
            </div>
          )}

          <section className="pgl__list" aria-label="Client programs">
            <div className="pgl__bar">
              <SearchField
                className="pgl__q"
                label="Program or client"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="pgl__chips" role="group" aria-label="Show">
                {views.map((v) => (
                  <Chip
                    key={v.key}
                    className="pgl__chip"
                    pressed={view === v.key}
                    onClick={() => setView(v.key)}
                  >
                    {v.label} <span className="pgl__chipn">{counts[v.key]}</span>
                  </Chip>
                ))}
              </div>
              <div className="pgl__sort">
                <span className="pgl__sortk">Sort</span>
                <Segment label="Sort programs" mode="single">
                  <SegmentButton mode="single" pressed={sort === 'ending'} onClick={() => setSort('ending')}>
                    <span className="pgl__lg">Ending first</span>
                    <span className="pgl__sm">Ending</span>
                  </SegmentButton>
                  <SegmentButton mode="single" pressed={sort === 'az'} onClick={() => setSort('az')}>
                    <span className="pgl__lg">Client A–Z</span>
                    <span className="pgl__sm">A–Z</span>
                  </SegmentButton>
                </Segment>
              </div>
            </div>

            {shown.length === 0 ? (
              <EmptyState
                kind={narrowed ? 'filtered' : 'first-run'}
                title={narrowed ? 'No programs match' : 'Nobody is on a program yet'}
                body={
                  narrowed
                    ? `Nothing here matches${query.trim() ? ` “${query.trim()}”` : ' this filter'}. ${current.length} program${current.length === 1 ? ' is' : 's are'} running.`
                    : 'A program is a copy of one of your templates, made when you assign it to somebody. Assign one and it appears here.'
                }
                action={
                  narrowed ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setQuery('');
                        setView('all');
                      }}
                    >
                      Show every program
                    </Button>
                  ) : (
                    <Button href="/programs/templates" variant="primary">
                      Browse your templates
                    </Button>
                  )
                }
              />
            ) : (
              <div className="pgl__scroll">
                <table className="pgl__tbl">
                  <colgroup>
                    <col className="pgl__c1" />
                    <col className="pgl__c2" />
                    <col className="pgl__c3" />
                    <col className="pgl__c4" />
                    <col className="pgl__c5" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">Client</th>
                      <th scope="col">Program</th>
                      <th scope="col">Trains on</th>
                      <th scope="col">Progress</th>
                      <th scope="col">
                        <span className="sr-only">More</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <CopyRow key={r.program.id} row={r} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {/* THE PHONE'S LIST — the same rows as cards (the reference), shown by CSS at ≤620px instead of the table,
                whose five columns do not fit a phone. The whole card opens the plan. */}
            {shown.length > 0 && (
              <ul className="pgl__ml" role="list">
                {shown.map((r) => (
                  <li key={r.program.id}>
                    <CopyCard row={r} />
                  </li>
                ))}
              </ul>
            )}

            {archived.length > 0 && (
              <div className="pgl__foot">
                <p>
                  {archived.length} archived program{archived.length === 1 ? '' : 's'} ·{' '}
                  <button
                    type="button"
                    className="pgl__view"
                    onClick={() => setShowArchived((v) => !v)}
                    aria-expanded={showArchived}
                  >
                    {showArchived ? 'Hide' : 'View'}
                  </button>
                </p>
                {showArchived && <ArchivedPlans rows={archived} />}
              </div>
            )}
          </section>

          {/* On a phone the header's primary moves to the foot of the page, above the tab bar (the reference). */}
          <div className="pgl__mfoot">
            <Button variant="secondary" href="/programs/templates">
              <Plus size={15} />
              Assign a program
            </Button>
          </div>
        </div>
      </main>
    </>
  );
}

/* ══════════════════════════════════════════════════════════ one row ══ */

interface Copy {
  program: ProgramWire;
  client: ClientWire | null;
  progress: Progress;
}

/**
 * ONE CLIENT'S COPY — and every figure on it comes off the copy's own row (`trainingDays`, `weeks`, its dates) rather
 * than off the blueprint it was taken from, which by then may be deleted or three revisions on.
 *
 * The program's name is the row's link (stretched over the row), to the copy's OWN route with `?from=programs`, so the
 * plan's crumb comes back here and not into the client's file. The ⋯ holds the two other places a trainer goes.
 */
function CopyRow({ row }: { row: Copy }) {
  const { program, client, progress } = row;
  const days = daysOfCopy(program);
  const weeks = program.weeks ?? null;
  /* The client's real weekdays (their standing slots, 1 = Monday) — what *trains on* means. A client with no slots
     has no fixed days, and the row says so rather than guessing them from the plan's day count. */
  const weekdays = [...new Set((client?.weeklySchedule ?? []).map((w) => w.weekday))].sort((a, b) => a - b);
  const name = client?.name ?? 'Client';

  return (
    <tr className="pgl__row">
      <td>
        <span className="pgl__who">
          <Avatar id={program.clientId} name={name} size="sm" />
          <b className="pgl__cn">{name}</b>
        </span>
      </td>
      <td>
        <a className="pgl__pn" href={planHref(program.clientId, program.id, 'programs')}>
          {program.name}
        </a>
        <span className="pgl__ps">
          {[
            weeks ? `${weeks} week${weeks === 1 ? '' : 's'}` : null,
            days.length ? `${days.length} day${days.length === 1 ? '' : 's'} a week` : null,
          ]
            .filter(Boolean)
            .join(' · ') || '—'}
        </span>
      </td>
      <td>
        {weekdays.length > 0 ? (
          <>
            <span className="pgl__days" aria-hidden="true">
              {WEEK_LETTER.map((l, i) => (
                <i key={i} className={weekdays.includes(i + 1) ? 'on' : undefined}>
                  {l}
                </i>
              ))}
            </span>
            <span className="pgl__dl">{weekdays.map((d) => WEEKDAY[d - 1]).join(' · ')}</span>
          </>
        ) : (
          <span className="pgl__dl">No fixed days</span>
        )}
      </td>
      <td>
        <span className="pgl__pr">
          <b>{progress.text}</b>
          {progress.left !== null || progress.note ? (
            <span className={progress.ending ? 'pgl__left pgl__left--soon' : 'pgl__left'}>{progress.note}</span>
          ) : null}
        </span>
        <WeekBar weeks={weeks} progress={progress} />
      </td>
      <td className="pgl__act">
        <RowMenu
          label={`More for ${program.name}`}
          items={[
            { label: `Open ${name}'s file`, href: `/clients/${program.clientId}` },
            /* THE BLUEPRINT, WHERE ONE IS STILL THERE. Null once deleted, which is survivable — the copy is whole. */
            ...(program.templateId ? [{ label: 'Open the template it came from', href: `/programs/${program.templateId}` }] : []),
          ]}
        />
      </td>
    </tr>
  );
}

/** One segment per week of the block: behind the client, the week they are in, still to come. */
function WeekBar({ weeks, progress }: { weeks: number | null; progress: Progress }) {
  if (!weeks || weeks <= 0) return null;
  return (
    <span
      className={['pgl__wk', weeks > 16 ? 'pgl__wk--long' : null, progress.text === 'Paused' ? 'pgl__wk--held' : null]
        .filter(Boolean)
        .join(' ')}
      role="img"
      aria-label={progress.text}
    >
      {weeks > 16 ? (
        <i className="done" style={{ width: `${(Math.max(0, progress.done) / weeks) * 100}%` }} />
      ) : (
        Array.from({ length: weeks }, (_, i) => (
          <i key={i} className={i < progress.done ? 'done' : i === progress.done && progress.live ? 'now' : undefined} />
        ))
      )}
    </span>
  );
}

/** The phone's row: who, the plan and their days on one line, the weeks left, and the bar with *Wk 5/8*. */
function CopyCard({ row }: { row: Copy }) {
  const { program, client, progress } = row;
  const name = client?.name ?? 'Client';
  const weekdays = [...new Set((client?.weeklySchedule ?? []).map((w) => w.weekday))].sort((a, b) => a - b);
  return (
    <a className="pgl__mc" href={planHref(program.clientId, program.id, 'programs')}>
      <Avatar id={program.clientId} name={name} size="md" />
      <span className="pgl__mb">
        <span className="pgl__mt">
          <span className="pgl__wt">
            <b>{name}</b>
            <span>{[program.name, ...weekdays.map((d) => WEEKDAY[d - 1])].join(' · ')}</span>
          </span>
          {progress.note && (
            <span className={progress.ending ? 'pgl__left pgl__left--soon' : 'pgl__left'}>{progress.note}</span>
          )}
        </span>
        <span className="pgl__mw">
          <WeekBar weeks={program.weeks ?? null} progress={progress} />
          <b>{progress.wk}</b>
        </span>
      </span>
    </a>
  );
}

/**
 * The plans of archived clients, behind the foot's *View*: who, which plan, when they were archived, and Unarchive,
 * which brings the client back and with them their plan into the table above. The name opens the plan.
 */
function ArchivedPlans({ rows }: { rows: Copy[] }) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <>
      <ul className="pgl__arch" role="list">
        {rows.map(({ program, client }) => (
          <li key={program.id}>
            <a href={planHref(program.clientId, program.id, 'programs')}>{client?.name ?? 'Client'}</a>
            <span className="ink3">
              {' · '}
              {program.name}
              {program.status === 'paused' ? ' · Paused' : isCurrent(program) ? '' : ' · Ended'}
              {client?.archivedAt ? ` · Archived ${instantLabel(client.archivedAt)}` : ''}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() => {
                setBusy(program.id);
                setMessage(null);
                startTransition(async () => {
                  const result = await unarchiveClient(program.clientId);
                  if (!result.ok) setMessage(result.message ?? 'That did not save.');
                  setBusy(null);
                });
              }}
            >
              {pending && busy === program.id ? 'Bringing back…' : 'Unarchive'}
            </Button>
          </li>
        ))}
      </ul>
      {message && (
        <p className="fail" role="alert">
          {message}
        </p>
      )}
    </>
  );
}

/* ═══════════════════════════════════════════════════════ the filters ══ */

type ViewKey = 'all' | 'ending' | 'paused' | 'ended';
type SortKey = 'ending' | 'az';

const VIEWS: { key: ViewKey; label: string; always?: boolean }[] = [
  /* *All* is every running or paused block — what the trainer is coaching now. A finished block is history, and has
     its own chip, so the list does not open on everything anybody ever finished. */
  { key: 'all', label: 'All', always: true },
  { key: 'ending', label: 'Ending soon', always: true },
  /* PAUSED IS NOT ENDED: a client on holiday is still on that plan. */
  { key: 'paused', label: 'Paused' },
  { key: 'ended', label: 'Ended' },
];

function matchView(r: Copy, key: ViewKey): boolean {
  switch (key) {
    case 'all':
      return isCurrent(r.program);
    case 'ending':
      return isCurrent(r.program) && r.progress.ending;
    case 'paused':
      return r.program.status === 'paused';
    case 'ended':
      return !isCurrent(r.program);
  }
}

/** Still the client's plan: running, or paused. What *on a program* means to the header and the unassigned card. */
function isCurrent(p: ProgramWire): boolean {
  return p.status === 'active' || p.status === 'paused';
}

/** The field matches the PROGRAMME and the PERSON, which is why it says both. */
function matchText(r: Copy, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    r.program.name.toLowerCase().includes(q) ||
    (r.client?.name ?? '').toLowerCase().includes(q) ||
    (r.program.goal ?? '').toLowerCase().includes(q)
  );
}

/* TOTAL-ORDERED, both of them: an order with ties reshuffles between loads. The id breaks the last tie. */
function byEnding(a: Copy, b: Copy): number {
  return (
    rank(a) - rank(b) ||
    (rank(a) === 2 ? (b.program.endDate ?? '').localeCompare(a.program.endDate ?? '') : 0) ||
    (a.progress.left ?? Infinity) - (b.progress.left ?? Infinity) ||
    (a.client?.name ?? '').localeCompare(b.client?.name ?? '') ||
    a.program.id.localeCompare(b.program.id)
  );
}
/** Running first (soonest end at the top), then paused, then finished (latest first). */
function rank(r: Copy): number {
  return r.program.status === 'active' ? 0 : r.program.status === 'paused' ? 1 : 2;
}
function byClient(a: Copy, b: Copy): number {
  return (
    (a.client?.name ?? '').localeCompare(b.client?.name ?? '') ||
    rank(a) - rank(b) ||
    b.program.updatedAt - a.program.updatedAt ||
    a.program.id.localeCompare(b.program.id)
  );
}

/* ═══════════════════════════════════════════════════════════ prose ══ */

/**
 * *11 clients on a program · 2 with nothing assigned* — people, not rows: a client may hold a live block and the one
 * behind it. The second clause is dropped at zero; archived clients are out of both.
 */
function headerLine(current: Copy[], clients: ClientWire[]): ReactNode {
  const { on, off } = programsHeadline(current.map((r) => r.program), clients);
  if (on === 0) return 'Nobody is on a program yet';
  return (
    <>
      {on} <span className="pgl__lg">client{on === 1 ? '' : 's'} </span>on a program
      {off > 0 ? ` · ${off} with nothing assigned` : ''}
    </>
  );
}

/**
 * Where a client with nothing assigned stands, in a few words. *Lapsed* is the roster's rule (nothing delivered in 30
 * days, `lib/clients/roster.ts`); a prospect who never trained has not started yet.
 */
function standingOf(c: ClientWire, now: number): string {
  const lead = c.status === 'prospect' ? 'Prospect' : c.status === 'paused' ? 'Paused' : null;
  if (c.lastDoneAt === null) return lead ? `${lead} · hasn't started yet` : 'No sessions yet';
  const last = `last session ${instantLabel(c.lastDoneAt)}`;
  if (lead) return `${lead} · ${last}`;
  return now - c.lastDoneAt > 30 * DAY_MS ? `Lapsed · ${last}` : `Last session ${instantLabel(c.lastDoneAt)}`;
}

function firstName(name: string | null | undefined): string {
  return (name ?? 'Client').trim().split(/\s+/)[0] ?? 'Client';
}

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEK_LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

interface Progress {
  /** *Week 5 of 8*, *Starts 5 Dec*, *Paused*, *Ended*. */
  text: string;
  /** The line beside it: *3 weeks left*, *Ends today*, *Ran out*. */
  note: string | null;
  /** The phone card's figure: *Wk 5/8*. */
  wk: string;
  /** The ending card's chip: *3 wks*. */
  short: string;
  /** Days until the block's last day, against today in India; null when there is no end. */
  left: number | null;
  /** Within three weeks of its end (or past it and still running). */
  ending: boolean;
  /** Whole weeks behind the client, for the bar. */
  done: number;
  /** Whether the current week is running (lit on the bar). */
  live: boolean;
}

/**
 * Where a copy is in its block. Dates are Indian calendar days (`istIso`), so the server's render and the browser's
 * agree whatever either machine's zone is. The end is the copy's `endDate`, else its start plus its weeks.
 */
function progressOf(p: ProgramWire, today: string): Progress {
  const weeks = p.weeks ?? null;
  const span = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
  const endIso = p.endDate ?? (p.startDate && weeks ? addDays(p.startDate, weeks * 7 - 1) : null);
  const none = { note: null, short: '', left: null, ending: false, live: false };

  if (!isCurrent(p)) return { ...none, text: 'Ended', wk: 'Ended', done: weeks ?? 0 };
  const sinceStart = p.startDate ? span(p.startDate, today) : null;
  const week = sinceStart === null ? null : Math.floor(sinceStart / 7) + 1;
  const done = week === null ? 0 : Math.max(0, Math.min(weeks ?? week, week - 1));
  if (p.status === 'paused') return { ...none, text: 'Paused', wk: 'Paused', done };
  if (sinceStart !== null && sinceStart < 0) {
    const t = `Starts ${dayLabel(p.startDate!)}`;
    return { ...none, text: t, wk: t, done: 0 };
  }

  const text = week === null ? 'Running' : weeks ? `Week ${Math.min(week, weeks)} of ${weeks}` : `Week ${week}`;
  const wk = week === null ? 'Running' : weeks ? `Wk ${Math.min(week, weeks)}/${weeks}` : `Wk ${week}`;
  if (!endIso) return { ...none, text, wk, done, live: true };
  const left = span(today, endIso);
  const wks = Math.ceil((left + 1) / 7);
  const note =
    left < 0 ? 'Ran out' : left === 0 ? 'Ends today' : left < 7 ? `${left} day${left === 1 ? '' : 's'} left` : `${wks} weeks left`;
  const short = left < 0 ? 'ran out' : left < 7 ? (left === 0 ? 'today' : `${left} d`) : `${wks} wks`;
  return { text, wk, note, short, left, ending: left <= 21, done, live: left >= 0 };
}

/** A calendar day `n` days on from `iso`, as `YYYY-MM-DD` — pure date arithmetic, no zone. */
function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The slots this copy trains. `trainingDays` is the authority, and the fallback is `dayLabels`' own keys rather than a
 * scan of the exercises, because this screen deliberately does not read them.
 */
function daysOfCopy(p: ProgramWire): number[] {
  if (p.trainingDays && p.trainingDays.length > 0) return [...p.trainingDays].sort((a, b) => a - b);
  const keys = Object.keys(p.dayLabels ?? {})
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 7);
  return keys.sort((a, b) => a - b);
}
