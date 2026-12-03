'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import type { ExerciseWire } from '@/lib/exercises/api';
import type { LibraryData } from '@/lib/exercises/guard';
import { libraryHref, type LibraryQuery } from '@/lib/exercises/tabs';
import { TopBar } from '@/components/shell/TopBar';
import { useDismiss } from '@/lib/ui/dismiss';
import { Button } from '@/web-components/ui/Button';
import { CreateForm } from './CreateExercise';
import { ExercisePanel, PlusIcon, XIcon } from './ExerciseLibrary';
import { ExerciseFinder, MapPanel, mapCounts } from './ExerciseFinder';
import { SearchFilters } from './SearchFilters';

/**
 * THE EXERCISE LIBRARY.
 *
 * 655 exercises with a body part, a muscle and the ones it also works, kit, a movement, a level and a way of
 * counting each. Since 3 Dec 2026 it is ONE screen (`ExerciseFinder`): the body map in a rail that stays put, and
 * the list beside it under one toolbar. It used to be two tabs — a body map with a ten-row preview, and *Search &
 * filter* — and each kept sending the trainer to the other.
 *
 * Every choice is in the address (`lib/exercises/tabs.ts`), the server reads it, and what React holds is only what
 * is not a place: the text in the box between keystrokes, the map's shading, and which overlay is open.
 */
export function ExerciseLibraryPage({ data }: { data: LibraryData }) {
  const { meta, query, muscles } = data;
  const router = useRouter();
  const [pending, startNav] = useTransition();

  const [draft, setDraft] = useState(query.q);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [qSeen, setQSeen] = useState(query.q);
  if (query.q !== qSeen) {
    setQSeen(query.q);
    setDraft(query.q);
  }

  const [selected, setSelected] = useState<ExerciseWire | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  /* `?new=1` opens the create form: the bar's + lands on a form, not a list. The same
     three pieces `Schedule` settled — an initialiser, a render-time adjustment for
     arriving here from here, then the parameter is stripped. */
  const params = useSearchParams();
  const asked = params.get('new') === '1';
  /* an initialiser, not an effect: an effect would paint the un-opened library for a frame first */
  const [showCreate, setShowCreate] = useState(asked);
  const [askedSeen, setAskedSeen] = useState(asked);
  if (asked !== askedSeen) {
    setAskedSeen(asked);
    if (asked) setShowCreate(true);
  }
  useEffect(() => {
    if (asked) router.replace(libraryHref({ ...query, muscles }), { scroll: false });
  }, [asked, router, query, muscles]);

  /** Every change of state is a replace: refining one thought is not four history entries. The base is the muscles
      in force, so an older `group=` address carries on as the muscle it was read as. */
  function go(next: Partial<LibraryQuery>) {
    startNav(() => {
      router.replace(libraryHref({ ...query, muscles, page: 0, ...next }), { scroll: false });
    });
  }

  function search(value: string) {
    setDraft(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => go({ q: value }), 300);
  }

  const toggle = (t: string) => go({ muscles: muscles.includes(t) ? muscles.filter(x => x !== t) : [...muscles, t], group: '' });

  return (
    <>
      <TopBar crumb="Fitness · Exercise library" />

      <main className="main body--flush pg" id="main-content">
        <div className="ph ph--pglist exf-ph">
          <div className="ph__row" style={{ alignItems: 'center' }}>
            <div>
              <h1 className="ph__t">Exercise library</h1>
              <p className="ph__sub">{meta.total.toLocaleString()} exercises · tap muscles on the body, then narrow</p>
            </div>
            <div className="ph__acts">
              <Button variant="primary" className="exl__desk" onClick={() => setShowCreate(true)}>
                <PlusIcon />
                Create exercise
              </Button>
            </div>
          </div>
        </div>

        <ExerciseFinder
          meta={meta}
          query={query}
          muscles={muscles}
          main={data.main}
          also={data.also}
          counts={data.counts}
          size={data.size}
          pending={pending}
          draft={draft}
          onSearch={search}
          onGo={go}
          onOpen={setSelected}
          selectedId={selected?.id ?? null}
          onFilters={() => setFiltersOpen(true)}
          onMap={() => setMapOpen(true)}
        />

        <div className="pg__shelffoot exl__foot">
          <Button variant="secondary" size="lg" wide onClick={() => setShowCreate(true)}>
            <PlusIcon />
            Create exercise
          </Button>
        </div>
      </main>

      {filtersOpen && (
        <Sheet
          title="Filters"
          total={data.main.total}
          onClose={() => setFiltersOpen(false)}
        >
          <SearchFilters
            meta={meta}
            query={query}
            hide={['body', 'muscles', 'also']}
            onChange={next => go(next.kit ? { ...next, train: 'any' } : next)}
          />
        </Sheet>
      )}

      {mapOpen && (
        <Sheet title="Body map" total={data.main.total} onClose={() => setMapOpen(false)}>
          <MapPanel
            meta={meta}
            counts={mapCounts(meta, data.counts)}
            picked={muscles}
            live={data.counts !== null}
            onToggle={toggle}
            onClear={() => go({ muscles: [], group: '' })}
          />
        </Sheet>
      )}

      {showCreate && (
        <CreateForm
          meta={meta}
          onCreated={ex => {
            setShowCreate(false);
            setSelected(ex);
            router.refresh();
          }}
          onClose={() => setShowCreate(false)}
        />
      )}

      {selected && (
        <ExercisePanel
          exercise={selected}
          onClose={() => setSelected(null)}
          onMuscle={t => {
            setSelected(null);
            go({ muscles: [t], group: '' });
          }}
        />
      )}
    </>
  );
}

/** A panel over the list — the filters, and on a phone the map. Each change applies at once, behind it. */
function Sheet({
  title,
  total,
  onClose,
  children,
}: {
  title: string;
  total: number;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { closing, dismiss, ref } = useDismiss<HTMLDivElement>(onClose);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dismiss, ref]);

  return (
    <>
      <button className={`scrim scrim--soft${closing ? ' scrim--out' : ''}`} type="button" aria-label={`Close ${title.toLowerCase()}`} onClick={dismiss} />
      <div ref={ref} tabIndex={-1} className={`panel xl-panel pkx-panel${closing ? ' panel--out' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="panel__hd">
          <span className="panel__t">{title}</span>
          <Button variant="ghost" iconOnly label="Close" onClick={dismiss} title={undefined} icon={<XIcon />} />
        </div>
        <div className="panel__body">{children}</div>
        <div className="panel__foot">
          <Button variant="primary" onClick={dismiss}>
            Show {total.toLocaleString()} exercise{total === 1 ? '' : 's'}
          </Button>
        </div>
      </div>
    </>
  );
}

