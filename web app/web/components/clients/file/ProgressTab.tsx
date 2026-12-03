'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useProgressQuery } from '@/components/log/Progress';
import type { ClientDetailWire } from '@/lib/clients/client-api';
import { BODY_GROUPS, windowOf, type BodyMeasure, type BodyRecord } from '@/lib/assessments/body';
import { RANGE_DAYS, shortDate, type BodyRegion, type ProgressMovement, type ProgressRange, type ProgressView } from '@/lib/log/log';

import { Chevron, Lock } from '@/components/shell/Icons';
import { Blank } from './shared';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

/**
 * PROGRESS — WHAT THE CLIENT LIFTED, READ IN ONE PASS (3 Dec 2026, from the reference).
 *
 * Four bands, top to bottom, each answering the question the one above raises:
 *
 * · **the summary** — one sentence about which part of the body moved, three movements that rose, and four counts;
 * · **weekly volume** beside **one exercise** — the work as a sum (bars from zero, this week hatched because it is
 *   not over), and one lift's first top set against its latest;
 * · **every exercise** — the table, with the lifts that have sat still named above it, because *ready to go up* is
 *   the thing a trainer opens this tab to find.
 *
 * Every figure comes off `buildProgress`, the same walk the records count is read off, so no band can disagree with
 * another about what a client lifted. The never-shame rule holds: a lift that went down is said in ink, never red,
 * and a lift that held is "Same", not a failure.
 */
