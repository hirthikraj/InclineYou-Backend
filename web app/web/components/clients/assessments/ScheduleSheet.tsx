'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { scheduleAssessment, startCycle } from '@/lib/assessments/actions';
import { templateShape, type TemplateWire } from '@/lib/assessments/vocab';
import type { ClientWire } from '@/lib/assessments/api';
import { Button } from '@/web-components/ui/Button';
import { Message } from '@/web-components/ui/Message';
import { Modal, ModalHost } from '@/web-components/ui/Modal';
import { Select } from '@/web-components/ui/Select';
import { SwitchRow } from '@/web-components/ui/Switch';
import { DateField } from '@/web-components/ui/DateField';
import { newId } from '@/lib/ids';

/**
 * PUT A CHECK-IN ON THE BOARD — three answers and a switch.
 *
 * Who, which blueprint, and when — once, or on a cycle.
 *
 * **For a client on the portal, assigned means visible** (api-contract 1.2): the switch is on by default and the
 * client finds it under *To do* and takes it on their own. Off, it is *take in person only* — the trainer's, to take in
 * the session — which is also all a client who has not joined can have, so the switch is not drawn for them and the
 * sheet says why. *Take it now* is always in person: the tape is in the trainer's hand. A cycle carries the same switch
 * as `sendToClient` — each one is sent on its due date — books the first one in the same write, and the server books
 * each next one when the last is finished.
 *
 * ── A DIALOG, NOT A ROUTE, AND NOT A DRAWER ─────────────────────────────────
 *
 * Three fields is not a screen, and a drawer would be the add-client flow's
 * shape — that one books a week and assigns a plan. This writes one row.
 */
const EVERY = [
  { value: 'once', label: 'Once', days: 0 },
  { value: '14', label: 'Every 2 weeks', days: 14 },
  { value: '28', label: 'Every 4 weeks', days: 28 },
  { value: '42', label: 'Every 6 weeks', days: 42 },
  { value: '56', label: 'Every 8 weeks', days: 56 },
  { value: '84', label: 'Every 12 weeks', days: 84 },
];

