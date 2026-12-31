// P2-2: the roll Edge Function's logic. The server works out every roll bonus itself, from the stored character,
// its effects, its conditions and the campaign's game clock, with the same rules engine the browser uses (see
// scripts/sync-engine.mjs). Whatever bonus or advantage the request claims is ignored; only a DM may set the
// roll mode.
//
// Actions (POST, JSON body):
//   preview  { campaignId, characterId, kind, key, target }  -> { bonus, bonusBreakdown, mode, reasons, chance, critChance, ... }
//   roll     the same, plus hidden (DM only)                  -> the logged roll row
//   search   { campaignId, characterId }                       -> { roll, found: [{ name, kind }] }   (P3-3)
//   move-group { campaignId, groupId, mapId, regionId } (DM)   -> { revealed: [name] }                 (P3-3)
//   weather-here { campaignId, characterId }                   -> { weather | null }                   (P3-8)
//   travel-day { campaignId, routeId, clock: day | travel | none } (DM) -> the day: clock, encounters, finds, weather (P6-9)
//   preview / roll with requestId { campaignId, characterId, requestId } (P4-6): a check the DM offered. The kind,
//     the skill, the DC, the mode and its reason come from the stored request; anything the client sends for them
//     is ignored. One answer per character. When the DM hid the odds, a player's preview has no chance in it.
//
// Everything that touches the database or the token is in RollDeps, so the tests can run without a server.
import {
  ABILITY_KEYS,
  computeSheet,
  ITEM_KINDS,
  conditionEffects,
  critChance,
  resolveRollMode,
  SKILLS,
  successChance,
  withoutRequirements,
  type Ability,
  type CharacterSheet,
  type CharacterState,
  type Condition,
  type Effect,
  type InventoryItem,
  type Injury,
  injuryRollReasons,
  type ItemKind,
  type RollMode,
  type RollModeReason,
  type SkillKey,
  validateCalendar,
  weatherFor,
  weatherForMap,
  weatherSeason,
  type CalendarDefinition,
  type Climate,
  type Point,
  type WeatherMapLink,
  type ZoneShape,
  absoluteDayFromSeconds,
  fallOutcome,
  fallPlan,
  planJourney,
  type Pace,
  type TravelPoint,
  type TravelRegion,
} from '../_shared/rules-engine/index.ts';
import { rollTrapDamage, trapHit, type TrapEffect, type TrapHit } from '../_shared/rules-engine/traps.ts';
import { type Logger, reportError } from '../_shared/log.ts';

/** P4-10: a spectator reads what a player reads and changes nothing. */
export type MemberRole = 'dm' | 'player' | 'spectator';

export type RollKind = 'check' | 'save' | 'attack';
const KINDS: readonly RollKind[] = ['check', 'save', 'attack'];
const MODES: readonly RollMode[] = ['normal', 'advantage', 'disadvantage'];

export interface CharacterRecord {
  id: string;
  campaignId: string;
  ownerId: string | null;
  name: string;
  /** The sheet jsonb, as stored. Checked before use. */
  sheet: unknown;
  xp: number;
  /** The level the sheet is built to (P2-6): bonuses use it, not the level XP has reached. */
  levelApplied: number;
  conditions: string[];
  exhaustion: number;
}

export interface EffectRow {
  id: string;
  name: string;
  source: string;
  stat: string;
  mode: string;
  value: number;
  duration: unknown;
  concentration: boolean;
}

export interface RollD20Args {
  p_actor: string;
  p_campaign: string;
  p_character: string;
  p_kind: RollKind;
  p_label: string;
  p_bonus: number;
  p_target: number;
  p_mode: RollMode;
  p_hidden: boolean;
  p_breakdown: { label: string; value: number }[];
}

export interface ItemRow {
  id: string;
  name: string;
  kind: string;
  definition: unknown;
  weight: number | null;
  quantity: number;
  requiresAttunement: boolean;
  equipped: boolean;
  attuned: boolean;
}

