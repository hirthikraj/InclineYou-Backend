'use client';

import { useMemo, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import type { AssessmentsData, ClientWire } from '@/lib/assessments/api';
import { markReviewed } from '@/lib/assessments/actions';
import {
  PAGE_SIZE,
  assessmentsHref,
  assessmentsTabs,
  refine,
  type Query,
} from '@/lib/assessments/address';
import { toReview, type AssessmentWire, type StatusFilter } from '@/lib/assessments/vocab';
import { whatsappUrl } from '@/lib/clients/billing';
import { TopBar } from '@/components/shell/TopBar';
import { PageTabs } from '@/components/shell/PageTabs';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Message } from '@/web-components/ui/Message';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { Pager } from '@/web-components/ui/Pager';
import { RowMenu, type RowMenuItem } from '@/web-components/ui/RowMenu';
import { SearchField } from '@/web-components/ui/SearchField';
import { Tag, type TagTone } from '@/web-components/ui/Tag';
import { Checklist, Plus } from './Icons';
import { ScheduleSheet } from './ScheduleSheet';

/**
 * `/clients/assessments` — WHO OWES ME TWENTY MINUTES AND A TAPE.
 *
 * ── A BOARD, THEN A LIST (3 Dec 2026, from the reference) ──────────────────
 *
 * Unfiltered, the page is a board of the questions a trainer brings to it, in the order they cost somebody: what is
 * late, what came back and is unread, what is due today, what is booked, and what was reviewed last. Each section is
 * its own bounded read (`getAssessments`), shows the head of its list, and links to its chip for the rest. A chip is a
 * filter in the address and one paged list — trap 25: whatever changes which rows come back is a round trip.
 *
 * ── WHAT IT DOES NOT SAY ────────────────────────────────────────────────────
 *
 * The reference says clients see the trainer's feedback once it is reviewed; the portal shows no review, so this page
 * says nothing of the kind. *Send reminder* is a `wa.me` link the trainer reviews and sends from their own number, and
 * there is no *Remind both*: two WhatsApp chats cannot open from one press. Late is amber, never red — red is for
 * money overdue and for destroying things. A pronoun comes from `client.gender` and nowhere else.
 */
