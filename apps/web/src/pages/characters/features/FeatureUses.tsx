// Class features with limited uses on the sheet: what is left of each, a button to use it, and (for the DM) one to
// give a use back. The counts come from the rules engine (limitedFeatures); using goes through use_resource, which
// checks the same numbers on the server and (P6-2) runs Second Wind, Uncanny Metabolism, Magical Cunning and Arcane
// Recovery. Every other use is logged, and its effect is applied by hand. The latest uses are listed below.
import {
  arcaneRecoveryBudget,
  limitedFeatures,
  usesLeft,
  type Ability,
  type FeatureRecovery,
  type LimitedFeature,
} from '@dnd-manager/rules-engine';
import { useId, useState } from 'react';
import { Button, Input } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import { useAdjustResource, useFeatureLog, useFeatureUses, useUseResource } from '../../../hooks/useFeatures';
import { useSpellState } from '../../../hooks/useSpells';
import { describeLogEntry, describeUse, plural } from './featureUseText';
import styles from './features.module.css';

const RECOVERY: Record<FeatureRecovery, string> = {
  'short-one': 'One use back on a short rest, all on a long rest',
  'short-all': 'All back on a short or long rest',
  long: 'All back on a long rest',
};

/** Pips for a handful of uses; a count for a bigger pool (Lay On Hands). */
const MAX_PIPS = 10;

interface Props {
  characterId: string;
  className: string;
  level: number;
  abilityScores?: Partial<Record<Ability, number>>;
  dmMode: boolean;
}

