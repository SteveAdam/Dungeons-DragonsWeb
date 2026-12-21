// P5-6: the action economy and the actions of the turn. Only whoever controls the current combatant can act (its
// player, or the DM); everyone else sees whose turn it is. The function decides every result: the buttons only ask.
import { useState } from 'react';
import { fullTurnResources, type ViewCombatant } from '../../data/combat';
import type { CombatActionRequest, WeaponOption } from '../../hooks/useCombat';
import styles from './Combat.module.css';

export interface PendingMove {
  feet: number;
  to: { x: number; y: number };
}

export interface ActionPanelProps {
  current: ViewCombatant | null;
  canAct: boolean;
  /** Whether the viewer is the DM (they may act for anyone, but monsters' attacks come with P5-7). */
  isDm: boolean;
  weapons: WeaponOption[];
  weaponId: string;
  onWeapon: (id: string) => void;
  target: ViewCombatant | null;
  pendingMove: PendingMove | null;
  onConfirmMove: () => void;
  onCancelMove: () => void;
  onAction: (request: CombatActionRequest) => void;
  busy: boolean;
  message: string | null;
  error: string | null;
}

const ready = (n: number, used = 'Used') => (n > 0 ? (n > 1 ? `${n} left` : 'Ready') : used);

export function ActionPanel(props: ActionPanelProps) {
  const { current, canAct, weapons, weaponId, target, pendingMove, busy } = props;
  const [readying, setReadying] = useState(false);
  const [trigger, setTrigger] = useState('');
  const [response, setResponse] = useState('');

  if (!current) {
    return (
      <section className={styles.panel} aria-labelledby="turn-panel">
        <h2 id="turn-panel" className={styles.cardTitle}>
          Turn
        </h2>
        <p className={styles.muted}>Waiting for the next turn.</p>
      </section>
    );
  }

  if (!canAct) {
    return (
      <section className={styles.panel} aria-labelledby="turn-panel">
        <h2 id="turn-panel" className={styles.cardTitle}>
          {current.name}’s turn
        </h2>
        <p className={styles.muted}>It is {current.name}’s turn. You can act when your own turn comes.</p>
      </section>
    );
  }

  const known = !!current.resources;
  const res = fullTurnResources(current);
  const hasAction = res.actions > 0;
  const canAttack = !!target && target.id !== current.id && (res.attacksRemaining > 0 || hasAction);
  const isEnemy = !!target && target.side !== current.side;
  const weapon = weapons.find(w => w.id === weaponId);
  const act = (request: CombatActionRequest) => props.onAction(request);
  const hp = typeof current.hp === 'number' && typeof current.hpMax === 'number' ? current : null;

  return (
    <section className={styles.panel} aria-labelledby="turn-panel">
      <h2 id="turn-panel" className={styles.cardTitle}>
        {current.name}
        {typeof current.ac === 'number' && <span className={styles.muted}> · AC {current.ac}</span>}
      </h2>
      {hp && (
        <p className={styles.muted}>
          <meter className={styles.hpBar} min={0} max={hp.hpMax} value={hp.hp} aria-label="Hit points" /> HP {hp.hp} of{' '}
          {hp.hpMax}
        </p>
      )}

      {known ? (
        <dl className={styles.economy} aria-label="Action economy">
          <dt>Action</dt>
          <dd data-ok={hasAction || undefined}>
            {res.attacksRemaining > 0 ? `${res.attacksRemaining} attacks left` : ready(res.actions)}
          </dd>
          <dt>Bonus action</dt>
          <dd data-ok={res.bonusActions > 0 || undefined}>{ready(res.bonusActions)}</dd>
          <dt>Movement</dt>
          <dd data-ok={res.movementRemainingFt > 0 || undefined}>
            {res.movementRemainingFt} of {res.speedFt} ft
          </dd>
          <dt>Reaction</dt>
          <dd data-ok={res.reactions > 0 || undefined}>{ready(res.reactions)}</dd>
        </dl>
      ) : (
        <p className={styles.muted}>The DM keeps this creature’s economy.</p>
      )}

      {pendingMove && (
        <div className={styles.moveBar} role="group" aria-label="Move">
          <p>
            Move {pendingMove.feet} ft to column {pendingMove.to.x + 1}, row {pendingMove.to.y + 1} (
            {Math.max(0, res.movementRemainingFt - pendingMove.feet)} ft left after).
          </p>
          <button type="button" className={styles.actionOn} disabled={busy} onClick={props.onConfirmMove}>
            Confirm the move
          </button>
          <button type="button" className={styles.action} disabled={busy} onClick={props.onCancelMove}>
            Cancel the move
          </button>
        </div>
      )}

      <div className={styles.actions} role="group" aria-label="Actions">
        <div className={styles.attackRow}>
          {weapons.length > 0 ? (
            <label className={styles.weapon}>
              <span>Weapon</span>
              <select value={weaponId} onChange={e => props.onWeapon(e.target.value)} disabled={busy}>
                {weapons.map(w => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className={styles.muted}>
              {props.isDm ? 'The monster’s attacks are in the DM’s controls below.' : 'No weapon to attack with.'}
            </p>
          )}
          <button
            type="button"
            className={styles.actionOn}
            disabled={busy || !canAttack || !weapon}
            onClick={() =>
              target && weapon && act({ action: 'attack', args: { targetId: target.id, weaponId: weapon.id } })
            }
          >
            {target && weapon ? `Attack ${target.name} with ${weapon.name}` : 'Attack: choose a target'}
          </button>
        </div>
        {(['dash', 'disengage', 'dodge', 'hide'] as const).map(choice => (
          <button
            key={choice}
            type="button"
            className={styles.action}
            disabled={busy || !hasAction}
            onClick={() => act({ action: 'take_action', args: { choice } })}
          >
            {choice[0].toUpperCase() + choice.slice(1)}
          </button>
        ))}
        <button
          type="button"
          className={styles.action}
          disabled={busy || !hasAction || !isEnemy}
          title={isEnemy ? undefined : 'Choose an enemy to help against'}
          onClick={() =>
            target &&
            act({ action: 'take_action', args: { choice: 'help', help: { kind: 'attack', enemyId: target.id } } })
          }
        >
          {isEnemy && target ? `Help against ${target.name}` : 'Help'}
        </button>
        <button
          type="button"
          className={styles.action}
          aria-expanded={readying}
          disabled={busy || !hasAction}
          onClick={() => setReadying(r => !r)}
        >
          Ready
        </button>
        {readying && (
          <form
            className={styles.readyForm}
            onSubmit={e => {
              e.preventDefault();
              if (!trigger.trim() || !response.trim()) return;
              act({ action: 'take_action', args: { choice: 'ready', ready: { trigger, response } } });
              setReadying(false);
              setTrigger('');
              setResponse('');
            }}
          >
            <label>
              <span>When</span>
              <input value={trigger} maxLength={200} onChange={e => setTrigger(e.target.value)} />
            </label>
            <label>
              <span>I will</span>
              <input value={response} maxLength={200} onChange={e => setResponse(e.target.value)} />
            </label>
            <button type="submit" className={styles.action} disabled={busy || !trigger.trim() || !response.trim()}>
              Ready it
            </button>
          </form>
        )}
        <button type="button" className={styles.action} disabled title="Comes with items in combat">
          Use an item
        </button>
        <button type="button" className={styles.action} disabled title="Comes with spellcasting in combat">
          Cast a spell
        </button>
        <button type="button" className={styles.endTurn} disabled={busy} onClick={() => act({ action: 'next_turn' })}>
          End turn
        </button>
      </div>
      <p role="status" className={styles.muted}>
        {props.message}
      </p>
      {props.error && (
        <p role="alert" className={styles.error}>
          {props.error}
        </p>
      )}
    </section>
  );
}
