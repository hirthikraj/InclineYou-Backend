'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';

import { PackCard } from './PackCard';
import { PackPanel, type PackPreset } from './PackPanel';
import { EarnsMost, EndingSoon, SessionCosts } from './PackSide';
import { BizHeader } from '@/components/business/BizHeader';
import { addPack, deletePack, savePack, setPackStatus, swapPackOrder } from '@/lib/packs/actions';
import { setPackOnJoinPage } from '@/lib/join/actions';
import { buildPacks, earnings, packStats, perSessionFlags, type PackRow, type PacksData } from '@/lib/packs/compute';
import type { PackWrite } from '@/lib/packs/api';
import { PRESETS, SERVICES, type PackService } from '@/lib/packs/vocab';
import { rupees } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Table, Row } from '@/web-components/ui/Table';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Segment as SegmentGroup, SegmentButton } from '@/web-components/ui/Segment';
import { newId as mintId } from '@/lib/ids';

/**
 * **The price list** — the phone's § 06 · 4b, on a desk, and since the
 * five-destination pass a TAB inside Business rather than a route of its own.
 *
 * ─── IT USED TO HAVE A RIVAL, AND THE RIVAL IS GONE ────────────────────────
 *
 * This docstring opened by distinguishing itself from "the Money book's Packages
 * tab, which groups *sold* rows into price points it guesses at and heads a gym
 * card that says the prices aren't on file yet". Two screens called *Packages*,
 * one reading the `pack` table and one inferring it — and the rail drew them in
 * different groups so nobody had to notice.
 *
 * Folding both into Business put them side by side, where a duplicate cannot
 * hide. `components/money/PackagesTab.tsx` is deleted and this is the Packages
 * tab: it reads the `pack` table, which is where the prices actually are.
 * Nothing that tab showed is lost — what a given client BOUGHT was always the
 * better answer of the two, and it lives on their file's Payments tab, against
 * their name, next to what they still owe.
 *
 * ─── THE RULE THIS SCREEN EXISTS FOR ───────────────────────────────────────
 *
 * **An independent trainer has one list. A trainer who does both has two.**
 * They are separated rather than mixed because only one of them is theirs to
 * change — a gym's counter prices are a price the trainer can neither set nor
 * discount, and their cut of one is the gym share, not a margin. Adding a client
 * asks which of the two applies before it asks anything else, so the two lists
 * have to be two lists all the way down.
 *
 * **Since 25 Nov 2026 the two lists are two VIEWS, picked at the top** —
 * *Your packs* and the gym's, each with its count. In one scroll the gym's list
 * was a fifth heading under four service headings of the trainer's own, below
 * the fold, with the gym's name set in a sidebar card. Now the service names are
 * sub-headings inside *Your packs*, the gym's name is set and changed on the
 * gym's own view, and the one *New pack* adds to the list on screen (the panel
 * still asks *who sells it*, pre-answered).
 *
 * The gym is a **defaults hint, never a gate** — who actually collects is still
 * decided per client at add-client time, because the mix changes month to month.
 * Switching to *On my own* hides the gym group but never deletes a price on it,
 * which is why `buildPacks` keeps drawing a trainer's own list even under *At a
 * gym* when they have one.
 *
 * ─── WHAT ELSE IS HERE, AND WHY ────────────────────────────────────────────
 *
 * **The reference redraw (4 Dec 2026)** put four figures over the list (clients on a
 * pack, packs sold, the best seller, renewals due), service chips and a sort over
 * the cards, and three readings beside them (`PackSide.tsx`): what a session costs,
 * who is ending soon, and what earns most. Each is a count the server made or a sum
 * of those — nothing on this page is estimated. The chips and the sort are view
 * state: nothing is fetched or saved by them, and reordering (the stored order) is
 * offered only under *By type*, where that order is the one on screen.
 *
 * **The per-session check** does the arithmetic nobody does: a bigger pack should
 * cost LESS per session than a smaller one of the same service. It is said on the
 * card it is about and in *What a session costs*. Only the trainer's own prices are
 * judged — telling somebody their gym has priced badly is advice they cannot act on.
 *
 * **Ending soon** is here rather than on the roster because renewing is a money
 * decision, and this is where the prices are.
 *
 * **Retiring never touches a sale.** It is a status, so everyone already on a
 * pack keeps exactly what they bought — it simply stops being offered. The
 * confirmation says that in those words, because the button otherwise reads like
 * a delete.
 */
