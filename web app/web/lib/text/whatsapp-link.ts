/**
 * A WhatsApp link with a message already typed — the backend's `WhatsAppLink`, for the links the web builds itself.
 *
 * NEVER `wa.me` WHEN THERE IS TEXT (29 Nov 2026). `wa.me/<n>?text=…` redirects to `api.whatsapp.com/send/`, and the
 * redirect turns every emoji (any 4-byte character) into U+FFFD — a client received "See you there! �". Going to
 * `api.whatsapp.com/send` directly keeps what `encodeURIComponent` wrote. A bare chat link with no text has nothing to
 * mangle and stays `wa.me/<n>`.
 *
 * `phone` may carry any formatting; only its digits are kept, so pass it in international form (`91…`). Null, empty or
 * digit-less opens WhatsApp's own contact picker with the text, the right fallback for a number nobody typed.
 */
export function waSendUrl(phone: string | null | undefined, text: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  const encoded = encodeURIComponent(text);
  return digits
    ? `https://api.whatsapp.com/send?phone=${digits}&text=${encoded}`
    : `https://api.whatsapp.com/send?text=${encoded}`;
}