export function Assessments({ data, query }: { data: AssessmentsData; query: Query }) {
  const router = useRouter();
  const [search, setSearch] = useState(query.q);
  const [scheduling, setScheduling] = useState(false);
  const [busy, startWrite] = useTransition();
  const [writeError, setWriteError] = useState<string | null>(null);

  /** Taken → reviewed, or back. The row moves section on the refresh, which is the receipt. */
  const review = (id: string, clientId: string, reviewed: boolean) => {
    setWriteError(null);
    startWrite(async () => {
      const res = await markReviewed(id, reviewed, clientId);
      if (!res.ok) return setWriteError(res.message ?? 'That did not save.');
      router.refresh();
    });
  };

  const people = useMemo(() => new Map(data.clients.map((c) => [c.id, c])), [data.clients]);

  const go = (patch: Partial<Query>) => {
    router.push(assessmentsHref(refine(query, patch)));
  };

  /* Commits on Enter and on blur, never per keystroke: every commit recounts the whole book. */
  const commitSearch = () => {
    if (search.trim() === query.q.trim()) return;
    go({ q: search });
  };

  const board = query.status === 'all';
  const ctx: RowCtx = { people, today: data.today, busy, onReview: review };
  const filtered = query.q.trim() !== '' || query.clientId !== null;
  const nothing = board ? data.counts.all === 0 : data.rows.length === 0;
  const clearAll = () => { setSearch(''); router.push('/clients/assessments'); };

  return (
    <>
      <TopBar crumb="Clients · Assessments" title="Assessments" />

      <main className="main body--flush asm" id="main-content">
        <PageHeader
          className="ph--pglist"
          title="Assessments"
          sub={<>Body checks and check-ins across all your clients · {data.grandTotal} in total</>}
          actions={
            <Button variant="primary" onClick={() => setScheduling(true)}>
              <Plus size={15} />
              Schedule an assessment
            </Button>
          }
        >
          <div className="asm__tabs">
            <PageTabs
              label="Assessments view"
              current="list"
              tabs={assessmentsTabs('list', { templates: data.templates.length })}
            />
          </div>
        </PageHeader>

        <div className="asm__body">
          {data.clientsFailed && (
            <Message tone="warn" style={{ margin: '16px 0 0' }}>
              The client list could not be loaded just now, so names are unavailable. Everything else here is
              current; try again in a moment.
            </Message>
          )}
          {writeError && (
            <Message tone="warn" style={{ margin: '16px 0 0' }}>
              {writeError}
            </Message>
          )}

          <Summary data={data} query={query} people={people} />

          <div className="asb__bar">
            <SearchField
              className="asb__q"
              label="Search assessments"
              placeholder="Search by client"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onBlur={commitSearch}
              onKeyDown={(e) => { if (e.key === 'Enter') commitSearch(); }}
            />
            <nav className="asb__chips" aria-label="Show">
              {CHIPS.map((c) => {
                const on = query.status === c.value;
                return (
                  <Chip
                    key={c.value}
                    className="asb__chip"
                    href={assessmentsHref({ ...query, status: c.value, page: 0 })}
                    aria-current={on ? 'page' : undefined}
                  >
                    {c.label}
                    <span className="asb__chipn">{data.counts[c.value]}</span>
                  </Chip>
                );
              })}
            </nav>
            {query.clientId && (
              <Chip
                className="asb__who"
                onRemove={() => go({ clientId: null })}
                removeLabel="Show every client"
              >
                {people.get(query.clientId)?.name ?? 'One client'}
              </Chip>
            )}
          </div>
          <p className="vh" role="status">
            {board ? `${data.counts.all} assessments` : `${data.rows.length} of ${data.total} assessments`}
          </p>

          {nothing ? (
            <Empty query={query} filtered={filtered} onClear={clearAll} />
          ) : board ? (
            <Board data={data} query={query} ctx={ctx} />
          ) : (
            <Section
              title={FILTER_TITLE[query.status]}
              count={data.total}
              sub={FILTER_SUB[query.status]}
            >
              {data.rows.map((r) => <AsmRow key={r.id} r={r} ctx={ctx} />)}
            </Section>
          )}

          {!board && (
            <Pager
              className="asm__pgin"
              page={query.page}
              size={PAGE_SIZE}
              total={data.total}
              href={(p) => assessmentsHref({ ...query, page: p })}
              label="Assessment list pages"
              noun="assessments"
            />
          )}
        </div>

        <div className="pg__shelffoot asm__newfoot">
          <Button variant="secondary" size="lg" wide onClick={() => setScheduling(true)}>
            <Plus size={15} />
            Schedule an assessment
          </Button>
        </div>

        {!board && (
          <Pager
            className="asm__foot"
            page={query.page}
            size={PAGE_SIZE}
            total={data.total}
            href={(p) => assessmentsHref({ ...query, page: p })}
            label="Assessment list pages"
            noun="assessments"
          />
        )}
      </main>

      {scheduling && (
        <ScheduleSheet
          clients={data.clients}
          templates={data.templates}
          onClose={(booked) => {
            setScheduling(false);
            if (booked) router.refresh();
          }}
        />
      )}
    </>
  );
}

/* ─────────────────────────────────────────────────────────── the vocabulary ── */

/** The chips, in the board's order. *Taken* and *To take* stay valid addresses; they are simply not offered. */
const CHIPS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'missed', label: 'Late' },
  { value: 'review', label: 'To review' },
  { value: 'today', label: 'Due today' },
  { value: 'incoming', label: 'Booked' },
  { value: 'reviewed', label: 'Reviewed' },
];

const FILTER_TITLE: Record<StatusFilter, string> = {
  all: 'Assessments',
  missed: 'Late',
  review: 'Waiting for your review',
  today: 'Due today',
  incoming: 'Booked',
  reviewed: 'Reviewed',
  done: 'Taken',
};

const FILTER_SUB: Record<StatusFilter, string | undefined> = {
  all: undefined,
  missed: 'Past their date and not filled in. Remind them on WhatsApp, or take it with them in their next session.',
  review: 'Read what came back, then mark it reviewed. Newest first.',
  today: undefined,
  incoming: 'Soonest first.',
  reviewed: 'Newest first.',
  done: 'Newest first.',
};

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const DAY_MS_ = 86_400_000;

function dayOf(iso: string): Date {
  return new Date(`${iso}T00:00:00`);
}

/** Whole days from `a` to `b`, both `yyyy-MM-dd`. */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10))
    - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / DAY_MS_);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function firstName(c: ClientWire | undefined): string {
  return (c?.name ?? 'The client').split(/\s+/)[0];
}

/** The day a row is filed under — its due date, which is also the server's order, so a list never reads out of order. */
function rowDay(r: AssessmentWire): string {
  return r.dueOn;
}

function lateDays(r: AssessmentWire, today: string): number {
  return Math.max(1, daysBetween(r.dueOn, today));
}

