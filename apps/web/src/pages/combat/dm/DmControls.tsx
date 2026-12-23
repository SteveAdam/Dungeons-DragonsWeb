// P5-7: the DM's side of the combat screen: Next turn and Undo, adding creatures and reordering initiative, the
// prompts to deal with, the active monster's actions and the chosen combatant's controls. P5-10: End the combat, with
// its summary, the XP award and loot. Every button is one request
// to the combat function; what it says back is shown, and the screen refetches.
import { useState } from 'react';
import type { CombatDmView } from '../../../data/combat';
import styles from '../Combat.module.css';
import type { DmAction } from './dmText';
import { AddCombatantDialog } from './AddCombatantDialog';
import { DmCombatantPanel } from './DmCombatantPanel';
import { DmPrompts } from './DmPrompts';
import { EndCombatDialog } from './EndCombatDialog';
import { MonsterActions } from './MonsterActions';
import { ReorderDialog } from './ReorderDialog';

export function DmControls({
  campaignId,
  view,
  targetId,
  busy,
  error,
  onAction,
}: {
  campaignId: string;
  view: CombatDmView;
  targetId: string | null;
  busy: boolean;
  error: string | null;
  onAction: DmAction;
}) {
  const { combat, combatants } = view;
  const [open, setOpen] = useState<'add' | 'reorder' | 'end' | null>(null);
  const current = combatants.find(c => c.id === combat.currentCombatantId) ?? null;
  const target = combatants.find(c => c.id === targetId) ?? null;
  const [chosenId, setChosenId] = useState<string | null>(null);
  // choosing a target on the map chooses whose controls show
  const [seenTarget, setSeenTarget] = useState(targetId);
  if (seenTarget !== targetId) {
    setSeenTarget(targetId);
    setChosenId(null);
  }
  const selected = combatants.find(c => c.id === (chosenId ?? targetId ?? current?.id)) ?? combatants[0] ?? null;
  const active = combat.status === 'active';
  return (
    <div className={styles.dmControls}>
      <div className={styles.buttonWrap} role="toolbar" aria-label="The DM's turn controls">
        <button
          type="button"
          className={styles.endTurn}
          disabled={busy || !active}
          onClick={() => void onAction({ action: 'next_turn' })}
        >
          Next turn
        </button>
        <button
          type="button"
          className={styles.action}
          disabled={busy || !view.canUndo}
          onClick={() => void onAction({ action: 'undo_last' })}
        >
          Undo last action
        </button>
        <button type="button" className={styles.action} disabled={busy} onClick={() => setOpen('add')}>
          Add a combatant
        </button>
        <button type="button" className={styles.action} disabled={busy} onClick={() => setOpen('reorder')}>
          Reorder initiative
        </button>
        {combat.status !== 'ended' && (
          <button type="button" className={styles.action} disabled={busy} onClick={() => setOpen('end')}>
            End the combat
          </button>
        )}
      </div>

      <DmPrompts view={view} busy={busy} onAction={onAction} />

      {active && current && current.kind !== 'character' && (
        <MonsterActions
          key={`${combat.round}:${current.id}`}
          campaignId={campaignId}
          combatId={combat.id}
          version={combat.version}
          monster={current}
          combatants={combatants}
          target={target && target.id !== current.id ? target : null}
          busy={busy}
          onAction={onAction}
        />
      )}

      {selected && (
        <>
          <label className={styles.weapon}>
            <span>Combatant</span>
            <select value={selected.id} onChange={e => setChosenId(e.target.value)}>
              {combatants.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.hidden ? ' (hidden)' : ''}
                </option>
              ))}
            </select>
          </label>
          <DmCombatantPanel
            key={selected.id}
            campaignId={campaignId}
            combatId={combat.id}
            version={combat.version}
            combatant={selected}
            combatants={combatants}
            marks={combat.marks}
            round={combat.round}
            busy={busy}
            error={error}
            onAction={onAction}
          />
        </>
      )}

      {open === 'add' && (
        <AddCombatantDialog
          campaignId={campaignId}
          version={combat.version}
          error={error}
          onAction={onAction}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'end' && (
        <EndCombatDialog
          campaignId={campaignId}
          combatId={combat.id}
          version={combat.version}
          busy={busy}
          error={error}
          onAction={onAction}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'reorder' && (
        <ReorderDialog
          combatants={combatants}
          busy={busy}
          error={error}
          onAction={onAction}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
