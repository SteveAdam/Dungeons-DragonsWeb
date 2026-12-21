// P5-6: the combatants as text, for anyone who would rather not use the grid (a screen reader above all). Each row
// says where the combatant stands and how it is, and offers it as the target.
import type { ViewCombatant } from '../../data/combat';
import { SIDE_LABEL } from './combatGrid';
import styles from './Combat.module.css';

function health(c: ViewCombatant): string {
  if (typeof c.hp === 'number')
    return `${c.hp} of ${c.hpMax ?? '?'} hit points${c.hpTemp ? `, ${c.hpTemp} temporary` : ''}`;
  if (c.healthBand) return c.healthBand.replace('_', ' ');
  return '';
}

export function CombatantList({
  combatants,
  currentId,
  targetId,
  canTarget,
  onTarget,
}: {
  combatants: readonly ViewCombatant[];
  currentId: string | null;
  targetId: string | null;
  canTarget: boolean;
  onTarget: (id: string) => void;
}) {
  return (
    <ul className={styles.textList} aria-label="Combatants">
      {combatants.map(c => (
        <li key={c.id} aria-current={c.id === currentId ? 'true' : undefined}>
          <b>{c.name}</b>
          <span className={styles.muted}>
            {' '}
            {SIDE_LABEL[c.side]}
            {c.x !== null && c.y !== null ? `, column ${c.x + 1}, row ${c.y + 1}` : ', not on the map'}
            {health(c) && `, ${health(c)}`}
            {c.conditions.length > 0 && `, ${c.conditions.join(', ')}`}
            {c.defeated && ', defeated'}
            {c.hidden && ', hidden from the players'}
            {typeof c.ac === 'number' && c.hp !== undefined && `, AC ${c.ac}`}
            {c.id === currentId && ', taking their turn'}
          </span>
          {canTarget && c.id !== currentId && (
            <button
              type="button"
              className={styles.smallButton}
              aria-pressed={c.id === targetId}
              onClick={() => onTarget(c.id)}
            >
              Target {c.name}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
