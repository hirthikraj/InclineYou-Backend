'use client';

import { useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';

import { savePortalSettings } from '@/lib/settings/portal-actions';
import type { PortalPatch, PortalRules, PortalSettings } from '@/lib/settings/portal-api';
import { SESSION_REMINDERS_SENDING } from '@/lib/launch';
import { Calendar, Chart, Check, Clock, Dumbbell, Grid, Note, Rupee, User, Wallet, WhatsApp } from '@/components/shell/Icons';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Message } from '@/web-components/ui/Message';
import { Segment, SegmentButton } from '@/web-components/ui/Segment';
import { Select } from '@/web-components/ui/Select';
import { Switch, SwitchRow } from '@/web-components/ui/Switch';
import { Tag } from '@/web-components/ui/Tag';

/** The roster's half of the head: who is on the portal, and a first name for the preview. Null if the roster failed. */
export interface PortalReach {
  on: number;
  of: number;
  firstName: string | null;
}

/**
 * CLIENT PORTAL — laid out from the 5 Dec 2026 reference: what clients see, what they can do, reminders, and beside them a
 * sketch of the portal that redraws as the switches move.
 *
 * ── EVERY SWITCH IS REAL ────────────────────────────────────────────────────────────────────────────────────────────────
 * Each one is a column (V63, and V11's `clients_see_money`) and each route it governs refuses on its own: the portal shell
 * hides what is off, and the server is the wall. *Book sessions themselves* and *Move or cancel a session* are drawn as
 * Coming soon because nothing on the portal books or moves a session yet: a client asks on WhatsApp.
 *
 * ── EACH CONTROL SAVES ON ITS OWN ───────────────────────────────────────────────────────────────────────────────────────
 * A rule is made once and rarely revisited, and a Save button under a switch is a way to leave it half-set. The switch moves
 * at once and is put back if the server refuses; the card then reads back what the server answered.
 *
 * ── WHAT THE REFERENCE SHOWS THAT THIS DOES NOT ─────────────────────────────────────────────────────────────────────────
 * - *Hide body weight* under progress: the portal's Progress screen is strength and consistency and has no body weight in it;
 *   weight lives in the assessments a client fills in themselves.
 * - *Re-send to N*: an invite goes from the trainer's own WhatsApp, one at a time, so the head links to Joining instead.
 * - *Tell me when it's ready* on reminders: there is nothing to sign up to.
 * - The preview is a sketch of the screen's parts, never a client's data: the trainer cannot read a portal as a client.
 */
const TIMINGS = [
  { value: 'evening_before', label: 'The evening before' },
  { value: 'two_hours_before', label: 'Two hours before' },
];