export interface RollDeps {
  /** P7-2: this request's logger (index.ts gives one; tests may leave it out). */
  log?: Logger;
  /** The user id for an access token, or null when the token is missing, expired or forged. */
  userFromToken(token: string): Promise<string | null>;
  /** The caller's role in the campaign, or null when they are not a member. */
  roleIn(campaignId: string, userId: string): Promise<MemberRole | null>;
  loadCharacter(characterId: string): Promise<CharacterRecord | null>;
  loadEffects(characterId: string): Promise<EffectRow[]>;
  /** The items the character carries (P2-7): equipped ones give armour class, attacks and effects. */
  loadItems(characterId: string): Promise<ItemRow[]>;
  gameSeconds(campaignId: string): Promise<number>;
  /** P4-10: whether items' own ability score requirements count (campaigns.settings.itemStatRequirements). */
  itemRequirements(campaignId: string): Promise<boolean>;
  /** P6-8: the character's active injuries (their consequences; cures play no part in a roll). */
  loadInjuries(characterId: string): Promise<Injury[]>;
  /** Calls public.roll_d20 with the service role. */
  rollD20(args: RollD20Args): Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  /** P3-3: the group's campaign and the characters in it, or null when there is no such group. */
  loadGroup(groupId: string): Promise<{ campaignId: string; characterIds: string[] } | null>;
  /** P3-8: where the character's group is (or, given a group id, that group), and the zones it could be in. */
  loadWeatherContext(campaignId: string, characterId: string, groupId?: string): Promise<WeatherContext>;
  /** P6-9: a travel route, with its map's scale and regions, or null when there is no such route. */
  loadRoute(routeId: string): Promise<TravelRouteRecord | null>;
  /** P3-8: the fixed row of this zone and day, if there is one. */
  weatherDay(zoneId: string, day: number): Promise<WeatherDayRecord | null>;
  /** P3-8: the first time players see a day, it goes into the history. Never replaces a row. */
  recordWeatherDay(zoneId: string, day: number, weather: Omit<WeatherDayRecord, 'overridden' | 'note'>): Promise<void>;
  /** P4-6: the check request, or null when there is none. */
  loadRequest(requestId: string): Promise<CheckRequestRecord | null>;
  /** P4-6: calls public.roll_for_request with the service role (one answer per character, through roll_d20). */
  rollForRequest(
    args: RollForRequestArgs,
  ): Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  /** P3-3: calls public.search_region or public.move_group with the service role. */
  rpc(
    name:
      | 'search_region'
      | 'move_group'
      | 'travel_day'
      | 'apply_hazard'
      | 'trap_check_group'
      | 'trap_resolution_context'
      | 'apply_trap',
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  /** P6-10: a fair whole number from 1 to sides, for a hazard's damage dice. */
  randomInt(sides: number): number;
}

/** P6-11, DM only: after a group's token moves, find the traps near it that its passive scores notice. */
export interface TrapCheckInput {
  action: 'trap-check';
  campaignId: string;
  groupId: string;
}

/** P6-11, DM only: resolve a triggered trap: the server rolls each save and the damage, then applies them. */
export interface TrapResolveInput {
  action: 'trap-resolve';
  campaignId: string;
  promptId: string;
  /** Who is in the area (default: everyone the prompt names). */
  characterIds: string[] | null;
}

/** P6-10: the hazards the DM applies from the Hazards panel. */
export const HAZARD_KINDS = ['fall', 'suffocation', 'cold', 'heat', 'thirst', 'hunger'] as const;
export type HazardKind = (typeof HAZARD_KINDS)[number];

/**
 * P6-10: apply a hazard to characters (DM only). A fall rolls its damage here, 1d6 for every 10 feet, one roll for
 * each character; `halved` marks a character who made the check for a fall into a liquid. The other hazards apply the
 * Exhaustion levels the DM gives each character (for a failed save, or for going without water).
 */
export interface HazardInput {
  action: 'hazard';
  campaignId: string;
  hazard: HazardKind;
  targets: { characterId: string; exhaustion: number; halved: boolean }[];
  heightFt: number | null;
  intoLiquid: boolean;
  /** What the panel worked out (the DC, the hours), kept in the log. */
  note: string;
}

/** P3-3: search the region the character's group is in. */
export interface SearchInput {
  action: 'search';
  campaignId: string;
  characterId: string;
}

/** P3-3: move a group (DM only); its members' passive scores reveal what they notice on arrival. */
export interface MoveGroupInput {
  action: 'move-group';
  campaignId: string;
  groupId: string;
  mapId: string | null;
  regionId: string | null;
}

/** P3-8: today's weather where the character's group is; shown to a player, it is written to the history. */
export interface WeatherHereInput {
  action: 'weather-here';
  campaignId: string;
  characterId: string;
}

/** P6-9: the DM advances a journey by one travel day. How far the clock moves is the DM's choice. */
export interface TravelDayInput {
  action: 'travel-day';
  campaignId: string;
  routeId: string;
  clock: 'day' | 'travel' | 'none';
}

export interface TravelRouteRecord {
  campaignId: string;
  mapId: string;
  groupId: string | null;
  name: string;
  points: TravelPoint[];
  pace: Pace;
  hoursPerDay: number;
  dayIndex: number;
  status: 'planned' | 'active' | 'finished';
  /** The map's scale; null while it has none. */
  milesPerPx: number | null;
  regions: TravelRegion[];
}

export interface WeatherZoneRecord extends ZoneShape {
  climate: Climate;
}

export interface WeatherDayRecord {
  condition: string;
  temperature: string;
  wind: string;
  overridden: boolean;
  note: string;
}

/** Everything the server needs to place a group in a weather zone. Includes hidden maps: the player sees only the sky. */
export interface WeatherContext {
  position: { mapId: string; point: Point | null } | null;
  maps: Record<string, WeatherMapLink & { parentMapId: string | null }>;
  zonesByMap: Record<string, WeatherZoneRecord[]>;
  links: Record<string, Point>;
  calendar: unknown;
}

export interface RollInput {
  action: 'preview' | 'roll';
  campaignId: string;
  characterId: string;
  kind: RollKind;
  /** A skill key ('athletics'), an ability key ('str') or a weapon id. */
  key: string;
  /** The DC, or the armour class for an attack. */
  target: number;
  /** Honoured for a DM only. */
  mode?: RollMode;
  /** DM only. */
  hidden?: boolean;
  /** P4-6: answer this check request; kind, key, target and mode then come from the request. */
  requestId?: string;
}

/** P4-6: a check the DM offered, as stored. */
export interface CheckRequestRecord {
  id: string;
  campaignId: string;
  characterIds: string[];
  key: string;
  kind: 'check' | 'save';
  dc: number;
  mode: RollMode;
  reason: string | null;
  showOdds: boolean;
  status: 'open' | 'closed';
}

export interface RollForRequestArgs {
  p_actor: string;
  p_request: string;
  p_character: string;
  p_label: string;
  p_bonus: number;
  p_mode: RollMode;
  p_breakdown: { label: string; value: number }[];
}

export interface Preview {
  label: string;
  bonus: number;
  bonusBreakdown: { label: string; value: number }[];
  mode: RollMode;
  reasons: RollModeReason[];
  /** The chance to meet the target, 0 to 1. Null when the DM hid the odds of a check request (P4-6). */
  chance: number | null;
  /** The chance of a natural 20. */
  critChance: number;
  /** Set when a condition makes the roll fail whatever the dice say. */
  autoFail: string | null;
  notes: string[];
}

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const optionalId = (v: unknown, name: string): string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, `${name} must be an id or null`);
  return v;
};

