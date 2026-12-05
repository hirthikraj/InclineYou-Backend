import { PaymentForm } from '@/components/setup/PaymentForm';
import { getBusiness } from '@/lib/practice/api';
import { getPacks } from '@/lib/setup/api';
import { requireSetup } from '@/lib/setup/guard';

export const metadata = { title: 'Getting paid · InclineYou' };

/**
 * Step 5 · getting paid (redesigned 5 Dec 2026). The packs from step 4 give the client preview its figure; the
 * workspace's business gives the stored UPI ID and the part-payment switch (Business → Payment setup's two settings).
 * A business that could not be read draws the defaults, and the save reads it again before it writes.
 */
export default async function Page() {
  const [state, packs, business] = await Promise.all([requireSetup(), getPacks(), getBusiness()]);
  return (
    <PaymentForm
      state={state}
      packs={packs}
      partPayments={business?.partPayments ?? true}
      savedUpi={business?.upiVpa ?? state.upiId}
    />
  );
}
