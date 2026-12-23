// P6-4: the downtime box on a character sheet. While the DM has a downtime period open, it shows how many of its days
// this character has left, their activities with a progress bar each, and a form to propose one. The owner spends
// days on approved activities and cancels a proposal; the check, when the DM asks for it, comes as a check request
// (rolled from the check popup). For crafting, the SRD's numbers (days and raw materials) are offered for an SRD item.
import { craftingPlan } from '@dnd-manager/rules-engine';
import { useId, useState, type FormEvent } from 'react';
import { Button, Input } from '../../../components/ui';
import {
  daysSpent,
  DOWNTIME_KINDS,
  type DowntimeActivity,
  type DowntimeKind,
  type DowntimePeriod,
} from '../../../data/downtime';
import { friendlyMessage } from '../../../data/errors';
import { useDowntimeAction, useDowntimeActivities, useDowntimeLive, useOpenPeriod } from '../../../hooks/useDowntime';
import { useSrdArmor, useSrdWeapons } from '../../../hooks/useLibrary';
import { useMyRole } from '../../../hooks/useMembers';
import { useMyPaths, usePathsDm } from '../../../hooks/usePaths';
import { armorItem, weaponItem, type SrdItem } from '../../../lib/srdItem';
import restStyles from '../rest/rest.module.css';
import { activityStatus, checkText, coinsText, cpToCoins, daysText, KIND_NAMES, outcomeLines } from './downtimeText';
import styles from './downtime.module.css';

interface Props {
  campaignId: string;
  characterId: string;
}

export function DowntimePanel({ campaignId, characterId }: Props) {
  const isDm = useMyRole(campaignId).data === 'dm';
  const open = useOpenPeriod(campaignId);
  const period = open.period;
  const activities = useDowntimeActivities(campaignId, period?.id);
  useDowntimeLive(campaignId);
  const headingId = useId();
  // P6-7: the downtime steps an activity can count toward (a player sees only the steps shown to them)
  const role = useMyRole(campaignId).data;
  const playerPaths = useMyPaths(characterId, !!period && role === 'player');
  const dmPaths = usePathsDm(campaignId, characterId, !!period && isDm);
  const steps: StepOption[] = ((isDm ? dmPaths.data : playerPaths.data) ?? [])
    .filter(p => p.status === 'active' || p.status === 'ready')
    .flatMap(p =>
      p.steps
        .filter(s => s.kind === 'downtime_days' && s.state !== 'done')
        .map(s => ({ id: s.id, label: `${p.name}: ${s.title.trim() || 'Downtime days'}` })),
    );

  if (open.isPending || open.period === undefined) return null;
  const mine = (activities.data ?? []).filter(a => a.characterId === characterId);
  const left = period ? period.days - daysSpent(activities.data ?? [], characterId) : 0;

  return (
    <section aria-labelledby={headingId} className={restStyles.box}>
      <h2 id={headingId} className={restStyles.label}>
        Downtime
      </h2>
      {open.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(open.error)}
        </p>
      )}
      {!period ? (
        <p className={restStyles.muted}>No downtime period is open.</p>
      ) : (
        <>
          <p className={restStyles.status} role="status">
            {`${period.name}: ${daysText(left)} left of ${period.days}.`}
          </p>
          {mine.length > 0 && (
            <ul className={styles.list} aria-label="Activities">
              {mine.map(a => (
                <ActivityItem
                  key={a.id}
                  activity={a}
                  campaignId={campaignId}
                  daysLeft={left}
                  isDm={isDm}
                  steps={steps}
                />
              ))}
            </ul>
          )}
          <ProposeForm campaignId={campaignId} characterId={characterId} period={period} />
        </>
      )}
    </section>
  );
}