/** Reads the request body. Only these fields are read: a `bonus` or `advantage` sent along is never looked at. */
export function parseInput(
  body: unknown,
):
  | RollInput
  | SearchInput
  | MoveGroupInput
  | WeatherHereInput
  | TravelDayInput
  | HazardInput
  | TrapCheckInput
  | TrapResolveInput {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.action === 'hazard') return parseHazard(b);
  if (b.action === 'trap-check' || b.action === 'trap-resolve') {
    if (typeof b.campaignId !== 'string' || !UUID.test(b.campaignId)) throw new HttpError(400, 'campaignId is missing');
    if (b.action === 'trap-check') {
      if (typeof b.groupId !== 'string' || !UUID.test(b.groupId)) throw new HttpError(400, 'groupId is missing');
      return { action: 'trap-check', campaignId: b.campaignId, groupId: b.groupId };
    }
    if (typeof b.promptId !== 'string' || !UUID.test(b.promptId)) throw new HttpError(400, 'promptId is missing');
    let characterIds: string[] | null = null;
    if (b.characterIds !== undefined && b.characterIds !== null) {
      if (
        !Array.isArray(b.characterIds) ||
        b.characterIds.length > 20 ||
        b.characterIds.some(id => typeof id !== 'string' || !UUID.test(id)) ||
        new Set(b.characterIds).size !== b.characterIds.length
      ) {
        throw new HttpError(400, 'characterIds is up to 20 different character ids');
      }
      characterIds = b.characterIds as string[];
    }
    return { action: 'trap-resolve', campaignId: b.campaignId, promptId: b.promptId, characterIds };
  }
  if (b.action === 'travel-day') {
    if (typeof b.campaignId !== 'string' || !UUID.test(b.campaignId)) throw new HttpError(400, 'campaignId is missing');
    if (typeof b.routeId !== 'string' || !UUID.test(b.routeId)) throw new HttpError(400, 'routeId is missing');
    const clock = b.clock ?? 'day';
    if (clock !== 'day' && clock !== 'travel' && clock !== 'none') {
      throw new HttpError(400, 'clock must be day, travel or none');
    }
    return { action: 'travel-day', campaignId: b.campaignId, routeId: b.routeId, clock };
  }
  if (b.action === 'weather-here') {
    if (typeof b.campaignId !== 'string' || !UUID.test(b.campaignId)) throw new HttpError(400, 'campaignId is missing');
    if (typeof b.characterId !== 'string' || !UUID.test(b.characterId))
      throw new HttpError(400, 'characterId is missing');
    return { action: 'weather-here', campaignId: b.campaignId, characterId: b.characterId };
  }
  if (b.action === 'search' || b.action === 'move-group') {
    if (typeof b.campaignId !== 'string' || !UUID.test(b.campaignId)) throw new HttpError(400, 'campaignId is missing');
    if (b.action === 'search') {
      if (typeof b.characterId !== 'string' || !UUID.test(b.characterId)) {
        throw new HttpError(400, 'characterId is missing');
      }
      return { action: 'search', campaignId: b.campaignId, characterId: b.characterId };
    }
    if (typeof b.groupId !== 'string' || !UUID.test(b.groupId)) throw new HttpError(400, 'groupId is missing');
    return {
      action: 'move-group',
      campaignId: b.campaignId,
      groupId: b.groupId,
      mapId: optionalId(b.mapId, 'mapId'),
      regionId: optionalId(b.regionId, 'regionId'),
    };
  }
  if (b.action !== 'preview' && b.action !== 'roll') {
    throw new HttpError(400, 'action must be preview, roll, search, move-group, weather-here or travel-day');
  }
  if (typeof b.campaignId !== 'string' || !UUID.test(b.campaignId)) throw new HttpError(400, 'campaignId is missing');
  if (typeof b.characterId !== 'string' || !UUID.test(b.characterId)) {
    throw new HttpError(400, 'characterId is missing');
  }
  if (b.requestId !== undefined && b.requestId !== null) {
    // P4-6: everything about the roll comes from the request; kind, key, target and mode are not read at all
    if (typeof b.requestId !== 'string' || !UUID.test(b.requestId)) throw new HttpError(400, 'requestId must be an id');
    return {
      action: b.action,
      campaignId: b.campaignId,
      characterId: b.characterId,
      kind: 'check',
      key: '',
      target: 1,
      requestId: b.requestId,
    };
  }
  if (!KINDS.includes(b.kind as RollKind)) throw new HttpError(400, 'kind must be check, save or attack');
  if (typeof b.key !== 'string' || b.key.length < 1 || b.key.length > 80) throw new HttpError(400, 'key is missing');
  if (!Number.isInteger(b.target) || (b.target as number) < 1 || (b.target as number) > 50) {
    throw new HttpError(400, 'target must be a whole number from 1 to 50');
  }
  if (b.mode !== undefined && b.mode !== null && !MODES.includes(b.mode as RollMode)) {
    throw new HttpError(400, 'mode must be normal, advantage or disadvantage');
  }
  if (b.hidden !== undefined && typeof b.hidden !== 'boolean') throw new HttpError(400, 'hidden must be true or false');
  return {
    action: b.action,
    campaignId: b.campaignId,
    characterId: b.characterId,
    kind: b.kind as RollKind,
    key: b.key,
    target: b.target as number,
    ...(b.mode ? { mode: b.mode as RollMode } : {}),
    ...(b.hidden ? { hidden: true } : {}),
  };
}

const isInt = (v: unknown) => Number.isInteger(v);
const isStringArray = (v: unknown) => Array.isArray(v) && v.every(s => typeof s === 'string');

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A stored item, checked enough that computeSheet cannot trip over it. A weapon or armour part that is not
 * shaped right is dropped (the item still counts as carried), so one damaged item cannot stop every roll.
 */
