'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';

import { AddOwn } from '@/components/setup/AddOwn';
import { SavePin } from '@/components/settings/IdentityForm';
import { usePublishDraft } from '@/components/settings/ProfileDraft';
import { Check, ChevronUp, Dumbbell, Glyph, Plus, Star } from '@/components/shell/Icons';
import type { Message } from '@/lib/auth/copy';
import { saveCertifications } from '@/lib/profile/actions';
import type { CertificationDetail, Identity } from '@/lib/profile/api';
import {
  ADDABLE,
  CERT_CATEGORIES,
  inCategory,
  metaOf,
  titleOf,
  type CertCategory,
} from '@/lib/profile/certification-meta';
import {
  FIRST_CERT_YEAR,
  MAX_CERTIFICATIONS,
  MAX_CERT_NUMBER,
  MAX_STUDYING,
  cleanCertifications,
  cleanDetails,
  expiryOf,
} from '@/lib/profile/certifications';
import { CERTIFICATIONS, NOT_CERTIFIED, customId, isCustom, labelFor } from '@/lib/setup/options';
import { Button } from '@/web-components/ui/Button';
import { Chip } from '@/web-components/ui/Chip';
import { ChoiceList } from '@/web-components/ui/ChoiceList';
import { TextField } from '@/web-components/ui/Field';
import { SearchField } from '@/web-components/ui/SearchField';
import { Select } from '@/web-components/ui/Select';
import { Switch } from '@/web-components/ui/Switch';
import { Tag } from '@/web-components/ui/Tag';

