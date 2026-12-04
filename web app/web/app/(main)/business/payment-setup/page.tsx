import { PaymentSetup } from '@/components/business/PaymentSetup';
import { Unavailable } from '@/components/today/Unavailable';
import { getPaySetupSide } from '@/lib/business/api';
import { listTemplates } from '@/lib/nudges/api';
import { getBusiness } from '@/lib/practice/api';

/** `/business/payment-setup` — how clients pay you (V50, bz-a4). See `components/business/PaymentSetup.tsx`. */
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Payment setup · Business · InclineYou' };

export default async function Page() {
  /* The business row is the page; the rest is what the preview and the till quote, each allowed to fail on its own. */
  const [business, side, reminder] = await Promise.all([
    getBusiness(),
    getPaySetupSide().catch(() => null),
    listTemplates().then((t) => t.find((x) => x.name === 'payment_reminder')?.body ?? null).catch(() => null),
  ]);
  if (!business) return <Unavailable kind="unreachable" />;
  return <PaymentSetup initial={business} side={side} reminder={reminder} />;
}
