'use client';

import type { PacksData } from '@/lib/packs/api';
import { TopBar } from '@/components/shell/TopBar';
import { Packages } from '@/components/packages/Packages';
import { Button } from '@/web-components/ui/Button';
import { Why } from '@/web-components/ui/Why';

/**
 * PACKAGES — the price list, and the one Business page that fetches none of the
 * money book.
 *
 * It was `/packages`, then a tab of `/business`, and it is a page again. That is
 * not a reversal: the rail row it lost was a top-level destination competing with
 * *Today* and *Clients*, and what it has now is a row in the Business pane, which
 * is where a screen a trainer opens while adding a client belongs. The route
 * changed from `?tab=packages` to a path for the reason every one of the six did
 * — `activePageKey` lights a pane row from the PATH, and a query string cannot
 * light anything.
 *
 * ── AND IT IS WHY THE MONEY BOOK IS NOT FETCHED IN THE LAYOUT ────────────────
 *
 * This page reads the `pack` table and nothing else. Hoisting `getMoney()` into
 * `app/(main)/business/layout.tsx` — four requests, the whole payments book —
 * would make a list of prices pay for a list of payments on every visit. The
 * layout's own docstring records the decision.
 *
 * Since the reference redraw (4 Dec 2026) `Packages` draws the header itself: the list switch and *New pack* sit in it,
 * and both are that component's state.
 */
export function PackagesPage({
  data,
  joinPackIds = null,
  fromNewClient = false,
  startOnGym = false,
}: {
  data: PacksData;
  /** The packs the join page offers; null when there is no join page (no switches then). */
  joinPackIds?: string[] | null;
  /**
   * True when the trainer got here from step 2 of *add a client*, which found a
   * price list with nothing on it and sent them to define one. It draws one bar
   * above the list saying why they are here and offering the way back. The flag is
   * a BOOLEAN and the destination is hard-coded in the link; a `?next=` path read
   * out of the URL and pushed is an open redirect, and this page has no need of one.
   */
  fromNewClient?: boolean;
  /** `?list=gym`: open on the gym's list rather than the trainer's own. */
  startOnGym?: boolean;
}) {
  return (
    <>
      {/* On a phone the bar is the page's header (4 Dec 2026): its name, what it is for, and the way back to Business. */}
      <TopBar
        crumb="Business / Packages"
        title="Packages"
        subtitle="What you sell, and what a session earns"
        titleHref="/business"
        backLabel="Back to Business"
      />
      <main className="main" id="main-content">
        <Packages
          data={data}
          joinPackIds={joinPackIds}
          startOnGym={startOnGym}
          intro={fromNewClient ? (
            /* The way back, above the list: the flow's own draft is in `sessionStorage`, so `/clients/new` comes up on
               step 2 with the name and the number still in it. */
            <Why heading="You are in the middle of adding a client" style={{ marginTop: 0, marginBottom: 14 }}>
              <p>
                Step 2 found a price list with nothing on it. Add what you sell, then go
                back — the name and the number you typed are still there.
              </p>
              <div style={{ marginTop: 10 }}>
                <Button variant="primary" size="sm" href="/clients/new">
                  Back to adding a client
                </Button>
              </div>
            </Why>
          ) : null}
        />
      </main>
    </>
  );
}
