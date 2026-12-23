// P5-7: damage, healing and temporary hit points for one combatant. Damage takes an amount per type and a critical
// toggle; the function previews what resistances do and where the hit points end up before the DM applies it.
import { DAMAGE_TYPES } from '@dnd-manager/rules-engine';
import { useState } from 'react';
import { DmDialog } from './DmDialog';
import type { DmCombatant } from '../../../data/combat';
import { useDamagePreview, type CombatActionRequest } from '../../../hooks/useCombat';
import styles from '../Combat.module.css';
import type { DmAction } from './dmText';

export type HealthMode = 'damage' | 'heal' | 'temp';

const TITLES: Record<HealthMode, string> = { damage: 'Damage', heal: 'Heal', temp: 'Temporary hit points' };

interface Row {
  key: number;
  amount: string;
  type: string;
}

export function HealthDialog({
  mode,
  combatant,
  campaignId,
  combatId,
  version,
  busy,
  error,
  onAction,
  onClose,
  onApplyInjury,
}: {
  mode: HealthMode;
  combatant: DmCombatant;
  campaignId: string;
  combatId: string;
  version: number;
  busy: boolean;
  error: string | null;
  onAction: DmAction;
  onClose: () => void;
  /** P6-8: for a character, the shortcut from the damage to the injury dialog. */
  onApplyInjury?: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([{ key: 0, amount: '', type: 'slashing' }]);
  const [amount, setAmount] = useState('');
  const [critical, setCritical] = useState(false);
  const [failed, setFailed] = useState(false);
  const parts = rows
    .map(r => ({ amount: Math.max(0, Math.min(9999, Math.round(Number(r.amount) || 0))), type: r.type }))
    .filter(p => p.amount > 0);
  const preview = useDamagePreview({
    campaignId,
    combatId,
    combatantId: combatant.id,
    parts: mode === 'damage' ? parts : [],
    critical,
    version,
  });
  const n = Math.max(0, Math.min(9999, Math.round(Number(amount) || 0)));

  const apply = async () => {
    const request: CombatActionRequest =
      mode === 'damage'
        ? { action: 'apply_damage', args: { combatantId: combatant.id, parts, critical } }
        : { action: mode === 'heal' ? 'heal' : 'set_temp_hp', args: { combatantId: combatant.id, amount: n } };
    if (await onAction(request)) onClose();
    else setFailed(true);
  };

  return (
    <DmDialog title={`${TITLES[mode]}: ${combatant.name}`} onClose={onClose}>
      <form
        className={styles.dialogForm}
        onSubmit={e => {
          e.preventDefault();
          void apply();
        }}
      >
        <p className={styles.muted}>
          Now {combatant.hp} of {combatant.hpMax} hit points{combatant.hpTemp ? `, ${combatant.hpTemp} temporary` : ''}.
        </p>
        {mode === 'damage' ? (
          <>
            {rows.map((r, i) => (
              <div key={r.key} className={styles.damageRow} role="group" aria-label={`Damage ${i + 1}`}>
                <label>
                  <span>Amount</span>
                  <input
                    inputMode="numeric"
                    value={r.amount}
                    data-autofocus={i === 0 || undefined}
                    onChange={e => setRows(rs => rs.map(x => (x.key === r.key ? { ...x, amount: e.target.value } : x)))}
                  />
                </label>
                <label>
                  <span>Type</span>
                  <select
                    value={r.type}
                    onChange={e => setRows(rs => rs.map(x => (x.key === r.key ? { ...x, type: e.target.value } : x)))}
                  >
                    {DAMAGE_TYPES.map(t => (
                      <option key={t} value={t}>
                        {t[0].toUpperCase() + t.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
                {rows.length > 1 && (
                  <button
                    type="button"
                    className={styles.smallButton}
                    onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))}
                  >
                    Remove damage {i + 1}
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className={styles.smallButton}
              disabled={rows.length >= 13}
              onClick={() =>
                setRows(rs => [...rs, { key: Math.max(...rs.map(x => x.key)) + 1, amount: '', type: 'fire' }])
              }
            >
              Add another damage type
            </button>
            <label className={styles.check}>
              <input type="checkbox" checked={critical} onChange={e => setCritical(e.target.checked)} />
              <span>A Critical Hit (two failed death saves at 0 hit points)</span>
            </label>
            <div className={styles.previewBox} role="status" aria-label="What it will do">
              {parts.length === 0 ? (
                <p className={styles.muted}>Enter an amount to see what it does.</p>
              ) : preview.isFetching || !preview.data ? (
                <p className={styles.muted}>Working it out…</p>
              ) : (
                <>
                  <p>
                    Takes {preview.data.total}:{' '}
                    {Object.entries(preview.data.byType)
                      .map(([t, a]) => {
                        const asked = parts.filter(p => p.type === t).reduce((x, p) => x + p.amount, 0);
                        return `${a} ${t}${a !== asked ? ` (of ${asked})` : ''}`;
                      })
                      .join(', ')}
                  </p>
                  <p>
                    Hit points {preview.data.hpBefore} → {preview.data.hpAfter}
                    {preview.data.tempBefore
                      ? `, temporary ${preview.data.tempBefore} → ${preview.data.tempAfter}`
                      : ''}
                    {preview.data.down ? '. Down.' : '.'}
                  </p>
                  {preview.data.concentration?.dc && (
                    <p>
                      Concentration on {preview.data.concentration.spellId}: a DC {preview.data.concentration.dc} save
                      will be due.
                    </p>
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <label>
            <span>{mode === 'heal' ? 'Hit points to restore' : 'Temporary hit points'}</span>
            <input inputMode="numeric" value={amount} data-autofocus onChange={e => setAmount(e.target.value)} />
          </label>
        )}
        {failed && error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.dialogButtons}>
          <button
            type="submit"
            className={styles.actionOn}
            disabled={busy || (mode === 'damage' ? parts.length === 0 : n === 0)}
          >
            {mode === 'damage' ? 'Apply the damage' : mode === 'heal' ? 'Heal' : 'Give temporary hit points'}
          </button>
          <button type="button" className={styles.action} onClick={onClose}>
            Cancel
          </button>
          {mode === 'damage' && onApplyInjury && (
            <button type="button" className={styles.action} onClick={onApplyInjury}>
              Apply an injury instead
            </button>
          )}
        </div>
      </form>
    </DmDialog>
  );
}