/* ──────────────────────────────────────────────────────────── the summary ── */

function Summary({
  data,
  query,
  people,
}: {
  data: AssessmentsData;
  query: Query;
  people: Map<string, ClientWire>;
}) {
  const { counts, board, today } = data;
  const late = board.late.slice(0, 2)
    .map((r) => `${firstName(people.get(r.clientId))} ${plural(lateDays(r, today), 'day')}`)
    .join(' · ');
  const oldest = board.review.length > 0 && board.review.length >= counts.review
    ? board.review[board.review.length - 1]
    : null;
  const after = counts.incoming - counts.today;
  const href = (status: StatusFilter) => assessmentsHref({ ...query, status, page: 0 });

  return (
    <ul className="asb__stats" aria-label="At a glance">
      <Stat
        href={href('missed')}
        tone={counts.missed > 0 ? 'warn' : undefined}
        label="Late"
        value={counts.missed}
        detail={counts.missed === 0 ? 'Nothing is late' : late}
      />
      <Stat
        href={href('review')}
        label="To review"
        value={counts.review}
        detail={
          counts.review === 0
            ? 'All read'
            : oldest
              ? `Oldest from ${DAY.format(dayOf(rowDay(oldest)))}`
              : 'Newest first in the list'
        }
      />
      <Stat
        href={href('incoming')}
        label="Coming up"
        value={counts.incoming}
        detail={
          counts.incoming === 0
            ? 'Nothing booked'
            : counts.today > 0
              ? `${counts.today} due today · ${after} booked after today`
              : board.coming[0]
                ? `Next on ${DAY.format(dayOf(board.coming[0].dueOn))} · ${after} booked`
                : `${after} booked`
        }
      />
    </ul>
  );
}

function Stat({
  href,
  tone,
  label,
  value,
  detail,
}: {
  href: string;
  tone?: 'warn';
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <li>
      <Link className={`asb__stat${tone ? ` asb__stat--${tone}` : ''}`} href={href}>
        <span className="asb__sl">{label}</span>
        <b className="asb__sv">{value}</b>
        <span className="asb__sd">{detail}</span>
      </Link>
    </li>
  );
}

/* ────────────────────────────────────────────────────────────── the board ── */

/** How many rows each section shows before *See all*. */
const HEAD = { late: 5, review: 7, today: 10, coming: 6, reviewed: 5 };

function Board({ data, query, ctx }: { data: AssessmentsData; query: Query; ctx: RowCtx }) {
  const { board, counts } = data;
  const more = (status: StatusFilter, total: number, shown: number, noun: string) =>
    total > shown ? (
      <Link className="asb__more" href={assessmentsHref({ ...query, status, page: 0 })}>
        See all {total} {noun}
      </Link>
    ) : null;
  const coming = counts.incoming - counts.today;

  return (
    <div className="asb__board">
      {counts.missed > 0 && (
        <Section
          title="Late"
          count={counts.missed}
          sub="Not filled in or not taken by their date. Remind them on WhatsApp, or take it with them in their next session."
          foot={more('missed', counts.missed, Math.min(HEAD.late, board.late.length), 'late')}
        >
          {board.late.slice(0, HEAD.late).map((r) => <AsmRow key={r.id} r={r} ctx={ctx} />)}
        </Section>
      )}
      {counts.review > 0 && (
        <Section
          title="Waiting for your review"
          count={`${counts.review} left`}
          sub="Read what came back, then mark it reviewed."
          foot={more('review', counts.review, Math.min(HEAD.review, board.review.length), 'to review')}
        >
          {board.review.slice(0, HEAD.review).map((r) => <AsmRow key={r.id} r={r} ctx={ctx} />)}
        </Section>
      )}
      {counts.today > 0 && (
        <Section
          title="Due today"
          count={counts.today}
          foot={more('today', counts.today, Math.min(HEAD.today, board.today.length), 'due today')}
        >
          {board.today.slice(0, HEAD.today).map((r) => <AsmRow key={r.id} r={r} ctx={ctx} />)}
        </Section>
      )}
      {coming > 0 && (
        <Section
          title="Coming up"
          count={coming}
          sub="Soonest first."
          foot={more('incoming', counts.incoming, Math.min(HEAD.coming, board.coming.length), 'booked')}
        >
          {board.coming.slice(0, HEAD.coming).map((r) => <AsmRow key={r.id} r={r} ctx={ctx} />)}
        </Section>
      )}
      {counts.reviewed > 0 && (
        <Section
          title="Recently reviewed"
          count={counts.reviewed}
          foot={more('reviewed', counts.reviewed, Math.min(HEAD.reviewed, board.reviewed.length), 'reviewed')}
        >
          {board.reviewed.slice(0, HEAD.reviewed).map((r) => <AsmRow key={r.id} r={r} ctx={ctx} />)}
        </Section>
      )}
    </div>
  );
}