export function ScheduleSheet({
  clients,
  templates,
  clientId: presetClient,
  onPortal: presetOnPortal,
  templateId: presetTemplate,
  onClose,
}: {
  /** Not read when `clientId` is given. */
  clients: ClientWire[];
  templates: TemplateWire[];
  /** The client file this was opened from — the person is not asked twice. */
  clientId?: string;
  /** Whether that client is on the portal. Not read unless `clientId` is given — the roster says it for a picked one. */
  onPortal?: boolean;
  /** The template it opens on — a row's *Schedule* on the Templates tab. */
  templateId?: string;
  onClose: (booked: boolean) => void;
}) {
  const router = useRouter();
  const roster = clients.filter((c) => c.status !== 'archived');
  const [clientId, setClientId] = useState(presetClient ?? '');
  const [templateId, setTemplateId] = useState(presetTemplate ?? templates[0]?.id ?? '');
  const [date, setDate] = useState(defaultDate());
  const [every, setEvery] = useState('once');
  const [send, setSend] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  /* One id per thing this sheet would make (19 Nov 2026): a retry after a lost answer sends it again and the server
     answers the one it already made. A different client, form, date or cadence is a different thing, so a new id. */
  const ids = useRef(new Map<string, string>());
  const idFor = (key: string) => {
    let id = ids.current.get(key);
    if (!id) {
      id = newId();
      ids.current.set(key, id);
    }
    return id;
  };

  const picked = clients.find((c) => c.id === clientId) ?? null;
  const onPortal = presetClient
    ? presetOnPortal === true
    : picked?.membershipStatus === 'accepted' || picked?.membershipStatus === 'paused';
  const firstName = (picked?.name ?? '').split(' ')[0] || 'them';

  const chosen = templates.find((t) => t.id === templateId) ?? null;
  const days = EVERY.find((e) => e.value === every)?.days ?? 0;
  /* A TEMPLATE WITH NOTHING IN IT CANNOT BE TAKEN. The hint said *Nothing asked yet* and both buttons
     stayed live, so a trainer could book a blank assessment and find out in the room. */
  const blank = chosen !== null && templateShape(chosen) === 'Nothing asked yet';
  const cannot = busy || !clientId || !templateId || !date || blank;

  /** `takeNow` books for TODAY (the server's own, in the workspace's zone) and opens the take screen. */
  function book(takeNow: boolean) {
    setError(null);
    start(async () => {
      const result =
        days > 0 && !takeNow
          ? await startCycle({
              id: idFor(`cycle|${clientId}|${templateId}|${days}|${date}`),
              clientId, templateId, intervalDays: days, firstDueOn: date, ...(onPortal ? { sendToClient: send } : {}),
            })
          : await scheduleAssessment({
              id: idFor(`once|${clientId}|${templateId}|${takeNow ? 'now' : date}`),
              clientId,
              templateId,
              dueOn: takeNow ? undefined : date,
              // Taken in the room is taken in person; otherwise the switch, and a client with no portal has none to press.
              ...(takeNow ? { sendNow: false } : onPortal ? { sendNow: send } : {}),
            });
      if (!result.ok) {
        setError(result.message ?? 'That did not save.');
        return;
      }
      onClose(true);
      if (takeNow && result.data && 'id' in result.data) {
        router.push(`/clients/assessments/${result.data.id}/take`);
      }
    });
  }

  return (
    <ModalHost onClose={() => onClose(false)} cover="frame" initialFocus=".asm-sched-who select">
      <Modal
        title="Schedule an assessment"
        width={460}
        sheet
        foot={
          <>
            <Button variant="ghost" onClick={() => onClose(false)} disabled={busy}>Cancel</Button>
            {days === 0 && (
              <Button variant="secondary" onClick={() => book(true)} disabled={cannot}>
                Take it now
              </Button>
            )}
            <Button variant="primary" onClick={() => book(false)} disabled={cannot}>
              {busy ? 'Scheduling…' : days > 0 ? 'Start the cycle' : 'Schedule it'}
            </Button>
          </>
        }
      >
        {error && <Message tone="err">{error}</Message>}

        {templates.length === 0 ? (
          <p style={{ margin: 0 }}>
            There is nothing to take yet. Write an assessment on the Templates tab first — it is
            the set of measurements and questions this would ask for.
          </p>
        ) : (
          <>
            {!presetClient && (
              <Select
                className="asm-sched-who"
                label="Client"
                value={clientId}
                placeholder="Pick a client"
                onChange={(e) => setClientId(e.target.value)}
                options={roster.map((c) => ({ value: c.id, label: c.name }))}
              />
            )}
            <Select
              className="mt3"
              label="Assessment"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              options={templates.map((t) => ({ value: t.id, label: t.name }))}
              /* The shape, under the field, so the trainer can see WHAT they are
                 about to ask for without opening the editor. It is the same
                 sentence the Templates tab prints on the row. */
              hint={chosen ? (blank ? 'Nothing asked yet. Add measurements or questions on the Templates tab first.' : templateShape(chosen)) : undefined}
            />
            <Select
              className="mt3"
              label="How often"
              value={every}
              onChange={(e) => setEvery(e.target.value)}
              options={EVERY.map((e) => ({ value: e.value, label: e.label }))}
              hint={days > 0 ? 'The next one is booked from the day each is finished.' : undefined}
            />
            {/* THE CLIENT'S DOOR. Drawn only for somebody who has one — a switch a trainer could press and a server would ignore is
                a promise this sheet cannot keep — and for the person who is not on the portal the line says why there isn't one. */}
            {clientId && onPortal && (
              <SwitchRow
                className="mt3"
                checked={send}
                onChange={setSend}
                title={days > 0 ? 'Send each one when it is due' : `Send it to ${presetClient ? 'them' : firstName} on the portal`}
                example={
                  days > 0
                    ? 'It lands in their To do on the due date, and they are told once. Off, you take each one in person.'
                    : 'They see it straight away and take it on their own. Off, you take it in person.'
                }
              />
            )}
            {clientId && !onPortal && (
              <p className="fld__h mt3">Not on the portal yet, so this one is taken in person.</p>
            )}
            {/* THE THEMED DATE FIELD, not a native `type=date`: that one drew 10/11/2026 in a US-locale
                browser, which is 11 October to an Indian trainer and 10 November to the field. */}
            <div className="mt3">
              <DateField
                id="asm-due"
                label={days > 0 ? 'First due on' : 'Due on'}
                block
                value={date}
                /* The server's window (19 Nov 2026): within 3 months of today either way. */
                min={shiftMonths(-3)}
                max={shiftMonths(3)}
                describedBy="asm-due-h"
                onChange={(v) => setDate(v)}
              />
              <p id="asm-due-h" className="fld__h">
                {clientId && onPortal && send
                  ? 'The day it is due. They see it from now.'
                  : 'The day you will have the tape in hand.'}
              </p>
            </div>
          </>
        )}
      </Modal>
    </ModalHost>
  );
}

/** TODAY, as `YYYY-MM-DD` in the browser's own zone. It was a week out, which is the wrong default for
 *  a product whose first verb is *take it now*: the trainer who wants today had to change it. */
function defaultDate(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Today moved by `months`, as YYYY-MM-DD on this device's calendar. */
function shiftMonths(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
