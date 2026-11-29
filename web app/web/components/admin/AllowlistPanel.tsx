'use client';

import { useMemo, useState, useTransition } from 'react';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { TopBar } from '@/components/shell/TopBar';
import type { Message } from '@/lib/auth/copy';
import { formatPhone } from '@/lib/auth/policy';
import {
  addToAllowlist,
  removeFromAllowlist,
  setAllowlistNote,
  setAllowlistStatus,
} from '@/lib/admin/actions';
import { NOTE_MAX, type AllowlistEntry } from '@/lib/admin/types';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { EmptyState } from '@/web-components/ui/EmptyState';
import { RowMenu } from '@/web-components/ui/RowMenu';
import { TextField } from '@/web-components/ui/Field';
import { SearchField } from '@/web-components/ui/SearchField';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Row, Table } from '@/web-components/ui/Table';
import { Tag } from '@/web-components/ui/Tag';

type Filter = 'all' | 'active' | 'paused';

const COLUMNS = [
  { key: 'number', label: 'Number' },
  { key: 'account', label: 'Account' },
  { key: 'status', label: 'Status' },
  { key: 'added', label: 'Added', className: 'tbl-col--hide-mobile' },
  { key: 'actions', label: '', bare: true },
];

/** What V52 wrote on every trainer it listed. Read as a fact about the row, not as a note somebody typed. */
const BACKFILL_NOTE = 'Signed up before the allowlist';

/**
 * `/admin/allowlist` — who may use InclineYou as a trainer while the launch is invite-only (V52).
 *
 * Add a number, pause it (they are signed out everywhere and told it is on hold), let it back in, or remove it (it then
 * reads like a number never added). Clients are never listed: a trainer's invite is how a client gets in. Every write goes
 * through a server action and the list is re-read after it, so two admins on two screens converge on the next action.
 *
 * No browser dialog anywhere: removing asks on the row itself.
 */
