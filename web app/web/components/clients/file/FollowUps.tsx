'use client';

import { useState } from 'react';

import { NudgeButton } from '@/components/nudge/NudgeButton';
import { contactedLabel } from '@/lib/nudges/cooldown';
import type { NudgeLogEntry, NudgeTemplateName } from '@/lib/nudges/types';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';

/**
 * FOLLOW-UPS — what has been sent to this client, and one way to send the next.
 *
 * The brief's second half of the logging rule: *"so the client timeline shows the
 * follow-up history."* Until V32 there was no way to read it — `nudge_log`
 * reached the wire only inside the sync envelope, so the phone knew every message
 * the trainer had ever drafted and the web knew none of them.
 *
 * ── WHY IT IS ON OVERVIEW AND NOT ON NOTES ───────────────────────────────────
 *
 * Notes are what the TRAINER wrote about the client, for themselves. This is what
 * the trainer said TO the client. They read the same way — a date and some text —
 * and they are opposite in every way that matters: one is private and one has
 * already been sent, one can be edited and one cannot. Filing them together would
 * make the pinned strip's promise ("Before every session") ambiguous about which
 * kind it is showing.
 *
 * ── THE SIX-BUTTON ROW IS NOT A DUPLICATE OF THE OTHER SURFACES ──────────────
 *
 * Every other nudge button in the app is attached to a condition: the pack is
 * running out, the money is late, they missed two. That is the whole design —
 * the button sits next to the thing that triggered it.
 *
 * This one is the case the conditions do not cover: a trainer who has opened
 * somebody's file *because they were thinking about them*. `re_engagement` is
 * here and nowhere else for exactly that reason — nothing on this half raises a
 * lapsed row, so if a trainer wants to reach out to somebody who stopped in June
 * this is the only place they can.
 *
 * ── AND THE HEADER'S WHATSAPP BUTTON STAYS A PLAIN LINK ──────────────────────
 *
 * `Header.tsx` carries the argument and it is unchanged: that button opens a
 * conversation and logs nothing, because routing it through the nudge endpoint
 * would spend the client's weekly message on "are we on for Tuesday" and silently
 * quiet the overdue reminder three days later. What is drafted here is logged; a
 * chat opened up there is not. The two are different acts and the screen draws
 * them differently.
 */

/**
 * The six a trainer would choose deliberately.
 *
 * `session_reminder` is absent: it is about tomorrow's booking and belongs on the
 * evening's hero card, where the product already knows there is one. A file has
 * no particular session in view.
 */
const OFFERED: { template: NudgeTemplateName; label: string; hint: string }[] = [
  { template: 'payment_reminder', label: 'Payment', hint: 'What they still owe' },
  { template: 'renewal', label: 'Renewal', hint: 'Sessions left on their pack' },
  { template: 'missed_session', label: 'Missed sessions', hint: 'Names the absences' },
  { template: 'check_in', label: 'Check in', hint: 'How is the week going' },
  { template: 're_engagement', label: 'Re-engagement', hint: 'For somebody who stopped' },
  { template: 'session_summary', label: 'Session summary', hint: 'After today' },
  { template: 'well_done', label: 'Well done', hint: 'A round number of sessions' },
];

export function FollowUps({
  clientId,
  clientName,
  entries,
  now,
  owes,
  suggestion = null,
}: {
  clientId: string;
  clientName: string;
  entries: NudgeLogEntry[];
  now: number;
  /** Whether anything is owed now. A payment reminder for nothing is refused (`409 NOTHING_OWED`), so it is not offered. */
  owes: boolean;
  /**
   * The one message worth drafting next (2 Dec 2026): a sentence and the TEMPLATE it names. Drafts are templates
   * only (`DraftRequest` takes a name, never a body), so a suggestion may only promise what one template says —
   * the footer's button drafts exactly that one in a press. Null when nothing in particular fits; the button
   * then opens the list.
   */
  suggestion?: { text: string; template: NudgeTemplateName } | null;
}) {
  const [open, setOpen] = useState(false);
  const first = clientName.split(' ')[0];
  const shown = entries.slice(0, 6);

  return (
    <Card className="cffup" flush bare>
      <Card.Head title="Messages">
        {entries.length > 0 && <span className="cffup__n">{entries.length} sent</span>}
      </Card.Head>

      {entries.length === 0 ? (
        <Card.Body>
          <p className="small ink3">Nothing has been sent to {first} from InclineYou yet.</p>
        </Card.Body>
      ) : (
        <ol className="fup">
          {shown.map((entry) => (
            <li className="fup__row" key={entry.id}>
              <span className="fup__when">{contactedLabel(entry.sentAt, now)}</span>
              <span className="fup__body">
                {/* v1 sends the template id alone; the label is this list's. */}
                <b>{OFFERED.find((o) => o.template === entry.templateName)?.label ?? entry.templateLabel}</b>
                {/*
                  `message` is null on every row written before V32 added the
                  column, and it is left as an absence rather than re-rendered
                  from the template. The wording belongs to the trainer now, so
                  re-rendering March's reminder in August's words would put a
                  sentence in the history that was never sent.
                */}
                {entry.message ? (
                  <q className="fup__msg">{entry.message}</q>
                ) : (
                  <span className="fup__msg ink3">Sent before InclineYou started keeping the wording.</span>
                )}
              </span>
            </li>
          ))}
          {entries.length > shown.length && (
            <li className="fup__more small">{entries.length - shown.length} older, in the last year.</li>
          )}
        </ol>
      )}

      <div className="cffup__ft">
        <p className="cffup__hint">
          {suggestion?.text ??
            'Every draft opens your own WhatsApp with the message typed in. Nothing is sent until you press send.'}
        </p>
        <span className="cffup__acts">
          {suggestion && (
            <NudgeButton
              clientId={clientId}
              clientName={clientName}
              template={suggestion.template}
              label="Draft message"
              className="btn btn--secondary"
              showContactedNote={false}
              now={now}
            />
          )}
          <Button
            variant={suggestion ? 'ghost' : 'secondary'}
            size="sm"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? 'Close' : suggestion ? 'Other messages' : 'Draft message'}
          </Button>
        </span>
      </div>

      {open && (
        <div className="fup__pick">
          {OFFERED.map((row) => (
            <div className="fup__opt" key={row.template}>
              <span className="fup__optl">
                <b>{row.label}</b>
                <span className="small">{row.hint}</span>
              </span>
              {row.template === 'payment_reminder' && !owes ? (
                /* 9 Nov 2026: nothing owed, nothing to remind about — the server refuses it too. */
                <Button variant="secondary" size="sm" disabled title={`${first} owes nothing right now`}>
                  Nothing owed
                </Button>
              ) : (
                <NudgeButton
                  clientId={clientId}
                  clientName={clientName}
                  template={row.template}
                  label="Draft"
                  className="btn btn--sm btn--secondary"
                  showContactedNote={false}
                />
              )}
            </div>
          ))}
          <p className="small ink3 fup__fine">
            Nothing is sent until you press send in WhatsApp. The wording is yours to change in{' '}
            <a href="/settings/nudges">Settings → Nudge messages</a>.
          </p>
        </div>
      )}
    </Card>
  );
}
