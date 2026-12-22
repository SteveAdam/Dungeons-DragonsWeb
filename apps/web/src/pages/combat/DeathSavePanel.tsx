// P5-10: the downed flow on the combat screen. A dying character's player (and the DM) see its death saves as pips.
// At the start of its turn the player sees the odds of a plain d20 against 10 and rolls through the combat function.
// The combatant whose turn it is can give first aid (the Help action and a DC 10 Wisdom (Medicine) check) to a dying
// creature within 5 feet; the DM can also make one Stable with a spell or feature. Other players see only that the
// character is down (its 0 hit points and the log).
import type { CombatActionRequest } from '../../hooks/useCombat';
import type { ViewCombatant } from '../../data/combat';
import styles from './Combat.module.css';
import { DEATH_SAVE_ODDS, pct, pipsText } from './endText';

const isDying = (c: ViewCombatant) => c.deathSaves?.status === 'dying';

/** Within 5 feet: next to each other on the grid (by their top-left squares and sizes of one square). */
function adjacent(a: ViewCombatant, b: ViewCombatant) {
  if (a.x === null || a.y === null || b.x === null || b.y === null) return false;
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1;
}

export function DeathSavePanel(props: {
  combatants: readonly ViewCombatant[];
  current: ViewCombatant | null;
  /** The viewer controls the combatant whose turn it is. */
  canAct: boolean;
  isDm: boolean;
  busy: boolean;
  onRun: (request: CombatActionRequest) => void;
}) {
  const { current, canAct, isDm, busy } = props;
  const dying = props.combatants.filter(c => c.deathSaves && isDying(c) && (c.mine || isDm));
  const helpable = props.combatants.filter(
    c =>
      c.deathSaves?.status === 'dying' &&
      current &&
      canAct &&
      c.id !== current.id &&
      current.deathSaves?.status !== 'dying' &&
      (current.resources?.actions ?? 0) > 0 &&
      adjacent(current, c),
  );
  const dmCanStabilise = isDm ? props.combatants.filter(c => c.deathSaves?.status === 'dying') : [];
  if (!dying.length && !helpable.length && !dmCanStabilise.length) return null;

  return (
    <section className={styles.concentration} aria-label="The dying">
      {dying.map(c => {
        const own = current?.id === c.id && canAct;
        const done = c.resources?.deathSaveDone === true;
        return (
          <div key={c.id} className={styles.stack}>
            <p>
              <b>{c.name}</b> is dying.{' '}
              <span aria-label={`${c.deathSaves!.successes} successes and ${c.deathSaves!.failures} failures`}>
                {pipsText(c.deathSaves!)}
              </span>
            </p>
            {own && (
              <>
                <p role="status">
                  Death Saving Throw: 10 or higher on a d20 succeeds ({pct(DEATH_SAVE_ODDS.success)}). A 20 (
                  {pct(DEATH_SAVE_ODDS.twenty)}) brings {c.name} back with 1 hit point; a 1 ({pct(DEATH_SAVE_ODDS.one)})
                  counts as two failures.
                </p>
                <div className={styles.buttonWrap}>
                  <button
                    type="button"
                    className={styles.actionOn}
                    disabled={busy || done}
                    onClick={() => props.onRun({ action: 'death_save', args: { combatantId: c.id } })}
                  >
                    {done ? 'Death save made this turn' : `Roll ${c.name}’s death save`}
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
      {helpable.length > 0 && (
        <div className={styles.buttonWrap}>
          {helpable.map(c => (
            <button
              key={c.id}
              type="button"
              className={styles.action}
              disabled={busy}
              onClick={() => props.onRun({ action: 'stabilise', args: { targetId: c.id, method: 'medicine' } })}
            >
              First aid for {c.name} (DC 10 Wisdom (Medicine))
            </button>
          ))}
        </div>
      )}
      {dmCanStabilise.length > 0 && (
        <div className={styles.buttonWrap}>
          {dmCanStabilise.map(c => (
            <button
              key={c.id}
              type="button"
              className={styles.smallButton}
              disabled={busy}
              onClick={() => props.onRun({ action: 'stabilise', args: { targetId: c.id, method: 'effect' } })}
            >
              Make {c.name} Stable (a spell or feature)
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
