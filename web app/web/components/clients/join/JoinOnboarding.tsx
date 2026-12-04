'use client';

import Link from 'next/link';

import { JOIN_LIMITS } from '@/lib/join/types';
import { CoachNote } from '@/web-components/ui/CoachNote';
import { Select } from '@/web-components/ui/Select';
import { Textarea } from '@/web-components/ui/Textarea';

/**
 * WHAT A NEW CLIENT FROM THE LINK GETS WHEN THE TRAINER APPROVES THEM, redrawn from the reference (4 Dec 2026, step 4 of
 * the join link). There are two things. A welcome message, posted from the trainer, is shown on the client's portal Home
 * and in their messages. A first assessment is sent at once.
 *
 * Rules kept from the 22 Nov rework:
 * · The box starts empty and an empty box sends nothing. *Use a suggested message* fills it on purpose; a grey
 *   placeholder that looked like a finished message used to read as one already set.
 * · Once there is a message, the preview draws it with Home's own component (`CoachNote`).
 * · The assessment choice says what the chosen form asks, and the way to build one is a link.
 */
const SUGGESTED =
  'Welcome! Have a look around the app — your sessions, your plan and what you owe are all here. I’ll set up your first week after we meet.';

export function JoinOnboarding({
  message,
  onMessage,
  templateId,
  onTemplate,
  templates,
  trainerName,
}: {
  message: string;
  onMessage: (text: string) => void;
  templateId: string;
  onTemplate: (id: string) => void;
  /** Null when the shelf could not be read. */
  templates: { id: string; name: string; measurements: number; questions: number }[] | null;
  trainerName: string;
}) {
  const chosen = templates?.find((t) => t.id === templateId) ?? null;
  const asks = chosen ? whatItAsks(chosen.measurements, chosen.questions) : null;

  return (
    <div className="jlx-onb">
      <div className="jlx-onb__msg">
        {message.trim() === '' && (
          <button type="button" className="jlx-onb__fill" onClick={() => onMessage(SUGGESTED)}>
            Use a suggested message
          </button>
        )}
        <Textarea
          label="Welcome message"
          rows={3}
          limit={JOIN_LIMITS.welcomeMessage}
          hint="Appears on their Home screen and in messages. Leave it empty to send nothing."
          placeholder="A few lines to welcome them…"
          value={message}
          onChange={(e) => onMessage(e.target.value)}
        />
        {message.trim() !== '' && (
          <div className="jlo__preview" aria-label="How it shows on their Home">
            <span className="jlo__k">On their Home</span>
            <CoachNote author={trainerName || 'You'}>{message.trim()}</CoachNote>
          </div>
        )}
      </div>

      <div className="jlx-onb__asm">
        {templates === null ? (
          <>
            <span className="jlo__t">First assessment</span>
            <p className="small jlo__msg">Your assessment templates couldn’t be loaded, so the first assessment can’t be changed right now. Reload to try again.</p>
          </>
        ) : templates.length === 0 ? (
          <>
            <span className="jlo__t">First assessment</span>
            <p className="small jlo__msg">
              You have no assessment templates yet.{' '}
              <Link className="inv-link" href="/clients/assessments/templates">Create one</Link> to send new clients a first assessment
              the moment you approve them.
            </p>
          </>
        ) : (
          <>
            <Select
              label="First assessment"
              hint={
                chosen
                  ? `Asks ${asks}. Sent the moment you approve them, waiting on their Home.`
                  : 'Sent the moment you approve them: their goals, a baseline, anything you need before the first session.'
              }
              value={templateId}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onTemplate(e.target.value)}
              options={[{ value: '', label: 'Don’t send one' }, ...templates.map((t) => ({ value: t.id, label: t.name }))]}
            />
            <Link className="inv-link small jlo__lk" href="/clients/assessments/templates">Manage assessment templates</Link>
          </>
        )}
      </div>
    </div>
  );
}

/** "4 measurements and 6 questions", "2 questions", "nothing yet". */
function whatItAsks(measurements: number, questions: number): string {
  const parts = [
    measurements ? `${measurements} measurement${measurements === 1 ? '' : 's'}` : null,
    questions ? `${questions} question${questions === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'nothing yet — add measurements or questions to it first';
}
