'use client';

import Link from 'next/link';

import { Card } from '@/web-components/ui/Card';

/**
 * THIS ACCOUNT — three figures and the way to the profile, from the 5 Dec 2026 reference.
 *
 * Each figure is one the product already holds, and a figure it could not read is left out rather than drawn as 0:
 * - **clients** — the roster count the delete confirmation uses;
 * - **sessions coached** — delivered sessions the trainer ran (`trainer_coached_counts()`, the Experience tab's
 *   figure). The reference says *sessions logged*; a client's own self-run workout is not the trainer's, so it is not
 *   counted and the label says *coached*;
 * - **with InclineYou since** — the month setup was finished.
 *
 * The number this account signs in with used to be the first line here; it now sits on *Signing in*, beside the button
 * that changes it, as the reference draws it.
 */
export function AccountAside({
  clientCount,
  sessions,
  since,
  done,
  total,
}: {
  clientCount: number | null;
  sessions: number | null;
  /** Epoch ms setup was finished. */
  since: number | null;
  done: number | null;
  total: number | null;
}) {
  const figures: { v: string; k: string }[] = [];
  if (clientCount !== null) figures.push({ v: clientCount.toLocaleString('en-IN'), k: clientCount === 1 ? 'client' : 'clients' });
  if (sessions !== null) figures.push({ v: sessions.toLocaleString('en-IN'), k: sessions === 1 ? 'session coached' : 'sessions coached' });
  if (since !== null) {
    figures.push({
      v: new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(since)),
      k: 'on InclineYou since',
    });
  }

  return (
    <Card title="This account">
      {figures.length > 0 && (
        <dl className="acx-figs">
          {figures.map((f) => (
            <div key={f.k} className="acx-figs__c">
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      )}

      <Link href="/settings/profile" className="acx-link">
        <span>
          <b>
            Your profile{done !== null && total !== null ? <> · {done} of {total} done</> : null}
          </b>
          <i>What a client reads before they accept an invite.</i>
        </span>
        <span aria-hidden="true">→</span>
      </Link>
      {/* Which release this is (`package.json`, via next.config). When a trainer reports a problem, this is the first
          thing to ask; RELEASES.md says what each version contains. */}
      {process.env.NEXT_PUBLIC_APP_VERSION ? (
        <p className="acx-ver">
          App version <span className="mono">v{process.env.NEXT_PUBLIC_APP_VERSION}</span>
        </p>
      ) : null}
    </Card>
  );
}
