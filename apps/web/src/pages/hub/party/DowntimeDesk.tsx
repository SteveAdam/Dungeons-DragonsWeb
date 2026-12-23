// P6-4, DM only, in the Party tab: open a downtime period (which moves the clock by its days, after a warning when
// another group is busy), see every proposed activity with Approve (days, cost, an optional check) and Edit, follow
// the ones under way, ask for their checks and complete them (a note, an item, an effect), and close the period.
import { ABILITY_LABELS, SKILLS, type Ability, type SkillKey } from '@dnd-manager/rules-engine';
import { useId, useState, type FormEvent } from 'react';
import { HandoutDialog } from '../../../components/handouts/HandoutDialog';
import { Button, Input } from '../../../components/ui';
import type { CharacterSummary } from '../../../data/characters';
import {
  clockWarnings,
  COINS,
  type Coin,
  type Coins,
  type DowntimeActivity,
  type DowntimePeriod,
  type OutcomeEffect,
  type OutcomeItem,
  type SkillCheck,
} from '../../../data/downtime';
import { friendlyMessage } from '../../../data/errors';
import { useDowntimeAction, useDowntimeActivities, useDowntimeLive, useOpenPeriod } from '../../../hooks/useDowntime';
import { useSrdArmor, useSrdWeapons } from '../../../hooks/useLibrary';
import { srdItem } from '../../../lib/srdItem';
import {
  activityStatus,
  checkText,
  coinsText,
  daysText,
  KIND_NAMES,
  outcomeLines,
} from '../../characters/downtime/downtimeText';
import styles from '../../characters/downtime/downtime.module.css';
import { RestWarningDialog } from '../../characters/rest/RestWarningDialog';
import restStyles from '../../characters/rest/rest.module.css';
import party from './party.module.css';

interface Props {
  campaignId: string;
  characters: readonly CharacterSummary[];
}

const CHECK_OPTIONS: [string, string][] = [
  ...(Object.keys(SKILLS) as SkillKey[]).map(k => [k, SKILLS[k].label] as [string, string]),
  ...(Object.keys(ABILITY_LABELS) as Ability[]).map(k => [k, ABILITY_LABELS[k].label] as [string, string]),
];

const DOWNTIME_WORDS = {
  kicker: 'Before this downtime',
  explain:
    'Downtime moves the game clock for the whole campaign. Open it without moving the clock, and move it later yourself, or move it now anyway.',
  withoutClock: 'Open without moving the clock',
};

