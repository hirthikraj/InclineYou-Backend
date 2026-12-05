'use client';

import { useState } from 'react';

import { Button } from '@/web-components/ui/Button';

/**
 * Clients → Joining's side column (5 Dec 2026, in the packages and gym-share layout): the join link — whether it is
 * taking requests, the address to copy, the trainer's own page — and the two ways somebody gets onto the list, said once.
 * Nothing here is counted; the figures are in the strip over the list.
 */
export function JoinSide({ link }: { link: { exists: boolean; takingJoins: boolean; url: string | null } }) {
  const [copied, setCopied] = useState<'ok' | 'no' | null>(null);
  const on = link.exists && link.takingJoins;

  async function copy() {
    if (!link.url) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied('ok');
    } catch {
      setCopied('no');
    }
    window.setTimeout(() => setCopied(null), 2500);
  }

  return (
    <aside className="pkx__side jn-side">
      <section className={`bov-card jn-link${on ? '' : ' is-off'}`} aria-labelledby="jn-link-t">
        <div className="bov-card__hd">
          <div>
            <h2 className="bov-card__t" id="jn-link-t">
              Your join link
              <span className={`jn-state${on ? ' is-on' : ''}`}><i aria-hidden="true" />{on ? 'Taking requests' : link.exists ? 'Off' : 'Not set up'}</span>
            </h2>
            <p className="bov-card__sub">
              {on
                ? 'Anyone with it can ask to join. They land here, and you decide.'
                : link.exists
                  ? 'Nobody new can ask to join until you turn it on.'
                  : 'A page of your own that people can ask to join from. You approve each one.'}
            </p>
          </div>
        </div>
        <div className="jn-link__b">
          {link.exists && link.url && (
            <div className="jn-url">
              <span className="jn-url__v" title={link.url}>{link.url.replace(/^https?:\/\//, '')}</span>
              <Button size="sm" variant="secondary" onClick={copy}>
                {copied === 'ok' ? 'Copied' : 'Copy'}
              </Button>
            </div>
          )}
          {copied === 'no' && <p className="jn-fine" role="status">Your browser would not copy. Select the link and copy it by hand.</p>}
          <div className="jn-link__acts">
            {link.exists ? (
              <>
                <Button size="sm" variant={on ? 'secondary' : 'primary'} href="/clients/join-link">
                  {on ? 'Edit link' : 'Turn it on'}
                </Button>
                <Button size="sm" variant="ghost" href="/my-page">Open my page</Button>
              </>
            ) : (
              <Button size="sm" variant="primary" href="/clients/join-link">Set up your join link</Button>
            )}
          </div>
        </div>
      </section>

      <section className="bov-card" aria-labelledby="jn-ways-t">
        <div className="bov-card__hd">
          <div>
            <h2 className="bov-card__t" id="jn-ways-t">Two ways in</h2>
            <p className="bov-card__sub">Only a number you added or approved can ever sign in.</p>
          </div>
        </div>
        <ol className="jn-ways">
          <li>
            <span className="jn-ways__n" aria-hidden="true">1</span>
            <span>
              <b>You invite them</b>
              Somebody already on your list. A personal link goes from your own WhatsApp, and they open it once to accept.
            </span>
          </li>
          <li>
            <span className="jn-ways__n" aria-hidden="true">2</span>
            <span>
              <b>They ask through your link</b>
              Somebody new proves their number and asks. Approving makes them a client, and any plan they picked opens to sell.
            </span>
          </li>
        </ol>
      </section>
    </aside>
  );
}
