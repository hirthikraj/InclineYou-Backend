
import { CollapsingHeader } from '@/components/profile/CollapsingHeader';
import { ProfileAside } from '@/components/settings/ProfileAside';
import { ProfileDraftProvider } from '@/components/settings/ProfileDraft';
import { ProfileTabs } from '@/components/settings/ProfileTabs';
import { SettingsBar } from '@/components/settings/SettingsBar';
import { Chevron } from '@/components/shell/Icons';
import { getClients } from '@/lib/clients/api';
import { getJoinPage } from '@/lib/join/api';
import { getIdentity } from '@/lib/profile/api';
import { sectionsOf } from '@/lib/profile/completeness';
import { ExternalLink } from '@/components/shell/Icons';
import { Button } from '@/web-components/ui/Button';
import { Sidecar } from '@/web-components/ui/Sidecar';

export const dynamic = 'force-dynamic';

/**
 * The chrome every profile tab shares — the bar, the back link, the title, the
 * strip, **the scroller and the preview beside it**.
 *
 * It is a LAYOUT rather than a component every page calls, so the header and
 * the tab strip are not re-mounted when the tab changes: React keeps a layout
 * across a navigation between its children, so the strip does not flash and a
 * keyboard user does not lose their place in it.
 *
 * ── THE PREVIEW IS THE LAYOUT'S NOW, AND SO IS `.body` ──────────────────────
 *
 * Two changes, and the second follows from the first.
 *
 * The card *How clients see you* used to live inside the identity form, which
 * put it inside ONE of the seven tabs — the six that also feed it could not
 * see it, and on the tab that could it was the first thing to scroll away.
 * MEASURED at 1536×695 before the move: a 560px column of fields in a 1409px
 * content area (849px of empty canvas), 1046px of content in a 510px window,
 * and the card gone by the time the bio was being typed. It is a layout
 * concern — it is about the profile, not about any tab of it — so it is drawn
 * here, fed by `ProfileDraftProvider`, and sticky.
 *
 * Which means `.body` has to be here too. It is the scrollport, and a sticky
 * aside cannot stick inside a scroller that a sibling page owns: each of the
 * seven pages used to render its own `<div className="body">`, so the sidecar
 * would have been seven sidecars, each only as tall as its own tab. The pages
 * render their panel and nothing else now.
 *
 * `.main` owns `grid-area:main` and `.body` owns none, which is why this is
 * `.main` wrapping a `.body` — the settings index carries the whole story of
 * what happens when that is the other way round.
 *
 * ── AND IT READS THE PROFILE, WHICH THE PAGE ALSO READS ─────────────────────
 *
 * One request, not two: `getIdentity` is `cache()`d, so the layout and the page
 * under it share the same `/v1/trainers/me` within one render. That is the
 * whole reason the memo was added — before it, putting the card up here would
 * have doubled every profile page's wire cost to draw something the page had
 * already fetched.
 */
export default async function ProfileLayout({ children }: { children: React.ReactNode }) {
  const [identity, join, clients] = await Promise.all([getIdentity(), getJoinPage(), getClients().catch(() => null)]);
  /* The Specialities tab's "What your clients came for": the goals of clients still on the books, nothing else. */
  const clientGoals = clients
    ? clients.filter((c) => c.status !== 'archived' && c.name && c.goal?.trim()).map((c) => c.goal as string)
    : null;
  const sections = sectionsOf(identity);
  const done = sections.filter((s) => s.filled).length;
  const filled = Object.fromEntries(sections.map((s) => [s.key, s.filled]));

  return (
    <>
      <SettingsBar crumb="Settings / Your profile" />

      <main className="main" id="main-content">
        <CollapsingHeader className="ph ph--named pfx-hd">
          {/* The way back is on the title's row, not a row of its own: a 28px button plus its margin was 38px above the
              title, which with a subtitle and seven tabs put the first field ~180px down the page. */}
          <div className="ph__row">
            <div className="ph__id">
              <h1 className="ph__t">Your profile</h1>
              <p className="ph__sub">What clients see when you invite them or share your link.</p>
            </div>
            <div className="ph__acts pfx-acts">
              {/* How many of the seven sections have an answer — the same reading as the dots on the tabs. */}
              <span className="pfx-done" role="img" aria-label={`${done} of ${sections.length} sections done`}>
                <svg viewBox="0 0 36 36" width="22" height="22" aria-hidden="true">
                  <circle cx="18" cy="18" r="15" className="pfx-done__track" />
                  <circle cx="18" cy="18" r="15" className="pfx-done__arc"
                    strokeDasharray={`${(done / sections.length) * 94.25} 94.25`} />
                </svg>
                <span aria-hidden="true"><b>{done} of {sections.length}</b> sections done</span>
              </span>
              {join?.exists && (
                <Button href="/my-page" variant="secondary" size="sm" icon={<ExternalLink size={14} />}>
                  Open my page
                </Button>
              )}
              <Button
                href="/settings"
                variant="ghost"
                size="sm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <span style={{ display: 'inline-flex', transform: 'rotate(180deg)' }}>
                  <Chevron size={14} />
                </span>
                Settings
              </Button>
            </div>
          </div>

          <ProfileTabs filled={filled} />
        </CollapsingHeader>

        <ProfileDraftProvider initial={identity}>
          <div className="body">
            <Sidecar className="pfx" aside={<ProfileAside join={join} clientGoals={clientGoals} />} asideLabel="How clients see you">
              {children}
            </Sidecar>
          </div>
        </ProfileDraftProvider>
      </main>
    </>
  );
}