export function itemOf(r: ItemRow): InventoryItem {
  const d = isObject(r.definition) ? r.definition : {};
  const w = isObject(d.weapon) ? d.weapon : null;
  const a = isObject(d.armor) ? d.armor : null;
  const weaponOk =
    !!w &&
    (w.category === 'simple' || w.category === 'martial') &&
    (w.kind === 'melee' || w.kind === 'ranged') &&
    isObject(w.damage) &&
    typeof w.damage.dice === 'string' &&
    typeof w.damage.type === 'string' &&
    isStringArray(w.properties) &&
    typeof w.mastery === 'string' &&
    w.mastery.length > 0;
  const armorOk = !!a && ['light', 'medium', 'heavy', 'shield'].includes(a.category as string) && isInt(a.baseAc);
  const effects = Array.isArray(d.effects)
    ? d.effects.filter(
        (e): e is { stat: Effect['stat']; mode: Effect['mode']; value: number } =>
          isObject(e) &&
          ['str', 'dex', 'con', 'int', 'wis', 'cha', 'speed', 'ac'].includes(e.stat as string) &&
          ['add', 'set', 'set_at_least'].includes(e.mode as string) &&
          isInt(e.value),
      )
    : [];
  const requirements = Array.isArray(d.requirements)
    ? d.requirements.filter(
        q =>
          isObject(q) &&
          ABILITY_KEYS.includes(q.stat as Ability) &&
          isInt(q.min) &&
          (q.onUnmet === 'lock' || q.onUnmet === 'speed_penalty'),
      )
    : [];
  return {
    id: r.id,
    name: r.name,
    kind: ((ITEM_KINDS as readonly string[]).includes(r.kind) ? r.kind : 'gear') as ItemKind,
    definition: {
      ...(weaponOk ? { weapon: w as unknown as InventoryItem['definition']['weapon'] } : {}),
      ...(armorOk ? { armor: { strength: null, stealthDisadvantage: false, ...a } as never } : {}),
      ...(isInt(d.magicBonus) ? { magicBonus: d.magicBonus as number } : {}),
      ...(requirements.length ? { requirements: requirements as never } : {}),
      ...(effects.length ? { effects } : {}),
    },
    weight: r.weight,
    quantity: r.quantity,
    requiresAttunement: r.requiresAttunement,
    equipped: r.equipped,
    attuned: r.attuned,
  };
}

/** The stored sheet, checked enough that computeSheet cannot trip over it. Name, XP and level come from columns. */
export function sheetOf(c: CharacterRecord): CharacterSheet {
  const s = (c.sheet ?? {}) as Record<string, unknown>;
  const scores = (s.abilityScores ?? {}) as Record<string, unknown>;
  const ok =
    ABILITY_KEYS.every(a => isInt(scores[a])) &&
    isStringArray(s.skillProficiencies) &&
    isStringArray(s.expertise) &&
    isStringArray(s.saveProficiencies) &&
    Array.isArray(s.weapons) &&
    (s.weapons as unknown[]).every(w => {
      const x = (w ?? {}) as Record<string, unknown>;
      return typeof x.id === 'string' && typeof x.name === 'string' && isInt(x.magicBonus);
    }) &&
    isInt(s.speed) &&
    (s.armor === null || typeof s.armor === 'object') &&
    typeof s.shield === 'boolean';
  if (!ok) throw new HttpError(422, 'This character sheet is damaged, so the server cannot work out the bonus');
  return { ...(s as unknown as CharacterSheet), name: c.name, xp: c.xp, levelApplied: c.levelApplied };
}

/** An effects row as the engine's Effect (the same mapping as the browser's data layer). */
export function effectOf(r: EffectRow): Effect {
  const d = (r.duration ?? {}) as Record<string, unknown>;
  const duration: Effect['duration'] =
    d.kind === 'rounds' && isInt(d.remaining)
      ? { kind: 'rounds', remaining: d.remaining as number }
      : d.kind === 'until' && typeof d.atSeconds === 'number'
        ? { kind: 'until', atSeconds: d.atSeconds }
        : d.kind === 'rest' && (d.rest === 'short' || d.rest === 'long')
          ? { kind: 'rest', rest: d.rest }
          : { kind: 'permanent' };
  return {
    id: r.id,
    name: r.name,
    source: r.source,
    stat: r.stat as Effect['stat'],
    mode: r.mode as Effect['mode'],
    value: r.value,
    duration,
    ...(r.concentration ? { concentration: true } : {}),
  };
}

const isAbility = (key: string): key is Ability => (ABILITY_KEYS as readonly string[]).includes(key);
const isSkill = (key: string): key is SkillKey => key in SKILLS;
/** An attack key naming a spell, e.g. "spell:Fire Bolt" (P2-11). */
export const SPELL_KEY = 'spell:';

/**
 * The bonus, its breakdown, the roll mode and the odds, worked out from what the server knows. `dmMode` is the
 * mode a DM asked for; a player's request never gets this far with one.
 */
