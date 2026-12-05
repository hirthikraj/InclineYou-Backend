import { NameForm } from '@/components/setup/NameForm';
import { requireSetup } from '@/lib/setup/guard';

export const metadata = { title: 'Your name · InclineYou' };

/** Frame 5a · step 1 of 8. */
export default async function Page() {
  const state = await requireSetup();
  return (
    <NameForm state={state} />
  );
}
