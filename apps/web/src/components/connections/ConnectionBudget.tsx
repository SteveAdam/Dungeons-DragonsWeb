// P4-12 (LRG-5): the DM's view of how many live connections the campaign uses: a meter in the list of people, a toast
// when the budget is nearly used, and a banner when it is. It warns and explains; it never turns anyone away.
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useCampaign } from '../../hooks/useCampaigns';
import { useMyRole } from '../../hooks/useMembers';
import { useConnectionCount } from '../../hooks/useRealtime';
import { DEFAULT_SETTINGS } from '../../lib/campaignSettings';
import { budgetLevel, FREE_PLAN, PLAN_LIMITS_URL, type BudgetLevel } from '../../lib/connectionBudget';
import { useToasts } from '../../state/toasts';
import styles from './ConnectionBudget.module.css';

/** Null for anyone but a DM. */
function useBudget(campaignId: string): { used: number; budget: number; level: BudgetLevel } | null {
  const role = useMyRole(campaignId);
  const campaign = useCampaign(campaignId);
  const used = useConnectionCount();
  if (role.data !== 'dm') return null;
  const budget = campaign.data?.settings?.connectionBudget ?? DEFAULT_SETTINGS.connectionBudget;
  return { used, budget, level: budgetLevel(used, budget) };
}

export function ConnectionMeter({ campaignId }: { campaignId: string }) {
  const state = useBudget(campaignId);
  if (!state) return null;
  const { used, budget, level } = state;
  return (
    <div className={styles.meter}>
      <span id="connection-meter">Live connections</span>
      <b>{`${used} of ${budget}`}</b>
      <span
        role="meter"
        aria-labelledby="connection-meter"
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={Math.min(used, budget)}
        aria-valuetext={`${used} of ${budget}`}
        className={styles.track}
      >
        <span
          className={styles.fill}
          data-level={level}
          style={{ width: `${Math.min(100, (used / budget) * 100)}%` }}
        />
      </span>
    </div>
  );
}

/** Mounted once, in the app shell: the toast and the banner. */
export function ConnectionBudgetWarning({ campaignId }: { campaignId: string }) {
  const state = useBudget(campaignId);
  const push = useToasts(s => s.push);
  const level = state?.level ?? 'ok';
  const words = state && `${state.used} of ${state.budget} live connections are in use.`;
  // once each time it gets near, not once for every person who joins after that
  const before = useRef<BudgetLevel>('ok');
  useEffect(() => {
    if (level === 'near' && before.current === 'ok' && words) push(words);
    before.current = level;
  }, [level, words, push]);

  if (!state || level !== 'full') return null;
  return (
    <div role="alert" className={styles.banner}>
      <strong>{words}</strong>
      <span>
        {`Nobody is turned away, but the whole project shares its plan’s limits. Supabase’s Free plan allows ${FREE_PLAN.connections} connections and ${FREE_PLAN.messagesPerSecond} messages a second, and one ping counts once for every person who gets it. Close spare tabs if things slow down.`}
      </span>
      <a href={PLAN_LIMITS_URL} target="_blank" rel="noreferrer">
        Plan limits
      </a>
      <Link to={`/campaigns/${campaignId}/settings#rules`}>Change the budget</Link>
    </div>
  );
}
