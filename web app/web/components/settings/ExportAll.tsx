'use client';

import { useState } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import type { Message } from '@/lib/auth/copy';
import { Button } from '@/web-components/ui/Button';

/**
 * YOUR DATA — "Download everything": the whole book as one ZIP of spreadsheets (5 Dec 2026).
 *
 * Fetched, then handed to the browser as a file, rather than an `<a download>` straight at the route: an anchor would
 * save a failure (a lapsed session, the backend down) as a file called *export* holding an error, and the trainer would
 * find out only on opening it. Fetching first lets the button say *Preparing…* while the ZIP is built and put a sentence
 * under it when it could not be. The file is small (a solo trainer's years are a few thousand rows), so holding it in
 * the page for a moment is fine.
 */
export function ExportAll() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  async function download() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/account/export', { cache: 'no-store' });
      if (!res.ok) {
        setMessage({
          tone: 'err',
          icon: 'warn',
          lead: res.status === 401 ? 'Your session expired.' : 'We couldn’t make the file just now.',
          rest: res.status === 401 ? 'Sign in again, then download it.' : 'Try again in a moment.',
        });
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'inclineyou-export.zip';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMessage({ tone: 'ok', icon: 'check', lead: 'Downloaded.', rest: `${name} is in your downloads.` });
    } catch {
      setMessage({ tone: 'err', icon: 'warn', lead: 'We couldn’t reach InclineYou.', rest: 'Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="acx-data">
        <div>
          <h2 className="card__t">Your data</h2>
          <p className="small">
            Everything in InclineYou is yours. Download it any time as spreadsheets: clients, sessions and every set,
            programs, assessments, packs, payments, notes and messages.
          </p>
        </div>
        <Button variant="secondary" onClick={download} disabled={busy} loading={busy}>
          {busy ? 'Preparing…' : 'Download everything'}
        </Button>
      </div>
      {message ? <MessageSlot message={message} /> : null}
    </>
  );
}
