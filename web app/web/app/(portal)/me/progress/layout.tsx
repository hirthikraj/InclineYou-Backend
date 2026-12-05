import { ProgressTabs } from '@/components/portal/ProgressTabs';
import { TopBar } from '@/components/shell/TopBar';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { getPortalMe } from '@/lib/portal/me';

/**
 * The Progress section's frame: a title and its tabs. Each tab makes its own read; the frame reads only `/v1/portal/me`, which
 * the shell has already made this request (`cache()`d), for one fact: whether the trainer shows strength and consistency (V63).
 * Off, *Summary* and *Exercises* are not drawn — History and Assessments stay, because a sent assessment must stay reachable.
 */
export default async function ProgressLayout({ children }: { children: React.ReactNode }) {
  const strength = await getPortalMe().then((me) => me.rules?.progress !== false, () => true);
  return (
    <>
      <TopBar crumb="Progress" />
      <main className="main" id="main-content">
        {/* ONE TITLE ON A PHONE (22 Nov 2026): the bar already says the screen's name, so the <h1> stands down below the
            shell's line (`.ph--named`, the trainer half's rule — hidden, not dropped: it is the document's heading and the
            bar's title is aria-hidden). And one NAME: the bottom bar says this word too, so the heading does as well. */}
        <PageHeader className="ph--portal ph--named" title="Progress">
          <ProgressTabs strength={strength} />
        </PageHeader>
        {children}
      </main>
    </>
  );
}
