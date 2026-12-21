// P5-7: set a combatant's hit points directly. It asks twice: first the number, then a confirmation that says what
// changes, because nothing about the fight decides it.
import { useState } from 'react';
import { DmDialog } from './DmDialog';
import type { DmCombatant } from '../../../data/combat';
import styles from '../Combat.module.css';
import type { DmAction } from './dmText';

export function EditHpDialog({
  combatant,
  busy,
  error,
  onAction,
  onClose,
}: {
  combatant: DmCombatant;
  busy: boolean;
  error: string | null;
  onAction: DmAction;
  onClose: () => void;
}) {
  const [text, setText] = useState(String(combatant.hp));
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const n = Math.round(Number(text));
  const valid = text.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= combatant.hpMax;
  return (
    <DmDialog title={`Edit hit points: ${combatant.name}`} onClose={onClose}>
      <form
        className={styles.dialogForm}
        onSubmit={e => {
          e.preventDefault();
          if (!valid) return;
          if (!confirming) {
            setConfirming(true);
            return;
          }
          void onAction({ action: 'set_hp', args: { combatantId: combatant.id, hp: n } }).then(r =>
            r ? onClose() : setFailed(true),
          );
        }}
      >
        <label>
          <span>Hit points (0 to {combatant.hpMax})</span>
          <input
            inputMode="numeric"
            value={text}
            data-autofocus
            aria-invalid={!valid || undefined}
            onChange={e => {
              setText(e.target.value);
              setConfirming(false);
            }}
          />
        </label>
        {!valid && <p className={styles.error}>Enter a number from 0 to {combatant.hpMax}.</p>}
        {confirming && valid && (
          <p role="alert">
            Set {combatant.name} from {combatant.hp} to {n} hit points? This skips damage, resistances and
            Concentration. Undo can take it back.
          </p>
        )}
        {failed && error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.dialogButtons}>
          <button type="submit" className={styles.actionOn} disabled={busy || !valid}>
            {confirming ? `Yes, set ${n} hit points` : 'Set hit points'}
          </button>
          <button type="button" className={styles.action} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </DmDialog>
  );
}
