// P6-3: the rest box on a character sheet (and in the map's group view). A player asks for a short or long rest
// for their character's group (or for the character alone, when it is in no group), sees where the request stands,
// chooses Hit Point Dice when a short rest is under way, and reads what the last rest gave back. The DM starts a rest
// for the group straight away. Everything goes through the rest Edge Function.
import { abilityModifier } from '@dnd-manager/rules-engine';
import { useState } from 'react';
import { useAuth } from '../../../auth/authContext';
import { Button, Input } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import { OPEN_STATUSES, RestWarning, type RestKind } from '../../../data/rest';
import { useCharacter, useCharacters } from '../../../hooks/useCharacters';
import { useMyRole } from '../../../hooks/useMembers';
import { useEndWhenDue, useRestAction, useRestLog, useRestRequests, useRestsLive } from '../../../hooks/useRest';
import { plural } from '../features/featureUseText';
import { HitDiceDialog } from './HitDiceDialog';
import { RestResultCard } from './RestResultCard';
import { RestWarningDialog } from './RestWarningDialog';
import { describeStatus, isFor, latestRestFor, restName } from './restText';
import styles from './rest.module.css';

interface Props {
  campaignId: string;
  characterId: string;
  /** Listen for changes here (one rest box per page does). */
  live?: boolean;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function RestPanel({ campaignId, characterId, live = true }: Props) {
  const userId = useAuth().session?.user.id ?? null;
  const role = useMyRole(campaignId).data;
  const character = useCharacter(characterId);
  const everyone = useCharacters(campaignId);
  const requests = useRestRequests(campaignId);
  const log = useRestLog(campaignId);
  const action = useRestAction(campaignId);
  const [note, setNote] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [warned, setWarned] = useState<{ kind: RestKind; warnings: string[] } | null>(null);
  useRestsLive(campaignId, live);

  const c = character.data;
  const isDm = role === 'dm';
  const mine = !!c && role === 'player' && c.ownerId === userId;
  const open = requests.data?.find(r => OPEN_STATUSES.includes(r.status) && isFor(r, characterId)) ?? null;
  useEndWhenDue(campaignId, open, isDm || mine);

  if (!c) return null;
  const canAct = isDm || mine;
  const names = new Map((everyone.data ?? []).map(x => [x.id, x.name]));
  const last = log.data ? latestRestFor(log.data, characterId) : null;
  const left = Math.max(0, c.sheet.hitDice.total - c.sheet.hitDice.spent);
  const conMod = abilityModifier(c.sheet.abilityScores.con);
  const chosen = open?.hitDiceChoices[characterId];
  const error = action.isError && !(action.error instanceof RestWarning) ? friendlyMessage(action.error) : null;

  function ask(kind: RestKind) {
    action.mutate(
      isDm
        ? { action: 'start', who: { characterId }, kind, options: { moveClock: true } }
        : { action: 'request', who: { characterId }, kind, note },
      {
        onSuccess: () => setNote(''),
        onError: e => {
          if (e instanceof RestWarning) setWarned({ kind, warnings: e.warnings });
        },
      },
    );
  }

  function startAfterWarning(moveClock: boolean) {
    if (!warned) return;
    action.mutate(
      {
        action: 'start',
        who: { characterId },
        kind: warned.kind,
        options: { moveClock, acknowledgeWarnings: true },
      },
      { onSettled: () => setWarned(null) },
    );
  }

  const waitingFor =
    open?.status === 'awaiting_choices'
      ? open.members.filter(m => !(m in open.hitDiceChoices)).map(m => names.get(m) ?? 'a character')
      : [];

  return (
    <section aria-labelledby={`rest-${characterId}`} className={styles.box}>
      <h2 id={`rest-${characterId}`} className={styles.label}>
        Rest
      </h2>

      {open ? (
        <>
          <p role="status" className={styles.status}>
            {describeStatus(open)}
          </p>
          {open.dueAt && open.status !== 'pending' && (
            <p className={styles.muted}>{`It ends by itself at ${time(open.dueAt)}.`}</p>
          )}
          {open.status === 'awaiting_choices' && (
            <>
              {chosen !== undefined && (
                <p className={styles.status}>
                  {`${c.name} spends ${plural(chosen, 'Hit Point Die', 'Hit Point Dice')}.`}
                </p>
              )}
              {waitingFor.length > 0 && <p className={styles.muted}>{`Waiting for: ${waitingFor.join(', ')}.`}</p>}
            </>
          )}
          {canAct && (
            <div className={styles.actions}>
              {open.status === 'awaiting_choices' && (
                <Button onClick={() => setChoosing(true)} disabled={action.isPending}>
                  {chosen === undefined ? 'Choose Hit Point Dice' : 'Change Hit Point Dice'}
                </Button>
              )}
              {open.status === 'pending' && (open.requestedBy === userId || isDm) && (
                <Button
                  variant="ghost"
                  disabled={action.isPending}
                  onClick={() => action.mutate({ action: 'cancel', requestId: open.id })}
                >
                  Cancel the request
                </Button>
              )}
            </div>
          )}
        </>
      ) : canAct ? (
        <>
          {!isDm && (
            <div className={styles.field}>
              <label htmlFor={`rest-note-${characterId}`}>Note for the DM (optional)</label>
              <Input
                id={`rest-note-${characterId}`}
                value={note}
                maxLength={200}
                onChange={e => setNote(e.target.value)}
              />
            </div>
          )}
          <div className={styles.actions}>
            {(['short', 'long'] as const).map(kind => (
              <Button key={kind} variant="ghost" disabled={action.isPending} onClick={() => ask(kind)}>
                {isDm ? `Start a ${restName(kind)} now` : `Ask for a ${restName(kind)}`}
              </Button>
            ))}
          </div>
          <p className={styles.muted}>
            A short rest takes 1 hour of game time, a long rest 8; the whole group rests together.
          </p>
        </>
      ) : (
        <p className={styles.muted}>No rest under way.</p>
      )}

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {last && <RestResultCard entry={last} characterId={characterId} />}

      {choosing && open && (
        <HitDiceDialog
          name={c.name}
          die={c.sheet.hitDice.die}
          conMod={conMod}
          left={left}
          hp={c.sheet.hp.current}
          maxHp={c.sheet.hp.max}
          pending={action.isPending}
          error={error}
          onClose={() => setChoosing(false)}
          onSubmit={dice =>
            action.mutate(
              { action: 'choose', requestId: open.id, characterId, dice },
              { onSuccess: () => setChoosing(false) },
            )
          }
        />
      )}
      {warned && (
        <RestWarningDialog
          warnings={warned.warnings}
          pending={action.isPending}
          onClose={() => setWarned(null)}
          onMoveClockAnyway={() => startAfterWarning(true)}
          onRestWithoutClock={() => startAfterWarning(false)}
        />
      )}
    </section>
  );
}