/**
 * THE CERTIFICATIONS TAB, redrawn from the reference (4 Dec 2026, V56).
 *
 *   · **Certifications**: "I have certifications" or "Not certified yet". The second is a real answer, because India
 *     has no licence for personal trainers.
 *   · **Yours**: the list in the order clients read it. The first shown one is marked as such, and the up arrow moves a
 *     certificate higher. Each card holds the trainer's own record: the year earned, the month it runs out (if it does)
 *     and the certificate number. *Show on profile* off keeps one on the list and off the page, the invite and the
 *     portal. Only the NAME reaches a client; the year, expiry and number are the trainer's own, and the card says so
 *     rather than implying a client sees them.
 *   · **Add a certification**: a search, the catalogue by category, and *Add your own*.
 *   · **Studying for one?**: the certificate and the month it's expected. Not shown to clients yet.
 *
 * There is no upload of the certificate itself (no file store) and no reminder before one runs out (nothing sends on
 * its own). The screen flags a lapsed or soon-due certificate, and a CPR card with no date, while the trainer is here.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Details = Record<string, CertificationDetail>;

export function CertificationsPanel({ initial }: { initial: Identity }) {
  const [saved, setSaved] = useState(() => snapshot(initial));
  const [list, setList] = useState<string[]>(initial.certifications);
  const [details, setDetails] = useState<Details>(initial.certificationDetails);
  const [studyingFor, setStudyingFor] = useState(initial.studyingFor);
  const [studyingExpected, setStudyingExpected] = useState(initial.studyingExpected);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const publish = usePublishDraft();
  /* "Not certified yet" puts the list aside rather than throwing it away, so a mis-click back restores it before Save. */
  const [aside, setAside] = useState<string[]>([]);

  const notCertified = list.includes(NOT_CERTIFIED);
  const mine = list.filter((id) => id !== NOT_CERTIFIED);
  const firstShown = mine.find((id) => !details[id]?.hidden);

  useEffect(() => {
    publish({ certifications: list, certificationDetails: details });
  }, [publish, list, details]);

  const now = snapshot({ certifications: list, certificationDetails: details, studyingFor, studyingExpected });
  const listDirty = now.list.join('|') !== saved.list.join('|');
  const detailsDirty = now.details !== saved.details;
  const studyDirty = now.studyingFor !== saved.studyingFor || now.studyingExpected !== saved.studyingExpected;
  const dirty = listDirty || detailsDirty || studyDirty;

  function touch() {
    if (message) setMessage(null);
  }
  function setDetail(id: string, patch: Partial<CertificationDetail>) {
    touch();
    setDetails((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  }
  function add(id: string) {
    touch();
    setList((l) => (l.includes(id) ? l : [...l.filter((x) => x !== NOT_CERTIFIED), id]));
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
  function chooseMode(mode: 'have' | 'none') {
    touch();
    if (mode === 'none' && !notCertified) {
      setAside(mine);
      setList([NOT_CERTIFIED]);
    } else if (mode === 'have' && notCertified) {
      setList(aside);
    }
  }

  function submit() {
    setMessage(null);
    start(async () => {
      const result = await saveCertifications(list, {
        ...(detailsDirty || listDirty ? { details } : {}),
        ...(studyDirty ? { studyingFor, studyingExpected } : {}),
      });
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      const id = result.identity;
      setSaved(snapshot(id));
      setList(id.certifications);
      setDetails(id.certificationDetails);
      setStudyingFor(id.studyingFor);
      setStudyingExpected(id.studyingExpected);
      const shown = id.certifications.filter((c) => c !== NOT_CERTIFIED && !id.certificationDetails[c]?.hidden).length;
      setMessage({
        tone: 'ok',
        icon: 'check',
        lead: 'Saved.',
        rest: id.certifications.includes(NOT_CERTIFIED)
          ? 'Your profile says you’re not certified yet.'
          : shown > 0
            ? `Clients see ${shown === 1 ? 'one certificate' : `${shown} certificates`} on your profile, marked self-declared.`
            : 'Your profile lists none.',
      });
    });
  }

  return (
    <form
      className="idx crt"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="idx-card" aria-labelledby="crt-t">
        <h2 className="idx-card__t" id="crt-t">Certifications</h2>
        <p className="idx-card__sub">Optional. India has no licence for personal trainers, so “Not certified yet” is a real answer.</p>
        <ChoiceList
          name="crt-mode"
          label="Your certifications"
          className="crt-mode"
          value={[notCertified ? 'none' : 'have']}
          onChange={([m]) => chooseMode(m as 'have' | 'none')}
          options={[
            { id: 'have', text: <span className="idx-opt"><b>I have certifications</b><span>Add them below, most important first.</span></span> },
            { id: 'none', text: <span className="idx-opt"><b>Not certified yet</b><span>Your profile says so plainly. Add one whenever you pass.</span></span> },
          ]}
        />
        {notCertified && aside.length > 0 && (
          <p className="crt-note">
            Saving takes {aside.length === 1 ? 'your certificate' : `your ${aside.length} certificates`} off your
            profile, with what you added about {aside.length === 1 ? 'it' : 'them'}.
          </p>
        )}
      </section>

      {!notCertified && (
        <>
          <section className="idx-card" aria-labelledby="crt-yours-t">
            <h2 className="idx-card__t" id="crt-yours-t">
              Yours {mine.length > 0 && <span className="crt-n tnum">{mine.length}</span>}
            </h2>
            {mine.length === 0 ? (
              <p className="crt-empty">None yet. Add the ones you hold from the list below, or add your own.</p>
            ) : (
              <>
                <p className="idx-card__sub">Clients read them in this order. Only the name is shown; the year, expiry and number are your record.</p>
                <ol className="crt-list">
                  {mine.map((id, i) => (
                    <CertCard
                      key={id}
                      id={id}
                      first={id === firstShown}
                      canMoveUp={i > 0}
                      detail={details[id] ?? {}}
                      disabled={pending}
                      onDetail={(patch) => setDetail(id, patch)}
                      onMoveUp={() => moveUp(id)}
                      onRemove={() => remove(id)}
                    />
                  ))}
                </ol>
              </>
            )}
          </section>

          <AddSection chosen={mine} disabled={pending} onAdd={add} />
        </>
      )}

      <section className="idx-card" aria-labelledby="crt-study-t">
        <h2 className="idx-card__t" id="crt-study-t">Studying for one? <span className="crt-opt">Optional</span></h2>
        <p className="idx-card__sub">For your own record for now; clients don’t see it. Move it up to your list when you pass.</p>
        <div className="crt-study">
          <TextField
            label="Certificate"
            value={studyingFor}
            maxLength={MAX_STUDYING}
            placeholder="e.g. NSCA — CSCS"
            disabled={pending}
            onChange={(e) => {
              touch();
              setStudyingFor(e.target.value);
            }}
          />
          <MonthField
            id="crt-study-m"
            label="Expected"
            value={studyingExpected}
            emptyLabel="Month"
            years={range(new Date().getFullYear(), new Date().getFullYear() + 5)}
            disabled={pending}
            onChange={(v) => {
              touch();
              setStudyingExpected(v);
            }}
          />
        </div>
      </section>

      <p className="crt-foot">
        <ShieldGlyph />
        <span>We don’t check these. Clients see them marked as self-declared, so list only what you could show if asked.</span>
      </p>

      <SavePin pending={pending} dirty={dirty} message={message} />
    </form>
  );
}

/* ── one certificate ─────────────────────────────────────────────────────────────────────────────────────────────── */

function CertCard({
  id,
  first,
  canMoveUp,
  detail,
  disabled,
  onDetail,
  onMoveUp,
  onRemove,
}: {
  id: string;
  first: boolean;
  canMoveUp: boolean;
  detail: CertificationDetail;
  disabled: boolean;
  onDetail: (patch: Partial<CertificationDetail>) => void;
  onMoveUp: () => void;
  onRemove: () => void;
}) {
  const label = labelFor(id, CERTIFICATIONS);
  const title = isCustom(id) ? label : titleOf(label);
  const meta = metaOf(id);
  const sub = isCustom(id) ? 'Added by you' : [meta.issuer, meta.categoryLabel].filter(Boolean).join(' · ');
  const shown = !detail.hidden;
  const expiry = expiryOf(detail.validUntil);
  const thisYear = new Date().getFullYear();
  const base = `crt-${id.replace(/[^a-z0-9]/gi, '-')}`;

  let flag: { tone: 'warn' | 'info'; text: string } | null = null;
  if (expiry === 'lapsed') {
    flag = shown
      ? { tone: 'warn', text: `Ran out in ${monthLong(detail.validUntil!)}. It’s still on your profile: add the renewed date, or switch it off.` }
      : { tone: 'info', text: `Ran out in ${monthLong(detail.validUntil!)}. Off your profile until you add the renewed date and switch it back on.` };
  } else if (expiry === 'soon') {
    flag = { tone: 'warn', text: `Runs out in ${monthLong(detail.validUntil!)}. Book your renewal now so it doesn’t lapse.` };
  } else if (expiry === 'none' && meta.lastsYears) {
    flag = { tone: 'info', text: `${title === 'CPR & First Aid' ? 'CPR' : 'This'} usually lasts ${meta.lastsYears} years. Add when yours runs out.` };
  }

  return (
    <li className={`crt-card${shown ? '' : ' is-hidden'}`}>
      <div className="crt-card__hd">
        <CategoryIcon category={isCustom(id) ? null : meta.category} />
        <span className="crt-card__t">
          <b>{title}</b>
          <span>{sub}</span>
        </span>
        {first && shown && <Tag tone="ok">Shown first</Tag>}
        {!shown && <Tag>Hidden</Tag>}
        <span className="crt-card__acts">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            label={`Move ${title} up`}
            icon={<ChevronUp size={16} />}
            disabled={disabled || !canMoveUp}
            onClick={onMoveUp}
          />
          <Button variant="ghost" size="sm" iconOnly label={`Remove ${title}`} icon={<CrossGlyph />} disabled={disabled} onClick={onRemove} />
        </span>
      </div>

      <div className="crt-card__f">
        <Select
          label="Year earned"
          value={detail.year ? String(detail.year) : ''}
          disabled={disabled}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onDetail({ year: e.target.value ? Number(e.target.value) : undefined })}
          options={[{ value: '', label: 'Not given' }, ...range(thisYear, FIRST_CERT_YEAR).map((y) => ({ value: String(y), label: String(y) }))]}
        />
        <MonthField
          id={`${base}-until`}
          label="Valid until"
          hint="Only if it expires"
          value={detail.validUntil ?? ''}
          emptyLabel="No expiry"
          years={range(thisYear - 10, thisYear + 10)}
          disabled={disabled}
          onChange={(v) => onDetail({ validUntil: v || undefined })}
        />
        <TextField
          label="Certificate no."
          hint="Optional"
          value={detail.number ?? ''}
          maxLength={MAX_CERT_NUMBER}
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => onDetail({ number: e.target.value || undefined })}
        />
      </div>

      <div className="crt-card__ft">
        {flag ? <p className={`crt-flag crt-flag--${flag.tone}`}>{flag.text}</p> : <span />}
        <span className="crt-show">
          <span id={`${base}-show`}>Show on profile</span>
          <Switch checked={shown} disabled={disabled} label={`Show ${title} on your profile`} onChange={(on) => onDetail({ hidden: on ? undefined : true })} />
        </span>
      </div>
    </li>
  );
}

