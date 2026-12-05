'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';

import { MessageSlot } from '@/components/auth/MessageSlot';
import { AccountAside } from '@/components/settings/AccountAside';
import { DeleteAccount } from '@/components/settings/DeleteAccount';
import { PhoneChange } from '@/components/settings/PhoneChange';
import { SignedInDevices } from '@/components/devices/SignedInDevices';
import type { Message } from '@/lib/auth/copy';
import {
  cancelPhoneChange,
  confirmPhoneChange,
  requestNewNumber,
  saveAccount,
  startPhoneChange,
  verifyCurrentNumber,
} from '@/lib/account/actions';
import type { Account } from '@/lib/account/api';
import type { Device } from '@/lib/devices/api';
import { MAX_EMAIL, looksLikeEmail } from '@/lib/account/rules';
import { Avatar } from '@/web-components/ui/Avatar';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Field } from '@/web-components/ui/Field';
import { ExportAll } from '@/components/settings/ExportAll';

/** What the account page reads off the profile: the plate on *You* and the figures on *This account*. Null if it failed. */
export interface AccountProfile {
  headline: string;
  /** Delivered trainer-run sessions (`trainer_coached_counts()`). */
  sessions: number;
  done: number;
  total: number;
}

/**
 * THE ACCOUNT — Settings' first tab, laid out from the 5 Dec 2026 reference: what the trainer edits on the left (you,
 * signing in, your data), what they read and end on the right (this account, where they are signed in, delete).
 *
 * ## The name moved to the profile
 *
 * The reference draws the name as a plate with *Edit in profile*, not a field: it is the same column the profile's
 * Identity tab edits, and one place to change it means a client never sees two versions. The save below sends the saved
 * name back unchanged, because `saveAccount` refuses a blank one.
 *
 * ## What the reference shows that this does not
 *
 * - **Send a code** on the email and the three tiles under it (get back in, receipts, gym statement): this backend has no
 *   mail transport and nothing that verifies an address or sends to one, so the email is a contact detail with a Save.
 * - **SMS** in the number's line and the amber *a confirmed email is the only way back*: codes go on WhatsApp only, and
 *   there is no email recovery.
 * - **How the app shows things** (language, week start, 12/24-hour): none is a setting the app reads, and there is no
 *   Tamil wording to switch to.
 * - **30 days to change your mind** on delete: deleting is immediate here, and the card keeps saying so.
 */
export function AccountPanel({
  initial,
  clientCount,
  devices,
  profile,
}: {
  initial: Account;
  /** For *This account* and the delete confirmation. Null if unknown. */
  clientCount: number | null;
  /** Signed-in browsers. Null if the list could not be read. */
  devices: Device[] | null;
  profile: AccountProfile | null;
}) {
  const [saved, setSaved] = useState(initial);
  const [email, setEmail] = useState(initial.email);
  // Checked once the field has been left, so a half-typed address is never called wrong while it is being typed.
  const [touched, setTouched] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();

  const trimmed = email.trim();
  const emailBroken = touched && trimmed.length > 0 && !looksLikeEmail(trimmed);
  const dirty = email !== saved.email;

  function submit() {
    setMessage(null);
    start(async () => {
      const result = await saveAccount({ name: saved.name, email });
      if (!result.ok) {
        setMessage({ tone: 'err', icon: 'warn', lead: result.message });
        return;
      }
      setSaved(result.account);
      setEmail(result.account.email);
      setTouched(false);
      setMessage({
        tone: 'ok',
        icon: 'check',
        lead: 'Saved.',
        rest: result.account.email ? 'It is how we reach you outside WhatsApp.' : 'Your email is removed.',
      });
    });
  }

  return (
    <div className="acxw">
      <div className="acx2">
        <div className="acx2__col">
          {/* ── you ─────────────────────────────────────────────────────────── */}
          <Card title="You">
            <div className="acx-me">
              <Avatar name={saved.name || 'You'} size="md" />
              <div className="acx-me__t">
                <b>{saved.name || 'No name yet'}</b>
                <span>
                  {profile?.headline ? <>{profile.headline}. </> : null}
                  Your name and headline live in your profile, so clients never see two versions.
                </span>
              </div>
              <Button href="/settings/profile" variant="secondary" size="sm">
                Edit in profile
              </Button>
            </div>

            <form
              className="acx-mail"
              onSubmit={(e) => {
                e.preventDefault();
                if (dirty) submit();
              }}
            >
              <Field
                id="ac-email"
                label={<>Email <Optional /></>}
                error={emailBroken ? 'That doesn’t look like an email address.' : undefined}
                hint="Never shown to clients. You still sign in with your phone number."
              >
                {(props) => (
                  <div className="acx-mail__row">
                    <input
                      {...props}
                      className="ctl"
                      type="email"
                      value={email}
                      maxLength={MAX_EMAIL}
                      autoComplete="email"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="you@example.com"
                      disabled={pending}
                      onBlur={() => setTouched(true)}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (message) setMessage(null);
                      }}
                    />
                    <Button type="submit" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty || pending}>
                      {pending ? 'Saving…' : 'Save'}
                    </Button>
                  </div>
                )}
              </Field>
              {dirty || pending || message ? <MessageSlot message={message} /> : null}
            </form>

            <p className="small acx-note">
              Your UPI ID is in <Link className="inv-link" href="/business/payment-setup">Business → Payment setup</Link>, with
              the rest of how clients pay you.
            </p>
          </Card>

          {/* ── signing in ── the wire is passed in, so the portal can mount the same four steps on its own routes ── */}
          <Card title="Signing in">
            <PhoneChange
              phone={saved.phone}
              wire={{
                start: startPhoneChange,
                verifyCurrent: verifyCurrentNumber,
                requestNew: requestNewNumber,
                confirmNew: confirmPhoneChange,
                cancel: cancelPhoneChange,
              }}
              intact="your clients, your money book and your history are all where they were"
            />
          </Card>

          {/* ── your data ── everything, as a ZIP of spreadsheets (`GET /v1/trainers/me/export`) ── */}
          <Card>
            <ExportAll />
          </Card>
        </div>

        <div className="acx2__col">
          <AccountAside
            clientCount={clientCount}
            sessions={profile?.sessions ?? null}
            since={saved.setupCompletedAt}
            done={profile?.done ?? null}
            total={profile?.total ?? null}
          />

          <Card
            className="acx-devs"
            title="Where you’re signed in"
            actions={devices && devices.length > 1 ? <span className="small">{devices.length} browsers</span> : null}
          >
            <SignedInDevices initial={devices} />
          </Card>

          <Card className="acx-del" title="Delete your account">
            <DeleteAccount phone={saved.phone} clientCount={clientCount} />
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The inline marker beside the label. */
function Optional() {
  return <span style={{ fontWeight: 400, color: 'var(--tx-ink-3)' }}>optional, but useful</span>;
}
