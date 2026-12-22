// P6-3: when the DM starts a rest that would move the clock while another group has the spotlight or a combat is
// under way, they say so first, or rest without moving the clock.
import { HandoutDialog } from '../../../components/handouts/HandoutDialog';
import { Button } from '../../../components/ui';
import styles from './rest.module.css';

interface Props {
  warnings: readonly string[];
  pending: boolean;
  onMoveClockAnyway: () => void;
  onRestWithoutClock: () => void;
  onClose: () => void;
}

export function RestWarningDialog({ warnings, pending, onMoveClockAnyway, onRestWithoutClock, onClose }: Props) {
  return (
    <HandoutDialog title="Moving the clock affects other groups" kicker="Before this rest" onClose={onClose}>
      <ul className={styles.warnings}>
        {warnings.map(w => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <p className={styles.status}>
        Resting moves the game clock for the whole campaign. Rest without moving it, and move it later yourself, or move
        it now anyway.
      </p>
      <div className={styles.actions}>
        <Button disabled={pending} onClick={onRestWithoutClock} data-autofocus>
          Rest without moving the clock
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
