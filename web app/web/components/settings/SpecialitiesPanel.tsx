'use client';

import { useEffect, useState, useTransition } from 'react';

import { SavePin } from '@/components/settings/IdentityForm';
import { usePublishDraft } from '@/components/settings/ProfileDraft';
import { ChevronUp, Glyph } from '@/components/shell/Icons';
import type { Message } from '@/lib/auth/copy';
import { saveSpecialities } from '@/lib/profile/actions';
import type { Identity } from '@/lib/profile/api';
import { MAX_ITEM_LENGTH } from '@/lib/profile/lists';
import { MAX_SPECIALITY_NOTE, NOTE_HINTS, SPECIALITY_GROUPS } from '@/lib/profile/specialities';
import { SPECIALITIES, SPECIALITY_CAP, customId, isCustom, labelFor } from '@/lib/setup/options';
import { Button } from '@/web-components/ui/Button';
import { TextField } from '@/web-components/ui/Field';
import { Tag } from '@/web-components/ui/Tag';

/**
 * THE SPECIALITIES TAB, redrawn from the reference (4 Dec 2026, V58).
 *
 *   · **Your specialities**: up to five, in the order clients read them, with a five-step meter. The first leads the
 *     profile; the up arrow moves one higher. Each has an optional line on how they coach it.
 *   · **Pick from the list**: the catalogue in four groups; a picked chip shows its place. And *Not listed? Add your own*.
 *
 * The cap of five is the point (`SPECIALITY_CAP`): a trainer who does everything tells a client nothing.
 */
