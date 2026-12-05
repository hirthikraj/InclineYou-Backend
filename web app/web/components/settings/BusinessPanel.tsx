'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { SaveRow } from '@/components/settings/IdentityForm';
import { Building, Chevron, Pin, Rupee, Wallet } from '@/components/shell/Icons';
import type { Message } from '@/lib/auth/copy';
import { saveBusiness } from '@/lib/practice/actions';
import type { BusinessSide } from '@/lib/practice/api';
import { BUSINESS_LIMITS, INDIAN_STATES, addressLines, type BusinessWire, type BusinessWrite } from '@/lib/practice/types';
import { TRAINING_MODES } from '@/lib/profile/work';
import { Card } from '@/web-components/ui/Card';
import { Select } from '@/web-components/ui/Select';
import { TextField } from '@/web-components/ui/Field';

/**
 * Settings → Business (api-contract 1.2, bz-a1/bz-a2; V46) — THE WORKSPACE'S BUSINESS, laid out from the 5 Dec 2026
 * reference: the form on the left (who the business is; how clients reach it and where it is), and on the right how a
 * receipt looks with these details, beside the four places the rest of the business is set.
 *
 * One business per workspace. Its name IS the workspace's name, so renaming it here renames the workspace. One form and
 * one Save: the server takes the whole thing. The UPI ID is edited on Business → Payment setup (V50) and not sent here.
 * Only the workspace's OWNER may change it; anybody else sees the fields read-only and a line saying so.
 *
 * ## What the reference shows that this does not
 *
 * - **A logo and Upload logo**: there is no image store in this backend (V33 said so about the profile photo), and the
 *   receipt draws no logo.
 * - **Tax and receipts** (a GST switch, a receipt number prefix, the next number): no tax fields by the owner's call
 *   (22 Nov 2026), and a receipt's number is the first eight characters of its payment's id, not a running series.
 * - **Your terms** (cancelling, pack expiry, refunds and pauses): nothing stores them and no receipt or pack prints them.
 * - **"Leave the business phone blank to use the number you sign in with"**: a blank phone prints no phone on a receipt,
 *   and the hint says so.
 * - **A sample receipt**: the preview uses the trainer's newest real payment, and with none it says so instead.
 */
type Draft = {
  name: string;
  tagline: string;
  phone: string;
  email: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
};

function draftOf(b: BusinessWire): Draft {
  const a = b.address ?? {};
  return {
    name: b.name,
    tagline: b.tagline ?? '',
    phone: (b.phone ?? '').replace(/^\+91/, ''),
    email: b.email ?? '',
    line1: a.line1 ?? '',
    line2: a.line2 ?? '',
    city: a.city ?? '',
    state: a.state ?? '',
    pincode: a.pincode ?? '',
  };
}

const orNull = (v: string) => (v.trim() === '' ? null : v.trim());

/** Three names a solo trainer might trade under, from their own: "HR Strength", "Hirthikraj Fitness", "HR Coaching". */
function suggestionsFor(name: string): string[] {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const first = words[0];
  const initials = words.length > 1 ? words.map((w) => w[0].toUpperCase()).join('') : first;
  return [...new Set([`${initials} Strength`, `${first} Fitness`, `${initials} Coaching`])];
}

const inr = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);
const METHOD: Record<string, string> = { upi: 'UPI', cash: 'Cash', bank_transfer: 'Bank transfer' };

