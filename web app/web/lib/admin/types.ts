/**
 * The invite-only gate's list (V52, api-contract 1.2 adm-a1…adm-a4). A number here may open and use a TRAINER account;
 * a client needs no row — their trainer's invite is their way in.
 */
export interface AllowlistEntry {
  id: string;
  /** `+91…`, as the server stores it. */
  phone: string;
  note: string | null;
  status: 'active' | 'paused';
  /** The admin number that added it; null for the trainers who signed up before the list existed. */
  addedBy: string | null;
  createdAt: number;
  pausedAt: number | null;
  /** What the number has become: `trainer`, `client`, or null while it has not signed up. */
  account: 'trainer' | 'client' | 'gym_admin' | null;
  accountName: string | null;
}

export type AllowlistResult = { ok: true; entry: AllowlistEntry } | { ok: false; message: string };
export type RemoveResult = { ok: true } | { ok: false; message: string };

export const NOTE_MAX = 120;
