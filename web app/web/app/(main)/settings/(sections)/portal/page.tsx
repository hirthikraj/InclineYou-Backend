import { PortalPanel, type PortalReach } from '@/components/settings/PortalPanel';
import { getClients } from '@/lib/clients/api';
import { getPortalSettings } from '@/lib/settings/portal-api';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Client portal · Settings · InclineYou' };

/**
 * THE CLIENT PORTAL SETTINGS — what clients see and may do on it (api-contract 1.2, tr-a10; V63's rules, 5 Dec 2026).
 *
 * Two requests: `GET /v1/trainers/me`, which carries the `clientPortal` block, and the roster, for the head's *how many are on it*
 * and the preview's first name. It draws no bar, title or back link; it is a tab, and `(sections)/layout.tsx` owns all three.
 */
export default async function Page() {
  const [settings, clients] = await Promise.all([getPortalSettings(), getClients().catch(() => null)]);

  let reach: PortalReach | null = null;
  if (clients) {
    // Coached clients: not archived, not deleted (an erased row has no name), not a prospect still deciding.
    const coached = clients.filter((c) => c.name && c.status !== 'archived' && c.status !== 'prospect' && c.archivedAt == null);
    const on = coached.filter((c) => c.portal?.state === 'accepted');
    // The one who opened it last is the likeliest face for "what they see"; only a first name is drawn.
    const latest = [...on].sort((a, b) => (b.portal.lastSeenAt ?? 0) - (a.portal.lastSeenAt ?? 0))[0];
    reach = { on: on.length, of: coached.length, firstName: latest?.name?.trim().split(/\s+/)[0] ?? null };
  }

  return (
    <div className="body">
      <PortalPanel initial={settings} reach={reach} />
    </div>
  );
}