export function computePreview(
  sheet: CharacterSheet,
  effects: readonly Effect[],
  gameSeconds: number,
  state: CharacterState,
  input: Pick<RollInput, 'kind' | 'key' | 'target'>,
  dmMode?: RollMode,
  items?: readonly InventoryItem[],
  /** P4-6: why the DM set the mode, shown as the reason (default "Set by the DM"). */
  dmReason?: string | null,
  /** P6-8: the character's injuries: locked weapons, penalties, and disadvantage reasons for the odds. */
  injuries: readonly Injury[] = [],
): Preview {
  const computed = computeSheet(sheet, effects, { seconds: gameSeconds }, state, items, injuries);
  let label: string;
  let ability: Ability;
  let bonus: number;
  let breakdown: { label: string; value: number }[];

  if (input.kind === 'check' && isSkill(input.key)) {
    const skill = computed.skills.find(s => s.key === input.key)!;
    ({ label, ability, bonus, breakdown } = { ...skill, label: `${skill.label} check` });
  } else if (input.kind === 'check' && isAbility(input.key)) {
    const a = computed.abilities[input.key];
    label = `${a.label} check`;
    ability = a.ability;
    bonus = a.modifier;
    breakdown = [{ label: a.label, value: a.modifier }];
  } else if (input.kind === 'save' && isAbility(input.key)) {
    const save = computed.saves.find(s => s.ability === input.key)!;
    ({ ability, bonus, breakdown } = save);
    label = `${save.label} save`;
  } else if (input.kind === 'attack' && input.key.startsWith(SPELL_KEY)) {
    // P2-11: a spell attack with a cantrip or prepared spell, at the sheet's spell attack bonus
    const spell = input.key.slice(SPELL_KEY.length);
    const known = sheet.spells ? [...sheet.spells.cantrips, ...sheet.spells.prepared] : [];
    if (!computed.spellcasting || !known.includes(spell)) {
      throw new HttpError(404, `${computed.name} has no spell called ${spell} ready to cast`);
    }
    const sc = computed.spellcasting;
    ability = sc.ability;
    bonus = sc.attackBonus;
    breakdown = [
      { label: sc.label, value: computed.abilities[sc.ability].modifier },
      { label: 'Proficiency', value: computed.proficiencyBonus },
    ];
    label = `${spell} (spell attack)`;
  } else if (input.kind === 'attack') {
    const attack = computed.attacks.find(a => a.id === input.key);
    if (!attack) throw new HttpError(404, `${computed.name} has no weapon called ${input.key}`);
    if (!attack.usable) {
      throw new HttpError(409, `${computed.name} cannot use the ${attack.name} yet: ${attack.lockReasons.join('; ')}`);
    }
    ({ ability, bonus, breakdown } = attack);
    label = `${attack.name} attack`;
  } else {
    throw new HttpError(400, `There is no ${input.kind} called ${input.key}`);
  }

  const conditions = conditionEffects(state, { role: 'self', kind: input.kind, ability });
  const injured = injuryRollReasons(injuries, {
    kind: input.kind,
    ability,
    ...(input.kind === 'check' && isSkill(input.key) ? { skill: input.key } : {}),
  });
  breakdown = breakdown.map(p => ({ ...p }));
  if (conditions.d20Penalty) {
    breakdown.push({ label: `Exhaustion ${state.exhaustion}`, value: conditions.d20Penalty });
    bonus += conditions.d20Penalty;
  }

  const resolved = dmMode
    ? {
        mode: dmMode,
        reasons:
          dmMode === 'normal'
            ? []
            : [{ text: dmReason || 'Set by the DM', kind: dmMode, cancelled: false } satisfies RollModeReason],
      }
    : resolveRollMode({ advantage: conditions.advantage, disadvantage: [...conditions.disadvantage, ...injured] });

  return {
    label,
    bonus,
    bonusBreakdown: breakdown,
    mode: resolved.mode,
    reasons: resolved.reasons,
    chance: conditions.autoFail
      ? 0
      : successChance({ kind: input.kind, bonus, target: input.target, mode: resolved.mode }).final,
    critChance: critChance(resolved.mode),
    autoFail: conditions.autoFail ? (conditions.autoFailReason ?? 'This roll fails automatically') : null,
    notes: conditions.notes,
  };
}

const ROLL_ERRORS: Record<string, number> = {
  PT429: 429,
  '42501': 403,
  '22023': 422,
  '23505': 409,
  '40001': 409,
  P0002: 404,
};

/**
 * P3-3: every skill's bonus for a d20 test (with the Exhaustion penalty) and its passive score. A passive score is
 * 10 + the skill's bonus; it is not a d20 test, so Exhaustion does not lower it.
 */
export function skillScores(
  sheet: CharacterSheet,
  effects: readonly Effect[],
  gameSeconds: number,
  state: CharacterState,
  items?: readonly InventoryItem[],
  injuries: readonly Injury[] = [],
): { bonuses: Record<SkillKey, number>; passives: Record<SkillKey, number> } {
  const computed = computeSheet(sheet, effects, { seconds: gameSeconds }, state, items, injuries);
  const bonuses = {} as Record<SkillKey, number>;
  const passives = {} as Record<SkillKey, number>;
  for (const skill of computed.skills) {
    const penalty = conditionEffects(state, { role: 'self', kind: 'check', ability: skill.ability }).d20Penalty;
    bonuses[skill.key] = skill.bonus + penalty;
    passives[skill.key] = 10 + skill.bonus;
  }
  return { bonuses, passives };
}

/** The best passive score for each skill across a group's members. */
export function bestPassives(members: readonly Record<string, number>[]): Record<string, number> {
  const best: Record<string, number> = {};
  for (const m of members)
    for (const [skill, score] of Object.entries(m)) best[skill] = Math.max(best[skill] ?? 0, score);
  return best;
}

/** What the server knows about a character: its checked sheet, effects, items, state and the clock. */
async function characterContext(character: CharacterRecord, deps: RollDeps) {
  const [effectRows, itemRows, gameSeconds, requirements, injuries] = await Promise.all([
    deps.loadEffects(character.id),
    deps.loadItems(character.id),
    deps.gameSeconds(character.campaignId),
    deps.itemRequirements(character.campaignId),
    deps.loadInjuries(character.id),
  ]);
  const gear = { sheet: sheetOf(character), items: itemRows.map(itemOf) };
  return {
    ...(requirements ? gear : withoutRequirements(gear)),
    injuries,
    effects: effectRows.map(effectOf),
    gameSeconds,
    state: { conditions: character.conditions as Condition[], exhaustion: character.exhaustion } as CharacterState,
  };
}

/** The best passive score of each skill among a group's members (P3-3). */
async function groupPassives(campaignId: string, groupId: string, deps: RollDeps): Promise<Record<string, number>> {
  const group = await deps.loadGroup(groupId);
  if (!group || group.campaignId !== campaignId) throw new HttpError(404, 'That group is not in this campaign');
  const passives: Record<string, number>[] = [];
  for (const id of group.characterIds) {
    const character = await deps.loadCharacter(id);
    if (!character) continue;
    const c = await characterContext(character, deps);
    passives.push(skillScores(c.sheet, c.effects, c.gameSeconds, c.state, c.items, c.injuries).passives);
  }
  return bestPassives(passives);
}