type Sort = 'type' | 'sold' | 'per';

/** Order a flat list: most sold first, or the cheapest session first (a period pack, which has none, goes last). */
function sorted(rows: PackRow[], sort: Sort): PackRow[] {
  if (sort === 'sold') return [...rows].sort((a, b) => b.sold - a.sold || b.clients - a.clients);
  if (sort === 'per') {
    return [...rows].sort((a, b) =>
      (a.perSession ?? Number.POSITIVE_INFINITY) - (b.perSession ?? Number.POSITIVE_INFINITY) || a.amount - b.amount);
  }
  return rows;
}

export function Packages({
  data,
  joinPackIds = null,
  startOnGym = false,
  intro = null,
}: {
  data: PacksData;
  /** The packs the join page offers; null when there is no join page, and then no switch is drawn. */
  joinPackIds?: string[] | null;
  startOnGym?: boolean;
  /** Drawn above everything under the header (the add-a-client detour). */
  intro?: React.ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** The open panel: who it starts as, the row it edits, or a preset it starts from. */
  const [editing, setEditing] = useState<{ owner: 'trainer' | 'gym'; pack: PackRow | null; preset: PackPreset | null } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [showRetired, setShowRetired] = useState(false);
  const [filter, setFilter] = useState<PackService | 'all'>('all');
  const [sort, setSort] = useState<Sort>('type');
  /* The phone's banner opens *What a session costs* in place (the column it lives in at a desk is far below). */
  const [costsOpen, setCostsOpen] = useState(false);

  /* The join page's plans, kept here so a switch answers at once; the server's answer replaces it. */
  const [joinIds, setJoinIds] = useState<Set<string> | null>(() => (joinPackIds ? new Set(joinPackIds) : null));
  const [joinBusy, setJoinBusy] = useState<Set<string>>(new Set());

  const view = buildPacks({
    packs: data.packs,
    live: data.live,
    clientNames: data.clientNames,
    gymName: data.trainer.gymName,
  });
  const all = [...view.selling, ...view.gymSelling, ...view.retired];
  const stats = packStats(view, data.live, all);
  const flags = perSessionFlags(view.selling);

  /** The gym is only real once it has a name — an unnamed list belongs to nobody. */
  const gym = data.trainer.gymName;

  /* WHICH LIST IS OPEN — the trainer's own, or the gym's. Two lists with two owners, so they are two views picked at
     the top (25 Nov 2026). State, not the URL: both lists are already in the payload, so switching fetches nothing.
     Opens on the gym's only when the trainer sells nothing of their own and the gym's has rows. */
  const [list, setList] = useState<'mine' | 'gym'>(
    () => (startOnGym || (view.selling.length === 0 && view.gymSelling.length > 0) ? 'gym' : 'mine'),
  );

  /* A refusal that names a next move keeps its code, so the message can offer it. */
  const [refusedCode, setRefusedCode] = useState<string | null>(null);
  /* Packs the server said were sold after all (`PACK_SOLD`): Delete is withdrawn. */
  const [soldIds, setSoldIds] = useState<Set<string>>(new Set());

  function run(work: () => Promise<{ ok: boolean; message?: string; code?: string }>, done: string) {
    setNotice(null);
    setError(null);
    setRefusedCode(null);
    startTransition(async () => {
      const result = await work();
      if (result.ok) setNotice(done);
      else {
        setError(result.message ?? 'That did not go through. Nothing changed.');
        setRefusedCode(result.code ?? null);
      }
    });
  }

  /* Minted when the panel OPENS, not when it is submitted: a double click or a retried request then replays the same
     create (200) instead of adding two. */
  const [newId, setNewId] = useState('');
  /* A refusal is drawn inside the panel, beside the answers it is about, and the panel stays open so a taken name is
     fixed rather than retyped. */
  const [formError, setFormError] = useState<string | null>(null);

  function submit(fields: PackWrite, owner: 'trainer' | 'gym') {
    const target = editing;
    if (!target) return;
    setFormError(null);
    startTransition(async () => {
      const result = target.pack
        ? await savePack(target.pack.id, fields)
        : await addPack({ ...fields, id: newId, owner, orderIndex: data.packs.length });
      if (!result.ok) {
        setFormError(result.message ?? 'That did not go through. Nothing changed.');
        setRefusedCode(result.code ?? null);
        return;
      }
      setEditing(null);
      if (!target.pack) setList(owner === 'gym' ? 'gym' : 'mine');
      trigger?.focus();
      setNotice(
        target.pack
          ? 'Saved. Packs already sold are untouched.'
          : owner === 'gym'
            ? `${fields.name} added to ${gym ?? 'the gym'}'s list.`
            : `${fields.name} added to your price list.`,
      );
    });
  }

  /* State, not a ref: `open` is handed to cards that render in this pass, and `react-hooks/refs` cannot tell a
     handler from a read. */
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);

  function open(owner: 'trainer' | 'gym', pack: PackRow | null, preset: PackPreset | null = null) {
    /* Remembered so closing can put focus back on the control that opened it. */
    setTrigger(document.activeElement as HTMLElement | null);
    setNotice(null);
    setError(null);
    setConfirming(null);
    setFormError(null);
    if (!pack) setNewId(mintId());
    setEditing({ owner, pack, preset });
  }

  function close() {
    setEditing(null);
    trigger?.focus();
  }

  async function toggleJoin(row: PackRow, on: boolean) {
    if (!joinIds) return;
    const before = joinIds;
    setNotice(null);
    setError(null);
    setJoinBusy((b) => new Set(b).add(row.id));
    setJoinIds((ids) => {
      const next = new Set(ids);
      if (on) next.add(row.id);
      else next.delete(row.id);
      return next;
    });
    const r = await setPackOnJoinPage(row.id, on);
    setJoinBusy((b) => {
      const next = new Set(b);
      next.delete(row.id);
      return next;
    });
    if (r.ok) {
      setJoinIds(new Set(r.packIds));
      setNotice(
        on
          ? `${row.name} is on your join page.`
          : `${row.name} is off your join page.${r.openedNoPlan ? ' With no plans left on it, people can now join without one.' : ''}`,
      );
    } else {
      setJoinIds(before);
      setError(r.message);
    }
  }

  function showList(next: 'mine' | 'gym') {
    setList(next);
    setConfirming(null);
    setFilter('all');
  }

  const mine = list === 'mine';
  const rows = mine ? view.selling : view.gymSelling;
  const maxSold = Math.max(0, ...rows.map((r) => r.sold));
  const bestId = maxSold > 0 ? rows.find((r) => r.sold === maxSold)?.id ?? null : null;
  const shown = filter === 'all' ? rows : rows.filter((r) => r.service === filter);

  /** The cards of one price list, each one a pack, with every write it can make. */
  function cards(group: PackRow[]) {
    return (
      <ul className="pkx-grid" role="list">
        {group.map((row, i) => {
          const above = i > 0 ? group[i - 1].source : null;
          const below = i < group.length - 1 ? group[i + 1].source : null;
          return (
            <li key={row.id}>
              <PackCard
                row={row}
                first={above === null}
                last={below === null}
                canMove={sort === 'type'}
                best={row.id === bestId}
                flag={flags.get(row.id)}
                reach={maxSold > 0 ? row.sold / maxSold : 0}
                join={joinIds && row.owner === 'trainer'
                  ? { on: joinIds.has(row.id), busy: joinBusy.has(row.id), onToggle: (on) => void toggleJoin(row, on) }
                  : null}
                confirming={confirming === row.id}
                sold={soldIds.has(row.id)}
                pending={pending}
                gym={gym}
                onEdit={() => open(row.owner, row)}
                onMove={(dir) => {
                  const other = dir < 0 ? above : below;
                  if (!other) return;
                  run(
                    () => swapPackOrder(
                      { id: row.id, orderIndex: row.orderIndex },
                      { id: other.id, orderIndex: other.orderIndex },
                    ),
                    `${row.name} moved ${dir < 0 ? 'earlier' : 'later'}.`,
                  );
                }}
                onAskRemove={() => setConfirming(row.id)}
                onCancelRemove={() => setConfirming(null)}
                onRetire={() => {
                  setConfirming(null);
                  run(() => setPackStatus(row.id, 'inactive'), `${row.name} retired.`);
                }}
                onDelete={() => {
                  setError(null);
                  setNotice(null);
                  startTransition(async () => {
                    const result = await deletePack(row.id);
                    if (result.ok) {
                      setConfirming(null);
                      setNotice(`${row.name} deleted.`);
                    } else if (result.code === 'PACK_SOLD') {
                      setSoldIds((ids) => new Set(ids).add(row.id));
                      setError(result.message ?? null);
                      setRefusedCode('PACK_SOLD');
                    } else {
                      setConfirming(null);
                      setError(result.message ?? 'That did not go through. Nothing changed.');
                    }
                  });
                }}
              />
            </li>
          );
        })}
      </ul>
    );
  }

  /** The list on screen, grouped by service under *By type*, one ranked grid otherwise. */
  function listed() {
    if (sort !== 'type') return cards(sorted(shown, sort));
    return SERVICES.map((s) => {
      const group = shown.filter((r) => r.service === s.id);
      if (group.length === 0) return null;
      return (
        <section className="pkx-g" key={s.id} aria-label={s.label}>
          <h3 className="pkx-g__t">
            <i className={`pkx-dot pkx-svc--${s.id}`} aria-hidden="true" />
            {s.label}
            <span className="pkx-g__n">{s.note.split(' — ')[0]} · {group.length} pack{group.length === 1 ? '' : 's'}</span>
          </h3>
          {cards(group)}
        </section>
      );
    });
  }

  const retired = view.retired.filter((r) => r.owner === (mine ? 'trainer' : 'gym'));
  const gymTitle = gym ?? 'At a gym';
  /* The one way in adds to the list on screen. The panel still asks *who sells it* first, pre-answered, so the owner
     is an answer the trainer can see and change — never a side effect of which button they happened to press. */
  const addHere = () => open(mine || !gym ? 'trainer' : 'gym', null);
  const canAdd = mine || gym !== null;
  const best = stats.best;
  /* The first bigger-pack-no-cheaper flag on the trainer's own list, for the phone's banner. */
  const firstFlag = mine ? view.selling.map((r) => [r, flags.get(r.id)] as const).find(([, f]) => f) : undefined;

  return (
    <>
      <BizHeader
        title="Packages"
        /* The counts are the strip's and the switch's, not the subtitle's: this line says what the page is FOR. */
        subtitle="What you sell, and what each session earns you"
        showPeriod={false}
        className="pkx-ph"
        primary={
          <span className="pkx__tools">
            {/* THE TWO LISTS AS A SLIDER (4 Dec 2026, the reference): one track, a thumb that moves to the list on screen.
                A radio group, so the arrow keys move it too. */}
            <div
              className="pkx-slide"
              role="radiogroup"
              aria-label="Which price list"
              data-on={mine ? 'mine' : 'gym'}
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const toGym = e.key === 'End' || (e.key !== 'Home' && mine);
                showList(toGym ? 'gym' : 'mine');
                (e.currentTarget.querySelectorAll('button')[toGym ? 1 : 0] as HTMLButtonElement).focus();
              }}
            >
              <i className="pkx-slide__thumb" aria-hidden="true" />
              <button type="button" role="radio" aria-checked={mine} tabIndex={mine ? 0 : -1} onClick={() => showList('mine')}>
                <span className="pkx-slide__l">Your packs</span> <span className="pkx-slide__c">{view.selling.length}</span>
              </button>
              <button type="button" role="radio" aria-checked={!mine} tabIndex={mine ? -1 : 0} onClick={() => showList('gym')} title={gymTitle}>
                <span className="pkx-slide__l">{gymTitle}</span>
                {(gym || view.gymSelling.length > 0) && <> <span className="pkx-slide__c">{view.gymSelling.length}</span></>}
              </button>
            </div>
            {canAdd && (
              <Button variant="primary" className="pkx__new" onClick={addHere}>
                <span aria-hidden="true">+</span> {mine ? 'New pack' : 'New gym pack'}
              </Button>
            )}
          </span>
        }
      />

      <div className="body">
        {intro}

        {/* THE PHONE'S TWO LISTS, as tabs under the bar: the header that holds the switch at a desk is hidden there. */}
        <div className="pkx-ptabs" role="tablist" aria-label="Which price list">
          <button type="button" role="tab" aria-selected={mine} onClick={() => showList('mine')}>
            Your packs <span>{view.selling.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={!mine} onClick={() => showList('gym')}>
            <span className="pkx-ptabs__n">{gymTitle}</span>{(gym || view.gymSelling.length > 0) && <span>{view.gymSelling.length}</span>}
          </button>
        </div>

        <section className="pkx-stats" aria-label="Your price list in numbers">
          <div className="pkx-stats__c">
            <p className="bov-fig__k">Clients on a pack</p>
            <p className="pkx-stats__v">{stats.onPack}</p>
            <p className="bov-fig__d">
              {stats.onPack === 0 ? 'Nobody has a pack running' : `Across ${stats.acrossPacks} pack${stats.acrossPacks === 1 ? '' : 's'}`}
            </p>
          </div>
          <div className="pkx-stats__c">
            <p className="bov-fig__k">Packs sold</p>
            <p className="pkx-stats__v">{stats.sold}</p>
            <p className="bov-fig__d">All time</p>
          </div>
          <div className="pkx-stats__c">
            <p className="bov-fig__k">Best seller</p>
            <p className="pkx-stats__v pkx-stats__v--name" title={best?.name}>{best ? best.name : '—'}</p>
            <p className="bov-fig__d">
              {best
                ? <>{best.sold} sold{best.perSession != null ? <> · {rupees(best.perSession)} a session</> : null}</>
                : 'Nothing sold yet'}
            </p>
          </div>
          <div className={`pkx-stats__c${stats.renewalsDue > 0 ? ' pkx-stats__c--warn' : ''}`}>
            <p className="bov-fig__k">Renewals due</p>
            <p className="pkx-stats__v">{stats.renewalsDue}</p>
            <p className="bov-fig__d">
              {[
                stats.renewalValue !== null ? `${rupees(stats.renewalValue)} if all renew` : stats.renewalsDue === 0 ? 'No pack is running out' : null,
              ].filter(Boolean).join(' · ')}
              {stats.neverSold > 0 && (
                <span className="pkx-dsk">
                  {stats.renewalValue !== null || stats.renewalsDue === 0 ? ' · ' : ''}
                  {stats.neverSold} pack{stats.neverSold === 1 ? '' : 's'} never sold
                </span>
              )}
            </p>
          </div>
        </section>

        {/* THE PER-SESSION CHECK, AS THE PHONE'S BANNER — the same words as *What a session costs*, which a phone
            would otherwise reach only after every card. *See every price* opens that card here. */}
        {firstFlag && (
          <div className="pkx-pnote">
            <p>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3.5 2.5 20h19L12 3.5Z"/><path d="M12 10v4.5"/><path d="M12 17.5h.01"/>
              </svg>
              <span>
                {firstFlag[0].name} costs no less per session than a smaller pack. Try {rupees(firstFlag[1]!.suggestPrice)}{' '}
                ({rupees(firstFlag[1]!.suggestPer)} a session) so buying up saves money.{' '}
                <button type="button" className="pkx-pnote__more" aria-expanded={costsOpen} onClick={() => setCostsOpen(!costsOpen)}>
                  {costsOpen ? 'Hide prices' : 'See every price'}
                </button>
              </span>
            </p>
            {costsOpen && <SessionCosts rows={view.selling} flags={flags} bare />}
          </div>
        )}

        {(notice || error) && (
          <p className={error ? 'msg msg--err' : 'msg msg--ok'} style={{ margin: '14px 0 0' }} role="status">
            <span>
              {error ?? notice}
              {error && refusedCode === 'GYM_PACK_NEEDS_GYM' && (
                <> Set the gym up on <Link href="/business/gym">Gym share</Link>.</>
              )}
            </span>
          </p>
        )}

        <div className="pkx">
          <div className="pkx__main">
            {rows.length > 0 && (
              <div className="pkx-bar">
                <div className="pkx-chips2" role="group" aria-label="Show packs for">
                  <button type="button" className="pkx-fc" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
                    All <span>{rows.length}</span>
                  </button>
                  {SERVICES.map((s) => {
                    const n = rows.filter((r) => r.service === s.id).length;
                    if (n === 0) return null;
                    return (
                      <button key={s.id} type="button" className="pkx-fc" aria-pressed={filter === s.id} onClick={() => setFilter(filter === s.id ? 'all' : s.id)}>
                        <i className={`pkx-dot pkx-svc--${s.id}`} aria-hidden="true" />
                        {s.label} <span>{n}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="pkx-sort">
                  <span className="pkx-sort__k" aria-hidden="true">Sort</span>
                  <SegmentGroup label="Sort packs" mode="single">
                    <SegmentButton mode="single" pressed={sort === 'type'} onClick={() => setSort('type')}>By type</SegmentButton>
                    <SegmentButton mode="single" pressed={sort === 'sold'} onClick={() => setSort('sold')}>Most sold</SegmentButton>
                    <SegmentButton mode="single" pressed={sort === 'per'} onClick={() => setSort('per')}>Per session</SegmentButton>
                  </SegmentGroup>
                </div>
              </div>
            )}

            {mine ? (
              view.selling.length === 0 ? (
                <Card>
                  <Card.Body>
                    <EmptyState
                      kind="first-run"
                      title="No packs of your own yet"
                      body="Add what you charge. Adding a client offers exactly these."
                      action={
                        <div className="pkx-presets" role="group" aria-label="Start from">
                          {PRESETS.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className="pkx-preset"
                              onClick={() => open('trainer', null, p.terms)}
                            >
                              <b>{p.title}</b>
                              <span>{p.note}</span>
                            </button>
                          ))}
                        </div>
                      }
                    />
                  </Card.Body>
                </Card>
              ) : listed()
            ) : (
              <>
                {/* THE GYM IS SET ON GYM SHARE (4 Dec 2026): one place for it, beside its pay terms. Here it heads the list. */}
                {gym ? (
                  <div className="pkx-gymhd">
                    <p className="pkx-lead">
                      <b>{gym}</b>’s counter prices. The gym collects; you state only your share.
                    </p>
                    <Button variant="ghost" size="sm" href="/business/gym">Change on Gym share</Button>
                  </div>
                ) : (
                  <Card className="pkx-gymcard">
                    <Card.Body>
                      <h3 className="pkx-gymcard__t">Do you also coach at a gym?</h3>
                      <p className="small" style={{ color: 'var(--tx-ink-3)', margin: '2px 0 12px' }}>
                        Set it up on Gym share, then add what its counter charges here. When a client pays the gym, you pick its
                        pack and your share is worked out.
                      </p>
                      <Button variant="secondary" size="sm" href="/business/gym">Set up Gym share</Button>
                    </Card.Body>
                  </Card>
                )}

                {gym && (view.gymSelling.length === 0 ? (
                  <div className="pkx-g__e">
                    Nothing from {gym} yet. Add what their counter charges, and you can pick it when a client pays the gym instead of you.
                    <span><Button variant="secondary" size="sm" onClick={addHere}>Add a gym pack</Button></span>
                  </div>
                ) : listed())}

                {/* Gym packs on file with no gym named: still the trainer's to see and fix. */}
                {!gym && view.gymSelling.length > 0 && (
                  <section className="pkx-g mt4" aria-label="Gym packs">
                    <p className="pkx-lead">Already on file from a gym. Set the gym up on Gym share to add more.</p>
                    {listed()}
                  </section>
                )}
              </>
            )}

            {retired.length > 0 && (
              <section className="pkx-g pkx-ret">
                <button
                  type="button"
                  className="pkx-ret__t"
                  aria-expanded={showRetired}
                  onClick={() => setShowRetired(!showRetired)}
                >
                  Retired <span className="pkx-g__c">{retired.length}</span>
                  <span className="pkx-ret__c" aria-hidden="true">{showRetired ? '–' : '+'}</span>
                </button>
                {showRetired && (
                  <Card flush className="mt4">
                    <div className="tblwrap">
                      <Table caption="Retired packs, no longer on sale">
                        {retired.map((row) => (
                          <Row
                            key={row.id}
                            style={{ color: 'var(--tx-ink-3)' }}
                            cells={[
                              { key: 'pack', content: <b style={{ color: 'var(--tx-ink-2)' }}>{row.name}</b> },
                              { key: 'price', content: rupees(row.amount), numeric: true },
                              {
                                key: 'note',
                                className: 'small',
                                content: row.clients > 0
                                  ? `${row.clients} still on it — no longer offered`
                                  : 'No longer offered',
                              },
                              {
                                key: 'act',
                                style: { textAlign: 'right' },
                                content: (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    disabled={pending}
                                    onClick={() => run(() => setPackStatus(row.id, 'active'), `${row.name} is back on the list.`)}
                                  >
                                    Bring back
                                  </Button>
                                ),
                              },
                            ]}
                          />
                        ))}
                      </Table>
                    </div>
                  </Card>
                )}
              </section>
            )}
          </div>

          <aside className="pkx__side">
            {mine && <SessionCosts rows={view.selling} flags={flags} />}
            <EndingSoon ending={view.ending} now={data.now} />
            <EarnsMost rows={earnings(all)} />
          </aside>
        </div>
      </div>

      {/* The phone's way in, pinned: the list is a scroller and a button at its top is gone after the first swipe.
          Hidden at a desk, where the header's button is in reach. */}
      <div className="pkx__bar">
        {canAdd && <Button variant="secondary" onClick={addHere}><span aria-hidden="true">+</span> {mine ? 'New pack' : 'New gym pack'}</Button>}
      </div>

      {editing && (
        <PackPanel
          key={editing.pack?.id ?? 'new'}
          gymName={gym}
          startOwner={editing.owner}
          seed={editing.pack ? editing.pack.source : null}
          preset={editing.preset}
          pending={pending}
          error={formError}
          hasJoinPage={joinIds !== null}
          onJoinPage={!!(editing.pack && joinIds?.has(editing.pack.id))}
          onSubmit={submit}
          onClose={close}
        />
      )}
    </>
  );
}
