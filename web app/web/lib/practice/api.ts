import 'server-only';

import { api, ApiError } from '@/lib/http/client';
import type { BusinessWire } from './types';

/** bz-a1. `null` when it could not be read — the screens say so rather than draw an empty business. */
export async function getBusiness(): Promise<BusinessWire | null> {
  try {
    return await api<BusinessWire>('/v1/business');
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/**
 * The Business tab's side column (5 Dec 2026, from the reference): the receipt preview's real payment and the four
 * links' one-line summaries. Every read may fail on its own — a part it could not read is left out, never invented.
 */
export interface BusinessSide {
  /** The trainer's own name, for the name suggestions. */
  trainerName: string;
  /** The newest payment the trainer collected from a client still on the books, for the receipt preview. Null if none. */
  lastPayment: {
    number: string;
    paidAt: number;
    clientName: string;
    packageName: string;
    amount: number;
    method: 'upi' | 'cash' | 'bank_transfer' | null;
    reference: string | null;
  } | null;
  /** Live packs on the price list, and the lowest price per session among those sold by the session. */
  packs: { count: number; fromPerSession: number | null } | null;
  gymName: string | null;
  city: string;
  trainingModes: string[];
}

export async function getBusinessSide(): Promise<BusinessSide> {
  type Me = { name?: string | null; phone?: string | null; gymName?: string | null; city?: string | null; trainingModes?: string[] | null };
  type Pay = {
    id: string; clientName: string | null; packageName: string; amount: string; method: 'upi' | 'cash' | 'bank_transfer' | null;
    reference: string | null; bookAt: number; paidAt?: number | null; collectedBy: 'trainer' | 'gym';
  };
  type Pk = { amount: string; basis: string; sessions: number | null; status: string };
  const [me, pays, packs] = await Promise.all([
    api<Me>('/v1/trainers/me').catch(() => null),
    api<{ items: Pay[] }>('/v1/payments?status=paid&collectedBy=trainer&limit=10').catch(() => null),
    api<{ items: Pk[] }>('/v1/packs').catch(() => null),
  ]);
  // The newest one whose client is still on the books: a deleted client's row has no name to draw.
  const p = pays?.items?.find((x) => x.clientName);
  const live = packs ? packs.items.filter((k) => k.status !== 'inactive') : null;
  const per = live
    ?.filter((k) => k.basis === 'sessions' && k.sessions && k.sessions > 0 && Number(k.amount) > 0)
    .map((k) => Number(k.amount) / (k.sessions as number));
  const name = me?.name && me.name !== me.phone ? me.name : '';
  return {
    trainerName: name,
    lastPayment: p
      ? {
          // The portal's receipt number is the payment id's first eight characters (`PortalMoneyService`).
          number: p.id.slice(0, 8).toUpperCase(),
          paidAt: p.paidAt ?? p.bookAt,
          clientName: p.clientName as string,
          packageName: p.packageName,
          amount: Number(p.amount),
          method: p.method,
          reference: p.reference,
        }
      : null,
    packs: live ? { count: live.length, fromPerSession: per && per.length ? Math.round(Math.min(...per)) : null } : null,
    gymName: me?.gymName?.trim() || null,
    city: me?.city?.trim() ?? '',
    trainingModes: me?.trainingModes ?? [],
  };
}