export function PortalPanel({ initial, reach }: { initial: PortalSettings; reach: PortalReach | null }) {
  const [settings, setSettings] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  function save(key: string, patch: PortalPatch, optimistic: PortalSettings) {
    if (busy) return;
    setError(null);
    const before = settings;
    setSettings(optimistic);
    setBusy(key);
    start(async () => {
      const r = await savePortalSettings(patch, before.version);
      setBusy(null);
      if (r.ok) setSettings(r.settings);
      else {
        setSettings(before);
        setError(r.message);
      }
    });
  }

  function rule<K extends keyof PortalRules>(key: K, value: PortalRules[K]) {
    if (settings.rules[key] === value) return;
    save(key, { portalRules: { [key]: value } }, { ...settings, rules: { ...settings.rules, [key]: value } });
  }

  const r = settings.rules;
  const money = settings.clientsSeeMoney;
  const rr = settings.reminderReach;

  return (
    <div className="acxw">
      <div className="ptx">
        <div className="ptx__main">
          {/* ── the head ── who is on it ─────────────────────────────────── */}
          <section className="ptx-head" aria-label="Your clients’ portal">
            <div className="ptx-head__t">
              <h2>Your clients’ portal</h2>
              <p>Each client signs in with their own WhatsApp number and a code. No app to install, no password.</p>
            </div>
            {reach && reach.of > 0 ? (
              <div className="ptx-head__n">
                <p>
                  <b>{reach.on}</b> of {reach.of} {reach.of === 1 ? 'client is' : 'clients are'} on the portal
                </p>
                <span className="ptx-head__bar" aria-hidden="true">
                  <i style={{ width: `${Math.round((reach.on / reach.of) * 100)}%` }} />
                </span>
                {reach.on < reach.of && (
                  <Button href="/clients/joining" variant="secondary" size="sm">
                    Invite the other {reach.of - reach.on}
                  </Button>
                )}
              </div>
            ) : reach ? (
              <p className="ptx-head__n small">No clients yet. A client joins from the invite you send them.</p>
            ) : null}
          </section>

          {/* ── what clients see ─────────────────────────────────────────── */}
          <Card title="What clients see">
            <div className="ptx-list">
              <Row
                icon={<Calendar />}
                title="Their upcoming sessions"
                example="Sessions you’ve booked, on their Home and plan, with the day, time and place."
                on={r.sessions}
                busy={busy === 'sessions'}
                onChange={(v) => rule('sessions', v)}
              />
              <Row
                icon={<Grid />}
                title="Their training plan"
                example={
                  r.planScope === 'week'
                    ? 'This week’s days only. Later weeks show as they come round.'
                    : 'The whole program you made them, week by week.'
                }
              >
                <Segment label="How much of the plan they see" mode="single">
                  <SegmentButton mode="single" pressed={r.planScope === 'week'} disabled={!!busy} onClick={() => rule('planScope', 'week')}>
                    This week only
                  </SegmentButton>
                  <SegmentButton mode="single" pressed={r.planScope === 'program'} disabled={!!busy} onClick={() => rule('planScope', 'program')}>
                    The whole program
                  </SegmentButton>
                </Segment>
              </Row>
              <Row
                icon={<Chart />}
                title="Their progress"
                example="How their lifts have moved and how often they train. Off, Progress keeps their sessions and assessments."
                on={r.progress}
                busy={!!busy}
                onChange={(v) => rule('progress', v)}
              />
              <Row
                icon={<Wallet />}
                title="What they owe and have paid"
                example="Their pack, what is left to pay and their receipts. You can change it for one client from their file."
                on={money}
                busy={!!busy}
                onChange={(v) => save('money', { clientsSeeMoney: v }, { ...settings, clientsSeeMoney: v })}
              />
              <Row
                icon={<User />}
                title="Your profile"
                example="Your headline, bio, video, certificates and links. Your name always shows."
                on={r.profile}
                busy={!!busy}
                onChange={(v) => rule('profile', v)}
              />
              <Row
                icon={<Note />}
                title="Your session notes"
                example="The notes you type on sets in sessions you run with them. Off, they stay yours."
                on={r.sessionNotes}
                busy={!!busy}
                onChange={(v) => rule('sessionNotes', v)}
              />
            </div>
            <p className="ptx-foot small">
              A client only ever sees their own sessions, plan and payments. Never another client’s, and never your totals.
            </p>
          </Card>

          {/* ── what clients can do ──────────────────────────────────────── */}
          <Card title="What clients can do">
            <div className="ptx-list">
              <Row icon={<Calendar />} title="Book sessions themselves" example="Picking a free time in your week." soon />
              <Row icon={<Clock />} title="Move or cancel a session" example="For now they ask you on WhatsApp, from the session." soon />
              <Row
                icon={<Dumbbell />}
                title="Log their own workouts"
                example="Start a day from their plan and log the sets. Days you’ve booked stay yours to log."
                on={r.selfLog}
                busy={!!busy}
                onChange={(v) => rule('selfLog', v)}
              />
              <Row
                icon={<Check />}
                title="Take assessments themselves"
                example="Start one of the forms you offer them. Ones you send arrive either way."
                link={{ href: '/clients/assessments/templates', label: 'Forms' }}
                on={r.selfAssess}
                busy={!!busy}
                onChange={(v) => rule('selfAssess', v)}
              />
              <Row
                icon={<Rupee />}
                title="Tell you they’ve paid"
                example={
                  money
                    ? 'An “I’ve paid” button. It counts once you confirm it.'
                    : 'Needs “What they owe and have paid” on: the button is on that screen.'
                }
                link={{ href: '/business/payment-setup', label: 'Payment setup' }}
                on={money && r.paymentClaims}
                disabled={!money}
                busy={!!busy}
                onChange={(v) => rule('paymentClaims', v)}
              />
              <Row
                icon={<WhatsApp />}
                title="Message you on WhatsApp"
                example="A button to your number on their screens, and on a session to ask to move it."
                on={r.whatsapp}
                busy={!!busy}
                onChange={(v) => rule('whatsapp', v)}
              />
            </div>
          </Card>

          {/* ── reminders ── OFF FOR LAUNCH (lib/launch.ts): drawn inert and said so, because nothing sends one yet ── */}
          <Card title="Automatic session reminders" aside={SESSION_REMINDERS_SENDING ? undefined : <Tag>Coming soon</Tag>}>
            <SwitchRow
              title="Remind clients before a session"
              example="A WhatsApp message from InclineYou’s number, for sessions you booked."
              checked={SESSION_REMINDERS_SENDING && settings.sessionReminders}
              disabled={!!busy || !SESSION_REMINDERS_SENDING}
              onChange={(next) => save('reminders', { sessionReminders: next }, { ...settings, sessionReminders: next })}
            />
            {!SESSION_REMINDERS_SENDING ? (
              <p className="small">
                <b className="ink">Not sending yet.</b> Until it does, send the <i>Session reminder</i> from your own WhatsApp.
                It is in <Link className="inv-link" href="/settings/nudges">Nudge messages</Link>.
              </p>
            ) : (
              <>
                <div className="ptl__row">
                  <Select
                    label="When"
                    width={220}
                    value={settings.reminderTiming}
                    options={TIMINGS}
                    disabled={!!busy || !settings.sessionReminders}
                    onChange={(e) => {
                      const v = e.target.value as PortalSettings['reminderTiming'];
                      save('timing', { reminderTiming: v }, { ...settings, reminderTiming: v });
                    }}
                  />
                </div>
                <p className="ptl__lbl">The message</p>
                <blockquote className="ptl__q">{settings.reminderText}</blockquote>
                <p className="small ink3">The wording is fixed. InclineYou fills in the session, your name and the time.</p>
                <p className="ptl__reach" role="status">
                  {rr.onPortal === 0
                    ? 'No client is on the portal yet, so a reminder would reach nobody.'
                    : `A reminder would reach ${rr.optedIn} of the ${rr.onPortal} ${rr.onPortal === 1 ? 'client' : 'clients'} on the portal${
                        rr.excluded > 0 ? `, and you have excluded ${rr.excluded}` : ''
                      }.`}
                </p>
                <p className="small ink3">
                  Turning this on doesn’t sign anyone up. Each client agrees to WhatsApp messages themselves, in their own portal.
                </p>
              </>
            )}
          </Card>

          {error && (
            <Message tone="err" alert>
              {error}
            </Message>
          )}
        </div>

        <aside className="ptx__side" aria-label="What a client sees">
          <Preview rules={r} money={money} trainer={settings.trainerName} firstName={reach?.firstName ?? null} />
        </aside>
      </div>
    </div>
  );
}