/** P3-3, DM only: works out the members' passive scores, then moves the group with move_group. */
async function moveGroup(input: MoveGroupInput, userId: string, deps: RollDeps): Promise<Response> {
  const passives = await groupPassives(input.campaignId, input.groupId, deps);
  const { data, error } = await deps.rpc('move_group', {
    p_actor: userId,
    p_group: input.groupId,
    p_map: input.mapId,
    p_region: input.regionId,
    p_passives: passives,
  });
  if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
  return json(200, { revealed: data ?? [] });
}

/**
 * P4-6: a preview of, or the one answer to, a check the DM offered. The request decides the kind, the skill, the DC
 * and the mode (with its reason); the client decides none of them. A player's preview of a check whose odds the DM
 * hid has no chance in it.
 */
async function answerRequest(
  input: RollInput,
  userId: string,
  role: MemberRole,
  c: Awaited<ReturnType<typeof characterContext>>,
  deps: RollDeps,
): Promise<Response> {
  const request = await deps.loadRequest(input.requestId!);
  if (!request || request.campaignId !== input.campaignId) throw new HttpError(404, 'There is no such check');
  if (request.status !== 'open') throw new HttpError(409, 'The DM has closed this check');
  if (!request.characterIds.includes(input.characterId)) {
    throw new HttpError(403, 'This check was not offered to that character');
  }
  const preview = computePreview(
    c.sheet,
    c.effects,
    c.gameSeconds,
    c.state,
    { kind: request.kind, key: request.key, target: request.dc },
    request.mode === 'normal' ? undefined : request.mode,
    c.items,
    request.reason,
    c.injuries,
  );
  if (input.action === 'preview') {
    return json(200, request.showOdds || role === 'dm' ? preview : { ...preview, chance: null });
  }
  if (preview.autoFail) throw new HttpError(409, `No need to roll: ${preview.autoFail}`);
  const { data, error } = await deps.rollForRequest({
    p_actor: userId,
    p_request: request.id,
    p_character: input.characterId,
    p_label: preview.label,
    p_bonus: preview.bonus,
    p_mode: preview.mode,
    p_breakdown: preview.bonusBreakdown,
  });
  if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
  return json(200, data);
}

/** The whole request: CORS, the token, the body, who may roll for whom, then preview or roll. */
/** Today's weather for the group: a fixed row if the day has one, else the climate's. Players' views become history. */
/** Today's weather at a position: the fixed row of the day, or what the zone's climate gives (and whether fixed). */
async function weatherAt(campaignId: string, context: WeatherContext, deps: RollDeps) {
  const here = context.position ? context.maps[context.position.mapId] : undefined;
  if (!context.position || !here) return null;
  const zone = weatherForMap(here, context.maps, context.zonesByMap, context.links, context.position.point);
  if (!zone) return null;
  const day = absoluteDayFromSeconds(await deps.gameSeconds(campaignId));
  const calendar = usableCalendar(context.calendar);
  const generated = weatherFor({
    campaignId,
    zoneId: zone.id,
    day,
    climate: zone.climate,
    season: weatherSeason(calendar, day),
  });
  const row = await deps.weatherDay(zone.id, day);
  if (row) {
    const { condition, temperature, wind, overridden, note } = row;
    return {
      stored: true,
      weather: { zoneId: zone.id, day, condition, temperature, wind, trend: 'steady', overridden, note },
    };
  }
  return { stored: false, weather: { zoneId: zone.id, day, ...generated, overridden: false, note: '' } };
}

async function weatherHere(input: WeatherHereInput, role: MemberRole, deps: RollDeps): Promise<Response> {
  const found = await weatherAt(
    input.campaignId,
    await deps.loadWeatherContext(input.campaignId, input.characterId),
    deps,
  );
  if (!found) return json(200, { weather: null });
  if (!found.stored && role === 'player') {
    const { zoneId, day, condition, temperature, wind } = found.weather;
    await deps.recordWeatherDay(zoneId, day, { condition, temperature, wind });
  }
  return json(200, { weather: found.weather });
}

/**
 * P6-9, DM only: one travel day of a journey. The rules engine plans the day (how far the pace and the terrain allow
 * in the day's hours, and the regions it passes through); travel_day moves the clock, takes the group through those
 * regions (encounters rolled, finds noticed by the members' passive scores) and stops it for the night. The answer
 * has the weather where the group stops, on the new day.
 */
async function travelDay(input: TravelDayInput, userId: string, deps: RollDeps): Promise<Response> {
  const route = await deps.loadRoute(input.routeId);
  if (!route || route.campaignId !== input.campaignId) throw new HttpError(404, 'That route is not in this campaign');
  if (route.status !== 'active' || !route.groupId) throw new HttpError(409, 'That journey is not under way');
  if (!route.milesPerPx) throw new HttpError(422, 'Set the map’s scale first');
  const plan = planJourney(route.points, route.regions, route.milesPerPx, route.pace, route.hoursPerDay);
  const day = plan.days[route.dayIndex];
  if (!day) throw new HttpError(409, 'The journey is over');
  const passives = await groupPassives(input.campaignId, route.groupId, deps);
  // hundredths of a mile are plenty, and keep the record free of floating-point tails
  const miles = (n: number) => Math.round(n * 100) / 100;
  const hours = Math.round(day.hours * 100) / 100;
  const seconds =
    input.clock === 'day' ? 86_400 : input.clock === 'travel' ? Math.max(1, Math.round(day.hours * 3600)) : 0;
  const { data, error } = await deps.rpc('travel_day', {
    p_actor: userId,
    p_route: input.routeId,
    p_day: day.index,
    p_from_mile: miles(day.fromMile),
    p_to_mile: miles(day.toMile),
    p_point: day.stop,
    p_regions: day.regionIds,
    p_seconds: seconds,
    p_passives: passives,
    p_last: day.arrives,
  });
  if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
  const found = await weatherAt(
    input.campaignId,
    await deps.loadWeatherContext(input.campaignId, '', route.groupId),
    deps,
  );
  return json(200, {
    ...(data as Record<string, unknown>),
    day: { index: day.index, of: plan.days.length, fromMile: miles(day.fromMile), toMile: miles(day.toMile), hours },
    forcedMarchDcs: plan.forcedMarchDcs,
    weather: found?.weather ?? null,
  });
}