function ActivityItem({
  activity: a,
  campaignId,
  daysLeft,
  isDm,
  steps,
}: {
  activity: DowntimeActivity;
  campaignId: string;
  daysLeft: number;
  isDm: boolean;
  steps: StepOption[];
}) {
  const id = useId();
  const action = useDowntimeAction(campaignId);
  const remaining = Math.min(a.daysRequired - a.daysDone, daysLeft);
  const [days, setDays] = useState(String(Math.max(1, remaining)));
  const underWay = a.status === 'approved' || a.status === 'in_progress';
  const n = Number(days);
  const daysOk = Number.isInteger(n) && n >= 1 && n <= remaining;

  return (
    <li className={styles.activity}>
      <span className={styles.title}>{a.title}</span>
      <p className={styles.meta}>
        {`${KIND_NAMES[a.kind]} · ${activityStatus(a)}`}
        {a.status !== 'proposed' && a.status !== 'cancelled' ? ` · ${coinsText(a.cost)}` : ''}
        {a.check ? ` · check: ${checkText(a.check, isDm)}` : ''}
      </p>
      {a.description && <p className={styles.meta}>{a.description}</p>}
      {a.status !== 'cancelled' && (
        <label className={restStyles.field}>
          <span>{`${a.daysDone} of ${daysText(a.daysRequired)}`}</span>
          <progress className={styles.progress} value={a.daysDone} max={a.daysRequired} />
        </label>
      )}
      {a.status !== 'completed' && a.status !== 'cancelled' && (steps.length > 0 || a.pathStepId) && (
        <div className={restStyles.field}>
          <label htmlFor={`${id}-step`}>Counts toward a path step</label>
          <select
            id={`${id}-step`}
            className={styles.select}
            value={a.pathStepId ?? ''}
            disabled={action.isPending}
            onChange={e => action.mutate({ action: 'link', activityId: a.id, stepId: e.target.value || null })}
          >
            <option value="">None</option>
            {a.pathStepId && !steps.some(s => s.id === a.pathStepId) && (
              <option value={a.pathStepId}>A path step</option>
            )}
            {steps.map(s => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {a.status === 'completed' && a.outcome && (
        <ul className={restStyles.lines} aria-label={`Outcome: ${a.title}`}>
          {outcomeLines(a.outcome).map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className={restStyles.actions}>
        {underWay && remaining > 0 && (
          <form
            className={restStyles.actions}
            onSubmit={e => {
              e.preventDefault();
              if (daysOk) action.mutate({ action: 'spend', activityId: a.id, days: n });
            }}
          >
            <label htmlFor={`${id}-days`}>Days to spend</label>
            <Input
              id={`${id}-days`}
              type="number"
              min={1}
              max={remaining}
              className={restStyles.number}
              value={days}
              onChange={e => setDays(e.target.value)}
            />
            <Button type="submit" disabled={!daysOk || action.isPending}>
              Spend
            </Button>
          </form>
        )}
        {a.status === 'proposed' && (
          <Button
            variant="ghost"
            disabled={action.isPending}
            onClick={() => action.mutate({ action: 'cancel', activityId: a.id })}
          >
            Withdraw
          </Button>
        )}
      </div>
      {action.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(action.error)}
        </p>
      )}
    </li>
  );
}

interface StepOption {
  id: string;
  label: string;
}

const MAX_TITLE = 80;

function ProposeForm({
  campaignId,
  characterId,
  period,
}: {
  campaignId: string;
  characterId: string;
  period: DowntimePeriod;
}) {
  const id = useId();
  const action = useDowntimeAction(campaignId);
  const [kind, setKind] = useState<DowntimeKind>('training');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [days, setDays] = useState('1');
  const [itemRef, setItemRef] = useState('');
  const [crafters, setCrafters] = useState('1');
  const [sent, setSent] = useState(false);
  const crafting = kind === 'crafting';
  const weapons = useSrdWeapons(crafting);
  const armor = useSrdArmor(crafting);
  const items: SrdItem[] = [...(weapons.data ?? []).map(weaponItem), ...(armor.data ?? []).map(armorItem)];
  const item = crafting ? items.find(i => i.ref === itemRef) : undefined;
  const plan = item ? craftingPlan(item.priceCp, Number(crafters) || 1) : null;
  const n = Number(days);
  const ok = title.trim().length > 0 && Number.isInteger(n) && n >= 1 && n <= period.days;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setSent(false);
    action.mutate(
      {
        action: 'propose',
        proposal: {
          periodId: period.id,
          characterId,
          kind,
          title: title.trim(),
          description: description.trim(),
          days: n,
          linkedItemRef: item?.ref ?? null,
        },
      },
      {
        onSuccess: () => {
          setTitle('');
          setDescription('');
          setDays('1');
          setItemRef('');
          setSent(true);
        },
      },
    );
  }

  return (
    <form className={restStyles.field} onSubmit={submit} aria-label="Propose an activity">
      <h3 className={restStyles.subLabel}>Propose an activity</h3>
      <label htmlFor={`${id}-kind`}>Kind</label>
      <select
        id={`${id}-kind`}
        className={styles.select}
        value={kind}
        onChange={e => setKind(e.target.value as DowntimeKind)}
      >
        {DOWNTIME_KINDS.map(k => (
          <option key={k} value={k}>
            {KIND_NAMES[k]}
          </option>
        ))}
      </select>
      {crafting && (
        <>
          <label htmlFor={`${id}-item`}>SRD item to craft (optional)</label>
          <select
            id={`${id}-item`}
            className={styles.select}
            value={itemRef}
            onChange={e => {
              setItemRef(e.target.value);
              const picked = items.find(i => i.ref === e.target.value);
              if (picked && !title.trim()) setTitle(`Craft ${picked.name}`.slice(0, MAX_TITLE));
            }}
          >
            <option value="">None</option>
            {items.map(i => (
              <option key={i.ref} value={i.ref}>
                {i.name}
              </option>
            ))}
          </select>
          {item && (
            <>
              <label htmlFor={`${id}-crafters`}>Crafters working on it</label>
              <Input
                id={`${id}-crafters`}
                type="number"
                min={1}
                max={5}
                className={restStyles.number}
                value={crafters}
                onChange={e => setCrafters(e.target.value)}
              />
            </>
          )}
          {plan && (
            <p className={restStyles.status}>
              {`SRD: ${daysText(plan.days)} of work and ${coinsText(cpToCoins(plan.materialsCp))} of raw materials, with proficiency in the tool that makes it.`}{' '}
              {plan.days <= period.days && (
                <Button type="button" variant="ghost" onClick={() => setDays(String(plan.days))}>
                  {`Ask for ${daysText(plan.days)}`}
                </Button>
              )}
            </p>
          )}
        </>
      )}
      <label htmlFor={`${id}-title`}>Title</label>
      <Input id={`${id}-title`} value={title} maxLength={MAX_TITLE} onChange={e => setTitle(e.target.value)} />
      <label htmlFor={`${id}-description`}>What it involves (optional)</label>
      <textarea
        id={`${id}-description`}
        className={styles.textarea}
        value={description}
        maxLength={1000}
        onChange={e => setDescription(e.target.value)}
      />
      <label htmlFor={`${id}-days`}>{`Days (1 to ${period.days})`}</label>
      <Input
        id={`${id}-days`}
        type="number"
        min={1}
        max={period.days}
        className={restStyles.number}
        value={days}
        onChange={e => setDays(e.target.value)}
      />
      <div className={restStyles.actions}>
        <Button type="submit" disabled={!ok || action.isPending}>
          Propose
        </Button>
      </div>
      {sent && <p className={restStyles.status}>Sent to the DM.</p>}
      {action.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(action.error)}
        </p>
      )}
    </form>
  );
}
