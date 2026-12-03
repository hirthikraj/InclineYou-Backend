import { CertifiedShelf } from '@/components/programs/CertifiedShelf';
import { Unavailable } from '@/components/today/Unavailable';
import { getClientName, getClientPrograms, getShelf } from '@/lib/programs/api';
import { programsHeadline } from '@/lib/programs/headline';
import { requireCertifiedShelf } from '@/lib/programs/guard';

/**
 * `/programs/certified` — the catalogue a trainer copies from.
 *
 * ── THIS IS THE SECOND STATIC CHILD, AND THE FIRST ONE LEFT A NOTE ───────────
 *
 * `app/(main)/programs/page.tsx` warns that `/programs/exercises` is a sibling
 * STATIC segment winning over `[templateId]` by the App Router's own precedence,
 * and adds: *"worth knowing before anybody adds a second static child."* This is
 * that second child, and it is safe for the identical reason — a template id is a
 * uuid and can never be the literal string `certified`. There is a THIRD now,
 * `/programs/templates`, added on 22 Sep 2026 when this shelf and the trainer's
 * own became the two halves of one tab; same argument, same uuid.
 *
 * The mock's router carries the same ordering one layer down, where the check is
 * manual rather than the framework's: `templates/certified` is matched BEFORE
 * `templates/:id`, or `certified` is read as a template id and answers 404.
 *
 * `force-dynamic` because the catalogue's *You have a copy* state is computed
 * against the caller's own shelf — a cached page would offer *Copy* on a
 * program they copied a minute ago, which is the one state this screen exists to
 * get right.
 */
export const dynamic = 'force-dynamic';

export const metadata = { title: 'InclineYou templates · Fitness · InclineYou' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = await searchParams;
  const forClient = typeof q.client === 'string' ? q.client : null;
  const result = await requireCertifiedShelf();

  if (!result.ok) {
    return (
      <Unavailable
        kind={result.kind === 'missing' ? 'refused' : result.kind}
        status={result.kind === 'refused' ? result.status : undefined}
      />
    );
  }

  /* Beside the catalogue, three optional reads in parallel — each failure is an absence, never the page:
     who the trainer is choosing for (first name), their own templates (the *My templates* count and the header's
     picker) and the clients' copies (the section header's sentence, the same as the other two tabs). The two
     program reads share the one `GET /v1/programs?kind=template` (`cache()` in `api.ts`). */
  const [forClientName, shelf, book] = await Promise.all([
    forClient ? getClientName(forClient).then((n) => n?.split(' ')[0] ?? null, () => null) : null,
    getShelf().catch(() => null),
    getClientPrograms().catch(() => null),
  ]);

  return (
    <CertifiedShelf
      data={result.data}
      forClientName={forClientName}
      mine={shelf ? shelf.templates.map((t) => ({ id: t.id, name: t.name })) : null}
      headline={book ? programsHeadline(book.programs, book.clients) : null}
    />
  );
}