function parseHazard(b: Record<string, unknown>): HazardInput {
  if (typeof b.campaignId !== 'string' || !UUID.test(b.campaignId)) throw new HttpError(400, 'campaignId is missing');
  if (!HAZARD_KINDS.includes(b.hazard as HazardKind)) {
    throw new HttpError(400, `hazard must be one of ${HAZARD_KINDS.join(', ')}`);
  }
  const hazard = b.hazard as HazardKind;
  if (!Array.isArray(b.targets) || b.targets.length === 0 || b.targets.length > 20) {
    throw new HttpError(400, 'targets must list 1 to 20 characters');
  }
  const targets = b.targets.map(raw => {
    const t = (raw ?? {}) as Record<string, unknown>;
    if (typeof t.characterId !== 'string' || !UUID.test(t.characterId))
      throw new HttpError(400, 'characterId is missing');
    const exhaustion = t.exhaustion ?? 0;
    if (!Number.isInteger(exhaustion) || (exhaustion as number) < 0 || (exhaustion as number) > 6) {
      throw new HttpError(400, 'exhaustion must be 0 to 6 levels');
    }
    return { characterId: t.characterId, exhaustion: exhaustion as number, halved: t.halved === true };
  });
  if (new Set(targets.map(t => t.characterId)).size !== targets.length) {
    throw new HttpError(400, 'Each character is listed once');
  }
  let heightFt: number | null = null;
  if (hazard === 'fall') {
    if (typeof b.heightFt !== 'number' || !Number.isFinite(b.heightFt) || b.heightFt < 0 || b.heightFt > 10_000) {
      throw new HttpError(400, 'heightFt must be 0 to 10,000 feet');
    }
    heightFt = b.heightFt;
  } else if (targets.every(t => t.exhaustion === 0)) {
    throw new HttpError(400, 'Give at least one character an Exhaustion level');
  }
  const note = typeof b.note === 'string' ? b.note.slice(0, 300) : '';
  return {
    action: 'hazard',
    campaignId: b.campaignId,
    hazard,
    targets,
    heightFt,
    intoLiquid: b.intoLiquid === true,
    note,
  };
}

/** P6-10: rolls a fall's damage for each character and applies each hazard through public.apply_hazard. */
async function applyHazard(input: HazardInput, userId: string, deps: RollDeps): Promise<Response> {
  const results: unknown[] = [];
  for (const target of input.targets) {
    const character = await deps.loadCharacter(target.characterId);
    if (!character || character.campaignId !== input.campaignId) {
      throw new HttpError(404, 'That character is not in this campaign');
    }
    let damage = 0;
    const conditions: string[] = [];
    let details: Record<string, unknown> = { note: input.note };
    if (input.hazard === 'fall') {
      const plan = fallPlan(input.heightFt ?? 0, input.intoLiquid);
      const rolls = Array.from({ length: plan.dice }, () => deps.randomInt(6));
      const out = fallOutcome(plan, rolls, target.halved && !!plan.waterCheck);
      damage = out.damage;
      if (out.prone) conditions.push('prone');
      details = { ...details, heightFt: plan.heightFt, expression: plan.expression, rolls, halved: out.halved };
      if (damage === 0 && target.exhaustion === 0) {
        results.push({ characterId: character.id, name: character.name, damage: 0, rolls, skipped: true });
        continue;
      }
    }
    const { data, error } = await deps.rpc('apply_hazard', {
      p_actor: userId,
      p_character: character.id,
      p_hazard: input.hazard,
      p_damage: damage,
      p_exhaustion: target.exhaustion,
      p_conditions: conditions,
      p_details: details,
    });
    if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
    results.push({
      ...(data as Record<string, unknown>),
      ...(input.hazard === 'fall' ? { rolls: details.rolls } : {}),
    });
  }
  return json(200, { hazard: input.hazard, results });
}

/** P6-11: the group's best passive scores (P3-3), then trap_check_group finds what they notice and what they set off. */
async function trapCheck(input: TrapCheckInput, userId: string, deps: RollDeps): Promise<Response> {
  const passives = await groupPassives(input.campaignId, input.groupId, deps);
  const { data, error } = await deps.rpc('trap_check_group', {
    p_actor: userId,
    p_group: input.groupId,
    p_passives: passives,
  });
  if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
  return json(200, data ?? { detected: [], triggered: [] });
}

/** One d20 save for a trap, rolled here with the character's own bonus and mode (conditions, Exhaustion, injuries). */
function trapSave(
  c: Awaited<ReturnType<typeof characterContext>>,
  save: NonNullable<TrapEffect['save']>,
  deps: RollDeps,
) {
  const preview = computePreview(
    c.sheet,
    c.effects,
    c.gameSeconds,
    c.state,
    { kind: 'save', key: save.ability, target: save.dc },
    undefined,
    c.items,
    undefined,
    c.injuries,
  );
  const dice = preview.mode === 'normal' ? [deps.randomInt(20)] : [deps.randomInt(20), deps.randomInt(20)];
  const kept =
    preview.mode === 'advantage' ? Math.max(...dice) : preview.mode === 'disadvantage' ? Math.min(...dice) : dice[0];
  const total = kept + preview.bonus;
  return {
    ability: save.ability,
    dc: save.dc,
    dice,
    kept,
    bonus: preview.bonus,
    total,
    mode: preview.mode,
    autoFail: preview.autoFail,
    success: !preview.autoFail && total >= save.dc,
  };
}

/**
 * P6-11: resolves a triggered trap. The DM says who is in the area (or takes everyone the prompt names); the damage
 * is rolled once for all of them (app rule), each saves with their own bonus, and apply_trap applies and logs it.
 */