function Section({
  title,
  count,
  sub,
  foot,
  children,
}: {
  title: string;
  count: number | string;
  sub?: string;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="asb__sec" aria-label={title}>
      <header className="asb__sh">
        <h3>{title}</h3>
        <span className="asb__sc">{count}</span>
        {sub && <p>{sub}</p>}
      </header>
      <div className="asb__card">
        <ul className="asb__rows">{children}</ul>
        {foot && <div className="asb__sf">{foot}</div>}
      </div>
    </section>
  );
}

/* ──────────────────────────────────────────────────────────────── a row ── */

interface RowCtx {
  people: Map<string, ClientWire>;
  today: string;
  busy: boolean;
  onReview: (id: string, clientId: string, reviewed: boolean) => void;
}

/** What a row says about where it stands: the tag, the line beside it, and the date's second line. */
function standing(r: AssessmentWire, c: ClientWire | undefined, today: string): {
  tag: string;
  tone: TagTone;
  note: string;
  when: string;
  whenTone?: 'warn' | 'acc';
} {
  const first = firstName(c);
  const sent = r.sentAt != null;
  if (r.state === 'missed') {
    const n = lateDays(r, today);
    return {
      tag: 'Late',
      tone: 'warn',
      note: sent ? `${first} hasn’t filled it in` : 'Not taken in a session',
      when: `${plural(n, 'day')} late`,
      whenTone: 'warn',
    };
  }
  if (r.state === 'booked') {
    const d = daysBetween(today, r.dueOn);
    return {
      tag: sent ? 'With client' : 'Booked',
      tone: sent ? 'info' : 'neutral',
      note: sent ? `Sent to ${first} to fill in` : 'In a session with you',
      when: d <= 0 ? 'Due today' : d === 1 ? 'Tomorrow' : `In ${d} days`,
      whenTone: d <= 0 ? 'acc' : undefined,
    };
  }
  const back = rowDay(r);
  const ago = daysBetween(back, today);
  const when = ago <= 0 ? 'Today' : ago === 1 ? 'Yesterday' : `${ago} days ago`;
  if (toReview(r)) {
    return { tag: 'To review', tone: 'warn', note: sent ? `Filled in by ${first}` : 'Taken in a session', when };
  }
  return {
    tag: 'Reviewed',
    tone: 'ok',
    note: r.reviewedAt != null ? `Reviewed ${DAY.format(new Date(r.reviewedAt))}` : 'Reviewed',
    when,
  };
}

/** `6 measurements · 1 question` while it is asked; what came back once it is done. */
function contents(r: AssessmentWire): string {
  const done = r.state === 'done';
  const m = done ? r.measurements.got : r.measurements.asked;
  const q = done ? r.questions.got : r.questions.asked;
  return [
    m > 0 ? plural(m, 'measurement') : null,
    q > 0 ? plural(q, done ? 'answer' : 'question') : null,
  ].filter(Boolean).join(' · ');
}

/** *Take it with her* when the client said who they are; *Take it now* otherwise. */
function takeLabel(c: ClientWire | undefined, sent: boolean): string {
  if (!sent) return 'Take it now';
  if (c?.gender === 'female') return 'Take it with her';
  if (c?.gender === 'male') return 'Take it with him';
  return 'Take it now';
}

function reminderText(r: AssessmentWire, c: ClientWire | undefined, today: string): string {
  const due = r.dueOn === today ? 'it’s due today' : r.dueOn < today ? `it was due on ${DAY.format(dayOf(r.dueOn))}` : `it’s due on ${DAY.format(dayOf(r.dueOn))}`;
  return `Hi ${firstName(c)}, a quick reminder to fill in your ${r.name} — ${due}. You’ll find it under Assessments in your client portal. Thank you!`;
}

