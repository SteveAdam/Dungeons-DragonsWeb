// P5-7: one combatant as the DM sees it: exact hit points and armour class, conditions with their timers, the controls
// that change it (each through the function), its stat block in a drawer, and the DM's private notes.
import { monsterSchema } from '@dnd-manager/srd-data/schemas';
import { useState } from 'react';
import type { CombatMark, DmCombatant } from '../../../data/combat';
import { StatBlock } from '../../library/StatBlock';
import styles from '../Combat.module.css';
import { ConditionDialog } from './ConditionDialog';
import { EditHpDialog } from './EditHpDialog';
import { ApplyInjuryDialog } from '../../characters/injuries/ApplyInjuryDialog';
import { HealthDialog, type HealthMode } from './HealthDialog';
import { timerText, type DmAction } from './dmText';

type Open = HealthMode | 'condition' | 'hp' | 'injury' | null;

function Notes({ combatant, busy, onAction }: { combatant: DmCombatant; busy: boolean; onAction: DmAction }) {
  const [text, setText] = useState(combatant.notes);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className={styles.dialogForm}
      onSubmit={e => {
        e.preventDefault();
        void onAction({ action: 'set_notes', args: { combatantId: combatant.id, notes: text } }).then(r =>
          setSaved(!!r),
        );
      }}
    >
      <label>
        <span>DM notes (only you see them)</span>
        <textarea
          className={styles.notes}
          value={text}
          maxLength={4000}
          rows={3}
          onChange={e => {
            setText(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <button type="submit" className={styles.smallButton} disabled={busy || text === combatant.notes}>
        Save notes
      </button>
      <p role="status" className={saved ? styles.muted : styles.srOnly}>
        {saved ? 'Notes saved.' : ''}
      </p>
    </form>
  );
}

export function DmCombatantPanel({
  campaignId,
  combatId,
  version,
  combatant,
  combatants,
  marks,
  round = 0,
  busy,
  error,
  onAction,
}: {
  campaignId: string;
  combatId: string;
  version: number;
  error: string | null;
  combatant: DmCombatant;
  combatants: readonly DmCombatant[];
  marks: readonly CombatMark[];
  /** P6-8: the round, for the injury's "what happened". */
  round?: number;
  busy: boolean;
  onAction: DmAction;
}) {
  const [open, setOpen] = useState<Open>(null);
  const [removing, setRemoving] = useState(false);
  const names = Object.fromEntries(combatants.map(c => [c.id, c.name]));
  const parsed = combatant.statBlock ? monsterSchema.safeParse(combatant.statBlock) : null;
  const c = combatant;
  return (
    <section className={styles.dmBlock} aria-labelledby="dm-combatant">
      <h3 id="dm-combatant" className={styles.dmHeading}>
        {c.name}
        {c.hidden && <span className={styles.muted}> (hidden)</span>}
      </h3>
      <dl className={styles.economy}>
        <dt>Hit points</dt>
        <dd data-ok>
          {c.hp} / {c.hpMax}
          {c.hpTemp ? ` (+${c.hpTemp} temporary)` : ''}
        </dd>
        <dt>Armour class</dt>
        <dd data-ok>{c.ac}</dd>
        <dt>Conditions</dt>
        <dd data-ok>
          {c.conditions.length === 0
            ? 'none'
            : c.conditions
                .map(x => {
                  const t = marks.find(m => m.kind === 'condition' && m.targetId === c.id && m.condition === x);
                  return t ? `${x} (${timerText(t, names)})` : x;
                })
                .join('; ')}
        </dd>
        {c.concentration?.spellId && (
          <>
            <dt>Concentrating on</dt>
            <dd data-ok>{c.concentration.spellId}</dd>
          </>
        )}
      </dl>
      <div className={styles.buttonWrap}>
        <button type="button" className={styles.smallButton} disabled={busy} onClick={() => setOpen('damage')}>
          Damage
        </button>
        <button type="button" className={styles.smallButton} disabled={busy} onClick={() => setOpen('heal')}>
          Heal
        </button>
        <button type="button" className={styles.smallButton} disabled={busy} onClick={() => setOpen('temp')}>
          Temporary hit points
        </button>
        <button type="button" className={styles.smallButton} disabled={busy} onClick={() => setOpen('condition')}>
          Conditions
        </button>
        <button type="button" className={styles.smallButton} disabled={busy} onClick={() => setOpen('hp')}>
          Edit hit points
        </button>
        {c.kind === 'character' && c.characterId && (
          <button type="button" className={styles.smallButton} disabled={busy} onClick={() => setOpen('injury')}>
            Apply injury
          </button>
        )}
        <button
          type="button"
          className={styles.smallButton}
          disabled={busy}
          onClick={() => void onAction({ action: 'set_hidden', args: { combatantId: c.id, hidden: !c.hidden } })}
        >
          {c.hidden ? `Reveal ${c.name}` : `Hide ${c.name}`}
        </button>
        {removing ? (
          <>
            <button
              type="button"
              className={styles.actionOn}
              disabled={busy}
              onClick={() =>
                void onAction({ action: 'remove_combatant', args: { combatantId: c.id } }).finally(() =>
                  setRemoving(false),
                )
              }
            >
              Yes, remove {c.name}
            </button>
            <button type="button" className={styles.smallButton} onClick={() => setRemoving(false)}>
              Keep {c.name}
            </button>
          </>
        ) : (
          <button type="button" className={styles.smallButton} disabled={busy} onClick={() => setRemoving(true)}>
            Remove from the fight
          </button>
        )}
      </div>

      {c.statBlock && (
        <details className={styles.statDrawer}>
          <summary>Stat block</summary>
          {parsed?.success ? (
            <StatBlock monster={parsed.data} />
          ) : (
            <ul className={styles.textList}>
              {[...(c.statBlock.actions ?? []), ...(c.statBlock.traits ?? [])].map(a => (
                <li key={a.name}>
                  <b>{a.name}.</b> {a.description}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}

      <Notes key={c.id} combatant={c} busy={busy} onAction={onAction} />

      {(open === 'damage' || open === 'heal' || open === 'temp') && (
        <HealthDialog
          mode={open}
          combatant={c}
          campaignId={campaignId}
          combatId={combatId}
          version={version}
          busy={busy}
          error={error}
          onAction={onAction}
          onClose={() => setOpen(null)}
          onApplyInjury={c.kind === 'character' && c.characterId ? () => setOpen('injury') : undefined}
        />
      )}
      {open === 'injury' && c.characterId && (
        <ApplyInjuryDialog
          campaignId={campaignId}
          characterId={c.characterId}
          characterName={c.name}
          context={round > 0 ? `in round ${round}` : ''}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'condition' && (
        <ConditionDialog
          combatant={c}
          combatants={combatants}
          marks={marks}
          busy={busy}
          error={error}
          onAction={onAction}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'hp' && (
        <EditHpDialog combatant={c} busy={busy} error={error} onAction={onAction} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}