export function FeatureUses({ characterId, className, level, abilityScores, dmMode }: Props) {
  const id = useId();
  const features = limitedFeatures({ className, level, abilityScores });
  const tracked = features.length > 0 ? characterId : undefined;
  const spent = useFeatureUses(tracked);
  const log = useFeatureLog(tracked);
  const use = useUseResource(characterId);
  const adjust = useAdjustResource(characterId);
  const [message, setMessage] = useState<string | null>(null);
  if (features.length === 0) return null;
  const used = spent.data ?? {};
  const busy = use.isPending || adjust.isPending;
  const failure = use.error ?? adjust.error;
  return (
    <section aria-labelledby={`${id}-features`} className={styles.box}>
      <h2 id={`${id}-features`} className={styles.label}>
        Feature uses
      </h2>
      {spent.isError ? (
        <p role="alert" className={styles.error}>
          {friendlyMessage(spent.error)}
        </p>
      ) : (
        <ul className={styles.features}>
          {features.map(f => (
            <FeatureRow
              key={f.name}
              characterId={characterId}
              feature={f}
              level={level}
              left={usesLeft(f, used)}
              ready={spent.isSuccess}
              busy={busy}
              dmMode={dmMode}
              onUse={(amount, slots) => {
                setMessage(null);
                use.mutate(
                  { feature: f.name, amount, ...(slots ? { slots } : {}) },
                  { onSuccess: r => setMessage(describeUse(f.name, r.result)) },
                );
              }}
              onGiveBack={() => {
                setMessage(null);
                adjust.mutate({ feature: f.name, used: f.max - usesLeft(f, used) - 1, note: 'Given back by the DM' });
              }}
            />
          ))}
        </ul>
      )}
      <p role="status" className={styles.result}>
        {message}
      </p>
      {failure && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(failure)}
        </p>
      )}
      {log.data && log.data.length > 0 && (
        <>
          <h3 id={`${id}-log`} className={styles.subLabel}>
            Recent uses
          </h3>
          <ul aria-labelledby={`${id}-log`} className={styles.log}>
            {log.data.map(e => (
              <li key={e.id}>
                <time dateTime={e.createdAt} className={styles.when}>
                  {new Date(e.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                </time>{' '}
                {describeLogEntry(e)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function FeatureRow({
  characterId,
  feature: f,
  level,
  left,
  ready,
  busy,
  dmMode,
  onUse,
  onGiveBack,
}: {
  characterId: string;
  feature: LimitedFeature;
  level: number;
  left: number;
  ready: boolean;
  busy: boolean;
  dmMode: boolean;
  onUse: (amount: number, slots?: number[]) => void;
  onGiveBack: () => void;
}) {
  const [amount, setAmount] = useState('1');
  const n = Number(amount);
  const amountOk = Number.isInteger(n) && n >= 1 && n <= left;
  const unit = f.max === 1 ? f.unit : `${f.unit}s`;
  const summary = `${left} of ${f.max} ${unit} left`;
  return (
    <li className={styles.feature}>
      <div className={styles.featureHead}>
        <b>{f.name}</b>
        {f.max <= MAX_PIPS ? (
          <span role="img" aria-label={summary} className={styles.pips}>
            {Array.from({ length: f.max }, (_, i) => (
              <span key={i} className={i < f.max - left ? styles.spent : styles.pip} />
            ))}
          </span>
        ) : (
          <span>{summary}</span>
        )}
      </div>
      <span className={styles.small}>{RECOVERY[f.recovery]}</span>
      {f.effect === 'arcane_recovery' ? (
        <ArcaneRecovery
          characterId={characterId}
          level={level}
          disabled={!ready || busy || left === 0}
          onUse={slots => onUse(1, slots)}
        />
      ) : (
        <div className={styles.actions}>
          {f.pool ? (
            <>
              <Input
                type="number"
                min={1}
                max={Math.max(1, left)}
                value={amount}
                aria-label={`${f.name}: ${f.unit}s to spend`}
                className={styles.amount}
                onChange={e => setAmount(e.target.value)}
              />
              <Button
                variant="ghost"
                disabled={!ready || busy || !amountOk}
                onClick={() => onUse(n)}
              >{`Spend ${f.name}`}</Button>
            </>
          ) : (
            <Button variant="ghost" disabled={!ready || busy || left === 0} onClick={() => onUse(1)}>
              {`Use ${f.name}`}
            </Button>
          )}
        </div>
      )}
      {dmMode && (
        <div className={styles.actions}>
          <Button variant="ghost" disabled={!ready || busy || left === f.max} onClick={onGiveBack}>
            {`Give back one ${f.name}`}
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * Arcane Recovery: choose expended slots (levels 1 to 5) with a combined level of at most half the Wizard level,
 * rounded up. The server checks the same, and that the character has just finished a short rest.
 */
function ArcaneRecovery({
  characterId,
  level,
  disabled,
  onUse,
}: {
  characterId: string;
  level: number;
  disabled: boolean;
  onUse: (slots: number[]) => void;
}) {
  const id = useId();
  const state = useSpellState(characterId);
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const budget = arcaneRecoveryBudget(level);
  const expended = (state.data?.slotsUsed ?? [])
    .slice(0, 5)
    .map((n, i) => ({ level: i + 1, n }))
    .filter(s => s.n > 0);
  const slots = expended.flatMap(s => Array<number>(Math.min(s.n, chosen[s.level] ?? 0)).fill(s.level));
  const total = slots.reduce((a, b) => a + b, 0);
  return (
    <fieldset className={styles.recovery} aria-describedby={`${id}-budget`}>
      <legend className={styles.small}>Slots to recover, when you finish a short rest</legend>
      {expended.length === 0 ? (
        <p className={styles.muted}>No level 1 to 5 spell slot is expended.</p>
      ) : (
        expended.map(s => (
          <label key={s.level} className={styles.slotPick}>
            {`Level ${s.level} (${s.n} expended)`}
            <Input
              type="number"
              min={0}
              max={s.n}
              value={String(chosen[s.level] ?? 0)}
              className={styles.amount}
              onChange={e =>
                setChosen(c => ({ ...c, [s.level]: Math.max(0, Math.trunc(Number(e.target.value) || 0)) }))
              }
            />
          </label>
        ))
      )}
      <span id={`${id}-budget`} className={styles.small}>
        {`Up to ${plural(budget, 'slot level')} in all; chosen: ${total}.`}
      </span>
      <div className={styles.actions}>
        <Button
          variant="ghost"
          disabled={disabled || total === 0 || total > budget}
          onClick={() => {
            onUse(slots);
            setChosen({});
          }}
        >
          Use Arcane Recovery
        </Button>
      </div>
    </fieldset>
  );
}
