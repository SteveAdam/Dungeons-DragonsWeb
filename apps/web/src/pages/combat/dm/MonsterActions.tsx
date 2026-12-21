// P5-7: the active monster's actions, from its stat block. Attacks roll through the function against the chosen
// target (with the function's preview first); Multiattack runs its listed attacks in order; a saving-throw action
// picks its targets and the function rolls each save; legendary, lair, bonus actions and reactions are logged by
// name. A toggle keeps the rolls to the DM. The screen works nothing out: it only asks.
import { multiattackSequence } from '@dnd-manager/rules-engine';
import { useState } from 'react';
import type { DmCombatant } from '../../../data/combat';
import { useAttackPreview } from '../../../hooks/useCombat';
import { AttackTooltip } from '../AttackTooltip';
import styles from '../Combat.module.css';
import type { DmAction } from './dmText';

const PREVIEW_ID = 'dm-attack-preview';

type Kind = 'legendary' | 'lair' | 'bonus' | 'reaction' | 'other';

export function MonsterActions({
  campaignId,
  combatId,
  version,
  monster,
  combatants,
  target,
  busy,
  onAction,
}: {
  campaignId: string;
  combatId: string;
  version: number;
  monster: DmCombatant;
  combatants: readonly DmCombatant[];
  target: DmCombatant | null;
  busy: boolean;
  onAction: DmAction;
}) {
  const block = monster.statBlock;
  const attacks = (block?.attacks ?? []).filter(a => a.attackBonus !== undefined);
  const saves = (block?.attacks ?? []).filter(a => a.saveDc !== undefined && a.saveAbility);
  const [chosen, setChosen] = useState<string | null>(null);
  const weapon = attacks.find(a => a.name === chosen)?.name ?? attacks[0]?.name;
  const [secret, setSecret] = useState(monster.hidden);
  const [saveName, setSaveName] = useState<string | null>(null);
  const [saveTargets, setSaveTargets] = useState<Set<string>>(new Set());
  const [other, setOther] = useState('');
  const [otherKind, setOtherKind] = useState<Kind>('lair');
  const [macroError, setMacroError] = useState<string | null>(null);
  const preview = useAttackPreview(
    { campaignId, combatId, attackerId: monster.id, targetId: target?.id, weaponId: weapon },
    version,
  );
  const sequence = block
    ? multiattackSequence({ actions: block.actions ?? [], traits: block.traits ?? [], attacks: block.attacks ?? [] })
    : null;

  const runMultiattack = async () => {
    if (!target || !sequence) return;
    setMacroError(null);
    // one attack after another, each expecting the version the last one made
    for (let i = 0; i < sequence.length; i++) {
      const done = await onAction({
        action: 'attack',
        args: { attackerId: monster.id, targetId: target.id, weaponId: sequence[i], hidden: secret },
        version: version + i,
      });
      if (!done) {
        setMacroError(`The Multiattack stopped after ${i} of ${sequence.length} attacks.`);
        return;
      }
    }
  };
  const others = combatants.filter(c => c.id !== monster.id && !c.defeated);
  const logged = (kind: Kind, name: string) =>
    void onAction({ action: 'log_action', args: { combatantId: monster.id, kind, name, hidden: secret } });

  if (!block) return <p className={styles.muted}>{monster.name} has no stat block to act from.</p>;
  return (
    <section className={styles.dmBlock} aria-labelledby="monster-actions">
      <h3 id="monster-actions" className={styles.dmHeading}>
        {monster.name}’s actions
      </h3>
      <label className={styles.check}>
        <input type="checkbox" checked={secret} onChange={e => setSecret(e.target.checked)} />
        <span>Roll in secret (only the DM sees it)</span>
      </label>

      {attacks.length > 0 && (
        <div className={styles.stack}>
          <label className={styles.weapon}>
            <span>Attack</span>
            <select value={weapon} onChange={e => setChosen(e.target.value)}>
              {attacks.map(a => (
                <option key={a.name} value={a.name}>
                  {a.name} (+{a.attackBonus}, {a.reachOrRange ?? 'melee'})
                </option>
              ))}
            </select>
          </label>
          {!target && <p className={styles.muted}>Choose a target on the map or in the list.</p>}
          {target && (
            <AttackTooltip
              id={PREVIEW_ID}
              targetName={target.name}
              preview={preview.data}
              loading={preview.isFetching}
              error={preview.error ? preview.error.message || 'The odds could not be worked out.' : null}
            />
          )}
          <button
            type="button"
            className={styles.actionOn}
            disabled={busy || !target || !weapon}
            aria-describedby={target ? PREVIEW_ID : undefined}
            onClick={() =>
              void onAction({
                action: 'attack',
                args: { attackerId: monster.id, targetId: target!.id, weaponId: weapon, hidden: secret },
              })
            }
          >
            Attack {target ? target.name : ''} with {weapon}
          </button>
          {sequence && sequence.length > 1 && (
            <button
              type="button"
              className={styles.action}
              disabled={busy || !target}
              onClick={() => void runMultiattack()}
            >
              Multiattack: {sequence.join(', ')}
            </button>
          )}
          {macroError && (
            <p role="alert" className={styles.error}>
              {macroError}
            </p>
          )}
        </div>
      )}

      {saves.length > 0 && (
        <fieldset className={styles.fieldset}>
          <legend>Saving-throw actions</legend>
          <label className={styles.weapon}>
            <span>Action</span>
            <select value={saveName ?? saves[0].name} onChange={e => setSaveName(e.target.value)}>
              {saves.map(a => (
                <option key={a.name} value={a.name}>
                  {a.name} (DC {a.saveDc} {a.saveAbility?.toUpperCase()})
                </option>
              ))}
            </select>
          </label>
          <ul className={styles.checkList} aria-label="Targets">
            {others.map(c => (
              <li key={c.id}>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={saveTargets.has(c.id)}
                    onChange={e =>
                      setSaveTargets(s => {
                        const next = new Set(s);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        return next;
                      })
                    }
                  />
                  <span>{c.name}</span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className={styles.actionOn}
            disabled={busy || saveTargets.size === 0}
            onClick={() =>
              void onAction({
                action: 'save_action',
                args: {
                  attackerId: monster.id,
                  actionName: saveName ?? saves[0].name,
                  targetIds: [...saveTargets],
                  hidden: secret,
                },
              }).then(r => r && setSaveTargets(new Set()))
            }
          >
            Use {saveName ?? saves[0].name} on {saveTargets.size} target{saveTargets.size === 1 ? '' : 's'}
          </button>
        </fieldset>
      )}

      <fieldset className={styles.fieldset}>
        <legend>Logged actions</legend>
        <div className={styles.buttonWrap}>
          {(block.bonusActions ?? []).map(a => (
            <button
              key={`b-${a.name}`}
              type="button"
              className={styles.smallButton}
              disabled={busy}
              onClick={() => logged('bonus', a.name)}
            >
              Bonus Action: {a.name}
            </button>
          ))}
          {(block.reactions ?? []).map(a => (
            <button
              key={`r-${a.name}`}
              type="button"
              className={styles.smallButton}
              disabled={busy}
              onClick={() => logged('reaction', a.name)}
            >
              Reaction: {a.name}
            </button>
          ))}
          {(block.legendaryActions ?? []).map(a => (
            <button
              key={`l-${a.name}`}
              type="button"
              className={styles.smallButton}
              disabled={busy}
              onClick={() => logged('legendary', a.name)}
            >
              Legendary: {a.name}
            </button>
          ))}
        </div>
        <form
          className={styles.damageRow}
          onSubmit={e => {
            e.preventDefault();
            if (other.trim()) logged(otherKind, other.trim());
            setOther('');
          }}
        >
          <label>
            <span>Kind</span>
            <select value={otherKind} onChange={e => setOtherKind(e.target.value as Kind)}>
              <option value="lair">Lair action</option>
              <option value="legendary">Legendary action</option>
              <option value="bonus">Bonus Action</option>
              <option value="reaction">Reaction</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            <span>Name</span>
            <input value={other} maxLength={80} onChange={e => setOther(e.target.value)} />
          </label>
          <button type="submit" className={styles.smallButton} disabled={busy || !other.trim()}>
            Log it
          </button>
        </form>
      </fieldset>
    </section>
  );
}
