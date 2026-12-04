'use client';

import type { PackRow, PerSessionFlag } from '@/lib/packs/compute';
import { periodLabel } from '@/lib/packs/vocab';
import { rupees } from '@/lib/today/time';
import { Button } from '@/web-components/ui/Button';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { Switch } from '@/web-components/ui/Switch';
import { usePhone } from '@/lib/ui/phone';

/**
 * ONE PACK, AS A CARD — redrawn from the reference (4 Dec 2026).
 *
 * A pack is read as a SENTENCE (*12 sessions, use within 60 days*), a price and what that comes to a session — three
 * things of three sizes, which is why it is a card and not a table row. The reference added four things, each of them
 * a fact the list already held:
 *
 *   · **a service colour** on the card's top edge, the same colour as its group's dot, the filter chip and its bar in
 *     *What a session costs* — so a card met in *Most sold* order still says where it is delivered;
 *   · **Best seller** on the one pack on sale that has sold most (none while nothing has sold);
 *   · **the per-session flag** — a bigger pack that costs no less a session than the next smaller one of its service,
 *     in words on the card it is about (`perSessionFlags`). Advice, in the warning tone, never red;
 *   · **a sales bar**: what this pack has sold against the best seller's count, so the list reads as a ranking at a
 *     glance. *On it now* is the server's count of people running one.
 *
 * And **On join page**, a real switch: it adds the pack to (or takes it off) the plans the join page offers, through
 * `setPackOnJoinPage`. It is drawn only on the trainer's own packs (a join is an independent client, so a gym's
 * counter price can never be on it) and only when a join page exists — a switch with no page behind it would save
 * nothing.
 *
 * *Edit* and a ⋯ stay the only buttons. Reordering is in the ⋯ and only under *By type*, the one order that is the
 * stored order; removing still confirms INSIDE the card, because the answer depends on whether the pack was ever sold.
 */