export function SpecialitiesPanel({ initial }: { initial: Identity }) {
  const [saved, setSaved] = useState(() => snap(initial.specialities, initial.specialityNotes));
  const [list, setList] = useState<string[]>(initial.specialities);
  const [notes, setNotes] = useState<Record<string, string>>(initial.specialityNotes);
  const [own, setOwn] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const publish = usePublishDraft();

  useEffect(() => {
    publish({ specialities: list, specialityNotes: notes });
  }, [publish, list, notes]);

  const now = snap(list, notes);
  const listDirty = now.list !== saved.list;
  const notesDirty = now.notes !== saved.notes;
  const dirty = listDirty || notesDirty;
  const full = list.length >= SPECIALITY_CAP;

  function touch() {
    if (message) setMessage(null);
  }
  function toggle(id: string) {
    touch();
    setList((l) => (l.includes(id) ? l.filter((x) => x !== id) : l.length >= SPECIALITY_CAP ? l : [...l, id]));
  }
  function moveUp(id: string) {
    touch();
    setList((l) => {
      const i = l.indexOf(id);
      if (i <= 0) return l;
      const next = [...l];
      [next[i - 1], next[i]] = [next[i], next[i - 1]];
      return next;
    });
  }
  function addOwn() {
    const label = own.trim().slice(0, MAX_ITEM_LENGTH - 7);
    if (!label || full) return;
    const id = customId(label);
    if (!list.includes(id)) toggle(id);
    setOwn('');
  }

  function submit() {
    setMessage(null);
    start(async () => {
      const result = await saveSpecialities(list, notesDirty || listDirty ? notes : undefined);
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      const id = result.identity;
      setList(id.specialities);
      setNotes(id.specialityNotes);
      setSaved(snap(id.specialities, id.specialityNotes));
      setMessage({
        tone: 'ok',
        icon: 'check',
        lead: 'Saved.',
        rest: id.specialities.length > 0 ? `${labelFor(id.specialities[0], SPECIALITIES)} leads your profile.` : 'Your profile lists none.',
      });
    });
  }

  return (
    <form
      className="idx spx"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="idx-card" aria-labelledby="spx-t">
        <div className="spx-hd">
          <div>
            <h2 className="idx-card__t" id="spx-t">Your specialities</h2>
            <p className="idx-card__sub" style={{ marginTop: 3 }}>
              Up to {SPECIALITY_CAP}. A trainer who does everything tells a client nothing. Your first one leads your profile.
            </p>
          </div>
          <span className="spx-count tnum" aria-label={`${list.length} of ${SPECIALITY_CAP} picked`}>
            {list.length} / {SPECIALITY_CAP}
          </span>
        </div>
        <div className="spx-meter" aria-hidden="true">
          {Array.from({ length: SPECIALITY_CAP }, (_, i) => <i key={i} className={i < list.length ? (i === 0 ? 'is-lead' : 'is-on') : undefined} />)}
        </div>

        {list.length === 0 ? (
          <p className="crt-empty">None yet. Pick up to {SPECIALITY_CAP} from the list below, the one you’re best known for first.</p>
        ) : (
          <ol className="spx-list">
            {list.map((id, i) => {
              const label = labelFor(id, SPECIALITIES);
              return (
                <li key={id} className={`spx-item${i === 0 ? ' is-lead' : ''}`}>
                  <span className="spx-item__n" aria-hidden="true">{i + 1}</span>
                  <div className="spx-item__b">
                    <div className="spx-item__hd">
                      <b>{label}</b>
                      {i === 0 ? <Tag tone="acc">Leads your profile</Tag> : <Tag>Shown</Tag>}
                      <span className="crt-card__acts">
                        <Button
                          variant="ghost"
                          size="sm"
                          iconOnly
                          label={`Move ${label} up`}
                          icon={<ChevronUp size={16} />}
                          disabled={pending || i === 0}
                          onClick={() => moveUp(id)}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          iconOnly
                          label={`Remove ${label}`}
                          icon={<Glyph size={16}><path d="M6 6l12 12M18 6 6 18" /></Glyph>}
                          disabled={pending}
                          onClick={() => toggle(id)}
                        />
                      </span>
                    </div>
                    <TextField
                      label={<>How you coach it <span className="crt-opt">optional · one line</span></>}
                      placeholder={isCustom(id) ? 'e.g. What a first month of this looks like with you' : NOTE_HINTS[id] ?? 'One line on how you coach it'}
                      maxLength={MAX_SPECIALITY_NOTE}
                      value={notes[id] ?? ''}
                      disabled={pending}
                      onChange={(e) => {
                        touch();
                        setNotes((n) => ({ ...n, [id]: e.target.value }));
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="idx-card" aria-labelledby="spx-pick-t">
        <h2 className="idx-card__t" id="spx-pick-t">Pick from the list</h2>
        {SPECIALITY_GROUPS.map((g) => (
          <div key={g.label} className="spx-group" role="group" aria-label={g.label}>
            <span className="spx-group__k">{g.label}</span>
            <div className="spx-chips">
              {g.ids.map((id) => {
                const at = list.indexOf(id);
                const on = at >= 0;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`spx-chip${on ? ' is-on' : ''}`}
                    aria-pressed={on}
                    disabled={pending || (!on && full)}
                    onClick={() => toggle(id)}
                  >
                    {on && <span className="spx-chip__n" aria-hidden="true">{at + 1}</span>}
                    {labelFor(id, SPECIALITIES)}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {full && <p className="xpx-hint" style={{ margin: 0 }}>That’s {SPECIALITY_CAP}. Remove one to pick another.</p>}

        <div className="spx-own">
          <TextField
            label="Not listed? Add your own"
            placeholder="e.g. Kettlebell training"
            maxLength={MAX_ITEM_LENGTH - 7}
            value={own}
            disabled={pending || full}
            onChange={(e) => setOwn(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addOwn();
              }
            }}
          />
          <Button variant="secondary" disabled={pending || full || !own.trim()} onClick={addOwn}>
            Add
          </Button>
        </div>
      </section>

      <SavePin pending={pending} dirty={dirty} message={message} />
    </form>
  );
}

/** What Save compares: the list in order, and the lines the server would keep (trimmed, non-empty, still on the list). */
function snap(list: string[], notes: Record<string, string>) {
  return {
    list: list.join('|'),
    notes: JSON.stringify(list.filter((id) => notes[id]?.trim()).map((id) => [id, notes[id].trim()])),
  };
}
