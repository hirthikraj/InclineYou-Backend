import Link from 'next/link';
import { redirect } from 'next/navigation';

import { AuthShell } from '@/components/auth/AuthShell';
import { JoinPage } from '@/components/join/JoinPage';
import { readClaims } from '@/lib/auth/claims';
import { getToken, getTokenRole } from '@/lib/auth/session';
import { getJoinCard, getJoinPage } from '@/lib/join/api';
import { api } from '@/lib/http/client';
import type { JoinLinkWire } from '@/lib/join/types';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Your page · InclineYou', robots: { index: false, follow: false } };

/**
 * "OPEN MY PAGE" (5 Dec 2026) — the trainer's own join page, exactly as `/join/{slug}` draws it, with the owner bar and the
 * dashed tips only they see. Outside the app shell on purpose: it is a preview of a page with no app around it.
 *
 * The page is read through the same public route a stranger's browser uses (jn-a1), so what is drawn is what is served.
 * A page that is switched off answers closed to everybody, the trainer included, so that case is said in words with
 * the way to turn it on, rather than previewed.
 */
export default async function Page() {
  const claims = readClaims(await getToken(), await getTokenRole());
  if (!claims) redirect('/sign-in');
  if (claims.role !== 'trainer') redirect('/sign-in');

  const join = await getJoinPage();
  if (!join?.exists) redirect('/clients/join-link');
  const slug = join.url.replace(/\/+$/, '').split('/').pop() ?? '';
  const [card, link] = await Promise.all([getJoinCard(slug), api<JoinLinkWire>('/v1/join-link').catch(() => null)]);

  if (card?.state !== 'open') {
    return (
      <AuthShell eyebrow="Your page" lead="Switched off." quote="The plan, the sets and the payments — in one place both of you can see.">
        <h2 className="stp__hd" style={{ fontSize: 26 }}>{card === null ? 'We couldn’t open your page just now' : 'Your page isn’t taking new clients'}</h2>
        <p className="stp__sub" style={{ marginTop: 8 }}>
          {card === null
            ? 'Reload in a moment.'
            : 'Anyone who opens your link reads that it isn’t taking new clients. Turn it on in Clients → Join link to see it as they would.'}
        </p>
        <p className="inv-aside">
          <Link href="/clients/join-link">Open Join link</Link> · <Link href="/settings/profile">Back to your profile</Link>
        </p>
      </AuthShell>
    );
  }

  return <JoinPage card={card} slug={slug} url={join.url} owner={{ url: join.url, showPrices: link?.showPrices !== false }} />;
}
