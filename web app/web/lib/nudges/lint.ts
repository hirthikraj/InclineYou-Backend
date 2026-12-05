/**
 * The library's checks on a wording (5 Dec 2026, from the reference) — things that are not errors to the server but
 * would read wrong in a client's chat. Each comes with the one-press fix the editor offers. Pure.
 *
 * - **A rupee sign before `{amount}`**: the amount is filled in with its ₹ already, so "₹{amount}" arrives as "₹₹6,000".
 * - **A UPI ID typed in** where the template offers `{pay_by_upi}`: a typed ID goes stale when the trainer changes it on
 *   Payment setup, and is still sent when they have none; the variable follows the setting and drops out when unset.
 */
export interface Lint {
  key: 'rupee' | 'upi';
  text: string;
  fix: string;
  apply: (body: string) => string;
}

const RUPEE = /(?:₹|\bRs\.?|\bINR)\s*(?=\{amount\})/gi;
/** Something shaped like a UPI ID that is not a variable: name@bank. */
const UPI_ID = /(?:(?:pay(?:\s+by|\s+via)?\s+)?upi(?:\s+id)?\s*(?:to|at|on|:)?\s+)?(?<![{\w.-])[\w.-]{2,}@[a-z][a-z0-9]{1,}\b\.?/gi;

export function lintsOf(body: string, tokens: string[]): Lint[] {
  const out: Lint[] = [];
  if (tokens.includes('{amount}') && RUPEE.test(body)) {
    out.push({
      key: 'rupee',
      text: '{amount} already includes ₹, so this would show “₹₹6,000”.',
      fix: 'Remove the extra ₹',
      apply: (b) => b.replace(RUPEE, ''),
    });
  }
  RUPEE.lastIndex = 0;
  if (tokens.includes('{pay_by_upi}') && UPI_ID.test(body)) {
    out.push({
      key: 'upi',
      text: 'Your UPI ID is typed in. Use {pay_by_upi} so it follows Payment setup, and drops out if you have no UPI ID.',
      fix: 'Use {pay_by_upi}',
      apply: (b) => b.replace(UPI_ID, '{pay_by_upi}'),
    });
  }
  UPI_ID.lastIndex = 0;
  return out;
}
