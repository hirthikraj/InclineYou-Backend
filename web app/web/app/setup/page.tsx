import { Preflight } from '@/components/setup/Preflight';
import { SetupIntro } from '@/components/setup/SetupIntro';
import { SetupShell } from '@/components/setup/SetupShell';
import { requireSetup } from '@/lib/setup/guard';
import { hasProgress } from '@/lib/setup/steps';

export const metadata = { title: 'Setting up · InclineYou' };

/**
 * Frames 4a and 4b · `/setup`.
 *
 * Also where `/setup/` with no step lands. The body is one client island because
 * "Finish the rest later" writes; everything around it — the rail, the answers
 * it carries, which of the two bodies to draw — is decided on the server, from
 * the profile, before a byte reaches the browser.
 */
export default async function SetupPage() {
  const state = await requireSetup();
  // Nothing answered yet: the intro, a page of its own. Part-way through: the resume body beside the rail (5 Dec 2026).
  if (!hasProgress(state)) return <SetupIntro state={state} />;
  return (
    <SetupShell current={null} state={state}>
      <Preflight state={state} />
    </SetupShell>
  );
}
