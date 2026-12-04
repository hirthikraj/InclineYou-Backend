'use client';

import Link from 'next/link';

import { NudgeButton } from '@/components/nudge/NudgeButton';
import type { EarnRow, EndingRow, PackRow, PerSessionFlag } from '@/lib/packs/compute';
import { rupees } from '@/lib/today/time';
import { Avatar } from '@/web-components/ui/Avatar';

/**
 * THE PRICE LIST'S RIGHT COLUMN, from the reference (4 Dec 2026). Three cards, each a reading of the list beside it:
 *
 *   · **What a session costs** — every session pack of the trainer's own, as a bar of its per-session price, so the
 *     rule *a bigger pack costs less a session* is visible rather than calculated. A bar that breaks it is drawn in the
 *     warning tone and the note says what to try (`perSessionFlags`). Only the trainer's own: a gym's counter prices
 *     are advice the trainer cannot act on.
 *   · **Ending soon** — packs with three sessions or fewer left (`PACK_ENDING_AT`), with *Remind* (the renewal message
 *     in the trainer's own WhatsApp; nothing sends by itself). A renewal is recorded on Payments, which the foot says.
 *   · **What earns you most** — packs sold × TODAY's price (the trainer's part, on a gym pack), all time. It is not a
 *     revenue report: a pack whose price changed is counted at the new one, and the subtitle says so in those words.
 */

export function SessionCosts({ rows, flags, bare = false }: {
  rows: PackRow[];
  flags: Map<string, PerSessionFlag>;
  /** Only the bars — the phone's banner opens them in place, and has already said the note. */
  bare?: boolean;
}) {
  const priced = rows.filter((r) => r.owner === 'trainer' && r.perSession != null && (r.sessions ?? 0) > 1);
  if (priced.length < 2) return null;
  const max = Math.max(...priced.map((r) => r.perSession as number));
  const first = priced.map((r) => [r, flags.get(r.id)] as const).find(([, f]) => f);

  const bars = (
    <ul className="pkx-cost">
      {priced.map((r) => (
        <li key={r.id} className={`pkx-cost__r pkx-svc--${r.service}${flags.has(r.id) ? ' is-flag' : ''}`}>
          <span className="pkx-cost__n">{r.name}</span>
          <b className="pkx-cost__v">{rupees(r.perSession as number)}</b>
          <i className="pkx-cost__bar" aria-hidden="true"><i style={{ width: `${Math.round(((r.perSession as number) / max) * 100)}%` }} /></i>
        </li>
      ))}
    </ul>
  );
  if (bare) return bars;

  return (
    <section className="bov-card pkx-side pkx-side--cost" aria-labelledby="pkx-cost-t">
      <div className="bov-card__hd">
        <div>
          <h2 className="bov-card__t" id="pkx-cost-t">What a session costs</h2>
          <p className="bov-card__sub">Bigger packs should cost less per session, or nobody buys up.</p>
        </div>
      </div>
      {bars}
      {first ? (
        <p className="pkx-side__note pkx-side__note--warn">
          {first[0].name} costs no less per session than a smaller pack. Try {rupees(first[1]!.suggestPrice)}{' '}
          ({rupees(first[1]!.suggestPer)} a session) so buying up saves money.
        </p>
      ) : (
        <p className="pkx-side__note">Every bigger pack costs less a session than the one below it, so buying up saves money.</p>
      )}
    </section>
  );
}

export function EndingSoon({ ending, now }: { ending: EndingRow[]; now: number }) {
  if (ending.length === 0) return null;
  const priced = ending.filter((e) => e.renewal);
  const total = priced.reduce((s, e) => s + (e.renewal?.amount ?? 0), 0);
  const names = new Set(priced.map((e) => e.renewal?.name));
  const one = priced.length === ending.length && names.size === 1 ? priced[0].renewal?.name : null;

  return (
    <section className="bov-card pkx-side" aria-labelledby="pkx-end-t">
      <div className="bov-card__hd">
        <div>
          <h2 className="bov-card__t" id="pkx-end-t">Ending soon <span className="pkx-side__c">· {ending.length}</span></h2>
          <p className="bov-card__sub">
            {priced.length === 0
              ? 'Three sessions or fewer left. Ask before the last one.'
              : one
                ? <>{rupees(total)} if they all renew their {one} pack.</>
                : <>{rupees(total)} if {priced.length === ending.length ? 'they all renew' : `the ${priced.length} on packs still on sale renew`} at today’s prices.</>}
          </p>
        </div>
      </div>
      <ul className="pkx-end">
        {ending.map((e) => (
          <li key={e.packageId} className="pkx-end__r">
            <Avatar name={e.name} id={e.clientId} size="sm" />
            <div className="pkx-end__who">
              <Link className="pkx-end__n" href={`/clients/${e.clientId}/payments`}>{e.name}</Link>
              <span className="pkx-end__s">
                {e.total && e.total <= 24 && (
                  <span className="pkx-pips" aria-hidden="true">
                    {Array.from({ length: e.total }, (_, i) => <i key={i} className={i >= e.total! - e.remaining ? 'is-left' : undefined} />)}
                  </span>
                )}
                <span>{e.total ? `${e.remaining} of ${e.total} left` : `${e.remaining} left`}</span>
              </span>
            </div>
            <NudgeButton clientId={e.clientId} clientName={e.name} template="renewal" now={now} label="Remind" />
          </li>
        ))}
      </ul>
      <p className="pkx-side__foot">
        <Link className="bov-link" href="/business/payments">Renewals are recorded in Payments ›</Link>
      </p>
    </section>
  );
}

/* Shades of the accent, by rank: the reference draws the earners as one family, darkest first. */
const SHADES = ['var(--pkx-e1)', 'var(--pkx-e2)', 'var(--pkx-e3)', 'var(--pkx-e4)', 'var(--pkx-e5)', 'var(--pkx-e6)'];

export function EarnsMost({ rows }: { rows: EarnRow[] }) {
  if (rows.length === 0) return null;
  const shown = rows.slice(0, SHADES.length - 1);
  const rest = rows.slice(SHADES.length - 1);
  const parts = rest.length
    ? [...shown, { key: 'rest', name: `${rest.length} more`, value: rest.reduce((s, e) => s + e.value, 0), share: rest.reduce((s, e) => s + e.share, 0) }]
    : shown;
  const list = parts.map((p) => ('row' in p ? { key: p.row.id, name: p.row.name, value: p.value, share: p.share } : p));
  const label = list.map((p) => `${p.name} ${Math.round(p.share * 100)}%`).join(', ');

  return (
    <section className="bov-card pkx-side" aria-labelledby="pkx-earn-t">
      <div className="bov-card__hd">
        <div>
          <h2 className="bov-card__t" id="pkx-earn-t">What earns you most</h2>
          <p className="bov-card__sub">Packs sold × today’s price, all time</p>
        </div>
      </div>
      <div className="pkx-earn">
        <div className="pkx-earn__bar" role="img" aria-label={label}>
          {list.map((p, i) => <i key={p.key} style={{ flexGrow: p.value, background: SHADES[i] }} />)}
        </div>
        <ul className="pkx-earn__key">
          {list.map((p, i) => (
            <li key={p.key}>
              <i style={{ background: SHADES[i] }} aria-hidden="true" />
              <span className="pkx-earn__n">{p.name}</span>
              <span className="pkx-earn__p">{Math.round(p.share * 100)}%</span>
              <b className="pkx-earn__v">{rupees(p.value)}</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