export function BusinessPanel({ initial, side }: { initial: BusinessWire; side: BusinessSide }) {
  const [saved, setSaved] = useState(initial);
  const [d, setD] = useState<Draft>(() => draftOf(initial));
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const locked = !saved.canEdit || pending;

  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(saved));
  const put = (k: keyof Draft, v: string) => {
    setD((x) => ({ ...x, [k]: v }));
    if (message) setMessage(null);
  };
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => put(k, e.target.value);
  const leave = (k: keyof Draft) => () => setTouched((t) => ({ ...t, [k]: true }));

  // Shape checks, shown once a field has been left — never while it is still being typed.
  const errors = {
    name: touched.name && !d.name.trim() ? 'Your business needs a name.' : undefined,
    phone: touched.phone && d.phone.trim() && !/^[6-9]\d{9}$/.test(d.phone.replace(/[\s-]/g, '')) ? 'A 10-digit mobile number.' : undefined,
    email: touched.email && d.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim()) ? 'That doesn’t look like an email address.' : undefined,
    pincode: touched.pincode && d.pincode.trim() && !/^[1-9]\d{5}$/.test(d.pincode.trim()) ? 'Six digits, not starting with 0.' : undefined,
  };
  const broken = Object.values(errors).some(Boolean) || !d.name.trim();

  function submit() {
    setTouched({ name: true, phone: true, email: true, pincode: true });
    if (broken) return;
    setMessage(null);
    const write: BusinessWrite = {
      name: d.name.trim(),
      tagline: orNull(d.tagline),
      phone: orNull(d.phone.replace(/[\s-]/g, '')),
      email: orNull(d.email),
      address: { line1: orNull(d.line1), line2: orNull(d.line2), city: orNull(d.city), state: orNull(d.state), pincode: orNull(d.pincode) },
      // No upiVpa: it lives on Business → Payment setup since V50, and an absent key leaves it as it is.
    };
    start(async () => {
      const r = await saveBusiness(write);
      if (!r.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: r.message });
        return;
      }
      setSaved(r.business);
      setD(draftOf(r.business));
      setTouched({});
      setMessage({ tone: 'ok', icon: 'check', lead: 'Saved.', rest: 'Every receipt shows these details from now on.' });
    });
  }

  const sameAsMe = !!side.trainerName && d.name.trim() === side.trainerName.trim();
  const tries = saved.canEdit && (sameAsMe || !d.name.trim()) ? suggestionsFor(side.trainerName) : [];
  const where = addressLines({ line1: d.line1, line2: d.line2, city: d.city, state: d.state, pincode: d.pincode });
  const shortPlace = [d.city.trim(), d.state].filter(Boolean).join(', ');

  return (
    <form
      className="acxw"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="acx2">
        <div className="acx2__col">
          <Card title="Your business">
            <p className="small bz-lede">How your business appears on the receipts clients get when they pay you.</p>
            {!saved.canEdit && <p className="small bz-lock">Only the owner of this workspace can change these details.</p>}
            <TextField
              label="Business name"
              hint={
                sameAsMe
                  ? 'Same as your own name — fine if you train under your name. It is also this workspace’s name.'
                  : 'Also the name of this workspace. Clients see it on their receipts.'
              }
              value={d.name}
              maxLength={BUSINESS_LIMITS.name}
              error={errors.name}
              disabled={locked}
              onBlur={leave('name')}
              onChange={set('name')}
            />
            {tries.length > 0 && (
              <div className="bz-try" aria-label="Name ideas">
                <span className="small">Try:</span>
                {tries.map((t) => (
                  <button key={t} type="button" className="bz-try__b" disabled={locked} onClick={() => put('name', t)}>
                    {t}
                  </button>
                ))}
              </div>
            )}
            <TextField
              className="mt3"
              label={<>Tagline <Optional /></>}
              hint={`${d.tagline.length}/${BUSINESS_LIMITS.tagline} · Under the name on receipts. Your profile headline is set separately.`}
              placeholder="Strength training for busy people"
              value={d.tagline}
              maxLength={BUSINESS_LIMITS.tagline}
              disabled={locked}
              onChange={set('tagline')}
            />
          </Card>

          <Card title="Contact and address">
            <p className="small bz-lede">Printed on receipts. Leave any of it blank and the receipt leaves it out.</p>
            <div className="bz-row">
              <TextField
                label={<>Business phone <Optional /></>}
                hint="If clients should call a number other than the one you sign in with."
                inputMode="numeric"
                autoComplete="off"
                placeholder="98xxxxxx10"
                value={d.phone}
                maxLength={12}
                error={errors.phone}
                disabled={locked}
                onBlur={leave('phone')}
                onChange={set('phone')}
              />
              <TextField
                label={<>Business email <Optional /></>}
                hint="Shown on receipts."
                type="email"
                autoComplete="off"
                placeholder="hello@yourstudio.in"
                value={d.email}
                maxLength={BUSINESS_LIMITS.email}
                error={errors.email}
                disabled={locked}
                onBlur={leave('email')}
                onChange={set('email')}
              />
            </div>
            <TextField className="mt3" label={<>Address <Optional /></>} placeholder="Building, street" value={d.line1}
              maxLength={BUSINESS_LIMITS.line} disabled={locked} onChange={set('line1')} />
            <TextField className="mt2" label={<span className="vh">Address, second line</span>} placeholder="Area, landmark"
              value={d.line2} maxLength={BUSINESS_LIMITS.line} disabled={locked} onChange={set('line2')} />
            <div className="bz-row3 mt3">
              <TextField label="City" value={d.city} maxLength={BUSINESS_LIMITS.city} disabled={locked} onChange={set('city')} />
              <TextField label="PIN code" inputMode="numeric" placeholder="600020" value={d.pincode} maxLength={6} error={errors.pincode}
                disabled={locked} onBlur={leave('pincode')} onChange={set('pincode')} />
              <Select
                label="State"
                value={d.state}
                disabled={locked}
                onChange={set('state')}
                options={[{ value: '', label: 'Choose' }, ...INDIAN_STATES.map((s) => ({ value: s, label: s }))]}
              />
            </div>
            {shortPlace && <p className="small mt3">On a receipt: {where.join(', ')}</p>}
          </Card>

          {saved.canEdit && (
            <div className="bz-save">
              {dirty || pending || message ? <MessageSlot message={message} /> : null}
              <SaveRow pending={pending} dirty={dirty} />
            </div>
          )}
        </div>

        <div className="acx2__col bz-side">
          <Card
            title="How a receipt looks"
            actions={side.lastPayment ? <span className="small">Your last payment</span> : null}
          >
            <Receipt d={d} where={where} side={side} />
          </Card>

          <Card className="bz-links">
            <BizLink
              href="/business/payment-setup"
              icon={<Wallet size={16} />}
              title="Payment setup"
              sub={[
                saved.upiVpa ? `UPI ${saved.upiVpa}` : 'No UPI ID yet',
                saved.partPayments ? 'part payments allowed' : 'no part payments',
              ].join(' · ')}
            />
            <BizLink
              href="/settings/profile/work"
              icon={<Pin size={16} />}
              title="Where and when you work"
              sub={
                [
                  side.trainingModes
                    .map((m) => TRAINING_MODES.find((t) => t.id === m)?.label)
                    .filter(Boolean)
                    .join(', '),
                  side.city,
                ].filter(Boolean).join(' · ') || 'On your profile'
              }
            />
            <BizLink
              href="/business/packages"
              icon={<Rupee size={16} />}
              title="Packages"
              sub={
                side.packs
                  ? side.packs.count === 0
                    ? 'No packs on your price list yet'
                    : `${side.packs.count} ${side.packs.count === 1 ? 'pack' : 'packs'}${side.packs.fromPerSession ? ` · from ${inr(side.packs.fromPerSession)} a session` : ''}`
                  : 'Your price list'
              }
            />
            <BizLink
              href="/business/gym"
              icon={<Building size={16} />}
              title="Gym share"
              sub={side.gymName ? `With ${side.gymName}` : 'Not working with a gym'}
            />
          </Card>
        </div>
      </div>
    </form>
  );
}

