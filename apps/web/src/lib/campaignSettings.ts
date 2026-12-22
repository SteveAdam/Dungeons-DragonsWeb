// P4-10: campaigns.settings as a typed object. Every rule a DM can change is here with its default, the values it takes
// and one line of explanation. The database checks the same list on every write (campaign_setting_ok, migrations 0036, 0038
// and 0044).
import { z } from 'zod';

const hour = z.number().int().min(0).max(23);

export const campaignSettingsSchema = z
  .object({
    milestoneLevelling: z.boolean().default(false),
    flanking: z.boolean().default(false),
    optionalFeats: z.boolean().default(false),
    encumbrance: z.boolean().default(false),
    daylightStartHour: hour.default(6),
    daylightEndHour: hour.default(18),
    autoJoinParty: z.boolean().default(true),
    shareGroupPositions: z.boolean().default(false),
    pingsEnabled: z.boolean().default(true),
    allowItemGifting: z.boolean().default(true),
    itemStatRequirements: z.boolean().default(true),
    prepareAfterRestOnly: z.boolean().default(true),
    // P6-3
    playersMayShortRestFreely: z.boolean().default(false),
    searchCooldownMinutes: z.number().int().min(0).max(1440).default(10),
    connectionBudget: z.number().int().min(5).max(200).default(25),
  })
  .strict();

export type CampaignSettings = z.infer<typeof campaignSettingsSchema>;
export type SettingKey = keyof CampaignSettings;
/** The settings that are simply on or off. */
export type ToggleKey = { [K in SettingKey]: CampaignSettings[K] extends boolean ? K : never }[SettingKey];

export const DEFAULT_SETTINGS: CampaignSettings = campaignSettingsSchema.parse({});

/**
 * The settings as stored, read one by one: anything missing or not a value the setting takes becomes its default, and a
 * key this version does not know is left out. One bad value never costs the campaign its other settings.
 */
export function readCampaignSettings(stored: unknown): CampaignSettings {
  const raw = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const entries = Object.entries(campaignSettingsSchema.shape).map(([key, schema]) => {
    const own = Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : undefined;
    const read = schema.safeParse(own);
    return [key, read.success ? read.data : DEFAULT_SETTINGS[key as SettingKey]];
  });
  return Object.fromEntries(entries) as CampaignSettings;
}

/** Whether a value may be stored for this setting. */
export const settingIsValid = (key: SettingKey, value: unknown): boolean =>
  value !== undefined && campaignSettingsSchema.shape[key].safeParse(value).success;

export interface RuleToggle {
  key: ToggleKey;
  label: string;
  /** One line: what changes when it is on. */
  hint: string;
  /** The rule is stored, but the part of the app that will use it is not built yet. */
  later?: true;
}

export const OPTIONAL_RULES: readonly RuleToggle[] = [
  {
    key: 'milestoneLevelling',
    label: 'Milestone levelling',
    hint: 'Characters level when the story says so instead of by counting XP.',
    later: true,
  },
  {
    key: 'flanking',
    label: 'Flanking',
    hint: 'Two allies on opposite sides of an enemy have advantage on melee attacks against it.',
    later: true,
  },
  {
    key: 'optionalFeats',
    label: 'Feats',
    hint: 'Players may take a feat instead of an Ability Score Improvement.',
  },
  {
    key: 'encumbrance',
    label: 'Encumbrance',
    hint: 'Carrying too much weight slows a character down.',
    later: true,
  },
  {
    key: 'prepareAfterRestOnly',
    label: 'Prepare spells after a rest',
    hint: 'Players change their prepared spells only after a long rest.',
  },
];

export const TABLE_RULES: readonly RuleToggle[] = [
  {
    key: 'autoJoinParty',
    label: 'New characters join the party',
    hint: 'A character is added to the party as soon as it is created.',
  },
  {
    key: 'shareGroupPositions',
    label: 'Share group positions',
    hint: 'When the party splits, players also see where the other groups are.',
  },
  {
    key: 'pingsEnabled',
    label: 'Player pings',
    hint: 'Players can point at a spot on the map for everyone to see. You can always ping.',
  },
  {
    key: 'playersMayShortRestFreely',
    label: 'Short rests without approval',
    hint: 'A player’s short rest starts at once, unless another group is busy. Long rests always need you.',
  },
];

export const ITEM_RULES: readonly RuleToggle[] = [
  {
    key: 'itemStatRequirements',
    label: 'Stat requirements on items',
    hint: 'An item can need an ability score, such as Strength 17, before it can be used.',
  },
  {
    key: 'allowItemGifting',
    label: 'Players can give items to each other',
    hint: 'Players offer items from their pack to another character. You can always move items.',
  },
];

const NUMBER_LABELS: Record<Exclude<SettingKey, ToggleKey>, string> = {
  daylightStartHour: 'Day starts',
  daylightEndHour: 'Night falls',
  searchCooldownMinutes: 'Minutes between searches',
  connectionBudget: 'Connection budget',
};

/** What a setting is called, for the log. */
export function settingLabel(key: string): string {
  const toggle = [...OPTIONAL_RULES, ...TABLE_RULES, ...ITEM_RULES].find(r => r.key === key);
  return toggle?.label ?? NUMBER_LABELS[key as keyof typeof NUMBER_LABELS] ?? key;
}

/** A logged value in words. A setting that was never stored had its default. */
export function settingValueText(key: string, value: unknown): string {
  const shown = value ?? DEFAULT_SETTINGS[key as SettingKey];
  if (typeof shown === 'boolean') return shown ? 'on' : 'off';
  if (key === 'daylightStartHour' || key === 'daylightEndHour') return `${String(shown).padStart(2, '0')}:00`;
  return String(shown ?? '');
}
