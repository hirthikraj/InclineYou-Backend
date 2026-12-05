import type { Metadata } from 'next';
import { headers } from 'next/headers';

import { AuthShell } from '@/components/auth/AuthShell';
import { JoinPage } from '@/components/join/JoinPage';
import { JoinView } from '@/components/join/JoinView';
import { getJoinCard } from '@/lib/join/api';

/**
 * `/join/{slug}` — a trainer's public join page (api-contract 1.2, jn-a1…jn-a3; V45).
 *
 * The one page in the product meant to be found by people who are not on it yet: it lives in an Instagram bio and on a QR code.
 * It shows who is asking before it asks for anything, and all it can make is a REQUEST — the trainer decides. No referrer to
 * anything it links to, like the invite page; unlike the invite it may be indexed, because it is the trainer's shop window.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const card = await getJoinCard(slug);
  if (card?.state === 'open') {
    return {
      title: `Train with ${card.trainer.name} · InclineYou`,
      description: card.welcomeLine ?? card.trainer.headline ?? `Ask ${card.trainer.name} to be your trainer.`,
      referrer: 'no-referrer',
    };
  }
  return { title: 'Join · InclineYou', robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

export const dynamic = 'force-dynamic';

/**
 * The open page is the redesigned `JoinPage` (5 Dec 2026), full width and outside the sign-in shell, because it is the
 * trainer's shop window rather than a step of a flow. Closed and unreachable stay in the shell: there is nothing to show.
 */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const card = await getJoinCard(slug);
  if (card?.state === 'open') {
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
    const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
    return <JoinPage card={card} slug={slug.toLowerCase()} url={`${proto}://${host}/join/${slug.toLowerCase()}`} />;
  }
  return (
    <AuthShell eyebrow="Join" lead="About this page." quote="The plan, the sets and the payments — in one place both of you can see.">
      <div className="jn-page">
        <JoinView card={card} slug={slug.toLowerCase()} />
      </div>
    </AuthShell>
  );
}
