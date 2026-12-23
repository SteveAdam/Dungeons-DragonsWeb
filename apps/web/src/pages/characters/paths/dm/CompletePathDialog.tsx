// P6-6, DM only: the completion approval. It lists what completing the path will do (the engine's reward operations)
// and anything that stops it; the server checks all of it again when the DM confirms.
import {
  appliedLevel,
  canComplete,
  knownSpellsOf,
  rewardOps,
  type Path,
  type PathCharacter,
} from '@dnd-manager/rules-engine';
import { useId, useState } from 'react';
import { HandoutDialog } from '../../../../components/handouts/HandoutDialog';
import { Button } from '../../../../components/ui';
import { friendlyMessage } from '../../../../data/errors';
import type { DmPath } from '../../../../data/paths';
import { useCharacter } from '../../../../hooks/useCharacters';
import { useCustomContent } from '../../../../hooks/useCustomContent';
import { useCharacterItems } from '../../../../hooks/useItems';
import { useSrdClasses, useSrdSpells } from '../../../../hooks/useLibrary';
import { usePathAction } from '../../../../hooks/usePaths';
import { rewardOpText } from '../pathText';
import restStyles from '../../rest/rest.module.css';
import styles from '../paths.module.css';

export function CompletePathDialog({
  campaignId,
  path,
  onClose,
}: {
  campaignId: string;
  path: DmPath;
  onClose: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState('');
  const action = usePathAction(campaignId);
  const character = useCharacter(path.characterId);
  const items = useCharacterItems(path.characterId);
  const needsSrd = path.reward.kind === 'add_spell' && path.mode === 'standard';
  const spells = useSrdSpells(needsSrd);
  const classes = useSrdClasses(needsSrd);
  const custom = useCustomContent(campaignId);

  const sheet = character.data?.sheet;
  const who: PathCharacter | null = sheet
    ? {
        className: sheet.className,
        level: appliedLevel(sheet),
        abilityScores: sheet.abilityScores,
        knownSpells: knownSpellsOf(sheet.spells),
        items: (items.data ?? []).flatMap(i => [i.name, ...(i.srdRef ? [i.srdRef] : [])]),
      }
    : null;
  const enginePath: Path = {
    id: path.id,
    characterId: path.characterId,
    name: path.name,
    goal: path.goal,
    mode: path.mode,
    requirements: path.requirements.map(r => r.requirement),
    steps: path.steps,
    reward: path.reward,
    status: path.status,
  };
  const loading = !who || (needsSrd && (!spells.data || !classes.data));
  const check = who ? canComplete(enginePath, who) : null;
  const ops =
    who && !loading
      ? rewardOps(enginePath, {
          character: who,
          srdSpells: spells.data ?? [],
          classes: classes.data ?? [],
          customSpells: (custom.data ?? []).filter(c => c.kind === 'spell').map(c => c.name),
        })
      : null;
  const blocked = !check?.ok || !ops?.ok;

  return (
    <HandoutDialog title={`Complete ${path.name}`} kicker="Ability path" onClose={onClose}>
      <div className={styles.detail}>
        {loading ? (
          <p role="status" className={restStyles.status}>
            Checking the reward…
          </p>
        ) : (
          <>
            <h3 className={restStyles.subLabel}>Completing it will</h3>
            {ops?.ok ? (
              <ul className={styles.lines} aria-label="What completing it does">
                {ops.ops.map((op, i) => (
                  <li key={i} className={styles.line}>
                    {rewardOpText(op)}
                  </li>
                ))}
                <li className={styles.line}>Write it to the path log.</li>
              </ul>
            ) : (
              <p role="alert" className={restStyles.error}>
                {ops?.error}
              </p>
            )}
            {check && !check.ok && (
              <div role="alert" className={restStyles.error}>
                <ul aria-label="What stops it">
                  {check.reasons.map(r => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        <div className={restStyles.field}>
          <label htmlFor={`${id}-note`}>A note for the log (optional)</label>
          <textarea
            id={`${id}-note`}
            className={styles.textarea}
            value={note}
            maxLength={1000}
            onChange={e => setNote(e.target.value)}
          />
        </div>
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
        <div className={restStyles.actions}>
          <Button
            disabled={loading || blocked || action.isPending}
            onClick={() =>
              action.mutate({ action: 'complete', pathId: path.id, note: note.trim() }, { onSuccess: onClose })
            }
          >
            Complete and apply the reward
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Not yet
          </Button>
        </div>
      </div>
    </HandoutDialog>
  );
}