export function DowntimeDesk({ campaignId, characters }: Props) {
  const headingId = useId();
  const open = useOpenPeriod(campaignId);
  const activities = useDowntimeActivities(campaignId, open.period?.id);
  useDowntimeLive(campaignId);
  const nameOf = (id: string) => characters.find(c => c.id === id)?.name ?? 'A character';
  const list = activities.data ?? [];
  const proposed = list.filter(a => a.status === 'proposed');
  const underWay = list.filter(a => a.status === 'approved' || a.status === 'in_progress');
  const finished = list.filter(a => a.status === 'completed' || a.status === 'cancelled');

  return (
    <section aria-labelledby={headingId} className={`${party.section} ${party.wide}`}>
      <h2 id={headingId} className={party.heading}>
        Downtime
      </h2>
      {open.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(open.error)}
        </p>
      )}
      {open.period === undefined ? null : open.period === null ? (
        <OpenPeriodForm campaignId={campaignId} />
      ) : (
        <>
          <PeriodHeader campaignId={campaignId} period={open.period} />
          <h3 className={restStyles.subLabel}>Proposed</h3>
          {proposed.length === 0 ? (
            <p className={restStyles.muted}>No activity is waiting for approval.</p>
          ) : (
            <ul className={styles.list} aria-label="Proposed activities">
              {proposed.map(a => (
                <DeskItem
                  key={a.id}
                  activity={a}
                  who={nameOf(a.characterId)}
                  campaignId={campaignId}
                  period={open.period!}
                />
              ))}
            </ul>
          )}
          <h3 className={restStyles.subLabel}>Under way</h3>
          {underWay.length === 0 ? (
            <p className={restStyles.muted}>No activity is under way.</p>
          ) : (
            <ul className={styles.list} aria-label="Activities under way">
              {underWay.map(a => (
                <DeskItem
                  key={a.id}
                  activity={a}
                  who={nameOf(a.characterId)}
                  campaignId={campaignId}
                  period={open.period!}
                />
              ))}
            </ul>
          )}
          {finished.length > 0 && (
            <details>
              <summary>{`Finished (${finished.length})`}</summary>
              <ul className={styles.list} aria-label="Finished activities">
                {finished.map(a => (
                  <DeskItem
                    key={a.id}
                    activity={a}
                    who={nameOf(a.characterId)}
                    campaignId={campaignId}
                    period={open.period!}
                  />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function OpenPeriodForm({ campaignId }: { campaignId: string }) {
  const id = useId();
  const action = useDowntimeAction(campaignId);
  const [name, setName] = useState('');
  const [days, setDays] = useState('10');
  const [moveClock, setMoveClock] = useState(true);
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const n = Number(days);
  const ok = Number.isInteger(n) && n >= 1 && n <= 365;

  const send = (move: boolean, acknowledge: boolean) =>
    action.mutate(
      { action: 'open', input: { campaignId, name: name.trim() || 'Downtime', days: n, moveClock: move, acknowledge } },
      { onSuccess: () => setWarnings(null) },
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setProblem(null);
    if (!moveClock) return send(false, false);
    setChecking(true);
    try {
      const found = await clockWarnings(campaignId);
      if (found.length > 0) setWarnings(found);
      else send(true, false);
    } catch (err) {
      setProblem(friendlyMessage(err));
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <form className={restStyles.field} onSubmit={submit} aria-label="Open a downtime period">
        <p className={restStyles.muted}>No downtime period is open.</p>
        <label htmlFor={`${id}-name`}>Name</label>
        <Input
          id={`${id}-name`}
          value={name}
          maxLength={80}
          placeholder="Downtime"
          onChange={e => setName(e.target.value)}
        />
        <label htmlFor={`${id}-days`}>Days (1 to 365)</label>
        <Input
          id={`${id}-days`}
          type="number"
          min={1}
          max={365}
          className={restStyles.number}
          value={days}
          onChange={e => setDays(e.target.value)}
        />
        <label className={restStyles.check}>
          <input type="checkbox" checked={moveClock} onChange={e => setMoveClock(e.target.checked)} />
          {`Move the game clock ${daysText(ok ? n : 0)}`}
        </label>
        <div className={restStyles.actions}>
          <Button type="submit" disabled={!ok || action.isPending || checking}>
            Open the period
          </Button>
        </div>
        {(problem || action.isError) && (
          <p role="alert" className={restStyles.error}>
            {problem ?? friendlyMessage(action.error)}
          </p>
        )}
      </form>
      {warnings && (
        <RestWarningDialog
          warnings={warnings}
          pending={action.isPending}
          what={DOWNTIME_WORDS}
          onClose={() => setWarnings(null)}
          onMoveClockAnyway={() => send(true, true)}
          onRestWithoutClock={() => send(false, false)}
        />
      )}
    </>
  );
}

function PeriodHeader({ campaignId, period }: { campaignId: string; period: DowntimePeriod }) {
  const action = useDowntimeAction(campaignId);
  const [closing, setClosing] = useState(false);
  return (
    <div className={restStyles.actions}>
      <p className={restStyles.status}>
        {`${period.name}: ${daysText(period.days)}${period.clockMoved ? '; the clock moved with it' : '; the clock stayed'}.`}
      </p>
      <Button variant="ghost" onClick={() => setClosing(true)}>
        Close the period…
      </Button>
      {closing && (
        <HandoutDialog title={`Close ${period.name}`} kicker="Downtime" onClose={() => setClosing(false)}>
          <p className={restStyles.status}>
            Proposals still waiting are cancelled, and no more days can be spent. Activities under way can still be
            completed.
          </p>
          <div className={restStyles.actions}>
            <Button
              disabled={action.isPending}
              onClick={() =>
                action.mutate({ action: 'close', periodId: period.id }, { onSuccess: () => setClosing(false) })
              }
              data-autofocus
            >
              Close the period
            </Button>
            <Button variant="ghost" onClick={() => setClosing(false)}>
              Back
            </Button>
          </div>
          {action.isError && (
            <p role="alert" className={restStyles.error}>
              {friendlyMessage(action.error)}
            </p>
          )}
        </HandoutDialog>
      )}
    </div>
  );
}

function DeskItem({
  activity: a,
  who,
  campaignId,
  period,
}: {
  activity: DowntimeActivity;
  who: string;
  campaignId: string;
  period: DowntimePeriod;
}) {
  const action = useDowntimeAction(campaignId);
  const [dialog, setDialog] = useState<'approve' | 'edit' | 'complete' | null>(null);
  const underWay = a.status === 'approved' || a.status === 'in_progress';
  const daysDone = a.daysDone >= a.daysRequired;
  const needsCheck = !!a.check && !a.checkRequestId;

  return (
    <li className={styles.activity}>
      <span className={styles.title}>{`${who}: ${a.title}`}</span>
      <p className={styles.meta}>
        {`${KIND_NAMES[a.kind]} · ${activityStatus(a)} · ${a.daysDone} of ${daysText(a.daysRequired)}`}
        {a.status !== 'proposed' ? ` · ${coinsText(a.cost)}` : ''}
        {a.check ? ` · check: ${checkText(a.check, true)}` : ''}
      </p>
      {a.description && <p className={styles.meta}>{a.description}</p>}
      {underWay && (
        <progress
          className={styles.progress}
          value={a.daysDone}
          max={a.daysRequired}
          aria-label={`${a.title}: ${a.daysDone} of ${daysText(a.daysRequired)}`}
        />
      )}
      {a.status === 'completed' && a.outcome && (
        <ul className={restStyles.lines}>
          {outcomeLines(a.outcome).map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className={restStyles.actions}>
        {a.status === 'proposed' && <Button onClick={() => setDialog('approve')}>Approve…</Button>}
        {underWay && (
          <Button variant="ghost" onClick={() => setDialog('edit')}>
            Edit…
          </Button>
        )}
        {underWay && daysDone && needsCheck && (
          <Button disabled={action.isPending} onClick={() => action.mutate({ action: 'check', activityId: a.id })}>
            {`Ask for the ${checkText(a.check!, true)} check`}
          </Button>
        )}
        {underWay && daysDone && !needsCheck && <Button onClick={() => setDialog('complete')}>Complete…</Button>}
        {(a.status === 'proposed' || underWay) && (
          <Button
            variant="ghost"
            disabled={action.isPending}
            onClick={() => action.mutate({ action: 'cancel', activityId: a.id })}
          >
            Cancel
          </Button>
        )}
      </div>
      {action.isError && (
        <p role="alert" className={restStyles.error}>
          {friendlyMessage(action.error)}
        </p>
      )}
      {(dialog === 'approve' || dialog === 'edit') && (
        <TermsDialog
          mode={dialog}
          activity={a}
          who={who}
          campaignId={campaignId}
          periodDays={period.days}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'complete' && (
        <CompleteDialog activity={a} who={who} campaignId={campaignId} onClose={() => setDialog(null)} />
      )}
    </li>
  );
}

function TermsDialog({
  mode,
  activity: a,
  who,
  campaignId,
  periodDays,
  onClose,
}: {
  mode: 'approve' | 'edit';
  activity: DowntimeActivity;
  who: string;
  campaignId: string;
  periodDays: number;
  onClose: () => void;
}) {
  const id = useId();
  const action = useDowntimeAction(campaignId);
  const [title, setTitle] = useState(a.title);
  const [description, setDescription] = useState(a.description);
  const [days, setDays] = useState(String(a.daysRequired));
  const [coins, setCoins] = useState<Record<Coin, string>>({ pp: '', gp: '', sp: '', cp: '' });
  const [withCheck, setWithCheck] = useState(!!a.check);
  const [skill, setSkill] = useState(a.check?.skill ?? 'arcana');
  const [dc, setDc] = useState(String(a.check?.dc ?? 10));
  const [showOdds, setShowOdds] = useState(a.check?.showOdds ?? true);
  const checkLocked = !!a.checkRequestId;
  const n = Number(days);
  const least = Math.max(1, a.daysDone);
  const daysOk = Number.isInteger(n) && n >= least && n <= periodDays;
  const dcN = Number(dc);
  const dcOk = !withCheck || (Number.isInteger(dcN) && dcN >= 1 && dcN <= 30);
  const cost: Coins = {};
  let coinsOk = true;
  for (const c of COINS) {
    const v = coins[c].trim();
    if (!v) continue;
    const x = Number(v);
    if (!Number.isInteger(x) || x < 0) coinsOk = false;
    else if (x > 0) cost[c] = x;
  }
  const ok = title.trim().length > 0 && daysOk && dcOk && coinsOk;
  const check: SkillCheck | null = withCheck ? { skill, dc: dcN, showOdds } : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    const terms = { title: title.trim(), description: description.trim(), days: n, check };
    action.mutate(
      mode === 'approve'
        ? { action: 'approve', activityId: a.id, terms, cost }
        : { action: 'edit', activityId: a.id, terms },
      { onSuccess: onClose },
    );
  }

  return (
    <HandoutDialog
      title={mode === 'approve' ? `Approve: ${a.title}` : `Edit: ${a.title}`}
      kicker={`Downtime · ${who}`}
      onClose={onClose}
    >
      <form className={restStyles.field} onSubmit={submit}>
        <label htmlFor={`${id}-title`}>Title</label>
        <Input id={`${id}-title`} value={title} maxLength={80} onChange={e => setTitle(e.target.value)} />
        <label htmlFor={`${id}-description`}>Description</label>
        <textarea
          id={`${id}-description`}
          className={styles.textarea}
          value={description}
          maxLength={1000}
          onChange={e => setDescription(e.target.value)}
        />
        <label htmlFor={`${id}-days`}>{`Days (${least} to ${periodDays})`}</label>
        <Input
          id={`${id}-days`}
          type="number"
          min={least}
          max={periodDays}
          className={restStyles.number}
          value={days}
          onChange={e => setDays(e.target.value)}
        />
        {mode === 'approve' ? (
          <fieldset className={styles.coins}>
            <legend>Cost, charged to the character’s wallet now</legend>
            {COINS.map(c => (
              <label key={c} className={styles.coin}>
                {c}
                <Input
                  type="number"
                  min={0}
                  value={coins[c]}
                  aria-label={`Cost in ${c}`}
                  onChange={e => setCoins({ ...coins, [c]: e.target.value })}
                />
              </label>
            ))}
          </fieldset>
        ) : (
          <p className={restStyles.muted}>{`Cost: ${coinsText(a.cost)} (charged when approved).`}</p>
        )}
        <label className={restStyles.check}>
          <input
            type="checkbox"
            checked={withCheck}
            disabled={checkLocked}
            onChange={e => setWithCheck(e.target.checked)}
          />
          Ask for a check when the days are done
        </label>
        {withCheck && (
          <>
            <label htmlFor={`${id}-skill`}>Skill or ability</label>
            <select
              id={`${id}-skill`}
              className={styles.select}
              value={skill}
              disabled={checkLocked}
              onChange={e => setSkill(e.target.value)}
            >
              {CHECK_OPTIONS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor={`${id}-dc`}>DC</label>
            <Input
              id={`${id}-dc`}
              type="number"
              min={1}
              max={30}
              className={restStyles.number}
              value={dc}
              disabled={checkLocked}
              onChange={e => setDc(e.target.value)}
            />
            <label className={restStyles.check}>
              <input
                type="checkbox"
                checked={showOdds}
                disabled={checkLocked}
                onChange={e => setShowOdds(e.target.checked)}
              />
              Show the player the DC and their odds
            </label>
          </>
        )}
        <div className={restStyles.actions}>
          <Button type="submit" disabled={!ok || action.isPending} data-autofocus>
            {mode === 'approve' ? `Approve${Object.keys(cost).length ? ` and charge ${coinsText(cost)}` : ''}` : 'Save'}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
        </div>
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
      </form>
    </HandoutDialog>
  );
}

const STATS: [OutcomeEffect['stat'], string][] = [
  ['str', 'Strength'],
  ['dex', 'Dexterity'],
  ['con', 'Constitution'],
  ['int', 'Intelligence'],
  ['wis', 'Wisdom'],
  ['cha', 'Charisma'],
  ['speed', 'Speed'],
  ['ac', 'Armour Class'],
];

function CompleteDialog({
  activity: a,
  who,
  campaignId,
  onClose,
}: {
  activity: DowntimeActivity;
  who: string;
  campaignId: string;
  onClose: () => void;
}) {
  const id = useId();
  const action = useDowntimeAction(campaignId);
  const linked = a.linkedItemRef?.match(/^[wa]:/) ? a.linkedItemRef : null;
  const weapons = useSrdWeapons(!!linked);
  const armor = useSrdArmor(!!linked);
  const crafted = linked ? srdItem(linked, weapons.data ?? [], armor.data ?? []) : null;
  const [note, setNote] = useState('');
  const [giveItem, setGiveItem] = useState(!!linked);
  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [giveEffect, setGiveEffect] = useState(false);
  const [effectName, setEffectName] = useState('');
  const [stat, setStat] = useState<OutcomeEffect['stat']>('str');
  const [value, setValue] = useState('1');
  const q = Number(quantity);
  const v = Number(value);
  const name = itemName.trim() || crafted?.name || '';
  const itemOk = !giveItem || (name.length > 0 && Number.isInteger(q) && q >= 1 && q <= 999);
  const effectOk = !giveEffect || (effectName.trim().length > 0 && Number.isInteger(v) && v >= -100 && v <= 100);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!itemOk || !effectOk) return;
    const item: OutcomeItem | null = giveItem
      ? crafted && !itemName.trim()
        ? {
            name: crafted.name,
            kind: crafted.kind,
            definition: crafted.base,
            quantity: q,
            weight: crafted.weightLb,
            valueCp: crafted.priceCp,
            srdRef: crafted.srdRef,
          }
        : { name, kind: 'gear', definition: {}, quantity: q, weight: null, valueCp: 0, srdRef: null }
      : null;
    const effect: OutcomeEffect | null = giveEffect ? { name: effectName.trim(), stat, value: v } : null;
    action.mutate(
      { action: 'complete', activityId: a.id, completion: { note: note.trim(), item, effect } },
      { onSuccess: onClose },
    );
  }

  return (
    <HandoutDialog title={`Complete: ${a.title}`} kicker={`Downtime · ${who}`} onClose={onClose}>
      <form className={restStyles.field} onSubmit={submit}>
        <label htmlFor={`${id}-note`}>What came of it</label>
        <textarea
          id={`${id}-note`}
          className={styles.textarea}
          value={note}
          maxLength={1000}
          onChange={e => setNote(e.target.value)}
        />
        <label className={restStyles.check}>
          <input type="checkbox" checked={giveItem} onChange={e => setGiveItem(e.target.checked)} />
          {crafted ? `Give ${who} the ${crafted.name}` : `Give ${who} an item`}
        </label>
        {giveItem && (
          <>
            <label htmlFor={`${id}-item`}>{crafted ? 'Item (leave empty for the SRD item)' : 'Item'}</label>
            <Input
              id={`${id}-item`}
              value={itemName}
              maxLength={120}
              placeholder={crafted?.name}
              onChange={e => setItemName(e.target.value)}
            />
            <label htmlFor={`${id}-quantity`}>Quantity</label>
            <Input
              id={`${id}-quantity`}
              type="number"
              min={1}
              max={999}
              className={restStyles.number}
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
            />
          </>
        )}
        <label className={restStyles.check}>
          <input type="checkbox" checked={giveEffect} onChange={e => setGiveEffect(e.target.checked)} />
          {`Put a lasting effect on ${who}`}
        </label>
        {giveEffect && (
          <>
            <label htmlFor={`${id}-effect`}>Effect name</label>
            <Input
              id={`${id}-effect`}
              value={effectName}
              maxLength={120}
              onChange={e => setEffectName(e.target.value)}
            />
            <label htmlFor={`${id}-stat`}>Adds to</label>
            <select
              id={`${id}-stat`}
              className={styles.select}
              value={stat}
              onChange={e => setStat(e.target.value as OutcomeEffect['stat'])}
            >
              {STATS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor={`${id}-value`}>By</label>
            <Input
              id={`${id}-value`}
              type="number"
              min={-100}
              max={100}
              className={restStyles.number}
              value={value}
              onChange={e => setValue(e.target.value)}
            />
          </>
        )}
        <div className={restStyles.actions}>
          <Button type="submit" disabled={!itemOk || !effectOk || action.isPending} data-autofocus>
            Complete
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
        </div>
        {action.isError && (
          <p role="alert" className={restStyles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
      </form>
    </HandoutDialog>
  );
}