function AsmRow({ r, ctx }: { r: AssessmentWire; ctx: RowCtx }) {
  const c = ctx.people.get(r.clientId);
  const name = c?.name ?? 'Unknown client';
  const s = standing(r, c, ctx.today);
  const open = `/clients/assessments/${r.id}`;
  const take = `/clients/assessments/${r.id}/take`;
  const sent = r.sentAt != null;
  const remind = r.state !== 'done' && sent ? whatsappUrl(c?.phone, reminderText(r, c, ctx.today)) : null;

  /* ONE VERB PER ROW, the one its section asks for; the rest are in the menu. */
  let verb: ReactNode;
  if (r.state === 'missed' && remind) {
    verb = (
      <Button variant="secondary" size="sm" href={remind} target="_blank" rel="noopener noreferrer">
        Send reminder
      </Button>
    );
  } else if (r.state !== 'done') {
    verb = <Button variant="secondary" size="sm" href={take}>{takeLabel(c, sent)}</Button>;
  } else if (toReview(r)) {
    verb = <Button variant="secondary" size="sm" href={open}>Review</Button>;
  } else {
    verb = <Button variant="secondary" size="sm" href={open}>Open</Button>;
  }

  const items: RowMenuItem[] = [
    { key: 'open', label: 'Open the assessment', href: open },
    ...(r.state === 'missed' && remind
      ? [{ key: 'take', label: takeLabel(c, sent), href: take }]
      : []),
    ...(r.state === 'booked' && remind
      ? [{ key: 'remind', label: 'Send a reminder on WhatsApp', onSelect: () => { window.open(remind, '_blank', 'noopener'); } }]
      : []),
    ...(r.state === 'done'
      ? [{
          key: 'review',
          label: r.reviewedAt == null ? 'Mark as reviewed' : 'Mark as not reviewed',
          disabled: ctx.busy,
          onSelect: () => ctx.onReview(r.id, r.clientId, r.reviewedAt == null),
        }]
      : []),
    { key: 'client', label: 'Open the client file', href: `/clients/${r.clientId}` },
  ];

  const what = contents(r);
  return (
    <li className="asb__row">
      <span className="asb__date">
        <b>{DAY.format(dayOf(rowDay(r)))}</b>
        <em className={s.whenTone ? `asb__when asb__when--${s.whenTone}` : 'asb__when'}>{s.when}</em>
      </span>
      <Link className="asb__who" href={open} title={`${name} · ${r.name}`}>
        <Avatar name={name} id={r.clientId} size="sm" />
        <span className="asb__wt">
          <b>{name}</b>
          <span className="asb__dm">{r.name}{what ? ` · ${what}` : ''}</span>
          {/* THE PHONE'S LINE: no date column there, so the date rides with the name of the assessment. */}
          <span className="asb__pm">
            {r.name} · {DAY.format(dayOf(rowDay(r)))} ·{' '}
            <em className={s.whenTone ? `asb__when asb__when--${s.whenTone}` : 'asb__when'}>{s.when}</em>
          </span>
        </span>
      </Link>
      <span className="asb__st">
        <Tag tone={s.tone}>{s.tag}</Tag>
        <span className="asb__note">{s.note}</span>
      </span>
      <span className="asb__act">{verb}</span>
      <RowMenu label={`More for ${name}’s ${r.name}`} items={items} />
    </li>
  );
}

/* ─────────────────────────────────────────────────────────── the empties ── */

/**
 * THREE EMPTY STATES, AND ONLY ONE OF THEM IS *nothing here yet*.
 *
 * A filtered list with nothing in it is a filter to loosen; a page past the end
 * is a link to leave; an empty book is a first run. `/programs/workouts` draws
 * the same three and the middle one is the one screens forget — `?page=40` on a
 * two-page list is reachable by hand and reachable honestly, from a link sent
 * last month, and `Pager` draws nothing at all when there is one page, so
 * without it the trainer gets a blank pane and no control to leave it.
 */
function Empty({ query, filtered: scoped, onClear }: { query: Query; filtered: boolean; onClear: () => void }) {
  const filtered = query.status !== 'all' || scoped;

  if (query.page > 0) {
    return (
      <EmptyState
        kind="filtered"
        title="That page is past the end"
        body="The link you followed points past the last page of this list."
        action={
          <Button variant="secondary" href={assessmentsHref({ ...query, page: 0 })}>
            Back to the first page
          </Button>
        }
      />
    );
  }

  if (filtered) {
    return (
      <EmptyState
        kind="filtered"
        icon={<Checklist size={28} />}
        title="No assessments match"
        body="Try a wider status, or clear the search."
        action={<Button variant="secondary" onClick={onClear}>Clear the filters</Button>}
      />
    );
  }

  return (
    <EmptyState
      kind="first-run"
      icon={<Checklist size={28} />}
      title="No assessments yet"
      body="An assessment is a set of measurements and questions you take with a client in a session. Write one on the Templates tab, then schedule it against somebody."
      action={<Button variant="secondary" href="/clients/assessments/templates">Write an assessment</Button>}
    />
  );
}
