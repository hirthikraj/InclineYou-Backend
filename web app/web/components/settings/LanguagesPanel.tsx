'use client';

import { useEffect, useState, useTransition } from 'react';

import { SavePin } from '@/components/settings/IdentityForm';
import { usePublishDraft } from '@/components/settings/ProfileDraft';
import { ChevronUp, Glyph, Plus } from '@/components/shell/Icons';
import type { Message } from '@/lib/auth/copy';
import { saveLanguages } from '@/lib/profile/actions';
import type { Identity } from '@/lib/profile/api';
import { LANGUAGE_LEVELS, NATIVE, levelOf } from '@/lib/profile/languages';
import { MAX_ITEM_LENGTH, MAX_LIST } from '@/lib/profile/lists';
import { LANGUAGES, LANGUAGES_ON_CARD, customId, isCustom, labelFor } from '@/lib/setup/options';
import { Button } from '@/web-components/ui/Button';
import { TextField } from '@/web-components/ui/Field';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';

/**
 * THE LANGUAGES TAB, redrawn from the reference (4 Dec 2026, V59).
 *
 *   · **Languages you coach in**: in the order clients read them, each with its level (fluent · comfortable · basic),
 *     an up arrow and a remove. The first `LANGUAGES_ON_CARD` are named on the page; the rest become a count.
 *   · **Add a language**: the catalogue with each language's own script, and *Another language*.
 *
 * Two things in the reference are not here, on purpose. There is no client search, so nothing says clients can search
 * by language. And the message-language card waits for translated, checked message wording: every message is English
 * today (owner's call, 4 Dec 2026).
 */
export function LanguagesPanel({ initial }: { initial: Identity }) {
  const [saved, setSaved] = useState(() => snap(initial.languages, initial.languageLevels));
  const [list, setList] = useState<string[]>(initial.languages);
  const [levels, setLevels] = useState<Record<string, string>>(initial.languageLevels);
  const [own, setOwn] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const publish = usePublishDraft();

  useEffect(() => {
    publish({ languages: list, languageLevels: levels });
  }, [publish, list, levels]);

  const now = snap(list, levels);
  const listDirty = now.list !== saved.list;
  const levelsDirty = now.levels !== saved.levels;
  const dirty = listDirty || levelsDirty;
  const full = list.length >= MAX_LIST;

  function touch() {
    if (message) setMessage(null);
  }
  function add(id: string) {
    touch();
    setList((l) => (l.includes(id) || l.length >= MAX_LIST ? l : [...l, id]));
  }
  function remove(id: string) {
    touch();
    setList((l) => l.filter((x) => x !== id));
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
    const known = LANGUAGES.find((o) => o.label.toLowerCase() === label.toLowerCase());
    add(known ? known.id : customId(label));
    setOwn('');
  }

  function submit() {
    setMessage(null);
    start(async () => {
      const result = await saveLanguages(list, levelsDirty || listDirty ? levels : undefined);
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      const id = result.identity;
      setList(id.languages);
      setLevels(id.languageLevels);
      setSaved(snap(id.languages, id.languageLevels));
      setMessage({
        tone: 'ok',
        icon: 'check',
        lead: 'Saved.',
        rest: id.languages.length > 0 ? `${labelFor(id.languages[0], LANGUAGES)} shows first on your profile.` : 'Your profile lists none.',
      });
    });
  }

  const addable = LANGUAGES.filter((o) => !list.includes(o.id));

  return (
    <form
      className="idx lgx"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="idx-card" aria-labelledby="lgx-t">
        <h2 className="idx-card__t" id="lgx-t">Languages you coach in</h2>
        <p className="idx-card__sub">
          The ones you use on the floor, not the ones you can only read. Your first {LANGUAGES_ON_CARD} show on your profile, in this order.
        </p>
        {list.length === 0 ? (
          <p className="crt-empty">None yet. Add the languages you coach in from the list below.</p>
        ) : (
          <ol className="lgx-list">
            {list.map((id, i) => {
              const label = labelFor(id, LANGUAGES);
              const shown = i < LANGUAGES_ON_CARD;
              return (
                <li key={id} className="lgx-item">
                  <span className="spx-item__n" aria-hidden="true">{i + 1}</span>
                  <span className="lgx-item__t">
                    <b>
                      {label}
                      {!isCustom(id) && NATIVE[id] && <span className="lgx-native" lang={id}> {NATIVE[id]}</span>}
                    </b>
                    <span>{i === 0 ? 'Shown first on your profile' : shown ? 'Shown on your profile' : `Counted as “and more” after the first ${LANGUAGES_ON_CARD}`}</span>
                  </span>
                  <Segment label={`How well you coach in ${label}`} mode="single">
                    {LANGUAGE_LEVELS.map((l) => (
                      <SegmentButton
                        key={l.id}
                        mode="single"
                        pressed={levelOf(levels, id) === l.id}
                        disabled={pending}
                        onClick={() => {
                          touch();
                          setLevels((x) => ({ ...x, [id]: l.id }));
                        }}
                      >
                        {l.label}
                      </SegmentButton>
                    ))}
                  </Segment>
                  <span className="crt-card__acts">
                    <Button variant="ghost" size="sm" iconOnly label={`Move ${label} up`} icon={<ChevronUp size={16} />} disabled={pending || i === 0} onClick={() => moveUp(id)} />
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      label={`Remove ${label}`}
                      icon={<Glyph size={16}><path d="M6 6l12 12M18 6 6 18" /></Glyph>}
                      disabled={pending}
                      onClick={() => remove(id)}
                    />
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="lgx-legend">
          {LANGUAGE_LEVELS.map((l, i) => (
            <span key={l.id}>
              <b>{l.label}</b> {l.means}{i < LANGUAGE_LEVELS.length - 1 ? '. ' : '.'}
            </span>
          ))}
        </p>
      </section>

      <section className="idx-card" aria-labelledby="lgx-add-t">
        <h2 className="idx-card__t" id="lgx-add-t">Add a language</h2>
        {addable.length > 0 && (
          <div className="spx-chips" role="group" aria-label="Add a language">
            {addable.map((o) => (
              <button key={o.id} type="button" className="spx-chip" disabled={pending || full} onClick={() => add(o.id)}>
                <Plus size={13} /> {o.label}
                {NATIVE[o.id] && <span className="lgx-native" lang={o.id}>{NATIVE[o.id]}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="spx-own">
          <TextField
            label="Another language"
            placeholder="e.g. Tulu, Konkani, Arabic"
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

/** What Save compares: the list in order, and each one's effective level (absent is fluent, as the server reads it). */
function snap(list: string[], levels: Record<string, string>) {
  return { list: list.join('|'), levels: list.map((id) => levelOf(levels, id)).join('|') };
}
