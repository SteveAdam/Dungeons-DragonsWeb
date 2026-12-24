// P6-10: hazards the DM applies to characters. The roll Edge Function rolls a fall's damage and applies each hazard
// through apply_hazard, which logs it in hazard_log (read by the DM and the character's player).
import { abilityModifier, wearsMediumOrHeavy, type CreatureSizeKey } from '@dnd-manager/rules-engine';
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';
import { functionError } from './rolls';

import { HAZARDS, type HazardKind } from './hazardKinds';
export { HAZARDS, type HazardKind };

export interface HazardTarget {
  characterId: string;
  /** Exhaustion levels to add (a failed save, a day without water). */
  exhaustion: number;
  /** A fall into a liquid: the character made the DC 15 check, so the damage is halved. */
  halved?: boolean;
}

export interface HazardRequest {
  campaignId: string;
  hazard: HazardKind;
  targets: HazardTarget[];
  heightFt?: number;
  intoLiquid?: boolean;
  /** What the panel worked out, kept in the log. */
  note?: string;
}

export interface HazardResult {
  characterId: string;
  name: string;
  damage: number;
  rolls?: number[];
  hpBefore?: number;
  hpAfter?: number;
  exhaustionBefore?: number;
  exhaustionAfter?: number;
  conditionsAdded?: string[];
  dead?: boolean;
  /** Nothing to apply (a fall under 10 feet). */
  skipped?: boolean;
}

export interface HazardLogEntry {
  id: number;
  characterId: string;
  characterName: string;
  hazard: HazardKind;
  damage: number;
  hpBefore: number;
  hpAfter: number;
  exhaustionBefore: number;
  exhaustionAfter: number;
  conditionsAdded: string[];
  details: Record<string, unknown>;
  at: string;
}

export async function applyHazard(request: HazardRequest): Promise<HazardResult[]> {
  if (request.targets.length === 0) throw new DataError('validation', 'Choose who the hazard affects.');
  if (request.hazard !== 'fall' && request.targets.every(t => t.exhaustion === 0)) {
    throw new DataError('validation', 'Mark who failed, or give someone an Exhaustion level.');
  }
  const { data, error } = await supabase.functions.invoke('roll', { body: { action: 'hazard', ...request } });
  if (error) throw await functionError(error);
  const results = ((data ?? {}) as { results?: HazardResult[] }).results;
  return Array.isArray(results) ? results : [];
}

interface LogRow {
  id: number;
  character_id: string;
  character_name: string;
  hazard: string;
  damage: number;
  hp_before: number;
  hp_after: number;
  exhaustion_before: number;
  exhaustion_after: number;
  conditions_added: string[] | null;
  details: unknown;
  at: string;
}

/** The latest hazards of a campaign (a player sees only their own characters'). */
export async function listHazardLog(campaignId: string, limit = 20): Promise<HazardLogEntry[]> {
  const { data, error } = await supabase
    .from('hazard_log')
    .select(
      'id, character_id, character_name, hazard, damage, hp_before, hp_after, exhaustion_before, exhaustion_after, conditions_added, details, at',
    )
    .eq('campaign_id', campaignId)
    .order('id', { ascending: false })
    .limit(limit);
  if (error) throw toDataError(error);
  return ((data ?? []) as LogRow[]).map(r => ({
    id: r.id,
    characterId: r.character_id,
    characterName: r.character_name,
    hazard: (HAZARDS as readonly string[]).includes(r.hazard) ? (r.hazard as HazardKind) : 'fall',
    damage: r.damage,
    hpBefore: r.hp_before,
    hpAfter: r.hp_after,
    exhaustionBefore: r.exhaustion_before,
    exhaustionAfter: r.exhaustion_after,
    conditionsAdded: r.conditions_added ?? [],
    details: r.details && typeof r.details === 'object' ? (r.details as Record<string, unknown>) : {},
    at: r.at,
  }));
}

/** What the Hazards panel needs to know about each character. */
export interface HazardSubject {
  id: string;
  name: string;
  conModifier: number;
  size: CreatureSizeKey;
  /** From the sheet's armour; the DM can correct it on the panel. */
  mediumOrHeavyArmor: boolean;
  exhaustion: number;
  hp: { current: number; max: number; temp: number };
}

const SIZES: readonly CreatureSizeKey[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** DM: the campaign's characters, with what the hazards read from their sheets. */
export async function listHazardSubjects(campaignId: string): Promise<HazardSubject[]> {
  const { data, error } = await supabase
    .from('characters')
    .select('id, name, sheet, exhaustion')
    .eq('campaign_id', campaignId)
    .order('name');
  if (error) throw toDataError(error);
  return (data ?? []).map(r => {
    const sheet = (r.sheet ?? {}) as {
      abilityScores?: { con?: number };
      size?: string;
      armor?: { dexCap: number | null; noDex?: boolean } | null;
      hp?: { current?: number; max?: number; temp?: number };
    };
    const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
    return {
      id: r.id,
      name: r.name,
      conModifier: abilityModifier(num(sheet.abilityScores?.con, 10)),
      size: SIZES.includes(sheet.size as CreatureSizeKey) ? (sheet.size as CreatureSizeKey) : 'medium',
      mediumOrHeavyArmor: wearsMediumOrHeavy(sheet.armor ?? null),
      exhaustion: num(r.exhaustion),
      hp: { current: num(sheet.hp?.current), max: num(sheet.hp?.max), temp: num(sheet.hp?.temp) },
    };
  });
}