/* ── the catalogue ───────────────────────────────────────────────────────────────────────────────────────────────── */

function AddSection({ chosen, disabled, onAdd }: { chosen: string[]; disabled: boolean; onAdd: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'popular' | CertCategory>('popular');
  const [adding, setAdding] = useState(false);
  const full = chosen.length >= MAX_CERTIFICATIONS;
  const q = query.trim().toLowerCase();

  const rows = useMemo(
    () =>
      ADDABLE.filter((o) =>
        q ? `${o.label} ${o.note ?? ''} ${metaOf(o.id).issuer}`.toLowerCase().includes(q) : inCategory(o, cat),
      ),
    [q, cat],
  );

  return (
    <section className="idx-card" aria-labelledby="crt-add-t">
      <h2 className="idx-card__t" id="crt-add-t">Add a certification</h2>
      <SearchField
        label="Search certifications"
        placeholder="Search by name or who issued it"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        count={q ? { shown: rows.length, total: ADDABLE.length, noun: 'certifications' } : undefined}
      />
      {!q && (
        <div className="crt-cats" role="group" aria-label="Show">
          {CERT_CATEGORIES.map((c) => (
            <Chip key={c.id} pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.label}
            </Chip>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="crt-empty">Nothing matches “{query.trim()}”. Add your own: written exactly as it appears on your certificate.</p>
      ) : (
        <ul className="crt-pick">
          {rows.map((o) => {
            const on = chosen.includes(o.id);
            const meta = metaOf(o.id);
            return (
              <li key={o.id} className="crt-pick__r">
                <CategoryIcon category={meta.category} />
                <span className="crt-pick__t">
                  <b>{titleOf(o.label)}</b>
                  <span>{meta.issuer}{o.note && !o.note.startsWith(meta.issuer) ? ` · ${o.note}` : ''}</span>
                </span>
                {on ? (
                  <span className="crt-added"><Check size={14} /> Added</span>
                ) : (
                  <Button variant="secondary" size="sm" disabled={disabled || full} onClick={() => onAdd(o.id)}>
                    Add
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {full && <p className="crt-note">That’s the most a profile holds ({MAX_CERTIFICATIONS}). Remove one to add another.</p>}

      {adding ? (
        <AddOwn
          id="crt-own"
          label="Add your own"
          placeholder="K11 — Sports Nutrition"
          hint="Written exactly as it appears on your certificate."
          onCancel={() => setAdding(false)}
          onAdd={(label) => {
            const id = customId(label);
            if (!chosen.includes(id)) onAdd(id);
            setAdding(false);
          }}
        />
      ) : (
        <button type="button" className="crt-own" disabled={disabled || full} onClick={() => setAdding(true)}>
          <Plus size={14} /> Not listed? Add your own
        </button>
      )}
    </section>
  );
}

/* ── small parts ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * A month as two selects, month and year, and not `<input type="month">`: that is an OS control in a light popup
 * whatever the theme (`GymPanels`' note). Half an answer is held here until the other half is picked, and only a whole
 * `YYYY-MM` or `''` goes up.
 */
function MonthField({
  id,
  label,
  hint,
  value,
  emptyLabel,
  years,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  emptyLabel: string;
  years: number[];
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  const [m, setM] = useState(value ? value.slice(5, 7) : '');
  const [y, setY] = useState(value ? value.slice(0, 4) : '');
  /* A save or a reset from above wins over a half-typed pair (render-time reset). */
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (value) {
      setM(value.slice(5, 7));
      setY(value.slice(0, 4));
    } else if (m && y) {
      setM('');
      setY('');
    }
  }
  const half = (m === '') !== (y === '');
  function pick(nm: string, ny: string) {
    setM(nm);
    setY(ny);
    onChange(nm && ny ? `${ny}-${nm}` : '');
  }
  const yearList = value && !years.includes(Number(value.slice(0, 4))) ? [Number(value.slice(0, 4)), ...years] : years;

  return (
    <div className="crt-month" role="group" aria-labelledby={`${id}-l`}>
      <span className="fld__l" id={`${id}-l`}>{label}</span>
      <div className="crt-month__p">
        <Select
          hideLabel
          label={`${label}: month`}
          value={m}
          disabled={disabled}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => pick(e.target.value, y)}
          options={[{ value: '', label: emptyLabel }, ...MONTHS.map((n, i) => ({ value: String(i + 1).padStart(2, '0'), label: n }))]}
        />
        <Select
          hideLabel
          label={`${label}: year`}
          value={y}
          disabled={disabled}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => pick(m, e.target.value)}
          options={[{ value: '', label: 'Year' }, ...yearList.map((n) => ({ value: String(n), label: String(n) }))]}
        />
      </div>
      <span className={`crt-month__h${half ? ' is-warn' : ''}`}>{half ? `Pick the ${m ? 'year' : 'month'} too.` : hint ?? ''}</span>
    </div>
  );
}

function CategoryIcon({ category }: { category: CertCategory | null }) {
  const glyph =
    category === 'personal' ? <Dumbbell size={16} />
    : category === 'speciality' ? <Star size={16} />
    : category === 'nutrition' ? (
      <Glyph size={16}>
        <path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14Z" />
        <path d="M5 19 13 11" />
      </Glyph>
    )
    : category === 'safety' ? (
      <Glyph size={16}>
        <path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6Z" />
      </Glyph>
    )
    : (
      <Glyph size={16}>
        <rect x="4" y="5" width="16" height="12" rx="2" />
        <path d="M8 21l4-3 4 3M8 9h8M8 12.5h5" />
      </Glyph>
    );
  return <span className={`crt-ic crt-ic--${category ?? 'own'}`} aria-hidden="true">{glyph}</span>;
}

function CrossGlyph() {
  return (
    <Glyph size={16}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Glyph>
  );
}

function ShieldGlyph() {
  return (
    <Glyph size={16}>
      <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6Z" />
      <path d="m9 12 2 2 4-4" />
    </Glyph>
  );
}

function range(from: number, to: number): number[] {
  const out: number[] = [];
  const step = from <= to ? 1 : -1;
  for (let n = from; step > 0 ? n <= to : n >= to; n += step) out.push(n);
  return out;
}

function monthLong(ym: string): string {
  return `${MONTHS_LONG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
}

/** What Save compares against: the list in order, the details as the server would store them, and the two study fields. */
function snapshot(i: Pick<Identity, 'certifications' | 'certificationDetails' | 'studyingFor' | 'studyingExpected'>) {
  const list = cleanCertifications(i.certifications);
  return {
    list,
    details: JSON.stringify(cleanDetails(i.certificationDetails, list)),
    studyingFor: i.studyingFor.trim(),
    studyingExpected: i.studyingExpected,
  };
}