export function PackCard({
  row,
  first,
  last,
  canMove,
  best,
  flag,
  reach,
  join,
  confirming,
  sold,
  pending,
  gym,
  onEdit,
  onMove,
  onAskRemove,
  onCancelRemove,
  onRetire,
  onDelete,
}: {
  row: PackRow;
  first: boolean;
  last: boolean;
  /** Only in the stored order: moving a card in *Most sold* would move it somewhere the trainer cannot see. */
  canMove: boolean;
  best: boolean;
  flag?: PerSessionFlag;
  /** Sold against the most any pack on this list has sold, 0–1. */
  reach: number;
  /** The join page switch; null when it is not drawn. */
  join: { on: boolean; busy: boolean; onToggle: (on: boolean) => void } | null;
  confirming: boolean;
  /** The server said it was sold after all: Delete is withdrawn. */
  sold: boolean;
  pending: boolean;
  gym: string | null;
  onEdit: () => void;
  onMove: (dir: -1 | 1) => void;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onRetire: () => void;
  onDelete: () => void;
}) {
  const theirs = row.owner === 'gym';
  const programming = row.service === 'programming';

  const terms = row.basis === 'sessions'
    ? `${row.sessions} ${row.sessions === 1 ? 'session' : 'sessions'}${row.validityDays != null ? ` · use within ${row.validityDays} days` : ' · no expiry'}`
    : programming
      ? `A training plan for ${periodLabel(row.validityDays ?? 30)}, no sessions`
      : `Unlimited sessions for ${periodLabel(row.validityDays ?? 30)}`;

  /* What the figure comes to: a session, or on a period pack the month — what a trainer compares between packs. */
  const months = row.validityDays != null && row.validityDays % 30 === 0 ? row.validityDays / 30 : null;
  const monthly = months ? Math.round(row.amount / months) : null;
  /* A phone keeps the figure and drops the gloss: the price column there is a narrow right-hand one. */
  const per = row.perSession != null
    ? <>{rupees(row.perSession)} a session{theirs ? ' to you' : ''}</>
    : row.basis === 'period' && monthly !== null
      ? <>{rupees(monthly)} a month{programming ? null : <span className="pkx-dsk">, as often as they like</span>}</>
      : null;

  const wasSold = row.sold > 0 || sold;

  /* The heading already names the gym, so a gym pack named *12 sessions · Iron Temple* says it twice and wraps. Drops
     a trailing ` · X` where X is the gym's name or the start of it. Display only: the stored name is untouched. */
  const tail = row.name.match(/ · ([^·]+)$/)?.[1]?.trim();
  const shownName = theirs && gym && tail && gym.toLowerCase().startsWith(tail.toLowerCase())
    ? row.name.slice(0, row.name.lastIndexOf(' · '))
    : row.name;

  /* A phone's card has no room for *Edit* beside the switch, so it leads the ⋯ (the reference, 4 Dec 2026). */
  const phone = usePhone();
  const menu = [
    ...(phone ? [{ label: 'Edit', onSelect: onEdit }] : []),
    ...(canMove
      ? [
          { label: 'Move earlier', onSelect: () => onMove(-1), disabled: pending || first },
          { label: 'Move later', onSelect: () => onMove(1), disabled: pending || last },
        ]
      : []),
    { label: 'Remove…', onSelect: onAskRemove, danger: true, disabled: pending },
  ];

  return (
    <article className={`pkx-c pkx-c--${row.service}${best ? ' is-best' : ''}${flag ? ' is-flag' : ''}`} data-theirs={theirs || undefined}>
      <header className="pkx-c__hd">
        <h3 className="pkx-c__n">{shownName}</h3>
        {best && <span className="pkx-c__best pkx-dsk">Best seller</span>}
      </header>
      <p className="pkx-c__t">{terms}</p>

      <p className="pkx-c__p">
        <span className="pkx-c__amt">{rupees(row.amount)}</span>
        {per && <span className="pkx-c__per">{per}</span>}
      </p>

      {row.split && (
        <dl className="pkx-c__s">
          <div><dt>You keep · {row.split.trainerLabel}</dt><dd>{rupees(row.split.trainer)}</dd></div>
          <div><dt>Gym keeps</dt><dd>{rupees(row.split.gym)}</dd></div>
        </dl>
      )}

      {flag && (
        <p className="pkx-c__flag">
          {flag.same
            ? <>Same per session as {flag.smaller.name}. Nothing rewards buying the bigger pack.</>
            : <>More a session than {flag.smaller.name} ({rupees(flag.smaller.perSession as number)}). Buying the bigger pack costs the client more.</>}
        </p>
      )}

      <div className="pkx-c__use">
        <span><b>{row.clients}</b> on it<span className="pkx-dsk"> now</span></span>
        <span className="pkx-c__sold"><span className="pkx-mob" aria-hidden="true">&nbsp;·&nbsp;</span>{row.sold > 0 ? `${row.sold} sold` : 'Not sold yet'}</span>
        <i className="pkx-c__bar" aria-hidden="true"><i style={{ width: `${Math.round(reach * 100)}%` }} /></i>
        {best && <span className="pkx-c__best pkx-mob">Best seller</span>}
      </div>

      {confirming ? (
        <div className="pkx-c__ask" role="group" aria-label={`Remove ${row.name}`}>
          <p>
            {wasSold
              ? `Sold ${row.sold} time${row.sold === 1 ? '' : 's'}; ${row.clients} on it keep${row.clients === 1 ? 's' : ''} what they bought.`
              : 'Never sold, so it can be removed for good.'}
          </p>
          <div className="pkx-c__acts">
            {/* Never sold: deleting is what *Remove* meant, so it leads and reads as the destructive act it is. Sold:
                retiring is the only way off the list. */}
            {wasSold
              ? <Button variant="secondary" size="sm" disabled={pending} onClick={onRetire}>Retire it</Button>
              : <Button variant="danger" size="sm" disabled={pending} onClick={onDelete}>Delete it</Button>}
            {!wasSold && <Button variant="ghost" size="sm" disabled={pending} onClick={onRetire}>Retire instead</Button>}
            <Button variant="ghost" size="sm" onClick={onCancelRemove}>Keep it</Button>
          </div>
        </div>
      ) : (
        <footer className="pkx-c__ft">
          {join ? (
            /* A `<label>` around the switch: the words are part of the target, and a button is labelable, so pressing
               *On join page* presses the switch. */
            <label className="pkx-c__join">
              <Switch
                checked={join.on}
                disabled={join.busy}
                onChange={join.onToggle}
                label={`${row.name} on your join page`}
              />
              <span aria-hidden="true">On join page</span>
            </label>
          ) : <span />}
          <span className="pkx-c__acts">
            {!phone && <Button variant="secondary" size="sm" onClick={onEdit} aria-label={`Edit ${row.name}`}>Edit</Button>}
            <RowMenu label={`More for ${row.name}`} items={menu} />
          </span>
        </footer>
      )}
    </article>
  );
}