async function trapResolve(input: TrapResolveInput, userId: string, deps: RollDeps): Promise<Response> {
  const { data: ctx, error } = await deps.rpc('trap_resolution_context', { p_actor: userId, p_prompt: input.promptId });
  if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
  const context = ctx as {
    campaignId: string;
    kind: string;
    status: string;
    trap: { id: string; name: string };
    effect: TrapEffect;
    characterIds: string[];
  };
  if (context.campaignId !== input.campaignId) throw new HttpError(404, 'That trap is not in this campaign');
  if (context.kind !== 'trigger' || context.status !== 'open') {
    throw new HttpError(409, 'That trap is no longer waiting for you');
  }
  const ids = input.characterIds ?? context.characterIds;
  const rolled = rollTrapDamage(context.effect, sides => deps.randomInt(sides));
  const results: { characterId: string; damage: number; conditions: string[]; save: unknown; hit: TrapHit }[] = [];
  for (const id of ids) {
    const character = await deps.loadCharacter(id);
    if (!character || character.campaignId !== input.campaignId) {
      throw new HttpError(404, 'That character is not in this campaign');
    }
    const c = await characterContext(character, deps);
    const save = context.effect.save ? trapSave(c, context.effect.save, deps) : null;
    const hit = trapHit(context.effect, rolled, save ? save.success : null);
    results.push({ characterId: id, damage: hit.total, conditions: hit.conditions, save, hit });
  }
  const { data, error: applyError } = await deps.rpc('apply_trap', {
    p_actor: userId,
    p_prompt: input.promptId,
    p_results: results.map(({ hit: _hit, ...r }) => r),
    p_rolled: rolled,
  });
  if (applyError) throw new HttpError(ROLL_ERRORS[applyError.code ?? ''] ?? 500, applyError.message);
  return json(200, { trap: context.trap.name, rolled, results: data ?? [] });
}

function usableCalendar(value: unknown): CalendarDefinition | null {
  if (!value || typeof value !== 'object') return null;
  try {
    return validateCalendar(value as CalendarDefinition).length === 0 ? (value as CalendarDefinition) : null;
  } catch {
    return null;
  }
}

export async function handle(req: Request, deps: RollDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const userId = token ? await deps.userFromToken(token) : null;
    if (!userId) throw new HttpError(401, 'Sign in first');

    const input = parseInput(await req.json().catch(() => null));
    const role = await deps.roleIn(input.campaignId, userId);
    if (!role) throw new HttpError(403, 'Only members of this campaign can roll here');
    if (input.action === 'move-group') {
      if (role !== 'dm') throw new HttpError(403, 'Only the DM can move a group');
      return await moveGroup(input, userId, deps);
    }
    if (input.action === 'travel-day') {
      if (role !== 'dm') throw new HttpError(403, 'Only the DM can advance a journey');
      return await travelDay(input, userId, deps);
    }
    if (input.action === 'hazard') {
      if (role !== 'dm') throw new HttpError(403, 'Only the DM can apply a hazard');
      return await applyHazard(input, userId, deps);
    }
    if (input.action === 'trap-check') {
      if (role !== 'dm') throw new HttpError(403, 'Only the DM can move a group');
      return await trapCheck(input, userId, deps);
    }
    if (input.action === 'trap-resolve') {
      if (role !== 'dm') throw new HttpError(403, 'Only the DM can resolve a trap');
      return await trapResolve(input, userId, deps);
    }
    const character = await deps.loadCharacter(input.characterId);
    if (!character || character.campaignId !== input.campaignId) {
      throw new HttpError(404, 'That character is not in this campaign');
    }
    if (role !== 'dm' && character.ownerId !== userId) {
      throw new HttpError(403, 'You can only roll for your own character');
    }
    if (input.action === 'weather-here') return await weatherHere(input, role, deps);
    if (role === 'spectator' && input.action !== 'preview') throw new HttpError(403, 'Spectators cannot roll');
    const c = await characterContext(character, deps);
    if (input.action === 'search') {
      // P3-3: one d20 with the Perception bonus, logged; each entry compares it with the bonus in its own skill
      const perception = computePreview(
        c.sheet,
        c.effects,
        c.gameSeconds,
        c.state,
        {
          kind: 'check',
          key: 'perception',
          target: 10,
        },
        undefined,
        c.items,
        undefined,
        c.injuries,
      );
      if (perception.autoFail) throw new HttpError(409, `You cannot search: ${perception.autoFail}`);
      const { data, error } = await deps.rpc('search_region', {
        p_actor: userId,
        p_character: character.id,
        p_bonus: perception.bonus,
        p_breakdown: perception.bonusBreakdown,
        p_mode: perception.mode,
        p_bonuses: skillScores(c.sheet, c.effects, c.gameSeconds, c.state, c.items, c.injuries).bonuses,
      });
      if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
      return json(200, data);
    }
    if (input.requestId) return await answerRequest(input, userId, role, c, deps);
    if (input.hidden && role !== 'dm') throw new HttpError(403, 'Only the DM can make a hidden roll');

    const preview = computePreview(
      c.sheet,
      c.effects,
      c.gameSeconds,
      c.state,
      input,
      role === 'dm' ? input.mode : undefined,
      c.items,
      undefined,
      c.injuries,
    );
    if (input.action === 'preview') return json(200, preview);

    if (preview.autoFail) throw new HttpError(409, `No need to roll: ${preview.autoFail}`);
    const { data, error } = await deps.rollD20({
      p_actor: userId,
      p_campaign: input.campaignId,
      p_character: character.id,
      p_kind: input.kind,
      p_label: preview.label,
      p_bonus: preview.bonus,
      p_target: input.target,
      p_mode: preview.mode,
      p_hidden: input.hidden ?? false,
      p_breakdown: preview.bonusBreakdown,
    });
    if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
    return json(200, data);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    reportError(deps.log, 'unhandled error', e);
    return json(500, { error: 'Something went wrong on the server' });
  }
}
