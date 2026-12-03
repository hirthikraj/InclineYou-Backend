'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { addWeeklyCheckIn, deleteTemplate } from '@/lib/assessments/actions';
import type { TemplatesData } from '@/lib/assessments/api';
import { assessmentsTabs } from '@/lib/assessments/address';
import { templateShape, type TemplateWire } from '@/lib/assessments/vocab';
import { PageTabs } from '@/components/shell/PageTabs';
import { TopBar } from '@/components/shell/TopBar';
import { Button } from '@/web-components/ui/Button';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { Message } from '@/web-components/ui/Message';
import { Modal, ModalHost } from '@/web-components/ui/Modal';
import { PageHeader } from '@/web-components/ui/PageHeader';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { SearchField } from '@/web-components/ui/SearchField';
import { Tag } from '@/web-components/ui/Tag';
import { Checklist, Doc, Plus } from './Icons';
import { ScheduleSheet } from './ScheduleSheet';
import { instantLabel } from '@/lib/assessments/day';
import { TemplateEditor } from './TemplateEditor';

/**
 * `/clients/assessments/templates` — THE SHELF OF BLUEPRINTS.
 *
 * ── WHY IT IS A TAB AND NOT A PAGE OF THE SECTION ───────────────────────────
 *
 * `nav.tsx`'s rule is that a strip above a page is *views of this page* and a
 * pane row is a different place. `/programs`' *Templates* tab is the precedent
 * and the test is the same: both tabs answer one question — *what am I asking
 * this roster* — of two shelves, the sent ones and the blueprints. What differs
 * is whose row it is and therefore the verb. That is a view.
 *
 * ── THE SEARCH IS LOCAL HERE AND A ROUND TRIP ON THE OTHER TAB ──────────────
 *
 * Deliberately, and it is not an inconsistency: the list is paged over
 * thirty-three rows and this is every template a trainer has, which is two. A
 * `?q=` on a list of two is a server round trip to filter a list already in the
 * browser, and the URL would be carrying a filter over a set small enough to
 * read.
 */
