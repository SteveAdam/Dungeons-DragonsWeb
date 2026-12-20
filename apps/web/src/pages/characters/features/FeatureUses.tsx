// Class features with limited uses on the sheet: what is left of each, a button to spend it, and (for the DM) one
// to give a use back. The counts come from the rules engine (limitedFeatures); spending goes through use_feature,
// which checks the same numbers on the server.
import {
  limitedFeatures,
  usesLeft,
  type Ability,
  type FeatureRecovery,
  type LimitedFeature,
} from '@dnd-manager/rules-engine';
import { useId, useState } from 'react';
import { Button, Input } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import { useFeatureUses, useSpendFeature } from '../../../hooks/useFeatures';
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
  const spent = useFeatureUses(features.length > 0 ? characterId : undefined);
  const spend = useSpendFeature(characterId);
  if (features.length === 0) return null;
  const used = spent.data ?? {};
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
              feature={f}
              left={usesLeft(f, used)}
              ready={spent.isSuccess}
              busy={spend.isPending}
              dmMode={dmMode}
              onSpend={amount => spend.mutate({ feature: f.name, amount })}
            />
          ))}
        </ul>
      )}
      {spend.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(spend.error)}
        </p>
      )}
    </section>
  );
}

function FeatureRow({
  feature: f,
  left,
  ready,
  busy,
  dmMode,
  onSpend,
}: {
  feature: LimitedFeature;
  left: number;
  ready: boolean;
  busy: boolean;
  dmMode: boolean;
  onSpend: (amount: number) => void;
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
              onClick={() => onSpend(n)}
            >{`Spend ${f.name}`}</Button>
          </>
        ) : (
          <Button variant="ghost" disabled={!ready || busy || left === 0} onClick={() => onSpend(1)}>
            {`Use ${f.name}`}
          </Button>
        )}
        {dmMode && (
          <Button variant="ghost" disabled={!ready || busy || left === f.max} onClick={() => onSpend(-1)}>
            {`Give back one ${f.name}`}
          </Button>
        )}
      </div>
    </li>
  );
}
