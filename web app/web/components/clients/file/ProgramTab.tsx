import Link from 'next/link';

import { Plus } from '@/components/shell/Icons';
import { DAY_MS, startOfDay, startOfWeek } from '@/lib/today/time';
import type { ClientDetailWire, ClientProgramWire, ClientSessionWire } from '@/lib/clients/client-api';

import { GoalCard } from './GoalCard';
import { CalendarIcon, ListIcon, dateStr, isoDateStr, rangeStr } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Tag } from '@/web-components/ui/Tag';

/**
 * PLAN — THE GOAL, WHAT THEY ARE ON TOWARDS IT, AND EVERYTHING BEFORE IT.
 *
 * ── 3 DEC 2026: REBUILT FROM THE REFERENCE ───────────────────────────────────
 *
 * Three cards. The GOAL across the top (`GoalCard`: the client's words, why,
 * by when, and up to three measures read from assessments — V54), because a
 * plan is a means and the tab now opens on the end it serves. Under it the
 * CURRENT PLAN — its dates, a week strip that shows which week this is, three
 * figures (sessions done against the block and whether that is ahead of its
 * pace, this week, when it ends) and the two verbs — with a band across its
 * foot when nothing is lined up after it. Beside it the PLAN HISTORY as a
 * timeline headed by the NEXT plan, real or not yet planned, so the gap after
 * this block is a row a trainer sees and not a date they have to work out.
 * Pace is never toned: two behind is a conversation, not a red figure.
 *
 * What follows is the older argument for the block's states, which still holds.
 *
 * Singular now. It was *Programs*, which named the timeline rather than the
 * question: a trainer opening this tab wants the plan the client is following
 * today, and the history is the supporting evidence beside it.
 *
 * ── THE CARD USED TO STOP TELLING THE TRUTH ON THE DAY THE BLOCK ENDED ──────
 *
 * MEASURED 19 Sep 2026 across the seeded roster: **five of the twenty-two
 * clients with a plan were past its end date**, and every one of them drew the
 * identical card a client three weeks into a block draws — a lime *Live* tag, a
 * full meter, and `Week 6 of 6`. `weekOf` clamps the current week into the
 * block (it has to; the portal clamps too, and the two halves must not read one
 * week apart), so the figure freezes on the last week and **stays there for
 * ever**. Nothing else on the card moves either. On `cli_008` the block had run
 * out **thirteen days** earlier and the only evidence anywhere on the screen was
 * an `Ends 6 Sep` row four lines down, in the same ink as *Goal*.
 *
 * So the block states its STATE and not just its week: `blockOf` below returns
 * one of four, the tag says which, a sentence under the figure says it in words,
 * and the meter draws the overrun rather than pretending the bar is simply full.
 * The primary verb moves with it — *Open the plan* while the block is running,
 * *Assign the next plan* once it is not — because a screen that knows a client
 * has been training to nothing for a fortnight and offers two secondary buttons
 * has reported a problem and hidden the fix.
 *
 * ── THE FIGURES ARE THE BLOCK'S, NOT THE MONTH'S ────────────────────────────
 *
 * Overview already draws this week's seven cells and adherence over thirty
 * days. Neither answers *how has this BLOCK gone*, which is the question you
 * open a plan to ask and the one whose window is the block's own dates. Drawn
 * as `c-figures` — three numbers on one ruled line — and never as a rate with a
 * colour on it below 70: the same never-shame rule Overview's adherence meter
 * makes, because a rate is a conversation to have and not a failure to flag in
 * red on somebody's file.
 *
 * ── THE GAP IS A ROW ────────────────────────────────────────────────────────
 *
 * A client who trained for six weeks before anyone wrote them a plan has a real
 * period with no program in it, and a timeline that skips it implies a plan that
 * was never there. So it gets its own row, drawn quiet — the design's frame 3d,
 * "including the gap". It is also the row that found `rangeStr`: on this client
 * it printed **19 Aug – 17 May**, nine months drawn backwards, because the two
 * ends are in different years and neither said so.
 */

