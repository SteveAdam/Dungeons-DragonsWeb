// P4-10: how this table plays. The core rules are fixed; everything else is a typed setting (lib/campaignSettings.ts),
// changed one at a time and written to a log the DM can read here.
import { Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, ICON_PROPS, Input, Paper, Toggle } from '../../components/ui';
import type { Campaign, SettingChange } from '../../data/campaigns';
import { friendlyMessage } from '../../data/errors';
import { useSetCampaignSetting, useSettingChanges } from '../../hooks/useCampaigns';
import { useMembers } from '../../hooks/useMembers';
import {
  DEFAULT_SETTINGS,
  ITEM_RULES,
  OPTIONAL_RULES,
  settingIsValid,
  settingLabel,
  settingValueText,
  TABLE_RULES,
  type CampaignSettings,
  type RuleToggle,
} from '../../lib/campaignSettings';
import styles from './settings.module.css';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourText = (h: number) => `${String(h).padStart(2, '0')}:00`;

function Rule({ campaignId, rule, on }: { campaignId: string; rule: RuleToggle; on: boolean }) {
  const set = useSetCampaignSetting(campaignId);
  return (
    <li className={styles.rule}>
      <Toggle
        checked={on}
        disabled={set.isPending}
        onChange={value => set.mutate({ key: rule.key, value })}
        label={rule.label}
      />
      <p className={styles.hint}>
        {rule.hint}
        {rule.later && <b className={styles.later}>{' Saved now; the app starts using it in a later update.'}</b>}
      </p>
      {set.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(set.error)}
        </p>
      )}
    </li>
  );
}

function Group({
  campaignId,
  title,
  rules,
  settings,
}: {
  campaignId: string;
  title: string;
  rules: readonly RuleToggle[];
  settings: CampaignSettings;
}) {
  return (
    <>
      <h3 className={styles.subTitle}>{title}</h3>
      <ul className={styles.rules} aria-label={title}>
        {rules.map(rule => (
          <Rule key={rule.key} campaignId={campaignId} rule={rule} on={settings[rule.key]} />
        ))}
      </ul>
    </>
  );
}

function Daylight({ campaignId, settings }: { campaignId: string; settings: CampaignSettings }) {
  const set = useSetCampaignSetting(campaignId);
  const hour = (key: 'daylightStartHour' | 'daylightEndHour') => (
    <label className={styles.hour}>
      {settingLabel(key)}
      <select
        className={styles.select}
        value={settings[key]}
        disabled={set.isPending}
        onChange={e => set.mutate({ key, value: Number(e.target.value) })}
      >
        {HOURS.map(h => (
          <option key={h} value={h}>
            {hourText(h)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className={styles.rule}>
      <div className={styles.hours} role="group" aria-label="Daylight hours">
        {hour('daylightStartHour')}
        {hour('daylightEndHour')}
      </div>
      <p className={styles.hint}>Creatures and finds that appear only by day or by night follow these hours.</p>
      {set.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(set.error)}
        </p>
      )}
    </div>
  );
}

/** P4-12: when the DM is warned about live connections. */
function Connections({ campaignId, budget }: { campaignId: string; budget: number }) {
  const set = useSetCampaignSetting(campaignId);
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(budget);
  const value = shown.trim() === '' ? NaN : Number(shown);
  const ok = settingIsValid('connectionBudget', value);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (ok) set.mutate({ key: 'connectionBudget', value }, { onSuccess: () => setText(null) });
  };
  return (
    <form className={styles.rule} onSubmit={save}>
      <div className={styles.hours}>
        <label className={styles.hour}>
          {settingLabel('connectionBudget')}
          <Input
            type="number"
            inputMode="numeric"
            min={5}
            max={200}
            value={shown}
            aria-invalid={!ok}
            onChange={e => setText(e.target.value)}
          />
        </label>
        <Button type="submit" variant="ghost" disabled={!ok || value === budget || set.isPending}>
          Save budget
        </Button>
      </div>
      <p className={styles.hint}>
        From 5 to 200. Every open tab is one live connection. You get a warning at four fifths of this number and a
        banner when it is reached; nobody is turned away.
      </p>
      {set.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(set.error)}
        </p>
      )}
    </form>
  );
}

const changeText = (c: SettingChange) =>
  `${settingLabel(c.key)}: from ${settingValueText(c.key, c.oldValue)} to ${settingValueText(c.key, c.newValue)}`;

function Changes({ campaignId }: { campaignId: string }) {
  const changes = useSettingChanges(campaignId);
  const members = useMembers(campaignId);
  const [all, setAll] = useState(false);
  const shown = (changes.data ?? []).slice(0, all ? undefined : 5);
  const nameOf = (id: string | null) => members.data?.find(m => m.userId === id)?.displayName ?? 'Someone who has left';
  return (
    <>
      <h3 className={styles.subTitle}>Recent changes</h3>
      {changes.isError && (
        <p role="alert" className={styles.error}>
          {friendlyMessage(changes.error)}
        </p>
      )}
      {changes.isSuccess && shown.length === 0 && <p className={styles.hint}>Nothing has been changed yet.</p>}
      {shown.length > 0 && (
        <ol className={styles.log} aria-label="Recent changes">
          {shown.map(c => (
            <li key={c.id}>
              {changeText(c)}
              <span className={styles.about}>
                {` · ${nameOf(c.userId)}, `}
                <time dateTime={c.at}>
                  {new Date(c.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </time>
              </span>
            </li>
          ))}
        </ol>
      )}
      {!all && (changes.data?.length ?? 0) > 5 && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          Show older changes
        </Button>
      )}
    </>
  );
}

export function RulesSection({ campaignId, campaign }: { campaignId: string; campaign: Campaign }) {
  const settings = campaign.settings ?? DEFAULT_SETTINGS;
  return (
    <Paper as="section" texture="full" id="rules" aria-labelledby="rules-title" className={styles.card}>
      <h2 id="rules-title" className={styles.title}>
        Rules
      </h2>
      <p className={styles.locked}>
        <Lock {...ICON_PROPS} />
        <span>{`Core rules: standard ${campaign.rulesEdition} rules. These cannot be changed.`}</span>
      </p>
      <Group campaignId={campaignId} title="Optional rules" rules={OPTIONAL_RULES} settings={settings} />
      <Group campaignId={campaignId} title="At the table" rules={TABLE_RULES} settings={settings} />
      <Group campaignId={campaignId} title="Item rules" rules={ITEM_RULES} settings={settings} />
      <h3 className={styles.subTitle}>Daylight hours</h3>
      <Daylight campaignId={campaignId} settings={settings} />
      <h3 className={styles.subTitle}>Live connections</h3>
      <Connections campaignId={campaignId} budget={settings.connectionBudget} />
      <Changes campaignId={campaignId} />
    </Paper>
  );
}
