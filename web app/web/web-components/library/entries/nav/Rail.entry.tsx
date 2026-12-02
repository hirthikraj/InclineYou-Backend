'use client';

import { Rail } from '@/components/shell/Rail';
import { SectionPane } from '@/components/shell/SectionPane';
import { PRIMARY, sectionFor } from '@/components/shell/nav';

import { Blk, Bench } from '../../chrome/Blk';
import { Cmp } from '../../chrome/Cmp';
import { SpecTable } from '../../chrome/Docs';
import { byId } from '../../../registry';

/**
 * The sidebar — the product's own component, not a copy.
 *
 * `components/shell/Rail.tsx` takes plain props, so the library renders the
 * exact sidebar the shell mounts. There is no `ui/Rail.tsx` to drift from.
 *
 * ── SINCE 26 NOV 2026 IT IS A LABELLED SIDEBAR ──────────────────────────────
 *
 * It was a 64px icon rail beside a 212px section pane, and this page showed
 * the rail alone because that was the only state the product drew. The rail
 * and the pane became one column: labels, the current section's pages nested
 * under its row, other sections on a hover card, and a collapse back to 64px.
 * Each bench wears the shell's own modifiers — `app--side` for the open
 * sidebar, plus `app--rail-min` collapsed — but not `.app`, which is a
 * `100dvh` grid and would take the bench apart. Every rule the sidebar needs
 * is a descendant of the modifiers.
 */
const FIT = sectionFor('prog', PRIMARY)!;
const today = { text: '10', label: '10 clients need you' };

/* The shell's grid column is what sizes the sidebar in the product; a bench has
   no grid, so the frame states the two widths itself. */
const frame = { height: 560, width: 240, display: 'flex', overflow: 'hidden', borderRadius: 'var(--tx-r3)' } as const;
const frameMin = { ...frame, width: 64 } as const;

export function RailEntry() {
  const entry = byId('c-rail')!;

  return (
    <Cmp
      entry={entry}
      status="stable"
      meta={[
        { k: 'Component', v: <code>components/shell/Rail.tsx</code> },
        { k: 'Class', v: <code>.rail</code> },
        { k: 'Width', v: '240px open · 64px collapsed' },
        { k: 'Destinations', v: '5' },
        { k: 'Redrawn', v: '26 Nov 2026' },
      ]}
    >
      <Blk
        title="Specimen · inside a section"
        lede={
          <>
            The current section&rsquo;s pages are nested under its row on a guide line, the page
            you are on in bold with an ink marker on the line. The section row is a white card on
            the canvas-grey column. Today carries the one badge: its <i>Needs you</i> count.
          </>
        }
      >
        <Bench pad={false} style={{ padding: '18px 20px' }}>
          <div className="app--side" style={frame}>
            <Rail
              current="biz"
              trainerName="Arun Prakash"
              trainerPhone="98410 22119"
              counts={{ today }}
              pane={{ label: 'sidebar', collapsed: false, onToggle: () => {} }}
              sub={{ pagesOf: (d) => d.pages ?? [], active: 'transactions', open: ['clients'], onToggle: () => {} }}
            />
          </div>
        </Bench>
      </Blk>

      <Blk
        title="Hover: another section's pages, beside its row"
        lede={
          <>
            Since 1 Dec 2026 this card is the ICON sidebar&rsquo;s alone (page names only); with the
            labels showing, a section unfolds in place with its chevron instead. Same three timings as before (open 120ms, swap
            0, close grace 200ms) plus menu-aim, so the diagonal into the card survives crossing
            the row below. Focus opens it too; → steps in, ↑ ↓ move, ← and Esc go back.
          </>
        }
      >
        <Bench pad={false} style={{ padding: '18px 20px' }}>
          <div className="app--side" style={{ ...frame, position: 'relative', width: 600, overflow: 'visible' }}>
            <div style={{ width: 240, display: 'flex' }}>
            <Rail
              current="biz"
              trainerName="Arun Prakash"
              counts={{ today }}
              pane={{ label: 'sidebar', collapsed: false, onToggle: () => {} }}
              sub={{ pagesOf: (d) => d.pages ?? [], active: 'overview', open: [], onToggle: () => {} }}
            />
            </div>
            {/* Drawn open, the state a pointer resting on *Fitness* produces.
                `anchorTop` is relative to this bench, which is the card's
                containing block here as `.app` is in the product. */}
            <SectionPane section={FIT} pathname="/business" float open anchorTop={172} />
          </div>
        </Bench>
      </Blk>

      <Blk
        title="Collapsed"
        lede="The 64px rail, chosen with the toggle above the account (or [) and remembered per device. The hover card is how to reach a section's pages from here; the badge becomes a corner dot."
      >
        <Bench pad={false} style={{ padding: '18px 20px', gap: 18, alignItems: 'flex-start' }}>
          <div className="app--side app--rail-min" style={frameMin}>
            <Rail
              current="today"
              trainerName="Arun Prakash"
              counts={{ today }}
              pane={{ label: 'sidebar', collapsed: true, onToggle: () => {} }}
            />
          </div>
          <div className="app--side app--rail-min" style={frameMin}>
            <Rail
              current="prog"
              trainerName="Arun Prakash"
              pane={{ label: 'sidebar', collapsed: true, onToggle: () => {} }}
            />
          </div>
        </Bench>
      </Blk>

      <Blk
        title="First run, with nothing in the book"
        lede="A brand-new trainer has no counts. The sidebar still draws every destination — hiding them would make the product look smaller than it is on the one day the trainer is deciding whether to keep it."
      >
        <Bench pad={false} style={{ padding: '18px 20px' }}>
          <div className="app--side" style={frame}>
            <Rail
              current="today"
              trainerName="Anbu R"
              firstRun
              pane={{ label: 'sidebar', collapsed: false, onToggle: () => {} }}
            />
          </div>
        </Bench>
      </Blk>

      <Blk title="Specifications" tag="design-specifications">
        <SpecTable
          rows={[
            { property: 'Width', value: '240px · 64px', note: 'Open, or collapsed to the icon rail' },
            { property: 'Row', value: '40px', note: 'Nested page 32px' },
            {
              property: 'Current',
              value: <code>aria-current</code>,
              note: '"true" on a section whose pages are nested, "page" on the page; a white card — never colour alone',
            },
            { property: 'Hover card', value: '300px', note: 'Beside the row (--pane-at), clamped to the window' },
            { property: 'Hint', value: <code>SectionPage.hint</code>, note: 'One line per page, drawn on the card' },
            {
              property: 'Count',
              value: <code>RailBadge</code>,
              note: "One badge — Today's Needs you count; never red; a dot when collapsed",
            },
            { property: 'Toggle', value: 'the foot, both widths', note: 'Above the account; [ on every route' },
            { property: 'Foot', value: 'the account menu', note: 'Name, role, number and the way out' },
            { property: 'Element', value: <code>&lt;nav&gt;</code>, note: 'A landmark, labelled' },
          ]}
        />
      </Blk>
    </Cmp>
  );
}