export function Templates({ data }: { data: TemplatesData }) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ row: TemplateWire | null } | null>(null);
  const [asking, setAsking] = useState<TemplateWire | null>(null);
  const [scheduling, setScheduling] = useState<{ templateId: string | undefined } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const q = search.trim().toLowerCase();
  const rows = q
    ? data.templates.filter((t) => t.name.toLowerCase().includes(q))
    : data.templates;

  /* THE PRODUCT'S OWN WEEKLY FORM, asked for rather than pre-made: a read never writes, and a trainer who does not want it has
     nothing on their shelf they did not put there. Pressing it twice finds the one they have (the server is idempotent), so it
     is hidden once it exists only because there is nothing left for it to do. */
  const hasWeekly = data.templates.some((t) => t.systemKey === 'weekly_check_in');
  function addWeekly() {
    setError(null);
    start(async () => {
      const result = await addWeeklyCheckIn();
      if (!result.ok) {
        setError(result.message ?? 'That did not save.');
        return;
      }
      router.refresh();
    });
  }

  function remove(row: TemplateWire) {
    setError(null);
    start(async () => {
      const result = await deleteTemplate(row.id);
      setAsking(null);
      if (!result.ok) {
        setError(result.message ?? 'That did not delete.');
        return;
      }
      router.refresh();
    });
  }

  return (
    <>
      <TopBar crumb="Clients · Assessments" title="Assessments" />

      <main className="main body--flush asm" id="main-content">
        {/* THE SAME HEADER AS THE ASSESSMENTS TAB (3 Dec 2026, from the reference): two tabs of one page, so the title,
            the line under it and the primary do not change when the strip is pressed. *New template* is this tab's own
            verb and sits on the toolbar over the shelf it adds to. */}
        <PageHeader
          className="ph--pglist"
          title="Assessments"
          sub={<>Body checks and check-ins across all your clients · {data.assessmentTotal} in total</>}
          actions={
            <Button variant="primary" onClick={() => setScheduling({ templateId: undefined })} disabled={data.templates.length === 0}>
              <Plus size={15} />
              Schedule an assessment
            </Button>
          }
        >
          <div className="asm__tabs">
            <PageTabs
              label="Assessments view"
              current="templates"
              tabs={assessmentsTabs('templates', { list: data.assessmentTotal })}
            />
          </div>
        </PageHeader>

        <div className="asm__body">
          {error && <Message tone="err" style={{ marginTop: 16 }}>{error}</Message>}

          {data.templates.length > 0 && (
            <div className="tpl__bar">
              <SearchField
                className="tpl__q"
                label="Search templates"
                placeholder="Search templates"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                count={q ? { shown: rows.length, total: data.templates.length, noun: 'templates' } : undefined}
              />
              {/* TRUE AS WRITTEN: a saved template is picked up by every open assessment nobody has started
                  (`AssessmentTemplateService.update`); one already taken or started keeps its own copy. */}
              <p className="tpl__note">Edit a template and every assessment not yet started uses the new version.</p>
              <span className="tpl__acts">
                {!hasWeekly && (
                  <Button variant="secondary" disabled={busy} onClick={addWeekly}>
                    Add the weekly check-in
                  </Button>
                )}
                <Button variant="primary" onClick={() => setEditing({ row: null })}>
                  <Plus size={15} />
                  New template
                </Button>
              </span>
            </div>
          )}

          {rows.length === 0 ? (
            q ? (
              <EmptyState
                kind="filtered"
                title="No template matches"
                body="Try a shorter search."
                action={<Button variant="secondary" onClick={() => setSearch('')}>Clear the search</Button>}
              />
            ) : (
              <EmptyState
                kind="first-run"
                icon={<Checklist size={28} />}
                title="No templates yet"
                body="A template is the list of measurements and questions you work through with a client, in a session or sent to them on the portal. Write one, or start from the weekly check-in."
                action={
                  <>
                    <Button variant="primary" onClick={() => setEditing({ row: null })}>
                      Write the first one
                    </Button>
                    {!hasWeekly && (
                      <Button variant="secondary" disabled={busy} onClick={addWeekly}>
                        Add the weekly check-in
                      </Button>
                    )}
                  </>
                }
              />
            )
          ) : (
            <ul className="tpl__list" aria-label={`${rows.length} assessment ${rows.length === 1 ? 'template' : 'templates'}`}>
              {rows.map((t) => {
                const u = data.usage?.[t.id];
                const shape = templateShape(t);
                return (
                  <li key={t.id} className="tpl__row">
                    {/* The tile is blue on a form clients can start themselves, the pill's own colour beside the name. */}
                    <span className={t.clientCanStart ? 'tpl__ic tpl__ic--client' : 'tpl__ic'} aria-hidden="true">
                      <Doc size={16} />
                    </span>
                    <span className="tpl__main">
                      <span className="tpl__nm">
                        <button type="button" className="tpl__open" title={t.name} onClick={() => setEditing({ row: t })}>
                          {t.name}
                        </button>
                        {t.clientCanStart && <Tag tone="info" className="tpl-offer">Clients can start it</Tag>}
                      </span>
                      <span className="tpl__sub">
                        {shape === 'Nothing asked yet' ? 'Nothing asked yet · open it to finish' : shape}
                      </span>
                    </span>
                    {/* HOW MANY TIMES IT HAS BEEN USED, and when last: what tells a trainer whether a template is
                        one they rely on or one they wrote and forgot. */}
                    <span className="tpl__used">
                      {!data.usage ? (
                        <b className="ink3">—</b>
                      ) : !u || u.taken === 0 ? (
                        <b className="ink3">Not taken yet</b>
                      ) : (
                        <>
                          <b>Taken {u.taken} {u.taken === 1 ? 'time' : 'times'}</b>
                          {u.last !== null && <span>Last on {instantLabel(u.last)}</span>}
                        </>
                      )}
                    </span>
                    <span className="tpl__made">
                      Made {instantLabel(t.createdAt)}
                      {/* Edited on the day it was written says nothing twice. */}
                      {t.updatedAt !== t.createdAt && <> · edited {instantLabel(t.updatedAt)}</>}
                    </span>
                    <span className="tpl__acts2">
                      <Button variant="secondary" size="sm" onClick={() => setScheduling({ templateId: t.id })}>
                        Schedule
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setEditing({ row: t })}>
                        Edit
                      </Button>
                      <RowMenu
                        label={`More for ${t.name}`}
                        items={[
                          { key: 'edit', label: 'Edit it', onSelect: () => setEditing({ row: t }) },
                          { key: 'schedule', label: 'Schedule it for a client', onSelect: () => setScheduling({ templateId: t.id }) },
                          { separator: true, key: 'sep' },
                          { key: 'rm', label: 'Delete it', danger: true, onSelect: () => setAsking(t) },
                        ]}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* THE PHONE'S PRIMARY, AT THE FOOT (23 Nov 2026) — the Assessments tab's own bar. Under 900px
            `.asm .ph__acts` hides the header's buttons on both tabs, and this tab never drew the foot, so a
            phone had no way to write a template. Left out when the shelf is empty: first run's empty state
            already offers both verbs, larger, in the body. */}
        {data.templates.length > 0 && (
          <div className="pg__shelffoot asm__newfoot">
            <Button variant="secondary" size="lg" wide onClick={() => setEditing({ row: null })}>
              <Plus size={15} />
              New template
            </Button>
            {!hasWeekly && (
              <Button variant="ghost" size="lg" wide disabled={busy} onClick={addWeekly}>
                Add the weekly check-in
              </Button>
            )}
          </div>
        )}
      </main>

      {editing && (
        <TemplateEditor
          template={editing.row}
          catalog={data.catalog}
          /* *Start from* on a new template: the trainer's own shelf (21 Nov 2026). */
          starters={data.templates}
          onClose={(saved) => {
            setEditing(null);
            if (saved) router.refresh();
          }}
        />
      )}

      {scheduling && (
        <ScheduleSheet
          clients={data.clients}
          templates={data.templates}
          templateId={scheduling.templateId}
          onClose={(booked) => {
            setScheduling(null);
            if (booked) router.refresh();
          }}
        />
      )}

      {asking && (
        /* IT ASKS FIRST, and it says what survives.
           The roster's Archive sets the pattern — a row that leaves with
           nowhere to bring it back from asks first — and what makes this one
           safe to confirm is the sentence: check-ins already sent are NOT
           deleted with the blueprint. A cascade would delete a client's answers
           because a trainer tidied their shelf. */
        <ModalHost onClose={() => setAsking(null)} cover="frame">
          <Modal
            title={`Delete ${asking.name}?`}
            confirm={{ label: busy ? 'Deleting…' : 'Delete it', danger: true, onClick: () => remove(asking) }}
            cancel={{ label: 'Keep it', onClick: () => setAsking(null) }}
          >
            <p style={{ margin: 0 }}>
              Assessments you have already given keep their own copy of the form — their
              measurements and answers stay exactly as they are. What goes is the blueprint, so
              you cannot give it again.
              {asking.liveCycles > 0 &&
                ` It is on ${asking.liveCycles} ${asking.liveCycles === 1 ? 'client' : 'clients'}' cycle${asking.liveCycles === 1 ? '' : 's'}; deleting it ends ${asking.liveCycles === 1 ? 'that cycle' : 'those cycles'}, and nothing more is booked from ${asking.liveCycles === 1 ? 'it' : 'them'}.`}
            </p>
          </Modal>
        </ModalHost>
      )}
    </>
  );
}

