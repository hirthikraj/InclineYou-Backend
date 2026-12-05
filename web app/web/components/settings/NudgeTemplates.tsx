'use client';

import { useRef, useState, useTransition } from 'react';

import { ChevronLeft } from '@/components/shell/Icons';
import { resetNudgeTemplate, saveNudgeTemplate } from '@/lib/nudges/actions';
import { lintsOf } from '@/lib/nudges/lint';
import { SAMPLE, unknownTokens } from '@/lib/nudges/preview';
import type { NudgeTemplate } from '@/lib/nudges/types';
import { Button } from '@/web-components/ui/Button';
import { Card } from '@/web-components/ui/Card';
import { Tag } from '@/web-components/ui/Tag';
import { Markup } from '@/web-components/ui/Markup';
import { MarkupField } from '@/web-components/ui/MarkupField';

/**
 * THE TEMPLATE LIBRARY — Settings → Nudge messages, laid out from the 5 Dec 2026 reference: how a nudge reaches a
 * client in three steps across the top, the eight messages grouped by when they are used down the side, and one
 * message open beside them — when its button shows, the wording, its fill-ins, the checks, and a WhatsApp preview.
 *
 * There is no Nudges destination: the buttons live on the rows of the people they are about. What is left here is the
 * WORDING, written once and read by every button in the app.
 *
 * Saved per template, never per screen: an edit to one sentence must not be a write of all eight. Every draft is held
 * here, so moving to another message keeps what was typed in the last one (it is marked *Unsaved* in the list).
 *
 * ## What the reference shows that this does not
 *
 * - **English / தமிழ்**: messages are English until translated wording has been checked (the owner's call, V59).
 * - **A stepper on "when the button shows"** (*3 days late*): the timings are fixed in the app (Today's rules), not
 *   settings, so the box states them rather than offering a control that would change nothing.
 * - **Preview for Meera / Kavya / Rohan**: there is no way to render a real client's message without drafting (and
 *   logging) it, so the preview is one example, labelled as one, with made-up figures.
 */

type Group = { title: string; names: string[] };

const GROUPS: Group[] = [
  { title: 'Before a session', names: ['session_reminder'] },
  { title: 'After a session', names: ['session_summary', 'well_done'] },
  { title: 'Keeping them going', names: ['check_in', 'missed_session', 're_engagement'] },
  { title: 'Money', names: ['renewal', 'payment_reminder'] },
];

/**
 * Where each message's button is, and what raises it — the rules as the app runs them (`lib/today/deck.ts`:
 * PACK_ENDING 2, PACK_EXPIRING_DAYS 7, QUIET_DAYS 7, MISSED_STREAK 2, MILESTONE_EVERY 100). Every message can also be
 * sent any time from a client's file, under *Message*.
 */
const WHEN: Record<string, { short: string; long: string }> = {
  session_reminder: {
    short: 'When you move a session',
    long: 'On the receipt after you move a session, as *Message* the client.',
  },
  session_summary: {
    short: 'After a session, from the client’s file',
    long: 'On the client’s file, under *Message*, once a session is done.',
  },
  well_done: {
    short: 'Every 100th session a client reaches',
    long: 'On Today when a client reaches a 100th, 200th… session.',
  },
  check_in: {
    short: 'When a client logs nothing for 7 days',
    long: 'On Today when a client has logged no workout for 7 days.',
  },
  missed_session: {
    short: 'After a client misses 2 sessions in a row',
    long: 'On Today when a client misses 2 booked sessions in a row.',
  },
  re_engagement: {
    short: 'For somebody who has stopped',
    long: 'On the client list and the client’s file, for somebody who has stopped training.',
  },
  renewal: {
    short: 'When a pack has 2 sessions left',
    long: 'On Today when a pack is down to 2 sessions or fewer, or ends within 7 days.',
  },
  payment_reminder: {
    short: 'When a payment is due or late',
    long: 'On Today when a payment is due or late, on Payments, and on the client’s file.',
  },
};

/**
 * How long a wording may be in this editor (9 Nov 2026). The server keeps 1000, which is also the most a logged message
 * can hold — but the fill-ins make a message longer ({pay_by_upi} alone adds about a hundred characters), so the editor
 * stops at 750. A message that still comes out over 1000 is refused when it is drafted, never cut.
 */
const MAX_WORDING = 750;