export function AllowlistPanel({ initial }: { initial: AllowlistEntry[] }) {
  const [entries, setEntries] = useState(initial);
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [message, setMessage] = useState<Message | null>(null);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; note: string } | null>(null);
  const [pending, start] = useTransition();

  const counts = useMemo(
    () => ({
      all: entries.length,
      active: entries.filter((e) => e.status === 'active').length,
      paused: entries.filter((e) => e.status === 'paused').length,
    }),
    [entries],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return entries.filter((e) => {
      if (filter !== 'all' && e.status !== filter) return false;
      if (!q) return true;
      return (
        (qDigits.length > 0 && e.phone.includes(qDigits)) ||
        (e.note ?? '').toLowerCase().includes(q) ||
        (e.accountName ?? '').toLowerCase().includes(q)
      );
    });
  }, [entries, filter, query]);

  function replace(entry: AllowlistEntry) {
    setEntries((all) => all.map((e) => (e.id === entry.id ? entry : e)));
  }

  function add() {
    start(async () => {
      const r = await addToAllowlist(phone, note);
      if (!r.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: r.message });
        return;
      }
      setEntries((all) => [r.entry, ...all]);
      setPhone('');
      setNote('');
      setMessage({
        tone: 'ok',
        icon: 'check',
        lead: `${formatPhone(r.entry.phone)} is on the list.`,
        rest: 'They can sign in and open a trainer account now.',
      });
    });
  }

  function toggle(entry: AllowlistEntry) {
    const next = entry.status === 'active' ? 'paused' : 'active';
    setRowError(null);
    start(async () => {
      const r = await setAllowlistStatus(entry.id, next);
      if (!r.ok) return setRowError({ id: entry.id, text: r.message });
      replace(r.entry);
    });
  }

  function saveNote() {
    if (!editing) return;
    const { id, note: text } = editing;
    setRowError(null);
    start(async () => {
      const r = await setAllowlistNote(id, text);
      if (!r.ok) return setRowError({ id, text: r.message });
      replace(r.entry);
      setEditing(null);
    });
  }

  function remove(entry: AllowlistEntry) {
    setRowError(null);
    start(async () => {
      const r = await removeFromAllowlist(entry.id);
      if (!r.ok) return setRowError({ id: entry.id, text: r.message });
      setEntries((all) => all.filter((e) => e.id !== entry.id));
      setConfirming(null);
      setMessage({ tone: 'ok', icon: 'check', lead: `${formatPhone(entry.phone)} was removed from the list.` });
    });
  }

  return (
    <>
      <TopBar crumb="Admin" title="Sign-up allowlist" />

      <main className="main" id="main-content">
        <div className="ph ph--named">
          <div className="ph__row">
            <div className="ph__id">
              <h1 className="ph__t">Sign-up allowlist</h1>
              <p className="ph__sub">
                InclineYou is invite-only for now. Only these numbers can open or use a trainer account. Their clients
                get in through the trainer’s invite, so clients never need to be listed here.
              </p>
            </div>
          </div>
        </div>

        <div className="body">
          <div className="al">
            <Card title="Add a number">
              <form
                className="al-add"
                onSubmit={(e) => {
                  e.preventDefault();
                  add();
                }}
              >
                <TextField
                  className="al-add__phone"
                  label="Mobile number"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="98xxxxxx10"
                  value={phone}
                  maxLength={16}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <TextField
                  className="al-add__note"
                  label="Note (optional)"
                  placeholder="Arun — Gold’s Gym, Anna Nagar"
                  value={note}
                  maxLength={NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Button className="al-add__go" type="submit" loading={pending} disabled={phone.trim() === ''}>
                  Add to the list
                </Button>
              </form>
              <p className="small al-hint">
                They sign in with this number and get a code on WhatsApp. The note is for you — they never see it.
              </p>
              <MessageSlot message={message} />
            </Card>

            <Card title={`On the list · ${counts.all}`} flush>
              <div className="al-tools">
                <SearchField
                  label="Search the allowlist"
                  placeholder="Number, note or name"
                  width={280}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  count={query ? { shown: shown.length, total: entries.length, noun: 'numbers' } : undefined}
                />
                <Segment label="Show" mode="single">
                  {(['all', 'active', 'paused'] as const).map((f) => (
                    <SegmentButton key={f} mode="single" pressed={filter === f} count={counts[f]} onClick={() => setFilter(f)}>
                      {f === 'all' ? 'All' : f === 'active' ? 'Active' : 'Paused'}
                    </SegmentButton>
                  ))}
                </Segment>
              </div>

              {shown.length === 0 ? (
                <EmptyState
                  inCard
                  kind={entries.length === 0 ? 'first-run' : 'filtered'}
                  title={entries.length === 0 ? 'Nobody is on the list yet' : 'No number matches'}
                  body={
                    entries.length === 0
                      ? 'Add the first trainer above. Until then only admins can sign up.'
                      : 'Try another part of the number, or show all.'
                  }
                />
              ) : (
                <Table caption={`${shown.length} numbers on the allowlist`} columns={COLUMNS} className="al-tbl">
                  {shown.map((e) => (
                    <Row
                      key={e.id}
                      header={
                        <div className="al-cell">
                          <span className="mono al-num">{formatPhone(e.phone)}</span>
                          {editing?.id === e.id ? (
                            <form
                              className="al-note"
                              onSubmit={(ev) => {
                                ev.preventDefault();
                                saveNote();
                              }}
                            >
                              <TextField
                                label="Note"
                                value={editing.note}
                                maxLength={NOTE_MAX}
                                autoFocus
                                onChange={(ev) => setEditing({ id: e.id, note: ev.target.value })}
                              />
                              <Button size="sm" type="submit" loading={pending}>Save</Button>
                              <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(null)}>
                                Cancel
                              </Button>
                            </form>
                          ) : (
                            noteLine(e)
                          )}
                          {rowError?.id === e.id && <span className="al-sub al-err" role="alert">{rowError.text}</span>}
                        </div>
                      }
                      cells={[
                        { key: 'account', label: 'Account', content: accountCell(e) },
                        {
                          key: 'status',
                          label: 'Status',
                          content:
                            e.status === 'active' ? (
                              <Tag tone="ok">Active</Tag>
                            ) : (
                              <div className="al-cell">
                                <Tag tone="warn">Paused</Tag>
                                {e.pausedAt && <span className="al-sub">since {day(e.pausedAt)}</span>}
                              </div>
                            ),
                        },
                        {
                          key: 'added',
                          label: 'Added',
                          className: 'tbl-col--hide-mobile al-nowrap',
                          content: <span className="small">{day(e.createdAt)}</span>,
                        },
                        {
                          key: 'actions',
                          className: 'al-actcell',
                          onClick: (ev) => ev.stopPropagation(),
                          content:
                            confirming === e.id ? (
                              <span className="al-acts">
                                <span className="small">Remove {formatPhone(e.phone)}?</span>
                                <Button size="sm" variant="danger" loading={pending} onClick={() => remove(e)}>
                                  Remove
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>Keep</Button>
                              </span>
                            ) : (
                              <span className="al-acts">
                                <Button size="sm" variant="secondary" disabled={pending} onClick={() => toggle(e)}>
                                  {e.status === 'active' ? 'Pause' : 'Resume'}
                                </Button>
                                <RowMenu
                                  label={formatPhone(e.phone)}
                                  items={[
                                    {
                                      key: 'note',
                                      label: e.note && e.note !== BACKFILL_NOTE ? 'Edit note' : 'Add a note',
                                      onSelect: () => setEditing({ id: e.id, note: e.note === BACKFILL_NOTE ? '' : e.note ?? '' }),
                                    },
                                    { key: 'remove', label: 'Remove from the list', danger: true, onSelect: () => setConfirming(e.id) },
                                  ]}
                                />
                              </span>
                            ),
                        },
                      ]}
                    />
                  ))}
                </Table>
              )}
            </Card>

            <ul className="small al-help">
              <li><b>Pause</b> signs the trainer out of every browser and stops them signing in. Their clients and records are untouched.</li>
              <li><b>Resume</b> lets them sign in again straight away.</li>
              <li><b>Remove</b> takes the number off the list. Their account stays, but they can’t sign in as a trainer until the number is added again.</li>
            </ul>
          </div>
        </div>
      </main>
    </>
  );
}

function noteLine(e: AllowlistEntry) {
  if (!e.note) return null;
  if (e.note === BACKFILL_NOTE) return <span className="al-sub">Existing trainer, listed automatically</span>;
  return <span className="al-sub" title={e.note}>{e.note}</span>;
}

function accountCell(e: AllowlistEntry) {
  if (e.account === 'trainer') {
    return (
      <div className="al-cell">
        <span>{e.accountName ?? 'Name not set yet'}</span>
        <span className="al-sub">{e.accountName ? 'Trainer' : 'Trainer · setup not finished'}</span>
      </div>
    );
  }
  if (e.account === 'client') return <span className="al-muted">A client’s number</span>;
  if (e.account) return <span className="al-muted">{e.account}</span>;
  return <span className="al-muted">Not signed up yet</span>;
}

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

function day(ms: number): string {
  return DAY.format(new Date(ms));
}