export function ProgressTab({
  clientId,
  client,
  progress,
  failed = false,
  body,
  bodyRange = '8w',
  consented = true,
}: {
  /** The body off returned assessments; `null` where that read failed, `undefined` where it was not loaded. */
  body?: BodyRecord | null;
  bodyRange?: ProgressRange;
  clientId: string;
  client?: ClientDetailWire;
  /** Whether the client has accepted their invite. Before it the report is locked, and its button says so. */
  consented?: boolean;
  progress: ProgressView | null;
  /** The read FELL OVER — which is not the same fact as *there is nothing here*. */
  failed?: boolean;
}) {
  const go = useProgressQuery(clientId);
  const router = useRouter();
  const who = voiceOf(client);
  const bare = !!progress && progress.sets === 0 && progress.movements.length === 0 && progress.weeks.length === 0;
  const range = progress?.range ?? bodyRange;
  const measured = !!body && body.measures.length > 0;
  const bodyCard =
    body === undefined ? null : (
      <BodyOverview body={body} range={range} clientId={clientId} client={client} consented={consented} />
    );

  return (
    <div className="cfpg">
      <div className="cfpg__tools">
        {progress && (!bare || measured || progress.range !== 'all') && (
          <Segment label="How far back" mode="single">
            {RANGES.map((r) => (
              <SegmentButton key={r.key} mode="single" pressed={progress.range === r.key} onClick={() => go({ range: r.key })}>
                {r.key === 'all' ? who.since : r.label}
              </SegmentButton>
            ))}
          </Segment>
        )}
        {progress && !bare && progress.firstOn && (
          <span className="cfpg__span">
            {spanOf(progress.firstOn, progress.lastOn)}
            <span className="cfx-l">
              {' '}
              · {progress.exerciseCount} exercise{progress.exerciseCount === 1 ? '' : 's'}
            </span>
          </span>
        )}
        <span className="cfpg__gap" />
        <Button
          href={`/clients/${clientId}/report`}
          variant="secondary"
          size="sm"
          className="cfprog__rep"
          title={consented ? undefined : 'Opens once they accept their invite'}
          icon={consented ? <ShareIcon /> : <Lock size={14} />}
        >
          Share progress report
        </Button>
      </div>

      {(failed || bare || !progress) && bodyCard}
      {failed ? (
        <Card>
          <Blank>
            Progress could not be loaded just now. Nothing is lost.{' '}
            <Button variant="secondary" size="sm" onClick={() => router.refresh()}>
              Try again
            </Button>
          </Blank>
        </Card>
      ) : bare || !progress ? (
        <Card>
          <Blank>
            {progress?.range === 'all' || !progress
              ? 'No sets logged yet. Volume, personal bests and every exercise appear once a session has sets in it.'
              : 'No sets logged in this range. Try a longer one to look further back.'}
          </Blank>
        </Card>
      ) : (
        <>
          <Summary data={progress} who={who} goal={client?.goal ?? null} clientId={clientId} />
          {bodyCard}
          <div className="cfpg__row">
            <Volume data={progress} />
            <OneExercise data={progress} who={who} go={go} />
          </div>
          <EveryExercise data={progress} who={who} clientId={clientId} go={go} />
        </>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────── the body ── */

/**
 * THE BODY, AS AN OVERVIEW. One tile per measurement: the latest reading, what it moved since the window opened,
 * and its line. Comparing one assessment with another is the Assessments tab's job and the card says where.
 * Toneless: a waist that went down is ink, like one that went up, because only the trainer knows which was wanted.
 */
function BodyOverview({
  body,
  range,
  clientId,
  client,
  consented,
}: {
  body: BodyRecord | null;
  range: ProgressRange;
  clientId: string;
  client?: ClientDetailWire;
  consented: boolean;
}) {
  const tab = `/clients/${clientId}/assessments`;
  const days = RANGE_DAYS[range];
  const from = days === null || !body?.last ? null : body.last.at - days * 86_400_000;
  const targets = new Map((client?.goalDetail?.measures ?? []).map((m) => [m.key, m.target] as const));

  if (body === null) {
    return (
      <Card bare className="cfbd">
        <div className="cfpg__hd"><h3 className="cfpg__h">Body</h3></div>
        <p className="cfbd__blank">Body measurements could not be loaded just now. The lifting below is unaffected.</p>
      </Card>
    );
  }
  if (body.measures.length === 0) {
    return (
      <Card bare className="cfbd">
        <div className="cfpg__hd"><h3 className="cfpg__h">Body</h3></div>
        <p className="cfbd__blank">
          {consented
            ? <>No measurements yet. Weight, girths and fitness tests are taken in an assessment, and land here once one is done.</>
            : <>Measurements open once the invite is accepted.</>}{' '}
          {consented && (
            <Link className="cfpg__lk" href={tab}>
              Assessments <Chevron size={13} />
            </Link>
          )}
        </p>
      </Card>
    );
  }

  const groups = BODY_GROUPS.map((g) => ({ ...g, list: body.measures.filter((m) => m.group === g.group) })).filter((g) => g.list.length > 0);
  const short = shortLabels(body.measures);

  return (
    <Card bare className="cfbd">
      <div className="cfpg__hd">
        <h3 className="cfpg__h">Body</h3>
        <span className="cfpg__aside">
          From {body.taken} assessment{body.taken === 1 ? '' : 's'}
          {body.last ? <> · last {shortDate(isoOf(new Date(body.last.at)))}</> : null}
        </span>
        <span className="cfpg__gap" />
        <Link className="cfpg__lk" href={tab}>
          <span className="cfx-l">Compare assessments</span>
          <span className="cfx-s">Compare</span> <Chevron size={13} />
        </Link>
      </div>
      {groups.map((g) => (
        <section key={g.group} className="cfbd__g" aria-label={g.title}>
          <h4 className="cfbd__gt">{g.title}</h4>
          <ul className="cfbd__tiles">
            {g.list.map((m) => (
              <BodyTile key={m.key} m={m} label={short.get(m.key) ?? m.label} from={from} target={targets.get(m.key)} />
            ))}
          </ul>
        </section>
      ))}
      <p className="cfpg__cap">
        {days === null ? 'Change since the first reading.' : `Each change is against the reading in effect ${range === '8w' ? 'eight weeks' : 'six months'} before the latest.`}{' '}
        <span className="cfx-l">Open the Assessments tab to set one assessment against another.</span>
      </p>
    </Card>
  );
}

function BodyTile({ m, label, from, target }: { m: BodyMeasure; label: string; from: number | null; target?: number }) {
  const w = windowOf(m, from);
  if (!w) return null;
  const unit = m.unit === 'seconds' ? 's' : m.unit;
  const gap = unit && unit !== '%' && unit !== 's' ? ' ' : '';
  return (
    <li className="cfbd__t" title={m.label}>
      <span className="cfbd__l">{label}</span>
      <span className="cfbd__v">
        {trim(w.latest.value)}
        {unit ? <span className="cfbd__u">{gap}{unit}</span> : null}
      </span>
      <span className="cfbd__c">
        {w.change === null ? (
          'One reading'
        ) : w.change === 0 ? (
          <>No change <span className="cfbd__d">since {shortDate(isoOf(new Date(w.base!.at)))}</span></>
        ) : (
          <>
            <b>{signed(w.change)}{gap}{unit}</b> <span className="cfbd__d">since {shortDate(isoOf(new Date(w.base!.at)))}</span>
          </>
        )}
      </span>
      {target !== undefined && <span className="cfbd__tg">Target {trim(target)}{gap}{unit}</span>}
      {w.series.length > 1 && <Spark points={w.series} />}
    </li>
  );
}

/** The line, by time; no axis — the tile's numbers are the scale. */
function Spark({ points }: { points: { at: number; value: number }[] }) {
  const t0 = points[0].at;
  const t1 = points[points.length - 1].at;
  const lo = Math.min(...points.map((p) => p.value));
  const hi = Math.max(...points.map((p) => p.value));
  const x = (at: number) => (t1 === t0 ? 50 : ((at - t0) / (t1 - t0)) * 100);
  const y = (v: number) => (hi === lo ? 14 : 24 - ((v - lo) / (hi - lo)) * 20);
  const d = points.map((p) => `${x(p.at).toFixed(2)},${y(p.value).toFixed(2)}`).join(' ');
  const end = points[points.length - 1];
  return (
    <svg className="cfbd__sp" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={d} fill="none" vectorEffect="non-scaling-stroke" />
      <circle cx={x(end.at)} cy={y(end.value)} r="2.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** `Chest, at the nipple` → `Chest`, unless two measures would share the short name (`Upper arm, left / right`). */
function shortLabels(list: BodyMeasure[]): Map<string, string> {
  const head = (l: string) => l.split(',')[0].trim();
  const count = new Map<string, number>();
  for (const m of list) count.set(head(m.label), (count.get(head(m.label)) ?? 0) + 1);
  return new Map(list.map((m) => [m.key, count.get(head(m.label))! > 1 ? m.label : head(m.label)]));
}

/* ───────────────────────────────────────────────────────────── the summary ── */

function Summary({ data, who, goal, clientId }: { data: ProgressView; who: Voice; goal: string | null; clientId: string }) {
  const risers = [...data.movements].filter((m) => growth(m) > 0).sort((a, b) => growth(b) - growth(a)).slice(0, 3);
  const bestAcross = data.movements.filter((m) => m.records > 0).length;
  const full = fullWeeks(data);
  const avg = full.length ? Math.round(full.reduce((s, w) => s + w.volumeKg, 0) / full.length) : null;
  const rate = perWeek(data);

  return (
    <Card bare className="cfpg__sum">
      <div className="cfpg__sumg">
        <div className="cfpg__lead">
          <p className="cfpg__k">{kickerOf(data.range, who)}</p>
          <h2 className="cfpg__t">{headlineOf(data.movements, who)}</h2>
          {risers.length > 0 && (
            <ul className="cfpg__chips" aria-label="Moved most">
              {risers.map((m) => (
                <li key={m.exerciseId} className="cfpg__chip">
                  {shortName(m.name)} <b>{signed(m.delta ?? 0)} {unitOf(m, m.delta ?? 0)}</b>
                </li>
              ))}
            </ul>
          )}
        </div>
        <dl className="cfpg__figs">
          <Fig label="Sessions" value={data.sessions} sub={rate} short={rate.replace(/^about /, '').replace(' a week', ' / wk')} />
          <Fig
            label="Sets"
            value={inr(data.sets)}
            sub={`over ${data.exerciseCount} exercise${data.exerciseCount === 1 ? '' : 's'}`}
            short={`${data.exerciseCount} exercise${data.exerciseCount === 1 ? '' : 's'}`}
          />
          <Fig
            label="Personal bests"
            shortLabel="Bests"
            value={data.records}
            short={data.records > 0 ? `${bestAcross} exercise${bestAcross === 1 ? '' : 's'}` : 'baseline'}
            tone={data.records > 0 ? 'acc' : undefined}
            sub={data.records > 0 ? `across ${bestAcross} exercise${bestAcross === 1 ? '' : 's'}` : 'the first sessions set the baseline'}
          />
          <Fig
            label="Weekly volume"
            shortLabel="kg / week"
            value={avg === null ? '—' : inr(avg)}
            unit={avg === null ? undefined : 'kg'}
            short={avg === null ? 'no full week' : 'average'}
            sub={avg === null ? 'once a full week is in' : 'average of full weeks'}
          />
        </dl>
      </div>
      <Link className="cfpg__goalm" href={`/clients/${clientId}/program`}>
        <TargetIcon />
        <span className="cfpg__goalt">
          {goal ? (
            <>
              <span className="cfpg__goalk">Goal</span> {goal}
            </>
          ) : (
            'Set a goal on the Plan tab'
          )}
        </span>
        <Chevron size={15} />
      </Link>
      <div className="cfpg__goal">
        <TargetIcon />
        <p>
          {goal ? (
            <>
              How this lines up with {who.pos} goal, <b>{goal}</b>, lives on the Plan tab.
            </>
          ) : (
            <>No goal written down yet. It goes on the Plan tab, with what it is measured by.</>
          )}
        </p>
        <Link className="cfpg__lk" href={`/clients/${clientId}/program`}>
          {goal ? 'See goal' : 'Set a goal'} <Chevron size={13} />
        </Link>
      </div>
    </Card>
  );
}

/** A count, with a long and a short label and line: the phone sets the four across, so each says less (`.cfx-s`). */
function Fig({
  label,
  shortLabel,
  value,
  unit,
  sub,
  short,
  tone,
}: {
  label: string;
  shortLabel?: string;
  value: string | number;
  unit?: string;
  sub: string;
  short: string;
  tone?: 'acc';
}) {
  return (
    <div className={tone ? `cfpg__fig cfpg__fig--${tone}` : 'cfpg__fig'}>
      <dt>
        {shortLabel ? (
          <>
            <span className="cfx-l">{label}</span>
            <span className="cfx-s">{shortLabel}</span>
          </>
        ) : (
          label
        )}
      </dt>
      <dd className="cfpg__v">
        {value}
        {unit ? <span className="cfpg__u cfx-l"> {unit}</span> : null}
      </dd>
      <dd className="cfpg__s">
        <span className="cfx-l">{sub}</span>
        <span className="cfx-s">{short}</span>
      </dd>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────── weekly volume ── */

function Volume({ data }: { data: ProgressView }) {
  const weeks = withThisWeek(data);
  const full = weeks.filter((w) => !w.current);
  const now = weeks.find((w) => w.current) ?? null;
  const avg = full.length ? full.reduce((s, w) => s + w.volumeKg, 0) / full.length : 0;
  const top = Math.max(1, ...weeks.map((w) => w.volumeKg), avg);
  const many = weeks.length > 12;
  const every = weeks.length > 18 ? 4 : weeks.length > 12 ? 2 : 1;
  const said = volumeSentence(full, now);

  return (
    <Card bare className="cfpg__vol">
      <div className="cfpg__hd">
        <h3 className="cfpg__h">Weekly volume</h3>
        <span className="cfpg__aside">
          kg lifted per week
          {now ? (
            <span className="cfx-l">
              {' '}
              · week {weeks.indexOf(now) + 1} still in progress
            </span>
          ) : null}
        </span>
      </div>
      <div className={many ? 'cfpg__plot cfpg__plot--many' : 'cfpg__plot'} role="img" aria-label={`Weekly volume. ${said}`}>
        <div className="cfpg__area">
          {avg > 0 && full.length > 1 && (
            <span className="cfpg__avg" style={{ bottom: `${(avg / top) * 100}%` }}>
              <span>avg {inr(Math.round(avg))}</span>
            </span>
          )}
          <ol className="cfpg__bars" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
            {weeks.map((w) => (
              <li key={w.weekOf} className={w.current ? 'cfpg__wk cfpg__wk--now' : 'cfpg__wk'} title={`Week of ${shortDate(w.weekOf)} · ${inr(w.volumeKg)} kg`}>
                <span className="cfpg__bar" style={{ blockSize: `${Math.max(w.volumeKg > 0 ? 2 : 0, (w.volumeKg / top) * 100)}%` }}>
                  {!many || w.current ? (
                    <span className="cfpg__val">
                      {w.current ? (
                        w.volumeKg > 0 ? (
                          <>
                            {inr(w.volumeKg)}
                            <span className="cfx-l"> so far</span>
                          </>
                        ) : (
                          <>
                            <span className="cfx-l">Nothing yet</span>
                            <span className="cfx-s">0</span>
                          </>
                        )
                      ) : (
                        inr(w.volumeKg)
                      )}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <ol className="cfpg__wls" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
          {weeks.map((w, i) => (
            <li key={w.weekOf} className={w.current ? 'cfpg__wl cfpg__wl--now' : 'cfpg__wl'}>
              {w.current ? (
                <>
                  <span className="cfx-l">This week</span>
                  <span className="cfx-s">Now</span>
                </>
              ) : i % every === 0 ? (
                `Wk ${i + 1}`
              ) : (
                ''
              )}
            </li>
          ))}
        </ol>
      </div>
      <p className="cfpg__cap">{said}</p>
    </Card>
  );
}

/* ──────────────────────────────────────────────────────────── one exercise ── */

function OneExercise({ data, who, go }: { data: ProgressView; who: Voice; go: (p: Record<string, string | null>) => void }) {
  const focusId = data.focus?.exerciseId ?? null;
  const m = focusId ? data.movements.find((x) => x.exerciseId === focusId) ?? null : null;
  return (
    <Card bare className="cfpg__one">
      <div className="cfpg__hd">
        <h3 className="cfpg__h">One exercise</h3>
        {data.choices.length > 1 && (
          <label className="cfpg__pick">
            <span className="vh">Which exercise</span>
            {/* Safari restores a select's choice on reload or back-navigation before React hydrates, which reports
                as an attribute mismatch on this node (reported from a phone, 3 Dec 2026) — the search field's case in
                `Clients.tsx`. The select is controlled, so React sets the URL's choice right after; scoped to this node. */}
            <select
              className="ctl"
              value={focusId ?? ''}
              autoComplete="off"
              suppressHydrationWarning
              onChange={(e) => go({ focus: e.target.value })}
            >
              {data.choices.map((c) => (
                <option key={c.exerciseId} value={c.exerciseId}>
                  {c.name} · {c.sessions} sessions
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {m ? (
        <>
          <div className="cfpg__oneb">
            <p className="cfpg__on">{m.name}</p>
            <p className="cfpg__om">
              {m.sessions} session{m.sessions === 1 ? '' : 's'} · last done {shortDate(m.lastOn)}
              {m.records > 0 ? <> · {m.records} personal best{m.records === 1 ? '' : 's'}</> : null}
            </p>
            <div className="cfpg__ftl">
              <div>
                <span className="cfpg__fl">First</span>
                <span className="cfpg__fv">{m.from === null ? '—' : `${trim(m.from)} ${unitOf(m, m.from)}`}</span>
              </div>
              <span className="cfpg__arr" aria-hidden="true">→</span>
              <div>
                <span className="cfpg__fl">Latest top set</span>
                <span className="cfpg__fv cfpg__fv--now">
                  {trim(m.to)} {unitOf(m, m.to)}
                </span>
              </div>
              <ChangeChip m={m} />
            </div>
            <p className={`cfpg__say cfpg__say--${m.delta !== null && m.delta > 0 ? 'up' : 'flat'}`}>{focusSentence(m, who)}</p>
          </div>
          <Link className="cfpg__lk cfpg__onel" href={`/clients/${data.clientId}/exercises/${m.exerciseId}`}>
            Every session with this exercise <Chevron size={13} />
          </Link>
        </>
      ) : (
        <p className="cfpg__oneb cfpg__none">Nothing has two sessions behind it yet, so there is no first and latest to set side by side.</p>
      )}
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────── every exercise ── */

type Sort = 'volume' | 'change' | 'recent';
const PHONE_ROWS = 8;
const SORTS: { key: Sort; label: string }[] = [
  { key: 'volume', label: 'Volume' },
  { key: 'change', label: 'Most improved' },
  { key: 'recent', label: 'Last done' },
];

function EveryExercise({
  data,
  who,
  clientId,
  go,
}: {
  data: ProgressView;
  who: Voice;
  clientId: string;
  go: (p: Record<string, string | null>) => void;
}) {
  const [sort, setSort] = useState<Sort>('volume');
  /* The phone shows the first PHONE_ROWS and a button for the rest (`.cfpg__more` is hidden only there). */
  const [open, setOpen] = useState(false);
  const rows = sorted(data.movements, sort);
  const peak = Math.max(1, ...data.movements.map((m) => m.volumeKg));
  const still = stalled(data.movements);
  const focusId = data.focus?.exerciseId ?? null;
  const choosable = new Set(data.choices.map((c) => c.exerciseId));

  return (
    <Card bare className="cfpg__all">
      <div className="cfpg__hd cfpg__hd--all">
        <h3 className="cfpg__h cfpg__h--lg">Every exercise</h3>
        {data.movements.length > 1 && (
          <div className="cfpg__sort">
            <span className="cfpg__sl">Sort</span>
            <Segment label="Sort exercises by" mode="single">
              {SORTS.map((x) => (
                <SegmentButton key={x.key} mode="single" pressed={sort === x.key} onClick={() => setSort(x.key)}>
                  {x.label}
                </SegmentButton>
              ))}
            </Segment>
          </div>
        )}
      </div>

      {still && (
        <div className="cfpg__still">
          <p>
            <b>{still.lead}:</b> {still.body} {who.Subj} may be ready to go up.
          </p>
          <Link className="cfpg__lk" href={`/clients/${clientId}/program`}>
            Adjust plan <Chevron size={13} />
          </Link>
        </div>
      )}

      <table className="cfpg__tb">
        <caption className="vh">
          {data.movements.length} exercises, by {SORTS.find((x) => x.key === sort)?.label.toLowerCase()}
        </caption>
        <thead>
          <tr>
            <th scope="col">Exercise</th>
            <th scope="col">Top set, first → now</th>
            <th scope="col">Change</th>
            <th scope="col" className="cfpg__n">
              Bests
            </th>
            <th scope="col" className="cfpg__vh">Volume</th>
            <th scope="col" className="cfpg__goh">
              <span className="vh">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m, i) => (
            <tr
              key={m.exerciseId}
              className={
                [m.exerciseId === focusId ? 'cfpg__row--on' : '', !open && i >= PHONE_ROWS ? 'cfpg__more' : ''].filter(Boolean).join(' ') ||
                undefined
              }
            >
              <th scope="row" className="cfpg__ex">
                {choosable.has(m.exerciseId) && m.exerciseId !== focusId ? (
                  <button type="button" className="cfpg__nm" onClick={() => go({ focus: m.exerciseId })} title="Show it in One exercise">
                    {m.name}
                  </button>
                ) : (
                  <span className="cfpg__nm">{m.name}</span>
                )}
                <span className="cfpg__sub">
                  {m.sessions} session{m.sessions === 1 ? '' : 's'} · last {shortDate(m.lastOn)}
                  {m.volumeKg > 0 ? <span className="cfx-s"> · {inr(Math.round(m.volumeKg))} kg</span> : null}
                </span>
              </th>
              <td className="cfpg__top">
                {timed(m) ? (
                  <span>Timed sets</span>
                ) : m.from !== null && m.delta !== null ? (
                  <>
                    <span className="cfpg__was">{trim(m.from)}</span>
                    <span aria-hidden="true"> → </span>
                    <span className="vh"> to </span>
                    <b>
                      {trim(m.to)} {unitOf(m, m.to)}
                    </b>
                  </>
                ) : (
                  <b>
                    {trim(m.to)} {unitOf(m, m.to)}
                  </b>
                )}
              </td>
              <td className="cfpg__cc">
                <ChangeChip m={m} />
              </td>
              <td className="cfpg__n">{m.records}</td>
              <td className="cfpg__vc">
                <span className="cfpg__vk">{m.volumeKg > 0 ? `${inr(Math.round(m.volumeKg))} kg` : 'Not weighted'}</span>
                <span className="cfpg__vb" aria-hidden="true">
                  <span style={{ inlineSize: `${(m.volumeKg / peak) * 100}%` }} />
                </span>
              </td>
              <td className="cfpg__go">
                <Link href={`/clients/${clientId}/exercises/${m.exerciseId}`} aria-label={`Every session of ${m.name}`}>
                  <Chevron size={15} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!open && rows.length > PHONE_ROWS && (
        <button type="button" className="cfpg__all-b" onClick={() => setOpen(true)}>
          Show all {rows.length} exercises
        </button>
      )}
    </Card>
  );
}

/** A hold or a carry logged by time: set-history keeps no seconds here, so there is no top set to say. */
function timed(m: ProgressMovement): boolean {
  return m.to === 0 && m.volumeKg === 0;
}

function ChangeChip({ m }: { m: ProgressMovement }) {
  if (timed(m)) return <span className="cfpg__chg cfpg__chg--off">—</span>;
  if (m.from === null) return <span className="cfpg__chg">New</span>;
  if (m.delta === null) return <span className="cfpg__chg">Same</span>;
  const up = m.delta > 0;
  return (
    <span className={up ? 'cfpg__chg cfpg__chg--up' : 'cfpg__chg'}>
      <span aria-hidden="true">{up ? '↑' : '↓'}</span> {signed(m.delta)} {unitOf(m, m.delta)}
    </span>
  );
}

/* ───────────────────────────────────────────────────────────────── words ── */

const RANGES: { key: ProgressRange; label: string }[] = [
  { key: '8w', label: '8 weeks' },
  { key: '6m', label: '6 months' },
  { key: 'all', label: 'All' },
];

/**
 * HOW THE TAB SAYS THE CLIENT. Pronouns come from the gender the client gave (V43) and nothing else — never from a
 * name. Not given, or "other", reads in the first name and "their".
 */
interface Voice {
  Subj: string;
  pos: string;
  since: string;
}

function voiceOf(client?: ClientDetailWire): Voice {
  const first = client?.name?.trim().split(/\s+/)[0] || 'They';
  if (client?.gender === 'female') return { Subj: 'She', pos: 'her', since: 'Since she joined' };
  if (client?.gender === 'male') return { Subj: 'He', pos: 'his', since: 'Since he joined' };
  return { Subj: first, pos: 'their', since: 'Since they joined' };
}

function kickerOf(range: ProgressRange, who: Voice): string {
  if (range === '8w') return 'In the last 8 weeks';
  if (range === '6m') return 'In the last 6 months';
  return who.since;
}

const REGION_WORD: Record<BodyRegion, string> = { lower: 'lower body', core: 'core', upper: 'upper body' };
const REGION_ORDER: BodyRegion[] = ['lower', 'core', 'upper'];

/**
 * ONE SENTENCE ABOUT WHERE THE STRENGTH WENT, by the majority of each region's movements that have a first and a
 * latest: *stronger* when more rose than went down, *a little lighter* when more went down than rose, *mixed* when
 * both moved evenly, *holding steady* when nothing moved. One rise among four drops is not "stronger" (found on a
 * seeded client, 3 Dec 2026). A drop is said in ink, because a deload is a coaching decision as often as a slide.
 */
function headlineOf(list: ProgressMovement[], who: Voice): string {
  const by = new Map<BodyRegion, ProgressMovement[]>();
  for (const m of list) if (m.region && m.from !== null) by.set(m.region, [...(by.get(m.region) ?? []), m]);
  const up: BodyRegion[] = [];
  const steady: BodyRegion[] = [];
  const down: BodyRegion[] = [];
  const mixed: BodyRegion[] = [];
  for (const r of REGION_ORDER) {
    const ms = by.get(r);
    if (!ms) continue;
    const rose = ms.filter((m) => (m.delta ?? 0) > 0).length;
    const fell = ms.filter((m) => (m.delta ?? 0) < 0).length;
    if (rose > fell) up.push(r);
    else if (fell > rose) down.push(r);
    else if (rose > 0) mixed.push(r);
    else steady.push(r);
  }
  if (!up.length && !steady.length && !down.length && !mixed.length) {
    return list.some((m) => (m.delta ?? 0) > 0)
      ? 'Getting stronger on the movements that have a second session.'
      : 'The first sessions in this range set the baseline to measure the next ones against.';
  }
  const parts: string[] = [];
  if (up.length) parts.push(`Stronger in ${who.pos === 'their' ? 'the' : who.pos} ${and(up.map((r) => REGION_WORD[r]))}.`);
  if (mixed.length) parts.push(`${cap(and(mixed.map((r) => REGION_WORD[r])))} ${mixed.length > 1 ? 'are' : 'is'} mixed, some lifts up and some lighter.`);
  if (down.length) parts.push(`${cap(and(down.map((r) => REGION_WORD[r])))} ${down.length > 1 ? 'are' : 'is'} a little lighter than at the start.`);
  if (steady.length) parts.push(`${cap(and(steady.map((r) => REGION_WORD[r])))} ${steady.length > 1 ? 'are' : 'is'} holding steady.`);
  return parts.join(' ');
}

/** Lifts that have sat at one top set for four sessions or more — the "ready to go up" list. */
function stalled(list: ProgressMovement[]): { lead: string; body: string } | null {
  const still = list.filter((m) => m.from !== null && m.delta === null && m.sessions >= 4 && m.to > 0);
  if (!still.length) return null;
  const regions = new Set(still.map((m) => m.region));
  const one = regions.size === 1 ? [...regions][0] : null;
  const counts = new Set(still.map((m) => m.sessions));
  const after =
    counts.size === 1
      ? `${still[0].sessions} sessions${still.length > 1 ? ' each' : ''}`
      : `${Math.min(...still.map((m) => m.sessions))} sessions or more`;
  const what = still.every((m) => m.unit === 'kg') ? 'weight' : still.every((m) => m.unit === 'reps') ? 'reps' : 'top set';
  if (still.length === 1) {
    const m = still[0];
    return { lead: `${shortName(m.name)} hasn't moved`, body: `still ${trim(m.to)} ${unitOf(m, m.to)} after ${after}.` };
  }
  const names = still.slice(0, 3).map((m) => shortName(m.name).toLowerCase());
  const more = still.length > 3 ? ` and ${still.length - 3} more` : '';
  return {
    lead: one ? `${cap(REGION_WORD[one])} hasn't moved` : `${still.length} lifts haven't moved`,
    body: `${more ? names.join(', ') + more : and(names)} are at the same ${what} after ${after}.`,
  };
}

function focusSentence(m: ProgressMovement, who: Voice): string {
  if (m.from === null) return 'One session in this range so far, so this is the baseline.';
  if (m.delta === null) return `Same top set across ${m.sessions} sessions. ${who.Subj} may be ready to go up.`;
  if (m.delta > 0) {
    const pct = m.from > 0 ? Math.round((m.delta / m.from) * 100) : null;
    return pct
      ? `Up ${pct}% since ${who.pos} first session in this range. Keep progressing.`
      : 'Up since the first session in this range. Keep progressing.';
  }
  return `${trim(Math.abs(m.delta))} ${unitOf(m, m.delta)} under the first session in this range. Worth a look at the log.`;
}

function volumeSentence(full: { volumeKg: number }[], now: { volumeKg: number } | null): string {
  const vals = full.map((w) => w.volumeKg).filter((v) => v > 0);
  let lead = '';
  if (vals.length >= 2) {
    const lo = Math.floor(Math.min(...vals) / 50) * 50;
    const hi = Math.ceil(Math.max(...vals) / 50) * 50;
    const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
    const first = vals[0];
    const last = vals[vals.length - 1];
    if ((hi - lo) / avg <= 0.4) lead = `Steady between ${inr(lo)} and ${inr(hi)} kg a week.`;
    else if (last > first * 1.15) lead = `Up from ${inr(first)} kg in the first week to ${inr(last)} kg in the last full one.`;
    else lead = `Between ${inr(lo)} and ${inr(hi)} kg a week.`;
  } else if (vals.length === 1) {
    lead = `${inr(vals[0])} kg in the one full week so far, the baseline for the next.`;
  }
  const tail = now ? (now.volumeKg > 0 ? ` This week has ${inr(now.volumeKg)} kg so far.` : ' Nothing logged this week yet.') : '';
  return (lead + tail).trim() || 'A bar appears once a week has sets in it.';
}

/* ──────────────────────────────────────────────────────────────── numbers ── */

/** The weeks, carried on to this week when the range reaches today and nothing is logged in it yet. */
function withThisWeek(data: ProgressView) {
  const weeks = data.weeks.map((w) => ({ weekOf: w.weekOf, volumeKg: w.volumeKg, current: w.current }));
  if (!weeks.length || weeks.some((w) => w.current)) return weeks;
  const monday = mondayIso(new Date());
  let cursor = new Date(`${weeks[weeks.length - 1].weekOf}T00:00:00`);
  for (let guard = 0; guard < 60; guard++) {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 7);
    const key = isoOf(cursor);
    if (key > monday) break;
    weeks.push({ weekOf: key, volumeKg: 0, current: key === monday });
  }
  return weeks;
}

function fullWeeks(data: ProgressView) {
  return withThisWeek(data).filter((w) => !w.current);
}

/** "about 2.5 a week", over the days between the range's start (or the first session) and today. */
function perWeek(data: ProgressView): string {
  const today = Date.now();
  const days = data.range === '8w' ? 56 : data.range === '6m' ? 183 : null;
  const start = days !== null ? today - days * 86_400_000 : data.firstOn ? Date.parse(`${data.firstOn}T00:00:00`) : today;
  const weeks = Math.max(1, (today - start) / (7 * 86_400_000));
  const rate = Math.round((data.sessions / weeks) * 2) / 2;
  if (rate < 1) return 'fewer than one a week';
  return `about ${trim(rate)} a week`;
}

function growth(m: ProgressMovement): number {
  if (m.delta === null || m.delta <= 0) return 0;
  return m.delta / (m.from && m.from > 0 ? m.from : m.to || 1);
}

function sorted(list: ProgressMovement[], by: Sort): ProgressMovement[] {
  return [...list].sort((a, b) => {
    if (by === 'change') return growth(b) - growth(a) || (b.delta ?? 0) - (a.delta ?? 0) || b.volumeKg - a.volumeKg;
    if (by === 'recent') return b.lastOn.localeCompare(a.lastOn) || b.volumeKg - a.volumeKg;
    return b.volumeKg - a.volumeKg || b.sessions - a.sessions || a.name.localeCompare(b.name);
  });
}

const EQUIPMENT = /^(dumbbell|barbell|kettlebell|cable|machine|smith machine|resistance band|band|ez[- ]bar|trap bar|landmine|bodyweight)\s+/i;

/** "Dumbbell goblet squat" → "Goblet squat": the table names the equipment; a chip needs the movement. */
function shortName(name: string): string {
  return cap(name.replace(EQUIPMENT, '') || name);
}

function unitOf(m: ProgressMovement, n: number): string {
  if (m.unit !== 'reps') return m.unit;
  return Math.abs(n) === 1 ? 'rep' : 'reps';
}

function spanOf(first: string, last: string | null): string {
  if (!last || last === first) return shortDate(first);
  return `${shortDate(first)} – ${shortDate(last)}`;
}

function and(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function inr(n: number): string {
  return n.toLocaleString('en-IN');
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function signed(n: number): string {
  return `${n > 0 ? '+' : '−'}${trim(Math.abs(n))}`;
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mondayIso(d: Date): string {
  const at = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  at.setDate(at.getDate() - ((at.getDay() + 6) % 7));
  return isoOf(at);
}

/* ───────────────────────────────────────────────────────────────── icons ── */

function ShareIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
      <path d="M12 15V4" />
      <path d="M8 8l4-4 4 4" />
    </svg>
  );
}

function TargetIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="0.8" fill="currentColor" />
    </svg>
  );
}