/** One rule: its glyph, what it is, and a switch — or a Coming soon tag, or a segmented choice passed as children. */
function Row({
  icon,
  title,
  example,
  on,
  busy,
  disabled,
  soon,
  link,
  onChange,
  children,
}: {
  icon: ReactNode;
  title: string;
  example: string;
  on?: boolean;
  busy?: boolean;
  disabled?: boolean;
  soon?: boolean;
  link?: { href: string; label: string };
  onChange?: (next: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className={['ptx-row', soon ? 'ptx-row--soon' : null, children ? 'ptx-row--wide' : null].filter(Boolean).join(' ')}>
      <span className="ptx-row__i" aria-hidden="true">
        {icon}
      </span>
      <div className="ptx-row__t">
        <b>{title}</b>
        <span>
          {example}
          {link && (
            <>
              {' '}
              <Link className="inv-link" href={link.href}>
                {link.label}
              </Link>
            </>
          )}
        </span>
      </div>
      <div className="ptx-row__c">
        {soon ? <Tag>Coming soon</Tag> : children ?? <Switch label={title} checked={!!on} disabled={busy || disabled} onChange={onChange} />}
      </div>
    </div>
  );
}

/**
 * The portal's Home as its parts, redrawn from the switches, with the portal's own four tabs. Grey bars stand where a client's
 * data goes: the trainer cannot read a portal as a client, and a made-up session would be a claim about somebody's diary.
 */
function Preview({ rules, money, trainer, firstName }: { rules: PortalRules; money: boolean; trainer: string; firstName: string | null }) {
  const first = trainer.trim().split(/\s+/)[0] || '';
  const tabs = ['Home', 'Progress', 'Plan', 'Me'];
  return (
    <div className="ptx-pv">
      <p className="ptx-pv__h">
        <b>What {firstName ?? 'a client'} sees</b>
        <span>Updates as you switch things</span>
      </p>
      <div className="ptx-ph" role="img" aria-label={`A sketch of the client portal's Home, with the tabs ${tabs.join(', ')}`}>
        <div className="ptx-ph__scr">
          <p className="ptx-ph__hi">Hi{firstName ? ` ${firstName}` : ''}</p>

          {rules.sessions && (
            <div className="ptx-ph__card ptx-ph__card--hero">
              <small>Next session{first ? ` with ${first}` : ''}</small>
              <span className="ptx-bar ptx-bar--l" />
              <span className="ptx-bar ptx-bar--m" />
              {rules.whatsapp && <span className="ptx-ph__link">Ask to move it</span>}
            </div>
          )}

          {rules.selfLog && (
            <div className="ptx-ph__card ptx-ph__card--row">
              <div>
                <small>Today’s workout</small>
                <span className="ptx-bar ptx-bar--m" />
              </div>
              <span className="ptx-ph__btn">Start</span>
            </div>
          )}

          <div className="ptx-ph__card">
            <small>{rules.planScope === 'week' ? 'Your plan · this week' : 'Your plan · every week'}</small>
            <span className="ptx-ph__days" data-n={rules.planScope === 'week' ? 3 : 12}>
              {Array.from({ length: rules.planScope === 'week' ? 3 : 12 }, (_, i) => (
                <i key={i} />
              ))}
            </span>
          </div>

          {(rules.progress || money) && (
            <div className="ptx-ph__pair">
              {rules.progress && (
                <div className="ptx-ph__card">
                  <small>Progress</small>
                  <svg className="ptx-ph__spark" viewBox="0 0 60 18" aria-hidden="true">
                    <polyline points="0,15 12,12 24,13 36,8 48,6 60,3" />
                  </svg>
                </div>
              )}
              {money && (
                <div className="ptx-ph__card">
                  <small>Your pack</small>
                  <span className="ptx-bar ptx-bar--s" />
                  {rules.paymentClaims && <span className="ptx-ph__link">I’ve paid</span>}
                </div>
              )}
            </div>
          )}

          <div className="ptx-ph__card ptx-ph__card--me">
            <span className="ptx-ph__av" aria-hidden="true">
              {(first || '?').slice(0, 1).toUpperCase()}
            </span>
            <div>
              <small>{trainer || 'Your trainer'}</small>
              {rules.profile ? <span className="ptx-bar ptx-bar--m" /> : <span className="ptx-ph__muted">Name only</span>}
            </div>
            {rules.whatsapp && (
              <span className="ptx-ph__wa" aria-hidden="true">
                <WhatsApp />
              </span>
            )}
          </div>
        </div>
        <nav className="ptx-ph__nav" aria-hidden="true">
          {tabs.map((t, i) => (
            <span key={t} className={i === 0 ? 'is-on' : undefined}>
              {t}
            </span>
          ))}
        </nav>
      </div>
      <p className="ptx-pv__f small">
        A sketch, not their data.{' '}
        {rules.selfAssess ? 'Assessments they can start are under Progress.' : 'Only assessments you send are under Progress.'}
      </p>
    </div>
  );
}