/* ────────────────────────────────────────────────────────────── the block ── */

/**
 * Where a program is in its own run, and whether that run is over.
 *
 * `scheduled` is a block that starts later — assignable ahead of time, and a
 * card claiming *week 1* for it would be wrong by however many days.
 * `open` is a block with no end date at all: it has a current week and no
 * total, so it can be behind nothing and is never late.
 */
type BlockState = 'scheduled' | 'running' | 'ending' | 'overrun' | 'open';

type Block = {
  state: BlockState;
  startMs: number;
  endMs: number | null;
  /** Clamped into the block. See the note below. */
  week: number | null;
  weeks: number | null;
  /** Whole days from today to the end date. Negative once it has passed. */
  daysLeft: number | null;
};

/** A block is in its last week when this many days or fewer remain. */
const ENDING_DAYS = 7;

function blockOf(p: ClientProgramWire, now: number): Block | null {
  if (!p.startDate) return null;
  const startMs = new Date(p.startDate).getTime();
  const endMs = p.endDate ? new Date(p.endDate).getTime() : null;
  const weeks = endMs === null ? null : Math.max(1, Math.round((endMs - startMs) / (7 * DAY_MS)));

  if (startMs > now) {
    return { state: 'scheduled', startMs, endMs, week: null, weeks, daysLeft: null };
  }

  const raw = Math.max(1, Math.floor((now - startMs) / (7 * DAY_MS)) + 1);
  /* ── CLAMPED INTO THE BLOCK, AND IT WAS NOT ─────────────────────────────

     A plan run past its end date read *week 9 of 8*, which makes the one
     figure on the card absurd — and worse, `/me/plan` clamps (`mock/portal.ts`
     says why in the same words), so the trainer and their client were looking
     at the same program and reading weeks one apart. One client, one program,
     two answers, and no way to tell which is the product's.

     What the clamp cannot do is say the block is OVER, which is why it is
     `state` below and not another number. */
  const week = weeks ? Math.min(raw, weeks) : raw;

  if (endMs === null) return { state: 'open', startMs, endMs, week, weeks, daysLeft: null };

  /* Whole days between two midnights, so a block ending today is 0 and not a
     fraction that rounds either way depending on the hour it is read at. */
  const daysLeft = Math.round((startOfDay(endMs) - startOfDay(now)) / DAY_MS);
  const state: BlockState = daysLeft < 0 ? 'overrun' : daysLeft <= ENDING_DAYS ? 'ending' : 'running';
  return { state, startMs, endMs, week, weeks, daysLeft };
}

/** `in 3 days` · `today` · `13 days ago`. The unit is always days here. */
function dayPhrase(days: number): string {
  if (days === 0) return 'today';
  const n = Math.abs(days);
  const unit = n === 1 ? 'day' : 'days';
  return days > 0 ? `in ${n} ${unit}` : `${n} ${unit} ago`;
}

/* ─────────────────────────────────────────────────────────────── the tab ── */

