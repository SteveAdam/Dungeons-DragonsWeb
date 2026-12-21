// P5-7: add creatures mid-combat from the library (the SRD and the campaign's own), hidden or not; the function rolls
// their initiative straight after and slots them into the order.
import { useState } from 'react';
import { DmDialog } from './DmDialog';
import type { CombatSide } from '../../../data/combat';
import { useEncounterLibrary, type LibraryEntry } from '../../../hooks/useEncounter';
import { LibraryPicker } from '../EncounterParts';
import styles from '../Combat.module.css';
import type { DmAction } from './dmText';

export function AddCombatantDialog({
  campaignId,
  version,
  error: actionError,
  onAction,
  onClose,
}: {
  campaignId: string;
  version: number;
  error: string | null;
  onAction: DmAction;
  onClose: () => void;
}) {
  const library = useEncounterLibrary(campaignId);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (entry: LibraryEntry, count: number, side: CombatSide) => {
    setError(null);
    const result = await onAction({
      action: 'add_combatants',
      args: { combatants: Array.from({ length: count }, () => ({ monsterRef: entry.ref, side, hidden })) },
      version,
    });
    if (!result) return setError('They could not be added.');
    const added = ((result.added ?? []) as { id: string }[]).map(a => a.id);
    // their initiative, straight away: they join the order where it falls
    if (
      added.length &&
      !(await onAction({ action: 'roll_initiative', args: { combatantIds: added }, version: version + 1 }))
    ) {
      return setError('They were added, but their initiative was not rolled: roll it from Reorder initiative.');
    }
    onClose();
  };
  return (
    <DmDialog title="Add to the fight" onClose={onClose} wide>
      <div className={styles.dialogForm}>
        <label className={styles.check}>
          <input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} />
          <span>Hidden from the players until revealed</span>
        </label>
        <LibraryPicker entries={library.entries} loading={library.isLoading} onAdd={(e, n, s) => void add(e, n, s)} />
        {error && (
          <p role="alert" className={styles.error}>
            {error}
            {actionError ? ` ${actionError}` : ''}
          </p>
        )}
      </div>
    </DmDialog>
  );
}
