import { describe, expect, it } from 'vitest';
// the latest campaign_setting_ok (P6-3)
import sql from '../../../../supabase/migrations/0044_rest_flow.sql?raw';
import {
  campaignSettingsSchema,
  DEFAULT_SETTINGS,
  ITEM_RULES,
  OPTIONAL_RULES,
  readCampaignSettings,
  settingIsValid,
  settingLabel,
  settingValueText,
  TABLE_RULES,
} from './campaignSettings';

describe('the campaign settings schema (P4-10)', () => {
  it('has a default for every setting', () => {
    expect(campaignSettingsSchema.parse({})).toEqual({
      milestoneLevelling: false,
      flanking: false,
      optionalFeats: false,
      encumbrance: false,
      daylightStartHour: 6,
      daylightEndHour: 18,
      autoJoinParty: true,
      shareGroupPositions: false,
      pingsEnabled: true,
      allowItemGifting: true,
      itemStatRequirements: true,
      prepareAfterRestOnly: true,
      playersMayShortRestFreely: false,
      searchCooldownMinutes: 10,
      connectionBudget: 25,
    });
  });

  it.each([
    ['a word for a toggle', { flanking: 'yes' }],
    ['a number for a toggle', { pingsEnabled: 1 }],
    ['null', { encumbrance: null }],
    ['hour 24', { daylightStartHour: 24 }],
    ['half an hour', { daylightEndHour: 17.5 }],
    ['a negative cooldown', { searchCooldownMinutes: -1 }],
    ['a budget of 4', { connectionBudget: 4 }],
    ['a budget over the Free plan', { connectionBudget: 201 }],
    ['a setting that does not exist', { godMode: true }],
  ])('refuses %s', (_name, value) => {
    expect(campaignSettingsSchema.safeParse(value).success).toBe(false);
  });

  it.each([null, undefined, 'text', 7, []])('reads %j as the defaults', stored => {
    expect(readCampaignSettings(stored)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps the good values beside a bad one, and drops what it does not know', () => {
    expect(readCampaignSettings({ flanking: true, pingsEnabled: 'no', daylightStartHour: 99, toString: 1 })).toEqual({
      ...DEFAULT_SETTINGS,
      flanking: true,
    });
  });

  it('says whether one value may be stored', () => {
    expect(settingIsValid('daylightEndHour', 23)).toBe(true);
    expect(settingIsValid('daylightEndHour', 24)).toBe(false);
    expect(settingIsValid('flanking', undefined)).toBe(false);
  });
});

describe('the rules on the settings page', () => {
  const toggles = [...OPTIONAL_RULES, ...TABLE_RULES, ...ITEM_RULES];

  it('offers every on/off setting once, with one line of explanation', () => {
    const booleans = Object.entries(DEFAULT_SETTINGS).filter(([, v]) => typeof v === 'boolean');
    expect(toggles.map(t => t.key).sort()).toEqual(booleans.map(([k]) => k).sort());
    for (const t of toggles) expect(t.hint).toMatch(/^[^\n]{20,100}$/);
  });

  it('puts a logged change into words', () => {
    expect(settingLabel('allowItemGifting')).toBe('Players can give items to each other');
    expect(settingLabel('daylightEndHour')).toBe('Night falls');
    expect(settingLabel('somethingOld')).toBe('somethingOld');
    expect(settingValueText('pingsEnabled', null)).toBe('on');
    expect(settingValueText('pingsEnabled', false)).toBe('off');
    expect(settingValueText('daylightStartHour', 7)).toBe('07:00');
    expect(settingValueText('searchCooldownMinutes', 5)).toBe('5');
  });
});

it('the database checks the same settings', () => {
  const start = sql.indexOf('function public.campaign_setting_ok');
  const body = sql.slice(start, sql.indexOf('$$;', start));
  const inDatabase = [...body.matchAll(/'([a-z]+[A-Z]\w*|flanking|encumbrance)'/g)].map(m => m[1]);
  expect(inDatabase.sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
});
