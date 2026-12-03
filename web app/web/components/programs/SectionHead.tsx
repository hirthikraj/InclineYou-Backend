'use client';

import { PageTabs } from '@/components/shell/PageTabs';
import { programsTabs, templateTabs, type TemplateTabKey } from '@/lib/programs/tabs';
import { withClient } from '@/lib/programs/for-client';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { SearchField } from '@/web-components/ui/SearchField';
import { SubTabs } from '@/web-components/ui/SubTabs';
import { PlusIcon } from './Icons';

/**
 * THE TEMPLATES TAB'S HEADER, the same on both shelves (the references, 3 Dec 2026): *Programs*, how much of the roster
 * is training to something — the Client programs tab's own sentence — the primary, and the section's tab strip.
 *
 * *Assign a program* from here picks the template and opens it with its assign panel up (`?assign=1`); nothing is
 * assigned until the trainer confirms there. Without the trainer's own templates (the read failed) it is not drawn.
 */
export function TemplatesHeader({
  headline,
  fallbackSub,
  templates,
  forClient,
}: {
  /** Off the clients' copies; null when that read failed. */
  headline: { on: number; off: number } | null;
  /** What the subtitle says without `headline`. */
  fallbackSub: string;
  /** The trainer's own templates, for the picker and the tab's count; null when unknown. */
  templates: { id: string; name: string }[] | null;
  forClient: string | null;
}) {
  /* *11 on a program* on a phone, *11 clients on a program* wider — the Client programs tab's own spans. */
  const sub = headline ? (
    headline.on === 0 ? (
      'Nobody is on a program yet'
    ) : (
      <>
        {headline.on} <span className="pgl__lg">client{headline.on === 1 ? '' : 's'} </span>on a program
        {headline.off > 0 ? ` · ${headline.off} with nothing assigned` : ''}
      </>
    )
  ) : (
    fallbackSub
  );
  return (
    <div className="ph ph--pglist ph--pgshelf ph--tplhd">
      <div className="ph__row">
        <div className="ph__id">
          <h1 className="ph__t">Programs</h1>
          <p className="ph__sub">{sub}</p>
        </div>
        {templates && templates.length > 0 && (
          <div className="ph__acts">
            <RowMenu
              label="Assign a program"
              menuLabel="Which template?"
              width={300}
              triggerClass="btn btn--primary"
              triggerContent={
                <>
                  <PlusIcon />
                  Assign a program
                </>
              }
              search={{ placeholder: 'Search templates', empty: 'No template matches', noun: 'templates' }}
              items={[...templates]
                .sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id))
                .map((t) => ({ label: t.name, href: withClient(`/programs/${t.id}?assign=1`, forClient) }))}
            />
          </div>
        )}
      </div>

      <div className="pgtabs">
        <PageTabs
          label="Fitness"
          current="templates"
          tabs={programsTabs('templates', { templates: templates?.length ?? null }).map((t) => ({
            ...t,
            href: withClient(t.href, forClient),
          }))}
        />
      </div>
    </div>
  );
}

/** The two shelves (a segmented switch with counts), the line that says what this one is, and its search — one row. */
export function ShelfSwitch({
  current,
  mineCount,
  certifiedCount,
  what,
  query,
  onQuery,
  forClient,
}: {
  current: TemplateTabKey;
  mineCount: number | null;
  certifiedCount: number | null;
  what: string;
  query: string;
  onQuery: (q: string) => void;
  forClient: string | null;
}) {
  return (
    <div className="pgsh__row">
      <SubTabs
        label="Template shelves"
        current={current}
        className="pgsh__sw"
        tabs={templateTabs(current, { mine: mineCount, certified: certifiedCount }).map((t) => ({
          ...t,
          href: withClient(t.href, forClient),
        }))}
      />
      <p className="pgsh__what">{what}</p>
      <SearchField className="pgsh__find" label="Search templates" value={query} onChange={(e) => onQuery(e.target.value)} />
    </div>
  );
}
