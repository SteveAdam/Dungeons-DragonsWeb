// P5-7: what the DM needs to deal with now: the repeated saves due from the turn that just ended, Concentration saves
// waiting, conditions and marks that ended, and Opportunity Attacks to confirm (spending the attacker's reaction) or
// let go.
import { useState } from 'react';
import type { CombatDmView } from '../../../data/combat';
import styles from '../Combat.module.css';
import { dmPrompts, type DmAction } from './dmText';

/** The melee attack a monster makes its Opportunity Attacks with: the first one with a reach. */
function meleeAttack(view: CombatDmView, attackerId: string): string | null {
  const block = view.combatants.find(c => c.id === attackerId)?.statBlock;
  const melee = block?.attacks?.find(a => a.attackBonus !== undefined && /reach/i.test(a.reachOrRange ?? ''));
  return melee?.name ?? null;
}

export function DmPrompts({ view, busy, onAction }: { view: CombatDmView; busy: boolean; onAction: DmAction }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const prompts = dmPrompts(view).filter(p => !dismissed.has(p.key));
  if (prompts.length === 0) return null;
  const dismiss = (key: string) => setDismissed(d => new Set(d).add(key));
  return (
    <section className={styles.dmBlock} aria-labelledby="dm-prompts">
      <h3 id="dm-prompts" className={styles.dmHeading}>
        To deal with
      </h3>
      <ul className={styles.promptList}>
        {prompts.map(p => {
          if (p.kind === 'save') {
            return (
              <li key={p.key}>
                {p.name} repeats a DC {p.dc} {p.ability.toUpperCase()} save against {p.condition}.
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={busy}
                  onClick={() => void onAction({ action: 'condition_save', args: { markId: p.markId } })}
                >
                  Roll {p.name}’s save
                </button>
              </li>
            );
          }
          if (p.kind === 'concentration') {
            return (
              <li key={p.key}>
                {p.name} must make a DC {p.dc} Concentration save.
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={busy}
                  onClick={() => void onAction({ action: 'concentration_save', args: { combatantId: p.combatantId } })}
                >
                  Roll {p.name}’s Concentration save
                </button>
              </li>
            );
          }
          if (p.kind === 'ended') {
            return (
              <li key={p.key}>
                {p.text}
                <button type="button" className={styles.smallButton} onClick={() => dismiss(p.key)}>
                  Noted
                </button>
              </li>
            );
          }
          const weapon = meleeAttack(view, p.attackerId);
          return (
            <li key={p.key}>
              {p.mover} left {p.attacker}’s reach: an Opportunity Attack?
              {weapon ? (
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={busy}
                  onClick={() =>
                    void onAction({
                      action: 'attack',
                      args: { attackerId: p.attackerId, targetId: p.moverId, weaponId: weapon, reaction: true },
                    }).then(r => r && dismiss(p.key))
                  }
                >
                  {p.attacker} attacks with {weapon} (uses its reaction)
                </button>
              ) : (
                <span className={styles.muted}> Its player decides.</span>
              )}
              <button type="button" className={styles.smallButton} onClick={() => dismiss(p.key)}>
                Let it go
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
