import { Glyph } from '@/components/shell/Icons';

/**
 * The glyphs this screen needs and the shell does not have.
 *
 * `Ruler` is the exception and lives in `components/shell/Icons.tsx`, because
 * the section pane draws it — a glyph in the navigation column belongs with the
 * navigation column's own set, and one imported from a screen would be a rail
 * row that breaks when that screen is refactored.
 */

/** Questions. A list with ticks down the side, not speech marks — the client
 *  ANSWERS these; they are not a conversation. */
export function Checklist({ size = 15 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <path d="M3 6.5 4.6 8.2 7.8 5M3 12.5l1.6 1.7L7.8 11M3 18.5l1.6 1.7 3.2-3.2" />
      <path d="M11 6.6h10M11 12.9h10M11 19.2h7" />
    </Glyph>
  );
}

/** Add. The plain plus, at the size a row's leading slot uses. */
export function Plus({ size = 15 }: { size?: number }) {
  return <Glyph size={size} d="M12 5.5v13M5.5 12h13" />;
}

/** Remove a row from a list. A bin, which is the one this product draws. */
export function Bin({ size = 15 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <path d="M4 7h16M10 7V5h4v2M6 7l1 13h10l1-13" />
    </Glyph>
  );
}

/** The unread mark's companion — an open envelope, for *mark it read*. */
export function Envelope({ size = 15 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.6 6.6 8.4 6.4 8.4-6.4" />
    </Glyph>
  );
}

/** A template — a page with lines on it, the tile beside each name on the shelf. */
export function Doc({ size = 15 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <path d="M7 3.5h7l4 4v13H7z" />
      <path d="M14 3.5v4h4M9.8 12h5.4M9.8 15.4h5.4" />
    </Glyph>
  );
}

/** *Charted* — a rising line, beside a measurement the client's progress chart draws. */
export function Trend({ size = 12 }: { size?: number }) {
  return <Glyph size={size} d="m3.5 16 5-5 3.5 3.5L20 6.5M15 6.5h5v5" />;
}

/** A note about the screen, not a warning: the ringed *i* the Take screen's notice opens with. */
export function Info({ size = 13 }: { size?: number }) {
  return (
    <Glyph size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.2M12 7.9v.1" />
    </Glyph>
  );
}
