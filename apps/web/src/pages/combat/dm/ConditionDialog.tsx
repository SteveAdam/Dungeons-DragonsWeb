// P5-7: apply a condition with how long it lasts (some rounds, until the end of a named combatant's turn, or until a
// repeated save ends it), or remove one. The function keeps the timers and asks for the saves.
import { CONDITIONS } from '@dnd-manager/rules-engine';
import { useState } from 'react';
import { DmDialog } from './DmDialog';
import type { CombatMark, DmCombatant } from '../../../data/combat';
import styles from '../Combat.module.css';
import { timerText, type DmAction } from './dmText';

const ABILITIES = [
  ['str', 'Strength'],
  ['dex', 'Dexterity'],
  ['con', 'Constitution'],
  ['int', 'Intelligence'],
  ['wis', 'Wisdom'],
  ['cha', 'Charisma'],
] as const;

type Duration = 'none' | 'rounds' | 'turn';

export function ConditionDialog({
  combatant,
  combatants,
  marks,
  busy,
  error,
  onAction,
  onClose,
}: {
  combatant: DmCombatant;
  combatants: readonly DmCombatant[];
  marks: readonly CombatMark[];
  busy: boolean;
  error: string | null;
  onAction: DmAction;
  onClose: () => void;
}) {
  const [condition, setCondition] = useState<string>(
    CONDITIONS.find(c => !combatant.conditions.includes(c)) ?? 'prone',
  );
  const [duration, setDuration] = useState<Duration>('none');
  const [rounds, setRounds] = useState('1');
  const [until, setUntil] = useState(combatant.id);
  const [withSave, setWithSave] = useState(false);
  const [ability, setAbility] = useState('con');
  const [dc, setDc] = useState('13');
  const [failed, setFailed] = useState(false);
  const names = Object.fromEntries(combatants.map(c => [c.id, c.name]));

  const apply = async () => {
    const args: Record<string, unknown> = { combatantId: combatant.id, condition };
    if (duration === 'rounds') args.duration = { rounds: Math.max(1, Math.min(100, Math.round(Number(rounds) || 1))) };
    if (duration === 'turn') args.duration = { untilTurnEndOf: until };
    if (withSave) args.save = { ability, dc: Math.max(1, Math.min(40, Math.round(Number(dc) || 10))) };
    if (await onAction({ action: 'apply_condition', args })) onClose();
    else setFailed(true);
  };

  return (
    <DmDialog title={`Conditions: ${combatant.name}`} onClose={onClose}>
      <div className={styles.dialogForm}>
        {combatant.conditions.length > 0 && (
          <ul className={styles.conditionList} aria-label="Current conditions">
            {combatant.conditions.map(c => {
              const timer = marks.find(m => m.kind === 'condition' && m.targetId === combatant.id && m.condition === c);
              return (
                <li key={c}>
                  <b>{c}</b>
                  {timer && <span className={styles.muted}> {timerText(timer, names)}</span>}
                  <button
                    type="button"
                    className={styles.smallButton}
                    disabled={busy}
                    onClick={() =>
                      void onAction({ action: 'remove_condition', args: { combatantId: combatant.id, condition: c } })
                    }
                  >
                    Remove {c}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <form
          className={styles.dialogForm}
          onSubmit={e => {
            e.preventDefault();
            void apply();
          }}
        >
          <label>
            <span>Condition</span>
            <select value={condition} data-autofocus onChange={e => setCondition(e.target.value)}>
              {CONDITIONS.map(c => (
                <option key={c} value={c}>
                  {c[0].toUpperCase() + c.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <fieldset className={styles.fieldset}>
            <legend>How long</legend>
            <label className={styles.check}>
              <input type="radio" name="duration" checked={duration === 'none'} onChange={() => setDuration('none')} />
              <span>Until removed</span>
            </label>
            <label className={styles.check}>
              <input
                type="radio"
                name="duration"
                checked={duration === 'rounds'}
                onChange={() => setDuration('rounds')}
              />
              <span>For some rounds</span>
            </label>
            {duration === 'rounds' && (
              <label>
                <span>Rounds</span>
                <input inputMode="numeric" value={rounds} onChange={e => setRounds(e.target.value)} />
              </label>
            )}
            <label className={styles.check}>
              <input type="radio" name="duration" checked={duration === 'turn'} onChange={() => setDuration('turn')} />
              <span>Until the end of a combatant’s turn</span>
            </label>
            {duration === 'turn' && (
              <label>
                <span>Whose turn</span>
                <select value={until} onChange={e => setUntil(e.target.value)}>
                  {combatants.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
          <label className={styles.check}>
            <input type="checkbox" checked={withSave} onChange={e => setWithSave(e.target.checked)} />
            <span>Repeats a save at the end of each of its turns, ending it on a success</span>
          </label>
          {withSave && (
            <div className={styles.damageRow}>
              <label>
                <span>Save</span>
                <select value={ability} onChange={e => setAbility(e.target.value)}>
                  {ABILITIES.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>DC</span>
                <input inputMode="numeric" value={dc} onChange={e => setDc(e.target.value)} />
              </label>
            </div>
          )}
          {failed && error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <div className={styles.dialogButtons}>
            <button type="submit" className={styles.actionOn} disabled={busy}>
              Apply {condition}
            </button>
            <button type="button" className={styles.action} onClick={onClose}>
              Close
            </button>
          </div>
        </form>
      </div>
    </DmDialog>
  );
}