/** `weight_loss` → *Weight loss*. The goal is stored as the slug it was typed or seeded as. */
function goalLabel(goal: string): string {
  const t = goal.replace(/[_-]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** `Sun 29 Nov`. */
function dayDate(ms: number): string {
  const wd = new Date(ms).toLocaleDateString('en-IN', { weekday: 'short' });
  return `${wd} ${dateStr(ms)}`;
}

/** `today` · `tomorrow` · `on Sun 29 Nov`. */
function whenPhrase(ms: number, now: number): string {
  const d = Math.round((startOfDay(ms) - startOfDay(now)) / DAY_MS);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  return `on ${dayDate(ms)}`;
}

/**
 * Sessions done against where the block's own pace says it should be by today: the planned count spread evenly over
 * the block's dates. Positive is ahead. Null where it cannot be said — no end date, not started, nothing planned.
 */
function paceOf(p: ClientProgramWire, b: Block | null, now: number): number | null {
  if (!b || b.endMs === null || b.week === null) return null;
  const planned = p.progress.sessionsPlanned;
  if (planned <= 0) return null;
  const span = b.endMs + DAY_MS - b.startMs;
  const frac = Math.max(0, Math.min(1, (now - b.startMs) / span));
  return p.progress.sessionsDone - Math.floor(planned * frac);
}

function paceLine(d: number | null): string | null {
  if (d === null) return null;
  if (d === 0) return 'on plan';
  return d > 0 ? `${d} ahead of plan` : `${-d} behind plan`;
}

type Choice = { key: string; label: string; unit: string; group: string };

export function ProgramTab({
  programs,
  sessions,
  client,
  goalMeasures,
  now,
}: {
  programs: ClientProgramWire[];
  sessions: ClientSessionWire[];
  client: ClientDetailWire;
  goalMeasures: Choice[];
  now: number;
}) {
  /* The server's order: the active plan first, then the rest newest first. */
  const clientId = client.id;
  const first = client.name.split(' ')[0];
  const sorted = programs;
  const active = sorted.find((p) => p.status === 'active') ?? null;
  /* *Assign* never ends the block already running, so a client can hold two rows with that status. The
     card is about one of them; saying so is the least the tab can do. */
  const liveCount = sorted.filter((p) => p.status === 'active').length;
  const block = active ? blockOf(active, now) : null;

  /* THE NEXT PLAN: a block assigned to start later. The active one can itself be that (assigned ahead), in which
     case it is the card and there is no other. */
  const next =
    sorted.find((p) => p.id !== active?.id && p.status !== 'completed' && blockOf(p, now)?.state === 'scheduled') ?? null;

  const firstStart = sorted.map((p) => p.startDate).filter((d): d is string => !!d).sort()[0] ?? null;
  const showGap = firstStart && new Date(firstStart).getTime() > client.createdAt + 3 * DAY_MS;

  return (
    <div className="cfplan">
      <GoalCard client={client} choices={goalMeasures} />
      <div className="cfplan__row">
        {active && block ? (
          <CurrentPlan
            clientId={clientId}
            first={first}
            p={active}
            b={block}
            sessions={sessions}
            next={next}
            liveCount={liveCount}
            now={now}
          />
        ) : (
          <Card bare className="cfcur cfcur--none">
            <EmptyState
              inCard
              icon={<ListIcon size={20} />}
              title="No plan running"
              body={
                next ? (
                  <>
                    {next.name} starts {next.startDate ? whenPhrase(new Date(next.startDate).getTime(), now) : 'later'}.
                    Sessions until then are logged without one.
                  </>
                ) : (
                  <>Sessions can still be logged — they just will not be measured against one.</>
                )
              }
              action={
                <Button href={`/programs/templates?client=${clientId}`} variant="primary" icon={<Plus size={15} />}>
                  Assign a plan
                </Button>
              }
            />
          </Card>
        )}

        {(sorted.length > 0 || showGap) && (
          <History
            clientId={clientId}
            sorted={sorted}
            active={active}
            next={next}
            firstStart={firstStart}
            showGap={!!showGap}
            createdAt={client.createdAt}
            now={now}
          />
        )}
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────── the current plan ── */

function CurrentPlan({
  clientId,
  first,
  p,
  b,
  sessions,
  next,
  liveCount,
  now,
}: {
  clientId: string;
  first: string;
  p: ClientProgramWire;
  b: Block;
  sessions: ClientSessionWire[];
  next: ClientProgramWire | null;
  liveCount: number;
  now: number;
}) {
  const weekStart = startOfWeek(now);
  const thisWeek = sessions.filter(
    (s) => s.scheduledAt >= weekStart && s.scheduledAt < weekStart + 7 * DAY_MS && s.workout?.programId === p.id,
  );
  const left = thisWeek.filter((s) => s.status === 'scheduled');
  const doneThisWeek = thisWeek.filter((s) => s.status === 'done').length;
  const leftNames = [...new Set(left.flatMap((s) => (s.workout ? [s.workout.name] : [])))].join(', ');

  const kept = p.progress.sessionsDone;
  const planned = p.progress.sessionsPlanned;
  const pace = paceLine(paceOf(p, b, now));
  const paceShort = (() => {
    const d = paceOf(p, b, now);
    if (d === null) return null;
    return d === 0 ? 'on plan' : d > 0 ? `${d} ahead` : `${-d} behind`;
  })();
  const planHref = `/clients/${clientId}/program/${p.id}`;
  const nextHref = `/programs/templates?client=${clientId}`;

  /* The line opposite *Week 3 of 6*: what happens next in the block, in the words a trainer would say it. */
  let ahead: string | null = null;
  /* The phone says the same in fewer words: *Week 4 starts tomorrow* / *Week 4 starts Thu*, no date. */
  let aheadShort: string | null = null;
  if (b.state === 'scheduled') ahead = `Starts ${whenPhrase(b.startMs, now)}`;
  else if (b.state === 'overrun') ahead = `Ran out ${dayPhrase(b.daysLeft ?? 0)}`;
  else if (b.week !== null && b.weeks !== null && b.week < b.weeks) {
    const nextWeek = b.startMs + b.week * 7 * DAY_MS;
    ahead = `Week ${b.week + 1} starts ${whenPhrase(nextWeek, now)}`;
    const w = whenPhrase(nextWeek, now);
    aheadShort = `Week ${b.week + 1} starts ${w.startsWith('on ') ? dayDate(nextWeek).split(' ')[0] : w}`;
  } else if (b.week !== null && b.weeks !== null) ahead = 'The last week';

  /* The band at the foot: the gap after this block, or the block having run out. */
  const band =
    b.state === 'overrun'
      ? {
          tone: 'warn' as const,
          text: (
            <>
              <b>{p.name} ran out on {b.endMs === null ? '—' : dateStr(b.endMs)}</b> and nothing has replaced it.
              Sessions since are logged against an old plan.
            </>
          ),
        }
      : !next && b.endMs !== null && b.state !== 'scheduled'
        ? {
            tone: b.state === 'ending' ? ('warn' as const) : ('quiet' as const),
            text: (
              <>
                Nothing is planned after {dateStr(b.endMs)}. Line up {first}’s next block
                <span className="cfx-l"> so the training doesn’t lose momentum</span>
                <span className="cfx-s"> now</span>.
              </>
            ),
          }
        : null;

  return (
    <Card bare className="cfcur">
      <div className="cfcur__hd">
        <p className="cfcur__k">
          Current plan <BlockTag state={b.state} daysLeft={b.daysLeft} />
        </p>
        <h2 className="cfcur__t">{p.name}</h2>
        <p className="cfcur__m">
          {rangeStr(b.startMs, b.endMs, 'open ended')}
          {b.weeks ? ` · ${b.weeks} weeks` : null}
          {p.days > 0 ? ` · ${p.days} session${p.days === 1 ? '' : 's'} a week` : null}
          {p.goal ? ` · ${goalLabel(p.goal)}` : null}
        </p>
      </div>

      <div className="cfcur__wk">
        <div className="cfcur__wkl">
          <p className="cfcur__wkn">
            {b.week === null ? 'Not started' : b.weeks ? `Week ${b.week} of ${b.weeks}` : `Week ${b.week}`}
          </p>
          {ahead && (
            <p className="cfcur__wka">
              {aheadShort ? (
                <>
                  <span className="cfx-l">{ahead}</span>
                  <span className="cfx-s">{aheadShort}</span>
                </>
              ) : (
                ahead
              )}
            </p>
          )}
        </div>
        {b.weeks !== null && b.weeks <= 16 && <WeekStrip b={b} />}
      </div>

      <dl className="cfcur__figs">
        <div>
          <dt>Sessions done</dt>
          <dd className="cfcur__v">
            {planned > 0 ? (
              <>
                {kept}
                <span className="cfcur__of">
                  <span className="cfx-l"> of </span>
                  <span className="cfx-s">/</span>
                  {planned}
                </span>
              </>
            ) : (
              kept
            )}
          </dd>
          <dd className="cfcur__s">{pace ?? (planned > 0 ? 'in this block' : 'no sessions planned in it')}</dd>
          <dd className="cfcur__ms" aria-hidden="true">
            sessions
            {paceShort && <b className={paceShort.endsWith('ahead') ? 'cfcur__up' : undefined}>{paceShort}</b>}
          </dd>
        </div>
        <div>
          <dt>This week</dt>
          <dd className="cfcur__v">
            {b.state === 'scheduled' ? '—' : left.length > 0 ? `${left.length} left` : doneThisWeek > 0 ? 'Done' : 'Free'}
          </dd>
          <dd className="cfcur__s">
            {b.state === 'scheduled'
              ? 'not started yet'
              : left.length > 0
                ? leftNames || `${doneThisWeek} done so far`
                : doneThisWeek > 0
                  ? 'Nothing left to do'
                  : 'nothing of this plan booked'}
          </dd>
          <dd className="cfcur__ms" aria-hidden="true">
            this week
          </dd>
        </div>
        <div>
          <dt>{b.state === 'overrun' ? 'Ran out' : b.state === 'scheduled' ? 'Starts in' : 'Ends in'}</dt>
          <dd className="cfcur__v">
            {b.state === 'scheduled'
              ? daysWord(Math.round((startOfDay(b.startMs) - startOfDay(now)) / DAY_MS))
              : b.daysLeft === null
                ? 'Open'
                : b.daysLeft === 0
                  ? 'Today'
                  : b.state === 'overrun'
                    ? `${daysWord(-b.daysLeft)} ago`
                    : daysWord(b.daysLeft)}
          </dd>
          <dd className="cfcur__s">
            {b.state === 'scheduled'
              ? `on ${dayDate(b.startMs)}`
              : b.endMs === null
                ? 'no end date'
                : `on ${dayDate(b.endMs)}`}
          </dd>
          <dd className="cfcur__ms" aria-hidden="true">
            {b.state === 'scheduled'
              ? `from ${dateStr(b.startMs)}`
              : b.endMs === null
                ? 'no end date'
                : b.state === 'overrun'
                  ? `since ${dateStr(b.endMs)}`
                  : `to ${dateStr(b.endMs)}`}
          </dd>
        </div>
      </dl>

      {liveCount > 1 && (
        <p className="cfcur__note">
          {liveCount} plans are marked active; this is the newest. Assigning does not end the one that was running, so
          open the older one to close it off.
        </p>
      )}

      <div className="cfcur__acts">
        <Button href={planHref} variant={b.state === 'overrun' ? 'secondary' : 'primary'} icon={<ListIcon />}>
          <span>
            Open<span className="cfx-l"> the</span> plan
          </span>
        </Button>
        <Button href={`${planHref}?edit=1`} variant="secondary">
          <span>
            Adjust<span className="cfx-l"> this plan</span>
          </span>
        </Button>
        <span className="cfcur__chg">Last changed {dateStr(p.revisedAt)}</span>
      </div>

      {band && (
        <div className={`cfcur__band cfcur__band--${band.tone}`}>
          <CalendarIcon />
          <p>{band.text}</p>
          <Button href={nextHref} variant={b.state === 'overrun' ? 'primary' : 'secondary'} size="sm">
            Plan what’s next
          </Button>
        </div>
      )}
    </Card>
  );
}

function daysWord(n: number): string {
  return `${n} day${n === 1 ? '' : 's'}`;
}

/**
 * One segment a week: the weeks behind (done), this week (the one lime), the weeks to come (track). Labels under
 * each while there is room for them; past eight weeks only the first, this one and the last keep theirs. A block that
 * has run out draws every week done and says so in the line above it, not in a colour.
 */
function WeekStrip({ b }: { b: Block }) {
  const weeks = b.weeks ?? 0;
  const cur = b.state === 'overrun' ? weeks + 1 : b.week ?? 0;
  const labelled = (w: number) => weeks <= 8 || w === 1 || w === cur || w === weeks;
  return (
    <ol className="cfcur__strip" aria-label={b.week === null ? `${weeks} weeks, not started` : `Week ${b.week} of ${weeks}`}>
      {Array.from({ length: weeks }, (_, i) => {
        const w = i + 1;
        const state = w < cur ? 'done' : w === cur ? 'now' : 'next';
        return (
          <li key={w} className={`cfcur__seg cfcur__seg--${state}`} aria-current={state === 'now' ? 'step' : undefined}>
            <span className="cfcur__bar" />
            <span className="cfcur__lbl">
              {labelled(w) ? (
                <>
                  Wk {w}
                  {state === 'now' ? <span className="cfcur__now"> · now</span> : null}
                </>
              ) : (
                <span className="vh">Week {w}</span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/* ──────────────────────────────────────────────────────────── the history ── */

function History({
  clientId,
  sorted,
  active,
  next,
  firstStart,
  showGap,
  createdAt,
  now,
}: {
  clientId: string;
  sorted: ClientProgramWire[];
  active: ClientProgramWire | null;
  next: ClientProgramWire | null;
  firstStart: string | null;
  showGap: boolean;
  createdAt: number;
  now: number;
}) {
  /* Weeks actually trained: a finished block's length, the live one's weeks so far, nothing for one still to come. */
  const weeksTrained = sorted.reduce((sum, p) => {
    const b = blockOf(p, now);
    if (!b || b.state === 'scheduled') return sum;
    if (p.id === active?.id) return sum + (b.week ?? 0);
    return sum + (b.weeks ?? b.week ?? 0);
  }, 0);
  const started = sorted.filter((p) => blockOf(p, now)?.state !== 'scheduled').length;
  const activeBlock = active ? blockOf(active, now) : null;
  const rest = sorted.filter((p) => p.id !== next?.id);

  return (
    <Card bare className="cfhist">
      <div className="cfhist__hd">
        <h3 className="card__t">Plan history</h3>
        <p className="cfhist__m">
          {started} plan{started === 1 ? '' : 's'}
          {weeksTrained > 0 ? ` · ${weeksTrained} week${weeksTrained === 1 ? '' : 's'} of training` : ''}
          {firstStart ? ` since ${isoDateStr(firstStart)}` : ''}
        </p>
      </div>
      <ol className="cfhist__tl" aria-label="Every plan, the next one first">
        {next ? (
          <HistoryItem clientId={clientId} p={next} isLive={false} now={now} />
        ) : (
          active &&
          activeBlock &&
          activeBlock.endMs !== null && (
            <li className="cfhist__i cfhist__i--todo">
              <span className="cfhist__dot" aria-hidden="true" />
              <div className="cfhist__b">
                <p className="cfhist__n">
                  Next plan <Tag>Not planned</Tag>
                </p>
                <p className="cfhist__d">From {dateStr(activeBlock.endMs + DAY_MS)}</p>
                <p className="cfhist__s">Nothing lined up after {active.name}.</p>
                <Link className="cfhist__lk" href={`/programs/templates?client=${clientId}`}>
                  Plan what’s next
                </Link>
              </div>
            </li>
          )
        )}
        {rest.map((p) => (
          <HistoryItem key={p.id} clientId={clientId} p={p} isLive={p.id === active?.id} now={now} />
        ))}
        {showGap && (
          <li className="cfhist__i cfhist__i--gap">
            <span className="cfhist__dot" aria-hidden="true" />
            <div className="cfhist__b">
              <p className="cfhist__n">No plan</p>
              <p className="cfhist__d">
                {rangeStr(createdAt, firstStart ? new Date(firstStart).getTime() : null)} · sessions logged as you went
              </p>
            </div>
          </li>
        )}
      </ol>
    </Card>
  );
}

function HistoryItem({
  clientId,
  p,
  isLive,
  now,
}: {
  clientId: string;
  p: ClientProgramWire;
  isLive: boolean;
  now: number;
}) {
  const b = blockOf(p, now);
  const done = p.progress.sessionsDone;
  const planned = p.progress.sessionsPlanned;
  const href = `/clients/${clientId}/program/${p.id}`;
  /* ── A FINISHED BLOCK HAS NO CURRENT WEEK ──────────────────────────────────
     The live block states its week, a finished one its LENGTH, and its dates say when it ran — the portal's rule,
     so the two halves agree about the tense. */
  const kind: 'live' | 'next' | 'done' | 'paused' | 'past' = isLive
    ? 'live'
    : b?.state === 'scheduled'
      ? 'next'
      : p.status === 'completed'
        ? 'done'
        : p.status === 'paused'
          ? 'paused'
          : 'past';
  const tag =
    kind === 'live' ? (
      <Tag tone="acc">
        Live{b?.week != null && b.weeks ? ` · week ${b.week} of ${b.weeks}` : ''}
      </Tag>
    ) : kind === 'next' ? (
      <Tag>Next</Tag>
    ) : kind === 'done' ? (
      <Tag>Completed</Tag>
    ) : kind === 'paused' ? (
      <Tag>Paused</Tag>
    ) : null;
  const pace = isLive ? paceLine(paceOf(p, b, now)) : null;
  const ends = isLive && b && b.daysLeft !== null && b.daysLeft > 0 ? `Ends in ${daysWord(b.daysLeft)}.` : null;

  return (
    <li className={`cfhist__i cfhist__i--${kind}`}>
      <span className="cfhist__dot" aria-hidden="true" />
      <div className="cfhist__b">
        <p className="cfhist__n">
          {kind === 'next' ? 'Next plan: ' : null}
          {p.name} {tag}
        </p>
        {b && (
          <p className="cfhist__d">
            {kind === 'next' ? `From ${dateStr(b.startMs)}` : rangeStr(b.startMs, b.endMs, 'now')}
            {b.weeks ? ` · ${b.weeks} weeks` : null}
          </p>
        )}
        {planned > 0 && kind !== 'next' && (
          <div className="cfhist__pr">
            <span className="cfhist__bar" aria-hidden="true">
              <span style={{ inlineSize: `${Math.min(100, Math.round((done / planned) * 100))}%` }} />
            </span>
            <span className="cfhist__c">
              {done} of {planned} sessions
            </span>
          </div>
        )}
        {(pace || ends) && (
          <p className="cfhist__s">
            {pace ? `${pace.charAt(0).toUpperCase()}${pace.slice(1)}.` : null} {ends}
          </p>
        )}
        {!isLive && p.goal && <p className="cfhist__s">Goal: {goalLabel(p.goal)}</p>}
        {!isLive && (
          <Link className="cfhist__lk" href={href}>
            {kind === 'next' ? 'Open the plan' : 'View plan and results'}
          </Link>
        )}
      </div>
    </li>
  );
}

/* ──────────────────────────────────────────────────── the block's state ── */

/**
 * The tag beside *Current plan*, and the only place on the card that says the state in one word.
 *
 * `warn` and never `danger` on the two that need marking: an expired block is the trainer's housekeeping, not an
 * emergency. `scheduled` takes the neutral tag: a block starting on Monday is not a problem, it is a booking.
 */
function BlockTag({ state, daysLeft }: { state: BlockState; daysLeft: number | null }) {
  if (state === 'overrun') return <Tag tone="warn">Ran out</Tag>;
  if (state === 'ending') {
    return <Tag tone="warn">{daysLeft === 0 ? 'Ends today' : 'Last week'}</Tag>;
  }
  if (state === 'scheduled') return <Tag>Starts later</Tag>;
  return (
    <Tag tone="acc" className="cfcur__live">
      Live
    </Tag>
  );
}
