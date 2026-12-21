// P5-7: reorder initiative by dragging a row, or from the keyboard with each row's Move up and Move down buttons.
// The new order is sent whole; the function checks it names everyone.
import { GripVertical } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { DmDialog } from './DmDialog';
import { ICON_PROPS } from '../../../components/ui';
import type { DmCombatant } from '../../../data/combat';
import styles from '../Combat.module.css';
import { moveItem, type DmAction } from './dmText';

export function ReorderDialog({
  combatants,
  busy,
  error,
  onAction,
  onClose,
}: {
  combatants: readonly DmCombatant[];
  busy: boolean;
  error: string | null;
  onAction: DmAction;
  onClose: () => void;
}) {
  const [order, setOrder] = useState(() => combatants.map(c => c.id));
  const [dragging, setDragging] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const [failed, setFailed] = useState(false);
  const byId = new Map(combatants.map(c => [c.id, c]));
  const move = (from: number, to: number) => {
    setOrder(o => moveItem(o, from, to));
    const name = byId.get(order[from])?.name ?? '';
    setSaid(`${name} is now ${to + 1} of ${order.length}.`);
  };
  const onDrop = (e: DragEvent, to: number) => {
    e.preventDefault();
    if (dragging !== null) move(dragging, to);
    setDragging(null);
  };
  return (
    <DmDialog title="Reorder initiative" onClose={onClose}>
      <div className={styles.dialogForm}>
        <p className={styles.muted}>Drag a row, or use its Move up and Move down buttons.</p>
        <ol className={styles.reorderList} aria-label="New initiative order">
          {order.map((id, i) => {
            const c = byId.get(id);
            return (
              <li
                key={id}
                draggable
                data-dragging={dragging === i || undefined}
                onDragStart={() => setDragging(i)}
                onDragOver={e => e.preventDefault()}
                onDrop={e => onDrop(e, i)}
                onDragEnd={() => setDragging(null)}
              >
                <GripVertical {...ICON_PROPS} aria-hidden="true" className={styles.dragHandle} />
                <span>
                  {c?.name ?? id} <span className={styles.muted}>({c?.initiative ?? '–'})</span>
                </span>
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={i === 0}
                  onClick={() => move(i, i - 1)}
                  aria-label={`Move ${c?.name ?? ''} up`}
                >
                  Move up
                </button>
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={i === order.length - 1}
                  onClick={() => move(i, i + 1)}
                  aria-label={`Move ${c?.name ?? ''} down`}
                >
                  Move down
                </button>
              </li>
            );
          })}
        </ol>
        <p role="status" className={styles.srOnly}>
          {said}
        </p>
        {failed && error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.dialogButtons}>
          <button
            type="button"
            className={styles.actionOn}
            disabled={busy}
            onClick={() =>
              void onAction({ action: 'reorder_initiative', args: { order } }).then(r =>
                r ? onClose() : setFailed(true),
              )
            }
          >
            Save the order
          </button>
          <button type="button" className={styles.action} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </DmDialog>
  );
}
