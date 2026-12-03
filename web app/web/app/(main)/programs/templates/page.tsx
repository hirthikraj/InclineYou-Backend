import { Programs } from '@/components/programs/Programs';
import { Unavailable } from '@/components/today/Unavailable';
import { getClientName, getClientPrograms } from '@/lib/programs/api';
import { liveUseByTemplate, programsHeadline } from '@/lib/programs/headline';
import { requireCertifiedShelf, requireShelf } from '@/lib/programs/guard';

/**
 * `/programs/templates` — **the trainer's own blueprints**, with nothing open.
 *
 * ── THIS WAS `/programs` UNTIL 22 SEP 2026 ───────────────────────────────────
 *
 * The shelf did not change; the ADDRESS did. `/programs` is the list of what
 * clients are actually on now, and `lib/programs/tabs.ts` carries the whole
 * argument — the one-line version is that `apply` copies a blueprint into
 * `program` and from that moment the two are independent, so the page named
 * after the copies was listing the blueprints.
 *
 * It is the first of TWO shelves under *Templates*, drawn under a second strip:
 * this one and `/programs/certified`. That pair is the old *Programs ·
 * Templates* strip with one label renamed, and it is still one page seen twice
 * — both answer *which blueprint do I start from*.
 *
 * `templates` is a sibling STATIC segment and wins over `[templateId]` by the
 * App Router's own precedence, which is safe for the reason the other two are:
 * a template id is a uuid and can never be the literal string. The mock's
 * router carries the same ordering one layer down, where the check is manual —
 * `templates/certified` is matched BEFORE `templates/:id`.
 *
 * The shelf beside an empty pane. Opening one is `/programs/:id`, which is a
 * real route rather than a piece of client state, for the client file's reason:
 * the back button works between programs, a trainer can send somebody a link to
 * one, and the open program cannot disagree with the URL because there is only
 * one of them. That route did NOT move — a blueprint's own address is the id it
 * has always had.
 *
 * ── THE CATALOGUE IS FETCHED ONLY WHEN THE SHELF IS EMPTY ────────────────────
 *
 * First run offers three certified programs instead of a blank page, and that is
 * the one branch of this route that needs them. Until 18 Oct 2026 this note said
 * so while the code read the catalogue on every visit, for a tab count; now a
 * trainer with templates costs one request, `GET /v1/programs?kind=template`,
 * and `/v1/programs/certified` is asked only when that list comes back empty.
 */
export const metadata = { title: 'My templates · Fitness · InclineYou' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = await searchParams;
  const forClient = typeof q.client === 'string' ? q.client : null;
  const result = await requireShelf();
  if (!result.ok) {
    return (
      <Unavailable
        kind={result.kind === 'missing' ? 'refused' : result.kind}
        status={result.kind === 'refused' ? result.status : undefined}
      />
    );
  }

  /* Three optional reads beside the shelf, in parallel. Each is guarded and its failure is an absence: none of them
     may take the trainer's own shelf down with it. */
  const [catalogue, forClientName, book] = await Promise.all([
    /* The InclineYou shelf: first run draws three of it, and every visit counts it for the *InclineYou templates*
       switch (the reference). A failed read is an absence — no cards, no count. */
    requireCertifiedShelf(),
    /* Who the trainer is choosing for, by first name — read only when they arrived from a client's file. A
       failed read is an absence: the banner then says *a client*, as it did. */
    forClient ? getClientName(forClient).then((n) => n?.split(' ')[0] ?? null) : null,
    /* THE CLIENTS' COPIES, for the section header (*11 clients on a program*, the same sentence as the Client programs
       tab) and the *In use* column — who is on a copy of each template NOW, which the shelf's lifetime count is not.
       Optional: without it the header falls back to the shelf's own line and the column to the lifetime count. */
    getClientPrograms().catch(() => null),
  ]);
  const certified = catalogue?.ok ? catalogue.data.certified : [];
  const headline = book ? programsHeadline(book.programs, book.clients) : null;
  const inUse = book ? liveUseByTemplate(book.programs, book.clients) : null;

  return (
    <Programs
      data={result.data}
      open={null}
      forClientName={forClientName}
      /* The first three by name — the same order as the InclineYou shelf, which
         says nothing about use. Three, because the row holds three at 1440 and a
         fourth is below the fold on the screen whose whole job is the first
         impression. */
      recommended={[...certified]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
        .slice(0, 3)}
      certifiedCount={catalogue?.ok ? certified.length : null}
      headline={headline}
      inUse={inUse}
      /* THE GUARD'S CLOCK, read beside the rows it dates. `Guarded<T>` carries
         the argument for why it is not read here and not inside `Shelf`. */
      now={result.now}
    />
  );
}
