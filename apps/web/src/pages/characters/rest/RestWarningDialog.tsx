// P6-3: when the DM starts a rest that would move the clock while another group has the spotlight or a combat is
// under way, they say so first, or rest without moving the clock. P6-4 opens a downtime period through it too.
import { HandoutDialog } from '../../../components/handouts/HandoutDialog';
import { Button } from '../../../components/ui';
import styles from './rest.module.css';

interface Props {
  warnings: readonly string[];
  pending: boolean;
  onMoveClockAnyway: () => void;
  onRestWithoutClock: () => void;
  onClose: () => void;
  /** What is about to happen, for the kicker and the words (default: a rest). */
  what?: { kicker: string; explain: string; withoutClock: string };
}

const REST = {
  kicker: 'Before this rest',
  explain:
    'Resting moves the game clock for the whole campaign. Rest without moving it, and move it later yourself, or move it now anyway.',
  withoutClock: 'Rest without moving the clock',
};

export function RestWarningDialog({
  warnings,
  pending,
  onMoveClockAnyway,
  onRestWithoutClock,
  onClose,
  what = REST,
}: Props) {
  return (
    <HandoutDialog title="Moving the clock affects other groups" kicker={what.kicker} onClose={onClose}>
      <ul className={styles.warnings}>
        {warnings.map(w => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <p className={styles.status}>{what.explain}</p>
      <div className={styles.actions}>
        <Button disabled={pending} onClick={onRestWithoutClock} data-autofocus>
          {what.withoutClock}
        </Button>
        <Button variant="ghost" disabled={pending} onClick={onMoveClockAnyway}>
          Move the clock anyway
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Back
        </Button>
      </div>
    </HandoutDialog>
  );
}