export function NudgeTemplates({ initial }: { initial: NudgeTemplate[] }) {
  const known = new Set(initial.map((t) => t.name));
  const ordered = GROUPS.flatMap((g) => g.names).filter((n) => known.has(n));
  // Any template the server knows and this list does not still gets a row, at the end.
  const extra = initial.filter((t) => !ordered.includes(t.name)).map((t) => t.name);
  const groups = extra.length ? [...GROUPS, { title: 'Other', names: extra }] : GROUPS;

  const [templates, setTemplates] = useState<Record<string, NudgeTemplate>>(() => Object.fromEntries(initial.map((t) => [t.name, t])));
  const [bodies, setBodies] = useState<Record<string, string>>(() => Object.fromEntries(initial.map((t) => [t.name, t.body])));
  const [current, setCurrent] = useState(ordered[0] ?? initial[0]?.name ?? '');
  // Phones show the list OR the open message; desks show both.
  const [opened, setOpened] = useState(false);

  const issues = (name: string) => {
    const b = bodies[name] ?? '';
    const tokens = templates[name].variables.map((v) => v.token);
    return lintsOf(b, tokens).length + unknownTokens(b, tokens).length + (b.trim().length > MAX_WORDING ? 1 : 0);
  };

  const t = templates[current];

  return (
    <div className="ndx">
      <ol className="ndx-how" aria-label="How a nudge reaches a client">
        <li><b>1</b><span><strong>A nudge button appears</strong>On Today, Payments or a client, when it’s time.</span></li>
        <li><b>2</b><span><strong>It opens your WhatsApp</strong>With the message already typed for that client.</span></li>
        <li><b className="ndx-how__go">3</b><span><strong>You read it and press send</strong>From the number your clients have saved.</span></li>
        <li className="ndx-how__note">
          Two things stay fixed: nothing ever sends by itself, and each message stays under {MAX_WORDING} characters.
        </li>
      </ol>

      <div className="ndx__grid" data-open={opened ? '1' : '0'}>
        <nav className="ndx__list" aria-label="Messages">
          {groups.map((g) => {
            const names = g.names.filter((n) => templates[n]);
            if (names.length === 0) return null;
            return (
              <div key={g.title} className="ndx__grp">
                <p className="ndx__gt">{g.title}</p>
                {names.map((n) => {
                  const row = templates[n];
                  const dirty = (bodies[n] ?? '').trim() !== row.body.trim();
                  const bad = issues(n) > 0;
                  return (
                    <button
                      key={n}
                      type="button"
                      className={`ndx__row${n === current ? ' is-on' : ''}`}
                      aria-current={n === current ? 'true' : undefined}
                      onClick={() => {
                        setCurrent(n);
                        setOpened(true);
                      }}
                    >
                      <span className="ndx__rt">
                        <b>{row.label}</b>
                        <span>{WHEN[n]?.short ?? row.purpose}</span>
                      </span>
                      <span className="ndx__tags">
                        {bad && <Tag tone="warn">Check</Tag>}
                        {dirty && <Tag tone="info">Unsaved</Tag>}
                        {!row.isDefault && !dirty && !bad && <Tag>Yours</Tag>}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
          <p className="small ndx__quiet">Today stops raising somebody you messaged in the last 7 days.</p>
        </nav>

        {t && (
          <Editor
            key={t.name}
            template={t}
            body={bodies[t.name] ?? t.body}
            onBody={(b) => setBodies((x) => ({ ...x, [t.name]: b }))}
            onSaved={(next) => {
              setTemplates((x) => ({ ...x, [next.name]: next }));
              setBodies((x) => ({ ...x, [next.name]: next.body }));
            }}
            onStale={(next) => setTemplates((x) => ({ ...x, [next.name]: next }))}
            onBack={() => setOpened(false)}
          />
        )}
      </div>
    </div>
  );
}

function Editor({
  template,
  body,
  onBody,
  onSaved,
  onStale,
  onBack,
}: {
  template: NudgeTemplate;
  body: string;
  onBody: (b: string) => void;
  onSaved: (t: NudgeTemplate) => void;
  onStale: (t: NudgeTemplate) => void;
  onBack: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const editor = useRef<{ insert: (text: string) => void }>(null);

  const tokens = template.variables.map((v) => v.token);
  const dirty = body.trim() !== template.body.trim();
  const strays = unknownTokens(body, tokens);
  const lints = lintsOf(body, tokens);
  const length = body.trim().length;
  const tooLong = length > MAX_WORDING;
  const when = WHEN[template.name];

  const change = (b: string) => {
    onBody(b);
    setSaved(false);
    setError(null);
  };
  // At the caret, not at the end: a token clicked mid-sentence means "here".
  const insert = (token: string) => {
    if (editor.current) editor.current.insert(token);
    else change(body + token);
    setSaved(false);
  };

  const save = () => {
    setError(null);
    start(async () => {
      const r = await saveNudgeTemplate(template.name, body, template.version);
      if (r.ok && r.template) {
        onSaved(r.template);
        setSaved(true);
      } else {
        // Stale: take the newer version so Save can go through, and keep the typed text — it must not be lost.
        if (r.current) onStale(r.current);
        setError(r.message ?? 'That did not save.');
      }
    });
  };

  const reset = () => {
    setError(null);
    start(async () => {
      const r = await resetNudgeTemplate(template.name);
      if (r.ok && r.template) {
        onSaved(r.template);
        setSaved(false);
      } else {
        setError(r.message ?? 'That did not reset.');
      }
    });
  };

  return (
    <Card className="ndx__ed">
      <div className="ndx__hd">
        <button type="button" className="ndx__back" onClick={onBack}>
          <ChevronLeft size={14} /> All messages
        </button>
        <h2 className="ndx__t">
          {template.label} {!template.isDefault && <Tag>Yours</Tag>}
        </h2>
        <p className="small">{template.purpose}</p>
      </div>

      <div className="ndx__body">
        <div className="ndx__w">
          {when && (
            <div className="ndx__when">
              <p className="ndx__k">When the button shows</p>
              <p><Markup value={when.long} dialect="whatsapp" /></p>
              <p className="small">You can also send it any time from a client’s file, under Message. These timings are fixed.</p>
            </div>
          )}

          <MarkupField
            label="The message"
            hideLabel={false}
            dialect="whatsapp"
            apiRef={editor}
            className="ndx__box"
            value={body}
            onChange={change}
          />
          {/* A counter rather than maxLength: maxLength cuts a paste without saying so, and a wording saved before the
              limit must stay visible in full so it can be shortened. */}
          <p className={tooLong ? 'msg msg--warn mt2' : 'fld__h'} aria-live="polite">
            <span>
              {length} / {MAX_WORDING}
              {tooLong && ' — shorten it to save. The names and amounts need room once they are filled in.'}
            </span>
          </p>

          <p className="small ndx__tapk">Tap to add. Each one fills in for the client you’re messaging.</p>
          <div className="ndx__vars">
            {template.variables.map((v) => (
              <button
                key={v.token}
                type="button"
                className="ndx__var"
                // Focus stays in the message, so the token lands at the caret.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(v.token)}
                title={`Insert — ${v.meaning}`}
              >
                <code>{v.token}</code>
                <span>{v.meaning}</span>
              </button>
            ))}
          </div>

          {lints.map((l) => (
            <div key={l.key} className={`ndx__lint ndx__lint--${l.key === 'rupee' ? 'warn' : 'info'}`}>
              <p>{l.text}</p>
              <Button size="sm" variant="secondary" onClick={() => change(l.apply(body))}>
                {l.fix}
              </Button>
            </div>
          ))}
          {strays.length > 0 && (
            <div className="ndx__lint ndx__lint--warn">
              <p>
                {strays.join(', ')} {strays.length === 1 ? 'isn’t something' : 'aren’t things'} this message can fill in — it
                will be sent exactly as written.
              </p>
            </div>
          )}
          {error && (
            <p className="msg msg--err mt2">
              <span>{error}</span>
            </p>
          )}
        </div>

        <div className="ndx__prev">
          <p className="ndx__k">Preview</p>
          <div className="ndx__wa">
            <div className="ndx__wah">
              <span className="ndx__av" aria-hidden="true">M</span>
              <span>
                <b>Meera</b>
                <span>An example client · on WhatsApp, from your number</span>
              </span>
            </div>
            <div className="ndx__chat">
              <p className="ndx__bub">
                <Preview body={body} tokens={tokens} />
              </p>
            </div>
          </div>
          <p className="small ndx__legend">
            <span className="ndx__fill">Green</span> fills in for each client — these figures are made up.{' '}
            <span className="ndx__miss">Red</span> won’t fill in.
          </p>
        </div>
      </div>

      <div className="ndx__ft">
        <p className="small">{template.isDefault ? 'This is the built-in wording.' : 'You changed this from the built-in wording.'}</p>
        {!template.isDefault && (
          <Button variant="ghost" size="sm" onClick={reset} disabled={pending}>
            Go back to the built-in wording
          </Button>
        )}
        <Button variant="primary" onClick={save} disabled={pending || !dirty || tooLong}>
          {pending ? 'Saving…' : !dirty && saved ? 'Saved' : 'Save'}
        </Button>
      </div>
    </Card>
  );
}

/* Private-use marks around what was filled in, so the WhatsApp parser keeps bold and italic across them and the text
   hook can tint them afterwards. */
const FILL_A = '';
const FILL_B = '';
const MISS_A = '';
const MISS_B = '';

function Preview({ body, tokens }: { body: string; tokens: string[] }) {
  const known = new Set(tokens);
  const marked = body.replace(/\{[a-z_]+\}/gi, (tk) =>
    known.has(tk) && SAMPLE[tk] !== undefined ? `${FILL_A}${SAMPLE[tk]}${FILL_B}` : `${MISS_A}${tk}${MISS_B}`,
  );
  return (
    <Markup
      value={marked}
      dialect="whatsapp"
      text={(s) =>
        s.split(/([^]*|[^]*)/).map((part, i) =>
          part.startsWith(FILL_A) ? (
            <span key={i} className="ndx__fill">{part.slice(1, -1)}</span>
          ) : part.startsWith(MISS_A) ? (
            <span key={i} className="ndx__miss">{part.slice(1, -1)}</span>
          ) : (
            part
          ),
        )
      }
    />
  );
}
