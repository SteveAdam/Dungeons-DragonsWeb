// P6-6, DM only, in the Party tab (and on a character's Paths tab): the players' path requests waiting for an answer.
// "Create path from request" opens the wizard; "Decline" sends a note back.
import { useId, useState } from 'react';
import { HandoutDialog } from '../../../../components/handouts/HandoutDialog';
import { Button, Input } from '../../../../components/ui';
import { friendlyMessage } from '../../../../data/errors';
import type { PathRequest } from '../../../../data/paths';
import { usePathAction, usePathRequests, usePathsLive } from '../../../../hooks/usePaths';
import { goalText, GOAL_KIND_NAMES } from '../pathText';
import restStyles from '../../rest/rest.module.css';
import styles from '../paths.module.css';
import { PathWizard } from './PathWizard';

function DeclineDialog({
  campaignId,
  request,
  onClose,
}: {
  campaignId: string;
  request: PathRequest;
  onClose: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState('');
  const action = usePathAction(campaignId);
  return (
    <HandoutDialog title={`Decline: ${goalText(request.goal)}`} kicker="Path request" onClose={onClose}>
      <div className={styles.detail}>
        <div className={restStyles.field}>
          <label htmlFor={`${id}-note`}>A note for the player (optional)</label>
          <Input id={`${id}-note`} value={note} maxLength={1000} onChange={e => setNote(e.target.value)} />
        </div>
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
        <div className={restStyles.actions}>
          <Button
            disabled={action.isPending}
            onClick={() =>
              action.mutate({ action: 'decline', requestId: request.id, note: note.trim() }, { onSuccess: onClose })
            }
          >
            Decline the request
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </HandoutDialog>
  );
}

export function PathRequestQueue({
  campaignId,
  characters,
  characterId,
  live = true,
}: {
  campaignId: string;
  characters: readonly { id: string; name: string }[];
  /** Only this character's requests (on their Paths tab). */
  characterId?: string;
  live?: boolean;
}) {
  const id = useId();
  const requests = usePathRequests(campaignId);
  usePathsLive(campaignId, live);
  const [open, setOpen] = useState<{ kind: 'create' | 'decline'; request: PathRequest } | null>(null);
  const nameOf = (cid: string) => characters.find(c => c.id === cid)?.name ?? 'A character';
  const pending = (requests.data ?? []).filter(
    r => r.status === 'pending' && (!characterId || r.characterId === characterId),
  );
  if (characterId && pending.length === 0) return null;
  return (
    <section className={restStyles.box} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={restStyles.label}>
        Path requests
      </h3>
      {requests.isError ? (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(requests.error)}
        </p>
      ) : pending.length === 0 ? (
        <p className={restStyles.muted}>No requests waiting.</p>
      ) : (
        <ul className={styles.lines}>
          {pending.map(r => (
            <li key={r.id} className={styles.line}>
              <span className={styles.lineMain}>
                <span className={styles.lineTitle}>
                  {nameOf(r.characterId)}: {goalText(r.goal)}
                </span>
                <span className={styles.lineState}>{GOAL_KIND_NAMES[r.goal.kind]}</span>
                {r.reason && <span className={styles.lineState}>“{r.reason}”</span>}
              </span>
              <span className={restStyles.actions}>
                <Button onClick={() => setOpen({ kind: 'create', request: r })}>Create path from request…</Button>
                <Button variant="ghost" onClick={() => setOpen({ kind: 'decline', request: r })}>
                  Decline…
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {open?.kind === 'create' && (
        <PathWizard
          campaignId={campaignId}
          characterId={open.request.characterId}
          characterName={nameOf(open.request.characterId)}
          source={{ request: open.request }}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'decline' && (
        <DeclineDialog campaignId={campaignId} request={open.request} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}