/**
 * The receipt as a client gets it (`/me/payments/receipt/[id]`): the same rows in the same order, with the business
 * block drawn from the form as it is typed. The rows are the trainer's newest real payment; with none there is nothing
 * to draw them from, so it says so rather than make a client up.
 */
function Receipt({ d, where, side }: { d: Draft; where: string[]; side: BusinessSide }) {
  const p = side.lastPayment;
  const name = d.name.trim() || 'Your business';
  const phone = d.phone.trim() ? `+91 ${d.phone.trim()}` : '';
  return (
    <div className="bz-rc" aria-label="Receipt preview">
      <div className="bz-rc__hd">
        <div className="bz-rc__biz">
          <b>{name}</b>
          {d.tagline.trim() && <span>{d.tagline.trim()}</span>}
          {where.length > 0 && <span>{where.join(', ')}</span>}
          {(phone || d.email.trim()) && <span>{[phone, d.email.trim()].filter(Boolean).join(' · ')}</span>}
        </div>
        {p && (
          <div className="bz-rc__no">
            <span>Receipt</span>
            <b className="mono">{p.number}</b>
            <span>{new Date(p.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}</span>
          </div>
        )}
      </div>
      {p ? (
        <>
          <p className="bz-rc__from">Paid by <b>{p.clientName}</b></p>
          <div className="bz-rc__line">
            <span>{p.packageName}</span>
            <span>{inr(p.amount)}</span>
          </div>
          <div className="bz-rc__total">
            <span>Total paid</span>
            <b>{inr(p.amount)}</b>
          </div>
          {(p.method || p.reference) && (
            <p className="bz-rc__how">
              {[p.method ? `Paid by ${METHOD[p.method] ?? p.method}` : null, p.reference ? `Ref ${p.reference}` : null].filter(Boolean).join(' · ')}
            </p>
          )}
        </>
      ) : (
        <p className="bz-rc__none">Your first payment shows here as its receipt: who paid, for which pack, how much and how.</p>
      )}
      <p className="bz-rc__ft">A receipt for your records — not a tax invoice.</p>
    </div>
  );
}

function BizLink({ href, icon, title, sub }: { href: string; icon: React.ReactNode; title: string; sub: string }) {
  return (
    <Link href={href} className="bz-link">
      <span className="bz-link__ic" aria-hidden="true">{icon}</span>
      <span className="bz-link__t">
        <b>{title}</b>
        <span>{sub}</span>
      </span>
      <span className="bz-link__go" aria-hidden="true"><Chevron size={14} /></span>
    </Link>
  );
}

function Optional() {
  return <span style={{ fontWeight: 400, color: 'var(--tx-ink-3)' }}>optional</span>;
}
