// P5-4: the combat Edge Function's logic. One function, one action per request. The server works out every number
// with the shared rules engine: the client sends only what it intends (who attacks whom with what, where to move),
// never a bonus, a DC, a roll mode or damage. Every change goes through combat_commit, which checks the version
// (409 when it is stale), stores the idempotency key, writes the log and broadcasts { combatId, version }.
//
// Actions (POST, JSON body; every mutating action needs idempotencyKey, and all but create_combat need version):
//   create_combat       DM   { campaignId, combatId, name, mapId?, grid?, settings? }
//   add_combatants      DM   { combatants: [{ characterId } | { monsterRef, name?, side?, hidden? }] with x?, y? }
//   remove_combatant    DM   { combatantId }
//   roll_initiative     DM for anyone, a player for their own characters   { combatantIds?, surprised? }
//   start               DM
//   next_turn           the current combatant's player, or the DM (ends the turn: end_turn_effects runs here)
//   move                the current combatant's player, or the DM   { combatantId?, path: [{x, y}], forced? (DM) }
//   take_action         the current combatant's player, or the DM   { choice, help?, ready?, label? }
//   preview_attack      read-only   { attackerId, targetId, weaponId }
//   attack              { attackerId?, targetId, weaponId, reaction?, cover? (DM) }
//   apply_damage, heal, set_temp_hp, apply_condition, remove_condition, set_hidden, reorder_initiative,
//   undo_last, end_combat   DM
//   death_save          for the current combatant, when dying
//   concentration_save  when a concentration save is due
// P5-7, the DM's controls:
//   preview_damage      read-only, DM   { combatantId, parts: [{ amount, type }], critical? }
//   apply_damage        also takes parts: [{ amount, type }] (several types at once)
//   apply_condition     also takes duration: { rounds } | { untilTurnEndOf: combatantId }, and save: { ability, dc }
//   set_hp              DM   { combatantId, hp }
//   condition_save      DM   { markId }: the repeated save of a timed condition
//   save_action         DM   { attackerId, actionName, targetIds, hidden? }: a monster's saving-throw action
//   log_action          DM   { combatantId, kind: legendary|lair|bonus|reaction|other, name, hidden? }
//   set_notes           DM   { combatantId, notes }
//   attack              also takes hidden (DM): the attack is logged for the DM only
// P5-8: the combat map's battle features (difficult terrain, obstacles) price and block movement (move refuses a path
// through an obstacle or an enemy, or ending in an occupied square), and obstacles and creatures in the way give the
// cover of attacks and of Dexterity saves against a monster's saving-throw action.
// P5-9, spells:
//   preview_spell       read-only, the caster's controller   { casterId?, spell, slotLevel?, targetIds?, area? }
//                       area: { origin: { x, y } in squares (corners are whole numbers), direction (degrees) }
//   cast_spell          the current combatant's player, or the DM (a Reaction spell out of turn)   same body
//                       Spends the casting time and the slot (public.cast_spell, as the caller), checks the range,
//                       rolls the attack or each target's save, applies damage, healing and conditions, and starts
//                       Concentration. A spell with no encoded mechanics is only logged for the DM to resolve.
//   end_concentration   the concentrating combatant's controller   { combatantId }
//   preview_save        read-only   { combatantId }: the DC and the odds of a pending Concentration save
// When a combatant's Concentration ends (a failed save, a new Concentration spell, Incapacitated, by choice), the
// conditions its spell gave end with it.
// P5-10, the downed flow and the end of a combat:
//   death_save          the public log says only that a save was made (or how it ended); the successes and failures
//                       go to the DM's detail entry, and to the character's player through the view
//   stabilise           { targetId, method?: 'medicine' | 'effect', combatantId? }: the current combatant's Help action
//                       and a DC 10 Wisdom (Medicine) check within 5 feet; or the DM's effect, with no roll
//   end_summary         read-only, DM: defeated monsters and their XP, the Party's split, damage dealt and taken
//   end_combat          also takes awardXp: timed conditions and Concentration end, the characters' final numbers go
//                       to their sheets, and the XP goes to the Party through public.award_xp (source 'encounter')
// Damage is counted on its target as it lands (resources.tally: the total, and from whom) for the summary.
// P5-12, the Unarmed Strike's grapple and shove (SRD 5.2.1):
//   unarmed             the current combatant's controller   { attackerId?, targetId, option: 'grapple' | 'shove',
//                       shove?: 'push' | 'prone' }: one attack of the Attack action. The target, within 5 feet and at
//                       most one size larger, makes a Strength or Dexterity save (the better of the two) against 8 +
//                       the attacker's Strength modifier + Proficiency Bonus. A failed save: Grappled, or pushed 5
//                       feet away or knocked Prone.
//
// Everything that touches the database, the token or randomness is in CombatDeps, so the tests run without a server.
import {
  footprint,
  ambientAt,
  canSee,
  lightLevelAt,
  parseSenses,
  applyDamage,
  attackPreview,
  injuryRollReasons,
  type Injury,
  attackSetup,
  CONDITIONS,
  cannotAct,
  castingCost,
  castingKind,
  cellsInTemplate,
  componentsText,
  coverBetween,
  creaturesInArea,
  hasMechanics,
  POINT_SHAPES,
  rangeLimitFt,
  resolveSpell,
  spellArea,
  spellAttackProfile,
  spellCondition,
  spellDice,
  spellRange,
  successChance,
  COVER_BONUS,
  computeSheet,
  conditionEffects,
  concentrationAfterConditions,
  concentrationAfterSave,
  damageDice,
  distanceBetween,
  endTurnResources,
  gridCover,
  movementCost,
  strongerCover,
  gainTempHp,
  heal,
  healthBand,
  initiativeMode,
  multiattackSequence,
  isDodging,
  nextTurn,
  outOfTurnResources,
  parseDice,
  provokesOpportunityAttacks,
  resolveAttack,
  resolveDeathSave,
  addDamage,
  combatSummary,
  stabilise,
  stabiliseWithMedicine,
  STABILIZE_DC,
  xpNote,
  resolveRollMode,
  saveActionEffects,
  sortInitiative,
  spendAttack,
  spendMovement,
  startCombat,
  startTurnResources,
  takeAction,
  takeReaction,
  unarmedStrike,
  unarmedSaveDc,
  canGrapple,
  canShove,
  resolveGrapple,
  resolveShove,
  withoutRequirements,
  abilityModifier,
  type Ability,
  type AttackInput,
  type AttackProfile,
  type AreaTemplate,
  type BattleFeature,
  type CombatSpell,
  type GridCreature,
  type CharacterState,
  type Combatant,
  type CombatState,
  type ComputedSheet,
  type Condition,
  type CoverLevel,
  type CreatureSize,
  type DamagePart,
  type DamageTally,
  type DamageType,
  type DeathState,
  type AmbientSetting,
  type DiagonalRule,
  type Health,
  type HealthEvent,
  type LightSource,
  type MasteryOutcome,
  type RollMode,
  type Senses,
  type Side,
  type TurnResources,
  type WeaponMastery,
} from '../_shared/rules-engine/index.ts';
import {
  CORS_HEADERS,
  effectOf,
  itemOf,
  sheetOf,
  type CharacterRecord,
  type EffectRow,
  type ItemRow,
  type MemberRole,
  type RollD20Args,
} from '../roll/handler.ts';
import { type Logger, reportError } from '../_shared/log.ts';

// RECORDS ---------------------------------------------------------------------------------------------------------

export interface CombatSettings {
  showMonsterOdds: boolean;
  groupedInitiative: boolean;
  diagonalRule: DiagonalRule;
}

/** A Weapon Mastery mark that lasts past the attack (P5-3 MasteryUntil). */
export interface Mark {
  id: string;
  kind: 'sap' | 'slow' | 'vex' | 'condition';
  /** Who made the attack (for a timed condition: whose turn it was when the DM applied it). */
  sourceId: string;
  /** Who it is on. */
  targetId: string;
  at: 'start_of_turn' | 'end_of_turn';
  /** Whose turn boundary ends it (the attacker's). */
  combatantId: string;
  /** How many more of those boundaries pass before it ends (P5-7: a condition for several rounds counts down). */
  turnsFromNow: number;
  /** P5-7: a timed condition. */
  condition?: Condition;
  /** P5-7: no boundary ends it; only a successful save (or the DM) does. */
  endless?: boolean;
  /** P5-7: the save the target repeats at the end of each of its turns, ending the condition on a success. */
  save?: { ability: Ability; dc: number };
  /** P5-9: the spell that gave the condition; it ends when the caster's Concentration on that spell ends. */
  spell?: { casterId: string; name: string };
}

export interface CombatRecord {
  id: string;
  campaignId: string;
  mapId: string | null;
  name: string;
  status: 'setup' | 'active' | 'ended';
  round: number;
  turnIndex: number;
  turnOrder: string[];
  marks: Mark[];
  version: number;
  grid: { squareFt: number; pxPerSquare: number };
  settings: CombatSettings;
  startedAt: string | null;
  endedAt: string | null;
}

/** The turn's resources (P5-1), plus what this function tracks between requests. */
export type Resources = Partial<TurnResources> & {
  /** Hidden with the Hide action: the Stealth total that finds it. Attacking ends it. */
  hiding?: { total: number } | null;
  /** The Death Saving Throw of this turn is made. */
  deathSaveDone?: boolean;
  /** P5-9: the turn ("round:turnIndex") on which a spell slot was last spent: one a turn. */
  slotSpentTurn?: string | null;
  /** P5-10: the damage this combatant took in the fight, and from whom, for the end-of-combat summary. */
  tally?: DamageTally | null;
};

export interface CombatantRecord {
  id: string;
  kind: 'character' | 'monster' | 'npc';
  characterId: string | null;
  monsterRef: string | null;
  name: string;
  side: Side;
  size: CreatureSize;
  initiative: number | null;
  initiativeOrder: number | null;
  initBonus: number;
  dexScore: number;
  x: number | null;
  y: number | null;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  ac: number;
  speed: number;
  conditions: Condition[];
  /** The spell held, and the DC of a Concentration save that is due. */
  concentration: { spellId: string | null; pendingDc?: number | null } | null;
  deathSaves: DeathState | null;
  resources: Resources;
  hidden: boolean;
  defeated: boolean;
  removed: boolean;
  /** The character's owner (from characters), for permissions. Null for monsters. */
  ownerId: string | null;
}

/** The parts of a stat block the function reads (SRD monsters and the DM's own, P3-6). */
export interface MonsterBlock {
  name: string;
  size: string[];
  armourClass: number;
  hitPoints: number;
  initiative?: { bonus: number };
  speeds?: { walk?: number };
  abilityScores: Record<Ability, number>;
  saves?: Partial<Record<Ability, number>>;
  skills?: { name: string; bonus: number }[];
  damageResistances?: string[];
  damageVulnerabilities?: string[];
  damageImmunities?: string[];
  actions?: { name: string; description: string }[];
  bonusActions?: { name: string; description: string }[];
  reactions?: { name: string; description: string }[];
  legendaryActions?: { name: string; description: string }[];
  traits?: { name: string; description: string }[];
  /** P6-10: the stat block's senses, as written ("Darkvision 60 ft."). */
  senses?: string[];
  /** P5-10: the XP the monster is worth (the SRD stat block's XP). */
  xp?: number;
  attacks?: {
    name: string;
    attackBonus?: number;
    reachOrRange?: string;
    damage: { dice: string; type: string }[];
    saveDc?: number;
    saveAbility?: Ability;
    limited?: boolean;
  }[];
}

export interface LoadedCombat {
  combat: CombatRecord;
  combatants: CombatantRecord[];
  /** Stat blocks by combatant id (monsters and NPCs). */
  statBlocks: Record<string, MonsterBlock | null>;
  /** P5-8: the terrain and obstacles drawn on the combat's map (none without a map). */
  features?: BattleFeature[];
  /** P6-10: the map's ambient light and light sources (in image pixels); none without a map. */
  light?: { ambient: AmbientSetting; lights: LightSource[] };
}

export interface ActionRecord {
  key: string;
  action: string;
  before: Snapshot | null;
  undoOf: string | null;
  undone: boolean;
}

/** What undo_last puts back. */
export interface Snapshot {
  combat: CombatPatch;
  combatants: CombatantRecord[];
  /** Combatants the action added, removed again by the undo. */
  added: string[];
}

export interface CombatPatch {
  name?: string;
  status?: CombatRecord['status'];
  round?: number;
  turn_index?: number;
  turn_order?: string[];
  marks?: Mark[];
  settings?: CombatSettings;
  started_at?: string | null;
  ended_at?: string | null;
}

export interface LogEntry {
  kind: string;
  payload: Record<string, unknown>;
  visibility: 'public' | 'dm';
  roll_id?: string | null;
}

export interface CommitArgs {
  combatId: string;
  campaignId: string;
  actor: string;
  key: string;
  action: string;
  expectedVersion: number;
  create: { name: string; map_id: string | null; grid: CombatRecord['grid']; settings: CombatSettings } | null;
  patch: CombatPatch;
  combatants: CombatantRecord[];
  remove: string[];
  secrets: { combatant_id: string; stat_block: MonsterBlock | null; notes: string }[];
  log: LogEntry[];
  result: unknown;
  before: Snapshot | null;
  undoOf: string | null;
}

export type CommitOutcome =
  | { status: 'ok'; version: number; result: unknown }
  | { status: 'duplicate'; version: number | null; result: unknown }
  | { status: 'conflict'; version?: number }
  | { status: 'missing' };

export interface RollRow {
  /** The rolls row, or null for a roll the database did not log (see roll). */
  id: string | null;
  dice: number[];
  kept: number;
  total: number;
}

export interface CombatDeps {
  /** P7-2: this request's logger (index.ts gives one; tests may leave it out). */
  log?: Logger;
  userFromToken(token: string): Promise<string | null>;
  roleIn(campaignId: string, userId: string): Promise<MemberRole | null>;
  loadCombat(combatId: string): Promise<LoadedCombat | null>;
  /** The stored result of an idempotency key, or null when the key is new. */
  findAction(combatId: string, key: string): Promise<{ result: unknown } | null>;
  /** The most recent action of the combat. */
  lastAction(combatId: string): Promise<ActionRecord | null>;
  commit(args: CommitArgs): Promise<CommitOutcome>;
  loadCharacter(characterId: string): Promise<CharacterRecord | null>;
  loadEffects(characterId: string): Promise<EffectRow[]>;
  loadItems(characterId: string): Promise<ItemRow[]>;
  gameSeconds(campaignId: string): Promise<number>;
  itemRequirements(campaignId: string): Promise<boolean>;
  /** P6-8: the character's active injuries. */
  loadInjuries(characterId: string): Promise<Injury[]>;
  /** P6-10: a species' senses (Darkvision), for sheets made before senses were recorded on them. */
  speciesSenses?(speciesName: string): Promise<Senses>;
  /**
   * P6-11: public.trap_check_points with the service role: traps set off by entering that the path passes through ask
   * the DM. Returns the names of the traps set off.
   */
  trapCheckPoints?(args: {
    actor: string;
    mapId: string;
    points: { x: number; y: number }[];
    characterId: string | null;
    who: string;
  }): Promise<string[]>;
  /** 'srd:<id>' or 'custom:<uuid>' (the DM's own, in this campaign). */
  loadMonster(ref: string, campaignId: string): Promise<MonsterBlock | null>;
  /** public.roll_d20 with the service role: the d20s are rolled and logged by the database. */
  rollD20(args: RollD20NoTarget): Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
  /** A fair whole number from 1 to sides, for damage dice. */
  randomInt(sides: number): number;
  /** A new id for a combatant or a mark. */
  newId(): string;
  /** P5-9: an SRD spell by name. */
  loadSpell(name: string): Promise<CombatSpell | null>;
  /**
   * P5-9: public.cast_spell as the caller (their own token): checks the spell is known or prepared, spends the slot,
   * starts Concentration on the sheet and logs the cast.
   */
  spendSpell(
    token: string,
    args: { characterId: string; spell: string; slotLevel: number | null },
  ): Promise<{ code?: string; message: string } | null>;
  /** P5-9: public.break_concentration as the caller, when Concentration ends in the fight. */
  breakConcentration(token: string, characterId: string): Promise<void>;
  /** P5-10: the campaign's official Party and how many characters are in it. */
  party(campaignId: string): Promise<{ partyId: string | null; members: number }>;
  /** P5-10: public.award_xp to the Party as the caller (the DM), source 'encounter'. */
  awardXp(token: string, args: { partyId: string; amount: number; note: string }): Promise<{ message: string } | null>;
  now(): string;
}

/** roll_d20 takes a null target: no success verdict is stored, so a monster's armour class never reaches the feed. */
export type RollD20NoTarget = Omit<RollD20Args, 'p_target' | 'p_kind' | 'p_character'> & {
  p_character: string | null;
  p_target: number | null;
  p_kind: 'check' | 'save' | 'attack' | 'initiative' | 'death_save';
};

// HTTP ------------------------------------------------------------------------------------------------------------

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLL_ERRORS: Record<string, number> = { PT429: 429, '42501': 403, '22023': 422 };

const MUTATING = [
  'create_combat',
  'add_combatants',
  'remove_combatant',
  'roll_initiative',
  'start',
  'next_turn',
  'move',
  'take_action',
  'attack',
  'apply_damage',
  'heal',
  'set_temp_hp',
  'apply_condition',
  'remove_condition',
  'death_save',
  'concentration_save',
  'set_hidden',
  'reorder_initiative',
  'undo_last',
  'end_combat',
  'set_hp',
  'condition_save',
  'save_action',
  'log_action',
  'set_notes',
  'cast_spell',
  'end_concentration',
  'stabilise',
  'unarmed',
] as const;
export type MutatingAction = (typeof MUTATING)[number];
export type CombatAction =
  MutatingAction | 'preview_attack' | 'preview_damage' | 'preview_spell' | 'preview_save' | 'end_summary';
/** Actions that change nothing: no key, no version. */
const READ_ONLY: readonly CombatAction[] = [
  'preview_attack',
  'preview_damage',
  'preview_spell',
  'preview_save',
  'end_summary',
];

const DM_ONLY: readonly CombatAction[] = [
  'create_combat',
  'add_combatants',
  'remove_combatant',
  'start',
  'apply_damage',
  'heal',
  'set_temp_hp',
  'apply_condition',
  'remove_condition',
  'set_hidden',
  'reorder_initiative',
  'undo_last',
  'end_combat',
  'preview_damage',
  'set_hp',
  'condition_save',
  'save_action',
  'log_action',
  'set_notes',
  'end_summary',
];

type Body = Record<string, unknown>;

const id = (b: Body, name: string, required = true): string | null => {
  const v = b[name];
  if (v === undefined || v === null) {
    if (required) throw new HttpError(400, `${name} is missing`);
    return null;
  }
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, `${name} must be an id`);
  return v;
};
const int = (b: Body, name: string, min: number, max: number): number => {
  const v = b[name];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}`);
  }
  return v;
};
const text = (b: Body, name: string, max: number, required = true): string | null => {
  const v = b[name];
  if (v === undefined || v === null) {
    if (required) throw new HttpError(400, `${name} is missing`);
    return null;
  }
  if (typeof v !== 'string' || !v.trim() || v.length > max)
    throw new HttpError(400, `${name} must be 1 to ${max} characters`);
  return v.trim();
};
const ids = (b: Body, name: string): string[] | null => {
  const v = b[name];
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.length > 100 || !v.every(x => typeof x === 'string' && UUID.test(x))) {
    throw new HttpError(400, `${name} must be a list of ids`);
  }
  return v as string[];
};
const isCondition = (v: unknown): v is Condition =>
  typeof v === 'string' && (CONDITIONS as readonly string[]).includes(v);

// ENGINE GLUE -------------------------------------------------------------------------------------------------------

const SIZES: readonly CreatureSize[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
const lowerSize = (s: string | undefined): CreatureSize => {
  const v = (s ?? 'medium').toLowerCase() as CreatureSize;
  return SIZES.includes(v) ? v : 'medium';
};

const deathOf = (c: CombatantRecord): DeathState => c.deathSaves ?? { status: 'up', successes: 0, failures: 0 };
const isDying = (c: CombatantRecord) => deathOf(c).status === 'dying';

/** Reach in feet from a stat block's attacks ("reach 10 ft."); 5 by default. */
export function reachOf(block: MonsterBlock | null | undefined): number {
  let best = 5;
  for (const a of block?.attacks ?? []) {
    const m = /reach (\d+)/i.exec(a.reachOrRange ?? '');
    if (m) best = Math.max(best, Number(m[1]));
  }
  return best;
}

/** A combatant as the P5-1 engine sees it. */
export function toEngine(c: CombatantRecord, block?: MonsterBlock | null): Combatant {
  return {
    id: c.id,
    name: c.name,
    side: c.side,
    kind: c.kind,
    initiative: c.initiative ?? -100,
    dexScore: c.dexScore,
    speed: c.speed,
    size: c.size,
    defeated: c.defeated,
    removed: c.removed,
    dying: isDying(c),
    conditions: c.conditions,
    reachFt: c.kind === 'character' ? 5 : reachOf(block),
    ...(c.x !== null && c.y !== null ? { position: { x: c.x, y: c.y } } : {}),
  };
}

const fullResources = (r: Resources): TurnResources => ({
  actions: r.actions ?? 0,
  bonusActions: r.bonusActions ?? 0,
  reactions: r.reactions ?? 1,
  movementRemainingFt: r.movementRemainingFt ?? 0,
  attacksRemaining: r.attacksRemaining ?? 0,
  objectInteractionUsed: r.objectInteractionUsed ?? false,
  attacksPerAction: r.attacksPerAction ?? 1,
  speedFt: r.speedFt ?? 0,
  flags: r.flags ?? { dashes: 0, disengaged: false, dodging: false, helping: null, readied: null },
});
const keepExtras = (from: Resources, next: TurnResources): Resources => ({
  ...next,
  hiding: from.hiding ?? null,
  deathSaveDone: from.deathSaveDone ?? false,
  slotSpentTurn: from.slotSpentTurn ?? null,
  tally: from.tally ?? null,
});

/** Attacks one Attack action gives: a monster's Multiattack names how many (P5-7); a character's sheet says. */
function attacksPer(c: CombatantRecord, block: MonsterBlock | null | undefined): number {
  if (c.kind === 'character' || !block) return fullResources(c.resources).attacksPerAction;
  const sequence = multiattackSequence({
    actions: block.actions ?? [],
    traits: block.traits ?? [],
    attacks: block.attacks ?? [],
  });
  return Math.max(1, sequence?.length ?? 1);
}

/** "1d8+4" or "2d6 + 1d4 - 1" into its dice and its flat part. */
export function splitDamage(expr: string): { dice: string; modifier: number } {
  const dice: string[] = [];
  let modifier = 0;
  const re = /([+-]?)\s*(\d+)\s*(?:d\s*(\d+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr.replace(/−/g, '-')))) {
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3]) dice.push(`${sign < 0 ? '-' : dice.length ? '+' : ''}${m[2]}d${m[3]}`);
    else modifier += sign * Number(m[2]);
  }
  return { dice: dice.join('') || '0', modifier };
}

/** Rolls "2d8+1d6" (no flat part) with the given random source. "0" rolls 0; a bare "1" is a flat 1. */
export function rollDice(expr: string, randomInt: (sides: number) => number): number {
  let total = 0;
  const re = /([+-]?)(\d+)(?:d(\d+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr.replace(/\s+/g, '')))) {
    const sign = m[1] === '-' ? -1 : 1;
    if (!m[3]) {
      total += sign * Number(m[2]);
      continue;
    }
    const count = Math.min(Number(m[2]), 100);
    for (let i = 0; i < count; i++) total += sign * randomInt(Number(m[3]));
  }
  return total;
}

const DAMAGE: readonly string[] = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
];
const damageType = (t: string): DamageType =>
  DAMAGE.includes(t.toLowerCase()) ? (t.toLowerCase() as DamageType) : 'force';
/** "Bludgeoning, Piercing, and Slashing from Nonmagical Attacks" keeps only plain types it can name. */
const defences = (list: string[] | undefined): DamageType[] =>
  (list ?? [])
    .flatMap(s => s.toLowerCase().split(/[,;]|\band\b/))
    .map(s => s.trim())
    .filter(s => DAMAGE.includes(s)) as DamageType[];

/**
 * A stat block's attack as an attack profile. Damage the text adds only on a condition ("plus 2 (1d4) Slashing
 * damage if the attack roll had Advantage") is left out: the DM applies it with apply_damage.
 */
export function monsterAttack(block: MonsterBlock, name: string, distanceFt: number): AttackProfile | null {
  const a = (block.attacks ?? []).find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!a || a.attackBonus === undefined) return null;
  const reach = /reach (\d+)/i.exec(a.reachOrRange ?? '');
  const range = /range (\d+)(?:\/(\d+))?/i.exec(a.reachOrRange ?? '');
  const ranged = !!range && (!reach || distanceFt > Number(reach[1]));
  const description = (block.actions ?? []).find(x => x.name.toLowerCase() === name.toLowerCase())?.description ?? '';
  const parts = a.damage.filter((d, i) => {
    if (i === 0) return true;
    const at = description.indexOf(`(${d.dice})`);
    return at < 0 || !/^\s*\w+\s+damage\s+if\b/i.test(description.slice(at + d.dice.length + 2));
  });
  const scores = block.abilityScores;
  return {
    name: a.name,
    kind: ranged ? 'ranged' : 'melee',
    attackBonus: a.attackBonus,
    abilityModifier: Math.max(abilityModifier(scores.str), abilityModifier(scores.dex)),
    damage: parts.map(d => {
      const p = parseDice(d.dice);
      return {
        dice: p && p.count > 0 ? `${p.count}d${p.sides}` : String(p?.bonus ?? 0),
        type: damageType(d.type),
        modifier: p && p.count > 0 ? p.bonus : 0,
      };
    }),
    reachFt: reach ? Number(reach[1]) : 5,
    range: range ? { normal: Number(range[1]), long: Number(range[2] ?? range[1]) } : null,
    mastery: null,
  };
}

/** What the server knows about a character in this combat. */
interface CharacterContext {
  record: CharacterRecord;
  computed: ComputedSheet;
  items: ReturnType<typeof itemOf>[];
  masteries: WeaponMastery[];
  injuries: Injury[];
}

async function characterContext(c: CombatantRecord, deps: CombatDeps, campaignId: string): Promise<CharacterContext> {
  const record = c.characterId ? await deps.loadCharacter(c.characterId) : null;
  if (!record || record.campaignId !== campaignId)
    throw new HttpError(404, `${c.name}'s character is not in this campaign`);
  const [effectRows, itemRows, gameSeconds, requirements, injuries] = await Promise.all([
    deps.loadEffects(record.id),
    deps.loadItems(record.id),
    deps.gameSeconds(campaignId),
    deps.itemRequirements(campaignId),
    deps.loadInjuries(record.id),
  ]);
  const gear0 = { sheet: sheetOf(record), items: itemRows.map(itemOf) };
  const gear = requirements ? gear0 : withoutRequirements(gear0);
  const state: CharacterState = { conditions: c.conditions, exhaustion: record.exhaustion };
  const computed = computeSheet(
    gear.sheet,
    effectRows.map(effectOf),
    { seconds: gameSeconds },
    state,
    gear.items,
    injuries,
  );
  const masteries = (Array.isArray(gear.sheet.masteries) ? gear.sheet.masteries : []).map((m: string) =>
    String(m).toLowerCase(),
  ) as WeaponMastery[];
  return { record, computed, items: gear.items, masteries, injuries };
}

/** A character's weapon (or Unarmed Strike) as an attack profile, from the computed sheet and the item. */
export function characterAttack(ctx: CharacterContext, weaponId: string, distanceFt: number): AttackProfile {
  const str = ctx.computed.abilities.str.modifier;
  if (weaponId === 'unarmed') return unarmedStrike(str, ctx.computed.proficiencyBonus);
  const atk = ctx.computed.attacks.find(a => a.id === weaponId);
  if (!atk) throw new HttpError(404, 'That weapon is not equipped');
  if (!atk.usable) throw new HttpError(409, `Cannot use ${atk.name}: ${atk.lockReasons.join('; ')}`);
  const weapon = ctx.items.find(i => i.id === weaponId)?.definition.weapon;
  const { dice, modifier } = splitDamage(atk.damage);
  const reachFt = weapon?.properties.includes('reach') ? 10 : 5;
  const thrownAway = !!weapon?.properties.includes('thrown') && weapon.kind === 'melee' && distanceFt > reachFt;
  const ranged = weapon?.kind === 'ranged' || thrownAway;
  return {
    name: atk.name,
    kind: ranged ? 'ranged' : 'melee',
    attackBonus: atk.bonus,
    abilityModifier: ctx.computed.abilities[atk.ability].modifier,
    damage: [{ dice, type: damageType(atk.damageType), modifier }],
    reachFt,
    range: weapon?.range ?? null,
    mastery: (atk.mastery?.toLowerCase() as WeaponMastery | undefined) ?? null,
    // P6-8: an injury's disadvantage on attacks
    disadvantage: injuryRollReasons(ctx.injuries, { kind: 'attack', ability: atk.ability }),
  };
}

/** P6-8: a character's injuries add their disadvantage reasons to a save's conditions. */
function withInjuries<T extends { disadvantage: string[] }>(
  effects: T,
  ctx: CharacterContext | null,
  ability: Ability,
): T {
  if (!ctx) return effects;
  return {
    ...effects,
    disadvantage: [...effects.disadvantage, ...injuryRollReasons(ctx.injuries, { kind: 'save', ability })],
  };
}

/** The bonus to a saving throw, from the sheet or the stat block. */
function saveBonus(ability: Ability, ctx: CharacterContext | null, block: MonsterBlock | null) {
  if (ctx) return ctx.computed.saves.find(s => s.ability === ability)?.bonus ?? 0;
  const listed = block?.saves?.[ability];
  return typeof listed === 'number' ? listed : abilityModifier(block?.abilityScores?.[ability] ?? 10);
}

// THE REQUEST -------------------------------------------------------------------------------------------------------

interface Ctx {
  deps: CombatDeps;
  /** The caller's own token: P5-9 spends spell slots as them. */
  token: string;
  userId: string;
  role: MemberRole;
  isDm: boolean;
  body: Body;
  action: CombatAction;
  key: string;
  loaded: LoadedCombat;
}

/** Whether the caller acts for this combatant: the DM always, a player for their own character. */
const controls = (ctx: Ctx, c: CombatantRecord) => ctx.isDm || (c.kind === 'character' && c.ownerId === ctx.userId);

const currentId = (combat: CombatRecord) =>
  combat.status === 'active' ? (combat.turnOrder[combat.turnIndex] ?? null) : null;

function combatantOf(ctx: Ctx, combatantId: string): CombatantRecord {
  const c = ctx.loaded.combatants.find(x => x.id === combatantId);
  // a hidden combatant does not exist for a player
  if (!c || (!ctx.isDm && c.hidden)) throw new HttpError(404, 'No such combatant in this combat');
  return c;
}

function requireActive(ctx: Ctx) {
  if (ctx.loaded.combat.status !== 'active') throw new HttpError(409, 'The combat is not running');
}

/** The current combatant, which the caller must control. */
function currentControlled(ctx: Ctx, combatantId: string | null): CombatantRecord {
  requireActive(ctx);
  const cur = currentId(ctx.loaded.combat);
  const who = combatantOf(ctx, combatantId ?? cur ?? '');
  if (!controls(ctx, who)) throw new HttpError(403, `You do not control ${who.name}`);
  if (who.id !== cur) throw new HttpError(409, `It is not ${who.name}'s turn`);
  return who;
}

const snapshotOf = (combat: CombatRecord): CombatPatch => ({
  name: combat.name,
  status: combat.status,
  round: combat.round,
  turn_index: combat.turnIndex,
  turn_order: combat.turnOrder,
  marks: combat.marks,
  settings: combat.settings,
  started_at: combat.startedAt,
  ended_at: combat.endedAt,
});

/** A change to write: the rows that change, the log, and what the caller gets back. */
interface Change {
  patch?: CombatPatch;
  combatants?: CombatantRecord[];
  remove?: string[];
  secrets?: CommitArgs['secrets'];
  log: LogEntry[];
  result: Record<string, unknown>;
  /** Set false for actions that cannot be undone. Default true. */
  undoable?: boolean;
  undoOf?: string | null;
}

/**
 * P5-9: when a combatant's Concentration ends in this change, the conditions its spell gave end too: their marks go,
 * and so does the condition, unless another mark still gives it.
 */
function endSpellEffects(ctx: Ctx, change: Change): { change: Change; broken: CombatantRecord[] } {
  const changed = [...(change.combatants ?? [])];
  const ended: { caster: CombatantRecord; name: string }[] = [];
  for (const c of changed) {
    const old = ctx.loaded.combatants.find(x => x.id === c.id)?.concentration?.spellId;
    if (old && c.concentration?.spellId !== old) ended.push({ caster: c, name: old });
  }
  if (!ended.length) return { change, broken: [] };
  const marks = change.patch?.marks ?? ctx.loaded.combat.marks;
  const isGone = (m: Mark) =>
    !!m.spell && ended.some(e => e.caster.id === m.spell!.casterId && e.name === m.spell!.name);
  const gone = marks.filter(isGone);
  const kept = marks.filter(m => !isGone(m));
  const log = [...change.log];
  for (const e of ended) {
    const freed: string[] = [];
    for (const m of gone.filter(g => g.spell!.casterId === e.caster.id && g.spell!.name === e.name)) {
      if (!m.condition || kept.some(k => k.targetId === m.targetId && k.condition === m.condition)) continue;
      const at = changed.findIndex(c => c.id === m.targetId);
      const target = at >= 0 ? changed[at] : ctx.loaded.combatants.find(c => c.id === m.targetId);
      if (!target) continue;
      const after = { ...target, conditions: target.conditions.filter(c => c !== m.condition) };
      if (at >= 0) changed[at] = after;
      else changed.push(after);
      if (!target.hidden) freed.push(target.name);
    }
    log.push({
      kind: 'spell_ended',
      payload: { casterId: e.caster.hidden ? null : e.caster.id, caster: publicName(e.caster), spell: e.name, freed },
      visibility: e.caster.hidden ? 'dm' : 'public',
    });
  }
  return {
    change: { ...change, combatants: changed, patch: { ...(change.patch ?? {}), marks: kept }, log },
    // the sheet's Concentration ends too, unless a new spell took its place (cast_spell set that already)
    broken: ended.map(e => e.caster).filter(c => c.kind === 'character' && c.characterId && !c.concentration?.spellId),
  };
}

async function commit(ctx: Ctx, original: Change): Promise<Response> {
  const { combat, combatants } = ctx.loaded;
  const { change, broken } = endSpellEffects(ctx, original);
  const changed = change.combatants ?? [];
  const before: Snapshot | null =
    change.undoable === false
      ? null
      : {
          combat: snapshotOf(combat),
          combatants: combatants.filter(c => changed.some(x => x.id === c.id) || (change.remove ?? []).includes(c.id)),
          added: changed.filter(x => !combatants.some(c => c.id === x.id)).map(x => x.id),
        };
  const outcome = await ctx.deps.commit({
    combatId: combat.id,
    campaignId: combat.campaignId,
    actor: ctx.userId,
    key: ctx.key,
    action: ctx.action,
    expectedVersion: combat.version,
    create: null,
    patch: change.patch ?? {},
    combatants: changed,
    remove: change.remove ?? [],
    secrets: change.secrets ?? [],
    log: change.log,
    result: change.result,
    before,
    undoOf: change.undoOf ?? null,
  });
  if (outcome.status === 'ok') {
    for (const c of broken) await ctx.deps.breakConcentration(ctx.token, c.characterId!).catch(() => undefined);
  }
  return answer(outcome);
}

function answer(outcome: CommitOutcome): Response {
  switch (outcome.status) {
    case 'ok':
      return json(200, { version: outcome.version, result: outcome.result });
    case 'duplicate':
      return json(200, { version: outcome.version, result: outcome.result, replayed: true });
    case 'conflict':
      return json(409, { error: 'The combat changed: refresh and try again', version: outcome.version ?? null });
    case 'missing':
      return json(404, { error: 'No such combat in this campaign' });
  }
}

async function roll(
  ctx: Ctx,
  args: {
    who: CombatantRecord;
    kind: RollD20NoTarget['p_kind'];
    label: string;
    bonus: number;
    target: number | null;
    mode: RollMode;
  },
): Promise<RollRow> {
  const { who } = args;
  if (who.kind !== 'character' && !ctx.isDm) {
    // a monster's save forced by a player's attack (Topple): the players' roll feed would show the monster's bonus,
    // and only a DM may hide a roll, so the server rolls it itself and logs it for the DM only
    const dice = args.mode === 'normal' ? [ctx.deps.randomInt(20)] : [ctx.deps.randomInt(20), ctx.deps.randomInt(20)];
    const kept =
      args.mode === 'advantage' ? Math.max(...dice) : args.mode === 'disadvantage' ? Math.min(...dice) : dice[0];
    return { id: null, dice, kept, total: kept + args.bonus };
  }
  // the roll is the character's when the caller may roll for it; otherwise (a monster, or a save someone else forced)
  // it is the campaign's, and a monster's numbers stay out of the players' feed
  const linked = who.kind === 'character' && controls(ctx, who) ? who.characterId : null;
  const { data, error } = await ctx.deps.rollD20({
    p_actor: ctx.userId,
    p_campaign: ctx.loaded.combat.campaignId,
    p_character: linked,
    p_kind: args.kind,
    // P5-6: a hidden combatant's name stays out of the players' roll feed, and the DM's rolls for it are hidden
    p_label: (who.hidden ? args.label.replaceAll(who.name, publicName(who)) : args.label).slice(0, 80),
    p_bonus: Math.max(-20, Math.min(40, args.bonus)),
    p_target: args.target,
    p_mode: args.mode,
    p_hidden: (who.kind !== 'character' || who.hidden) && ctx.isDm,
    p_breakdown: [{ label: 'Bonus', value: Math.max(-20, Math.min(40, args.bonus)) }],
  });
  if (error) throw new HttpError(ROLL_ERRORS[error.code ?? ''] ?? 500, error.message);
  const row = data as { id: string; dice: number[]; kept: number; total: number };
  return { id: row.id, dice: row.dice, kept: row.kept, total: row.total };
}

const publicName = (c: CombatantRecord) => (c.hidden ? 'Someone' : c.name);

// HEALTH ----------------------------------------------------------------------------------------------------------

const healthOf = (c: CombatantRecord, block: MonsterBlock | null): Health => ({
  hp: c.hpCurrent,
  max: c.hpMax,
  temp: c.hpTemp,
  resistances: defences(block?.damageResistances),
  vulnerabilities: defences(block?.damageVulnerabilities),
  immunities: defences(block?.damageImmunities),
});

/** Applies health events (conditions, death) and what follows from them (Concentration, defeat). */
function afterHealth(
  c: CombatantRecord,
  health: Health,
  death: DeathState,
  events: readonly HealthEvent[],
  concentrationDc: number | null,
): CombatantRecord {
  let conditions = [...c.conditions];
  for (const e of events) {
    if (e.kind === 'condition_added' && !conditions.includes(e.condition)) conditions.push(e.condition);
    if (e.kind === 'condition_removed') conditions = conditions.filter(x => x !== e.condition);
  }
  if (
    events.some(e => e.kind === 'condition_removed' && e.condition === 'unconscious') &&
    !conditions.includes('prone')
  ) {
    conditions.push('prone');
  }
  const dead = death.status === 'dead';
  let concentration = c.concentration;
  if (concentration?.spellId) {
    const after = concentrationAfterConditions({ spellId: concentration.spellId }, { conditions, dead });
    concentration = after.ended
      ? null
      : concentrationDc !== null
        ? { spellId: concentration.spellId, pendingDc: Math.max(concentrationDc, concentration.pendingDc ?? 0) }
        : concentration;
  }
  return {
    ...c,
    hpCurrent: health.hp,
    hpTemp: health.temp,
    conditions,
    deathSaves: c.kind === 'character' || c.deathSaves ? death : null,
    defeated: c.defeated || dead,
    concentration,
  };
}

/** Damage to a combatant; sourceId is who dealt it (null for the DM's), counted in the target's tally (P5-10). */
function damage(
  c: CombatantRecord,
  block: MonsterBlock | null,
  parts: DamagePart[],
  critical: boolean,
  sourceId: string | null = null,
) {
  const r = applyDamage(healthOf(c, block), parts, {
    critical,
    usesDeathSaves: c.kind === 'character',
    death: deathOf(c),
  });
  const record = afterHealth(c, r.health, r.death, r.events, r.concentrationDc);
  return {
    record: { ...record, resources: { ...record.resources, tally: addDamage(c.resources.tally, sourceId, r.total) } },
    result: r,
  };
}

// ACTIONS -------------------------------------------------------------------------------------------------------

async function addCombatants(ctx: Ctx): Promise<Response> {
  if (ctx.loaded.combat.status === 'ended') throw new HttpError(409, 'The combat has ended');
  const list = ctx.body.combatants;
  if (!Array.isArray(list) || list.length === 0 || list.length > 40) {
    throw new HttpError(400, 'combatants must list 1 to 40 entries');
  }
  const added: CombatantRecord[] = [];
  const secrets: CommitArgs['secrets'] = [];
  const names = new Map<string, number>();
  for (const c of ctx.loaded.combatants)
    names.set(c.name.replace(/ \d+$/, ''), (names.get(c.name.replace(/ \d+$/, '')) ?? 0) + 1);
  for (const raw of list) {
    const b = (raw ?? {}) as Body;
    const x = b.x === undefined || b.x === null ? null : int(b, 'x', -1000, 1000);
    const y = b.y === undefined || b.y === null ? null : int(b, 'y', -1000, 1000);
    const base = {
      id: ctx.deps.newId(),
      initiative: null,
      initiativeOrder: null,
      x,
      y,
      concentration: null,
      removed: false,
      defeated: false,
    };
    const fresh = outOfTurnResources({ speed: 30 });
    if (b.characterId !== undefined) {
      const characterId = id(b, 'characterId')!;
      if (
        ctx.loaded.combatants.some(c => c.characterId === characterId && !c.removed) ||
        added.some(c => c.characterId === characterId)
      ) {
        throw new HttpError(409, 'That character is already in this combat');
      }
      const stub = { kind: 'character', characterId, name: 'Character', conditions: [] } as unknown as CombatantRecord;
      const cc = await characterContext(stub, ctx.deps, ctx.loaded.combat.campaignId);
      const sheet = sheetOf(cc.record);
      added.push({
        ...base,
        kind: 'character',
        characterId,
        monsterRef: null,
        name: cc.record.name,
        side: 'party',
        size: lowerSize(sheet.size),
        initBonus: cc.computed.initiative.bonus,
        dexScore: cc.computed.abilities.dex.score,
        hpCurrent: Math.min(cc.computed.hp.current, cc.computed.hp.max),
        hpMax: cc.computed.hp.max,
        hpTemp: cc.computed.hp.temp ?? 0,
        ac: cc.computed.armorClass.value,
        speed: cc.computed.speed.value,
        conditions: cc.record.conditions.filter(isCondition),
        deathSaves: { status: cc.computed.hp.current > 0 ? 'up' : 'stable', successes: 0, failures: 0 },
        resources: keepExtras({}, { ...fresh, speedFt: cc.computed.speed.value }),
        // P5-5: the builder may hide a character too (one who has not been seen yet)
        hidden: b.hidden === true,
        ownerId: cc.record.ownerId,
      });
      continue;
    }
    const ref = text(b, 'monsterRef', 140)!;
    if (!/^(srd:[a-z0-9-]+|custom:[0-9a-f-]{36})$/i.test(ref))
      throw new HttpError(400, 'monsterRef must be srd:<id> or custom:<id>');
    const block = await ctx.deps.loadMonster(ref, ctx.loaded.combat.campaignId);
    if (!block) throw new HttpError(404, `No monster ${ref}`);
    const plain = text(b, 'name', 60, false) ?? block.name;
    const n = (names.get(plain) ?? 0) + 1;
    names.set(plain, n);
    const side = b.side === 'party' || b.side === 'neutral' ? b.side : 'enemy';
    added.push({
      ...base,
      kind: b.kind === 'npc' ? 'npc' : 'monster',
      characterId: null,
      monsterRef: ref,
      name: n > 1 ? `${plain} ${n}` : plain,
      side,
      size: lowerSize(block.size?.[0]),
      initBonus: block.initiative?.bonus ?? abilityModifier(block.abilityScores.dex),
      dexScore: block.abilityScores.dex,
      hpCurrent: block.hitPoints,
      hpMax: block.hitPoints,
      hpTemp: 0,
      ac: block.armourClass,
      speed: block.speeds?.walk ?? 30,
      conditions: [],
      deathSaves: null,
      resources: keepExtras({}, { ...fresh, speedFt: block.speeds?.walk ?? 30 }),
      hidden: b.hidden === true,
      ownerId: null,
    });
    secrets.push({ combatant_id: added[added.length - 1].id, stat_block: block, notes: '' });
  }
  return await commit(ctx, {
    combatants: added,
    secrets,
    log: [
      {
        kind: 'combatants_added',
        payload: { names: added.filter(c => !c.hidden).map(c => c.name) },
        visibility: 'public',
      },
      {
        kind: 'combatants_added',
        payload: { ids: added.map(c => c.id), names: added.map(c => c.name) },
        visibility: 'dm',
      },
    ],
    result: { added: added.map(c => ({ id: c.id, name: c.name })) },
  });
}

async function removeCombatant(ctx: Ctx): Promise<Response> {
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  if (c.removed) throw new HttpError(409, `${c.name} is already out of the combat`);
  return await commit(ctx, {
    combatants: [{ ...c, removed: true }],
    log: [
      {
        kind: 'combatant_removed',
        payload: { combatantId: c.id, name: publicName(c) },
        visibility: c.hidden ? 'dm' : 'public',
      },
    ],
    result: { removed: c.id },
  });
}

/** Ranks again after a change of Initiative mid-combat, keeping the same combatant's turn. */
function reorder(combat: CombatRecord, list: CombatantRecord[], blocks: LoadedCombat['statBlocks']): CombatPatch {
  const manual = [...list]
    .sort((a, b) => (a.initiativeOrder ?? 1e9) - (b.initiativeOrder ?? 1e9))
    .filter(c => c.initiativeOrder !== null)
    .map(c => c.id);
  const order = sortInitiative(
    list.filter(c => c.initiative !== null).map(c => toEngine(c, blocks[c.id])),
    manual,
  ).map(c => c.id);
  const cur = currentId(combat);
  const turnIndex = cur ? Math.max(0, order.indexOf(cur)) : combat.turnIndex;
  return { turn_order: order, turn_index: turnIndex };
}

async function rollInitiative(ctx: Ctx): Promise<Response> {
  if (ctx.loaded.combat.status === 'ended') throw new HttpError(409, 'The combat has ended');
  const asked = ids(ctx.body, 'combatantIds');
  const surprised = new Set(ids(ctx.body, 'surprised') ?? []);
  if (surprised.size && !ctx.isDm) throw new HttpError(403, 'Only the DM decides who is surprised');
  const pool = asked
    ? asked.map(x => combatantOf(ctx, x))
    : ctx.loaded.combatants.filter(c => !c.removed && c.initiative === null && controls(ctx, c));
  if (pool.length === 0) throw new HttpError(409, 'Nobody is waiting to roll Initiative');
  for (const c of pool) if (!controls(ctx, c)) throw new HttpError(403, `You do not control ${c.name}`);
  const updated: CombatantRecord[] = [];
  const log: LogEntry[] = [];
  for (const c of pool) {
    const sources = conditionEffects(
      { conditions: c.conditions, exhaustion: 0 },
      { role: 'self', kind: 'check', ability: 'dex', initiative: true },
    );
    const mode = initiativeMode(surprised.has(c.id), sources).mode;
    const r = await roll(ctx, {
      who: c,
      kind: 'initiative',
      label: `Initiative: ${c.name}`,
      bonus: c.initBonus,
      target: null,
      mode,
    });
    updated.push({ ...c, initiative: r.total });
    log.push({
      kind: 'initiative',
      payload: { combatantId: c.id, name: publicName(c), total: r.total },
      visibility: c.hidden ? 'dm' : 'public',
      roll_id: r.id,
    });
  }
  const all = ctx.loaded.combatants.map(c => updated.find(u => u.id === c.id) ?? c).filter(c => !c.removed);
  const patch = ctx.loaded.combat.status === 'active' ? reorder(ctx.loaded.combat, all, ctx.loaded.statBlocks) : {};
  return await commit(ctx, {
    patch,
    combatants: updated,
    log,
    result: { initiative: updated.map(c => ({ id: c.id, total: c.initiative })) },
  });
}

async function start(ctx: Ctx): Promise<Response> {
  const { combat, combatants, statBlocks } = ctx.loaded;
  if (combat.status !== 'setup') throw new HttpError(409, 'The combat has already started');
  const playing = combatants.filter(c => !c.removed);
  const missing = playing.filter(c => c.initiative === null);
  if (missing.length) throw new HttpError(409, `Roll Initiative first for ${missing.map(c => c.name).join(', ')}`);
  const manual = playing
    .filter(c => c.initiativeOrder !== null)
    .sort((a, b) => a.initiativeOrder! - b.initiativeOrder!)
    .map(c => c.id);
  let begun;
  try {
    begun = startCombat(
      playing.map(c => toEngine(c, statBlocks[c.id])),
      { manualOrder: manual },
    );
  } catch (e) {
    throw new HttpError(409, (e as Error).message);
  }
  const first = begun.state.order[begun.state.turnIndex];
  const updated = playing.map(c => {
    const r = c.id === first ? startTurnResources(c, attacksPer(c, statBlocks[c.id])) : outOfTurnResources(c);
    return { ...c, resources: keepExtras({ ...c.resources, deathSaveDone: false }, r) };
  });
  return await commit(ctx, {
    patch: {
      status: 'active',
      round: 1,
      turn_index: begun.state.turnIndex,
      turn_order: begun.state.order,
      started_at: ctx.deps.now(),
    },
    combatants: updated,
    log: [{ kind: 'combat_started', payload: { round: 1 }, visibility: 'public' }],
    result: {
      order: begun.state.order.filter(x => ctx.isDm || !combatants.find(c => c.id === x)?.hidden),
      currentId: first,
    },
  });
}

/** Marks that end at this moment of this combatant's turn; Vex's "next turn" counts one end of turn first. */
function tickMarks(marks: Mark[], at: Mark['at'], combatantId: string): { kept: Mark[]; expired: Mark[] } {
  const kept: Mark[] = [];
  const expired: Mark[] = [];
  for (const m of marks) {
    if (m.endless || m.at !== at || m.combatantId !== combatantId) kept.push(m);
    else if (m.turnsFromNow > 0) kept.push({ ...m, turnsFromNow: 0 });
    else expired.push(m);
  }
  return { kept, expired };
}

async function endTurnAndNext(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const { combat, combatants, statBlocks } = ctx.loaded;
  const cur = currentId(combat)!;
  const current = combatants.find(c => c.id === cur)!;
  if (!controls(ctx, current)) throw new HttpError(403, `Only ${current.name}'s player or the DM can end this turn`);

  const state: CombatState = {
    round: combat.round,
    turnIndex: combat.turnIndex,
    order: combat.turnOrder,
    combatants: Object.fromEntries(combatants.map(c => [c.id, toEngine(c, statBlocks[c.id])])),
  };
  let turned;
  try {
    turned = nextTurn(state);
  } catch (e) {
    throw new HttpError(409, (e as Error).message);
  }
  const nextId = turned.state.order[turned.state.turnIndex];
  // end_turn_effects: the ending turn's resources, then the marks that end now
  const ended = tickMarks(combat.marks, 'end_of_turn', cur);
  const started = tickMarks(ended.kept, 'start_of_turn', nextId);
  const marks = started.kept;
  const slowed = marks.some(m => m.kind === 'slow' && m.targetId === nextId);
  const changed: CombatantRecord[] = [];
  const endRes = endTurnResources(fullResources(current.resources));
  changed.push({ ...current, resources: keepExtras(current.resources, endRes) });
  const next = combatants.find(c => c.id === nextId)!;
  const base = changed.find(c => c.id === nextId) ?? next;
  const speed = Math.max(0, next.speed - (slowed ? 10 : 0));
  const res = startTurnResources({ speed, conditions: next.conditions }, attacksPer(next, statBlocks[nextId]));
  const nextRecord = { ...base, resources: { ...keepExtras(base.resources, res), deathSaveDone: false } };
  if (nextId === cur) changed[0] = nextRecord;
  else changed.push(nextRecord);
  const expired = [...ended.expired, ...started.expired];
  // P5-7: timed conditions that end now come off their targets (unless another timer still holds the same one)
  const conditionLog: LogEntry[] = [];
  for (const m of expired) {
    if (m.kind !== 'condition' || !m.condition) continue;
    if (marks.some(k => k.kind === 'condition' && k.targetId === m.targetId && k.condition === m.condition)) continue;
    const at = changed.findIndex(c => c.id === m.targetId);
    const t = at >= 0 ? changed[at] : combatants.find(c => c.id === m.targetId);
    if (!t || t.removed) continue;
    const updated = { ...t, conditions: t.conditions.filter(x => x !== m.condition) };
    if (at >= 0) changed[at] = updated;
    else changed.push(updated);
    conditionLog.push({
      kind: 'condition_ended',
      payload: { combatantId: t.hidden ? null : t.id, name: publicName(t), condition: m.condition },
      visibility: t.hidden ? 'dm' : 'public',
    });
  }
  // and the saves the ending turn's combatant repeats, for the DM to roll (condition_save)
  const conditionSaves = marks
    .filter(m => m.kind === 'condition' && m.save && m.targetId === cur)
    .map(m => ({
      markId: m.id,
      combatantId: cur,
      name: current.name,
      condition: m.condition,
      ability: m.save!.ability,
      dc: m.save!.dc,
    }));
  for (const due of conditionSaves) conditionLog.push({ kind: 'save_due', payload: due, visibility: 'dm' });
  return await commit(ctx, {
    patch: { round: turned.state.round, turn_index: turned.state.turnIndex, marks },
    combatants: changed,
    log: [
      {
        kind: 'turn',
        payload: { round: turned.state.round, combatantId: next.hidden ? null : nextId, name: publicName(next) },
        visibility: 'public',
      },
      ...(expired.length
        ? [
            {
              kind: 'marks_ended',
              payload: { marks: expired.map(m => ({ kind: m.kind, targetId: m.targetId })) },
              visibility: 'dm' as const,
            },
          ]
        : []),
      ...conditionLog,
    ],
    result: {
      conditionSaves: ctx.isDm || controls(ctx, current) ? conditionSaves : [],
      round: turned.state.round,
      currentId: next.hidden && !ctx.isDm ? null : nextId,
      deathSaveDue: isDying(next),
      saves: turned.events.flatMap(e => e.saves),
    },
  });
}

function pathCost(
  from: { x: number; y: number },
  path: { x: number; y: number }[],
  rule: DiagonalRule,
  squareFt: number,
): number {
  let diagonals = 0;
  let feet = 0;
  let at = from;
  for (const step of path) {
    const dx = Math.abs(step.x - at.x);
    const dy = Math.abs(step.y - at.y);
    if (dx > 1 || dy > 1 || (dx === 0 && dy === 0))
      throw new HttpError(400, 'Each step of the path must be to a neighbouring square');
    if (dx && dy) {
      diagonals += 1;
      feet +=
        rule === 'alternating' && diagonals % 2 === 0
          ? 2 * squareFt
          : rule === 'euclidean'
            ? Math.SQRT2 * squareFt
            : squareFt;
    } else feet += squareFt;
    at = step;
  }
  return rule === 'euclidean' ? Math.round(feet) : feet;
}

/** P5-8: the others on the grid, as movement and cover see them (defeated creatures still fill their space). */
function gridCreatures(ctx: Ctx, exceptId: string): GridCreature[] {
  return ctx.loaded.combatants
    .filter(c => c.id !== exceptId && !c.removed && c.x !== null && c.y !== null)
    .map(c => ({
      id: c.id,
      position: { x: c.x!, y: c.y! },
      size: c.size,
      side: c.side,
      incapacitated: c.defeated || cannotAct(c.conditions),
    }));
}

/** P5-8: the cover between two combatants on the map, from the obstacles and the creatures in the way. */
function mapCover(ctx: Ctx, from: CombatantRecord, to: CombatantRecord): CoverLevel {
  if (from.x === null || from.y === null || to.x === null || to.y === null) return 'none';
  const { grid } = ctx.loaded.combat;
  return gridCover(
    { id: from.id, position: { x: from.x, y: from.y }, size: from.size },
    { id: to.id, position: { x: to.x, y: to.y }, size: to.size },
    ctx.loaded.features ?? [],
    gridCreatures(ctx, from.id),
    { squareFt: grid.squareFt, pxPerSquare: grid.pxPerSquare },
  );
}

async function move(ctx: Ctx): Promise<Response> {
  const forced = ctx.body.forced === true;
  if (forced && !ctx.isDm) throw new HttpError(403, 'Only the DM can move a creature by force');
  const who = forced
    ? combatantOf(ctx, id(ctx.body, 'combatantId')!)
    : currentControlled(ctx, id(ctx.body, 'combatantId', false));
  if (forced) requireActive(ctx);
  const raw = ctx.body.path;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60)
    throw new HttpError(400, 'path must list 1 to 60 squares');
  const path = raw.map(p => {
    const b = (p ?? {}) as Body;
    return { x: int(b, 'x', -1000, 1000), y: int(b, 'y', -1000, 1000) };
  });
  if (who.x === null || who.y === null) throw new HttpError(409, `${who.name} is not on the map`);
  const { grid, settings } = ctx.loaded.combat;
  // a creature moved by force goes where it is put (one square at a time); its own move is priced and checked
  let feet = pathCost({ x: who.x, y: who.y }, path, settings.diagonalRule, grid.squareFt);
  if (!forced) {
    const cost = movementCost({ x: who.x, y: who.y }, path, {
      grid: { squareFt: grid.squareFt, pxPerSquare: grid.pxPerSquare },
      rule: settings.diagonalRule,
      features: ctx.loaded.features ?? [],
      mover: { id: who.id, size: who.size, side: who.side },
      others: gridCreatures(ctx, who.id),
    });
    if (!cost.ok) throw new HttpError(409, cost.error);
    feet = cost.feet;
  }
  let resources = who.resources;
  if (!forced) {
    const spent = spendMovement(fullResources(who.resources), feet);
    if (!spent.ok) throw new HttpError(409, spent.error!);
    resources = keepExtras(who.resources, spent.resources);
  }
  // who could make an Opportunity Attack on the way (the DM confirms each with attack { reaction: true })
  const engine = ctx.loaded.combatants.map(c => toEngine(c, ctx.loaded.statBlocks[c.id]));
  const reactionsLeft = Object.fromEntries(
    ctx.loaded.combatants.map(c => [c.id, fullResources(c.resources).reactions]),
  );
  const candidates = new Map<string, CombatantRecord>();
  let at = { x: who.x, y: who.y };
  for (const step of path) {
    const moved = engine.map(c => (c.id === who.id ? { ...c, position: at } : c));
    for (const c of provokesOpportunityAttacks(
      who.id,
      at,
      step,
      moved,
      { squareFt: grid.squareFt },
      {
        how: forced ? 'forced' : 'move',
        disengaged: !!fullResources(who.resources).flags.disengaged,
        reactionsLeft,
      },
    )) {
      candidates.set(
        c.id,
        ctx.loaded.combatants.find(x => x.id === c.id)!,
      );
    }
    at = step;
  }
  const end = path[path.length - 1];
  const visible = [...candidates.values()].filter(c => ctx.isDm || !c.hidden);
  const response = await commit(ctx, {
    combatants: [{ ...who, x: end.x, y: end.y, resources }],
    log: [
      {
        kind: forced ? 'pushed' : 'moved',
        payload: { combatantId: who.id, name: publicName(who), to: end, feet },
        visibility: who.hidden ? 'dm' : 'public',
      },
      // P5-7: the DM's screen offers each Opportunity Attack to confirm (attack { reaction: true })
      ...(candidates.size
        ? [
            {
              kind: 'opportunity',
              payload: {
                moverId: who.id,
                mover: who.name,
                attackers: [...candidates.values()].map(c => ({ combatantId: c.id, name: c.name })),
              },
              visibility: 'dm' as const,
            },
          ]
        : []),
    ],
    result: {
      feet,
      movementRemainingFt: fullResources(resources).movementRemainingFt,
      opportunityAttacks: visible.map(c => ({ combatantId: c.id, name: c.name })),
    },
  });
  if (response.status === 200) await trapsOnPath(ctx, who, path);
  return response;
}

/**
 * P6-11: after a move on a map, each square the creature passed through (its centre, in image pixels) is checked for
 * traps set off by entering; each asks the DM. A failure here never undoes the move: it is reported in the logs.
 */
async function trapsOnPath(ctx: Ctx, who: CombatantRecord, path: readonly { x: number; y: number }[]) {
  const { mapId, grid } = ctx.loaded.combat;
  if (!mapId || !ctx.deps.trapCheckPoints) return;
  const span = footprint({ x: 0, y: 0 }, who.size).reduce((n, f) => Math.max(n, f.x + 1), 1);
  const points = path.map(p => ({ x: (p.x + span / 2) * grid.pxPerSquare, y: (p.y + span / 2) * grid.pxPerSquare }));
  try {
    await ctx.deps.trapCheckPoints({
      actor: ctx.userId,
      mapId,
      points,
      characterId: who.kind === 'character' ? who.characterId : null,
      who: publicName(who),
    });
  } catch (e) {
    reportError(ctx.deps.log, 'trap check after a move failed', e);
  }
}

const CHOICES = {
  dash: 'Dash',
  disengage: 'Disengage',
  dodge: 'Dodge',
  help: 'Help',
  hide: 'Hide',
  ready: 'Ready',
  other: 'feature',
} as const;

async function doAction(ctx: Ctx): Promise<Response> {
  const who = currentControlled(ctx, id(ctx.body, 'combatantId', false));
  const choice = ctx.body.choice as keyof typeof CHOICES;
  if (!(choice in CHOICES)) throw new HttpError(400, `choice must be one of ${Object.keys(CHOICES).join(', ')}`);
  const res = fullResources(who.resources);
  let spent;
  if (choice === 'help') {
    const h = (ctx.body.help ?? {}) as Body;
    const help =
      h.kind === 'attack'
        ? { kind: 'attack' as const, enemyId: combatantOf(ctx, id(h, 'enemyId')!).id }
        : {
            kind: 'check' as const,
            allyId: combatantOf(ctx, id(h, 'allyId')!).id,
            skillOrTool: text(h, 'skillOrTool', 60)!,
          };
    spent = takeAction(res, { name: 'Help', help });
  } else if (choice === 'ready') {
    const r = (ctx.body.ready ?? {}) as Body;
    spent = takeAction(res, {
      name: 'Ready',
      ready: { trigger: text(r, 'trigger', 200)!, response: text(r, 'response', 200)! },
    });
  } else if (choice === 'other') {
    spent = takeAction(res, { name: 'feature', label: text(ctx.body, 'label', 60)! });
  } else {
    spent = takeAction(res, { name: CHOICES[choice] as 'Dash' | 'Disengage' | 'Dodge' | 'Hide' });
  }
  if (!spent.ok) throw new HttpError(409, spent.error!);
  let updated: CombatantRecord = { ...who, resources: keepExtras(who.resources, spent.resources) };
  const log: LogEntry[] = [];
  const spell = choice === 'other' ? text(ctx.body, 'concentrationSpell', 80, false) : null;
  if (spell) {
    // casting a Concentration spell ends the one held before (SRD 5.2.1, Concentration)
    updated = { ...updated, concentration: { spellId: spell, pendingDc: null } };
    log.push({
      kind: 'concentration_started',
      payload: { combatantId: who.id, name: publicName(who), spell, ended: who.concentration?.spellId ?? null },
      visibility: who.hidden ? 'dm' : 'public',
    });
  }
  let hidden: { success: boolean; total: number } | null = null;
  if (choice === 'hide') {
    // SRD 5.2.1 Hide: a DC 15 Dexterity (Stealth) check; on a success, hidden until it attacks (and more)
    let bonus: number;
    if (who.kind === 'character') {
      const cc = await characterContext(who, ctx.deps, ctx.loaded.combat.campaignId);
      bonus = cc.computed.skills.find(s => s.key === 'stealth')?.bonus ?? 0;
    } else {
      const block = ctx.loaded.statBlocks[who.id];
      bonus =
        block?.skills?.find(s => s.name.toLowerCase() === 'stealth')?.bonus ??
        abilityModifier(block?.abilityScores?.dex ?? 10);
    }
    const r = await roll(ctx, { who, kind: 'check', label: `Hide: ${who.name}`, bonus, target: 15, mode: 'normal' });
    hidden = { success: r.total >= 15, total: r.total };
    updated = { ...updated, resources: { ...updated.resources, hiding: hidden.success ? { total: r.total } : null } };
    log.push({
      kind: 'hide',
      payload: { combatantId: who.id, total: r.total, success: hidden.success },
      visibility: 'dm',
      roll_id: r.id,
    });
  }
  log.unshift({
    kind: 'action',
    payload: { combatantId: who.id, name: publicName(who), choice },
    visibility: who.hidden ? 'dm' : 'public',
  });
  return await commit(ctx, {
    combatants: [updated],
    log,
    result: { choice, resources: updated.resources, ...(hidden ? { hide: hidden } : {}) },
  });
}

/** P6-10: a combatant's senses: a monster's stat block, or a character's sheet (or, for older sheets, its species). */
async function sensesOf(ctx: Ctx, c: CombatantRecord, known: CharacterContext | null): Promise<Senses> {
  if (c.kind !== 'character') return parseSenses(ctx.loaded.statBlocks[c.id]?.senses ?? []);
  const record = known?.record ?? (c.characterId ? await ctx.deps.loadCharacter(c.characterId) : null);
  const sheet = (record?.sheet ?? {}) as { senses?: Senses; species?: string };
  if (sheet.senses && typeof sheet.senses === 'object') return sheet.senses;
  return sheet.species && ctx.deps.speciesSenses ? await ctx.deps.speciesSenses(sheet.species) : {};
}

/**
 * P6-10: whether each side of an attack can see the other, from the light where each stands and their senses. The
 * light is measured from the middle of each creature's space, in the map image's pixels.
 */
async function attackVision(
  ctx: Ctx,
  attacker: CombatantRecord,
  target: CombatantRecord,
  distanceFt: number,
  attackerCtx: CharacterContext | null,
) {
  const light = ctx.loaded.light;
  if (!light || attacker.x === null || attacker.y === null || target.x === null || target.y === null) return null;
  const { grid, campaignId } = ctx.loaded.combat;
  const ambient = ambientAt(light.ambient, light.ambient === 'auto' ? await ctx.deps.gameSeconds(campaignId) : 0);
  if (ambient === 'bright' && light.lights.length === 0) return null;
  const middle = (c: CombatantRecord) => {
    const span = footprint({ x: 0, y: 0 }, c.size).reduce((n, f) => Math.max(n, f.x + 1), 1);
    return { x: (c.x! + span / 2) * grid.pxPerSquare, y: (c.y! + span / 2) * grid.pxPerSquare };
  };
  const ftPerPx = grid.squareFt / grid.pxPerSquare;
  const [attackerSenses, targetSenses] = await Promise.all([
    sensesOf(ctx, attacker, attackerCtx),
    sensesOf(ctx, target, null),
  ]);
  return {
    attackerSees: canSee({
      senses: attackerSenses,
      distanceFt,
      light: lightLevelAt(middle(target), light.lights, ambient, ftPerPx),
    }),
    targetSees: canSee({
      senses: targetSenses,
      distanceFt,
      light: lightLevelAt(middle(attacker), light.lights, ambient, ftPerPx),
    }),
  };
}

/** Everything an attack needs from the database and the engine, before any dice. */
async function attackInput(
  ctx: Ctx,
  attacker: CombatantRecord,
  target: CombatantRecord,
  weaponId: string,
  /** P5-9: an attack spell brings its own profile. */
  spellProfile?: (attackerCtx: CharacterContext | null, distanceFt: number) => AttackProfile,
) {
  const { combat, combatants, statBlocks } = ctx.loaded;
  const position = (c: CombatantRecord) => (c.x === null || c.y === null ? null : { x: c.x, y: c.y });
  const a = position(attacker);
  const t = position(target);
  // off the map, everyone is taken to be within reach
  const distanceFt =
    a && t ? distanceBetween(a, attacker.size, t, target.size, combat.settings.diagonalRule, combat.grid.squareFt) : 5;
  const attackerCtx =
    attacker.kind === 'character' ? await characterContext(attacker, ctx.deps, combat.campaignId) : null;
  const block = statBlocks[attacker.id] ?? null;
  let profile: AttackProfile | null;
  if (spellProfile) profile = spellProfile(attackerCtx, distanceFt);
  else if (attackerCtx) profile = characterAttack(attackerCtx, weaponId, distanceFt);
  else if (weaponId === 'unarmed') profile = unarmedStrike(abilityModifier(block?.abilityScores?.str ?? 10), 2);
  else profile = block ? monsterAttack(block, weaponId, distanceFt) : null;
  if (!profile) throw new HttpError(404, `${attacker.name} has no attack called ${weaponId}`);

  const hostileWithin5ft =
    !!a &&
    combatants.some(
      c =>
        c.id !== attacker.id &&
        c.side !== attacker.side &&
        !c.removed &&
        !c.defeated &&
        !cannotAct(c.conditions) &&
        c.x !== null &&
        c.y !== null &&
        distanceBetween({ x: c.x, y: c.y }, c.size, a, attacker.size) <= 5,
    );
  const vision = await attackVision(ctx, attacker, target, distanceFt, attackerCtx);
  const marks = combat.marks;
  const helper = combatants.find(c => {
    const h = fullResources(c.resources).flags.helping;
    return c.id !== attacker.id && c.side === attacker.side && h?.kind === 'attack' && h.enemyId === target.id;
  });
  const coverRaw = ctx.body.cover;
  const given: CoverLevel =
    ctx.isDm && (coverRaw === 'half' || coverRaw === 'three_quarters' || coverRaw === 'total') ? coverRaw : 'none';
  // P5-8: the map's obstacles and the creatures in the way; the DM's word can only add to it
  const cover = strongerCover(given, mapCover(ctx, attacker, target));
  const pb = attackerCtx ? attackerCtx.computed.proficiencyBonus : 2;
  const input: AttackInput = {
    attacker: {
      id: attacker.id,
      conditions: attacker.conditions,
      exhaustion: attackerCtx?.record.exhaustion ?? 0,
      proficiencyBonus: pb,
      masteries: attackerCtx?.masteries ?? [],
      hidden: !!attacker.resources.hiding,
      sapped: marks.some(m => m.kind === 'sap' && m.targetId === attacker.id),
      vexing: marks.filter(m => m.kind === 'vex' && m.sourceId === attacker.id).map(m => m.targetId),
    },
    target: {
      id: target.id,
      ac: target.ac,
      size: target.size,
      conditions: target.conditions,
      dodging: isDodging(fullResources(target.resources), target),
      helped: !!helper,
      canSeeAttacker: !attacker.resources.hiding,
    },
    attack: profile,
    distanceFt,
    hostileWithin5ft,
    cover,
    ...(vision ? { vision } : {}),
  };
  return { input, distanceFt, profile, helper: helper ?? null, attackerCtx };
}

async function previewAttack(ctx: Ctx): Promise<Response> {
  const attacker = combatantOf(ctx, id(ctx.body, 'attackerId')!);
  const target = combatantOf(ctx, id(ctx.body, 'targetId')!);
  if (!controls(ctx, attacker)) throw new HttpError(403, `You do not control ${attacker.name}`);
  const weaponId = text(ctx.body, 'weaponId', 80)!;
  const { input, distanceFt, profile } = await attackInput(ctx, attacker, target, weaponId);
  const p = attackPreview(input);
  // a player sees a monster's odds only when the DM allows it, and never its armour class directly
  const masked = !ctx.isDm && target.kind !== 'character' && !ctx.loaded.combat.settings.showMonsterOdds;
  return json(200, {
    // P5-6: the screen's tooltip names the weapon and its bonus, which the attacker's controller knows anyway
    weapon: profile.name,
    bonus: p.bonus,
    allowed: p.allowed,
    refusal: p.refusal,
    mode: p.mode,
    band: p.band,
    cover: p.cover,
    distanceFt,
    notes: p.notes,
    ...(masked ? { chance: null, critChance: null } : { chance: p.chance, critChance: p.critChance }),
    ...(ctx.isDm ? { needed: p.needed, targetAc: target.ac + p.coverBonus } : {}),
  });
}

async function attack(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const reaction = ctx.body.reaction === true;
  const cur = currentId(ctx.loaded.combat);
  const attacker = combatantOf(ctx, id(ctx.body, 'attackerId', false) ?? cur ?? '');
  if (!controls(ctx, attacker)) throw new HttpError(403, `You do not control ${attacker.name}`);
  if (!reaction && attacker.id !== cur) throw new HttpError(409, `It is not ${attacker.name}'s turn`);
  if (attacker.defeated || attacker.removed) throw new HttpError(409, `${attacker.name} is out of the fight`);
  const target = combatantOf(ctx, id(ctx.body, 'targetId')!);
  if (target.id === attacker.id) throw new HttpError(400, 'Choose another target');
  const weaponId = text(ctx.body, 'weaponId', 80)!;
  // P5-7: the DM may keep an attack to themselves (logged for the DM only)
  const secret = ctx.isDm && ctx.body.hidden === true;

  // the action economy first: an Opportunity Attack takes the Reaction; otherwise one attack of the Attack action
  let res = fullResources(attacker.resources);
  if (reaction) {
    const r = takeReaction(res);
    if (!r.ok) throw new HttpError(409, r.error!);
    res = r.resources;
  } else {
    if (res.attacksRemaining < 1) {
      const taken = takeAction(res, { name: 'Attack' });
      if (!taken.ok) throw new HttpError(409, taken.error!);
      res = taken.resources;
    }
    const s = spendAttack(res);
    if (!s.ok) throw new HttpError(409, s.error!);
    res = s.resources;
  }

  const { input, profile, helper } = await attackInput(ctx, attacker, target, weaponId);
  if (reaction && profile.kind !== 'melee') throw new HttpError(409, 'An Opportunity Attack is a melee attack');
  const setup = attackSetup(input);
  if (!setup.allowed) throw new HttpError(409, setup.refusal ?? 'That attack cannot be made');
  const r = await roll(ctx, {
    who: attacker,
    kind: 'attack',
    label: `${attacker.name}: ${profile.name}`,
    bonus: setup.bonus,
    target: null,
    mode: setup.mode.mode,
  });
  const d20 = setup.mode.mode === 'normal' ? [r.dice[0]] : r.dice.slice(0, 2);
  // hit or miss first (the damage totals do not change that), then the damage dice for a hit
  const preliminary = resolveAttack(input, { d20, damage: profile.damage.map(() => 0) });
  const damageRolls = preliminary.hit
    ? damageDice(profile, preliminary.critical).map(expr => rollDice(expr, ctx.deps.randomInt))
    : undefined;
  const result = resolveAttack(input, { d20, damage: damageRolls });

  const targetBlock = ctx.loaded.statBlocks[target.id] ?? null;
  const parts: DamagePart[] = [...result.damageParts];
  if (result.mastery?.kind === 'graze' && result.mastery.damage) parts.push(result.mastery.damage);
  let targetAfter = target;
  let dealt = 0;
  if (parts.length) {
    const d = damage(target, targetBlock, parts, result.critical, attacker.id);
    targetAfter = d.record;
    dealt = d.result.total;
  }

  // what the attack changes on the attacker: it stops hiding, uses Vex and Sap, and the helper's Help is spent
  let marks = ctx.loaded.combat.marks.filter(
    m =>
      !(m.kind === 'vex' && m.sourceId === attacker.id && m.targetId === target.id) &&
      !(m.kind === 'sap' && m.targetId === attacker.id),
  );
  const extra = await masteryFollowUp(ctx, result.mastery, attacker, targetAfter, targetBlock);
  targetAfter = extra.target;
  marks = [...marks, ...extra.marks];
  const changed: CombatantRecord[] = [
    { ...attacker, resources: { ...keepExtras(attacker.resources, res), hiding: null } },
    targetAfter,
  ];
  if (helper && helper.id !== target.id) {
    const h = fullResources(helper.resources);
    changed.push({
      ...helper,
      resources: keepExtras(helper.resources, { ...h, flags: { ...h.flags, helping: null } }),
    });
  }

  const dmView = ctx.isDm;
  const publicPayload = {
    attackerId: attacker.hidden ? null : attacker.id,
    attacker: publicName(attacker),
    targetId: target.hidden ? null : target.id,
    target: publicName(target),
    weapon: profile.name,
    hit: result.hit,
    critical: result.critical,
    fumble: result.fumble,
    damage: dealt,
    down: targetAfter.hpCurrent === 0,
    ...(target.kind === 'character'
      ? { hp: targetAfter.hpCurrent }
      : { healthBand: healthBand(targetAfter.hpCurrent, targetAfter.hpMax) }),
  };
  const full = {
    ...publicPayload,
    natural: result.natural,
    // P5-11: every d20 thrown (two with advantage or disadvantage), so 3D dice can land on them
    dice: d20,
    total: result.total,
    needed: result.needed,
    mode: result.mode,
    parts,
    hpAfter: targetAfter.hpCurrent,
    mastery: result.mastery,
    masteryRolls: extra.rolls,
  };
  return await commit(ctx, {
    patch: { marks },
    combatants: changed,
    log: [
      {
        kind: 'attack',
        payload: publicPayload,
        visibility: secret || (attacker.hidden && target.hidden) ? 'dm' : 'public',
        roll_id: r.id,
      },
      { kind: 'attack_detail', payload: full, visibility: 'dm', roll_id: r.id },
    ],
    result:
      dmView || target.kind === 'character'
        ? full
        : { ...publicPayload, natural: result.natural, dice: d20, total: result.total, mastery: result.mastery },
  });
}

/** Turns a mastery outcome into marks and the save Topple asks for; the rest are offered to the player. */
async function masteryFollowUp(
  ctx: Ctx,
  outcome: MasteryOutcome | null,
  attacker: CombatantRecord,
  target: CombatantRecord,
  block: MonsterBlock | null,
): Promise<{ target: CombatantRecord; marks: Mark[]; rolls: unknown[] }> {
  if (!outcome) return { target, marks: [], rolls: [] };
  if (outcome.kind === 'sap' || outcome.kind === 'slow' || outcome.kind === 'vex') {
    return {
      target,
      marks: [
        { id: ctx.deps.newId(), kind: outcome.kind, sourceId: attacker.id, targetId: target.id, ...outcome.until },
      ],
      rolls: [],
    };
  }
  if (outcome.kind === 'topple' && !target.defeated) {
    const tCtx =
      target.kind === 'character' ? await characterContext(target, ctx.deps, ctx.loaded.combat.campaignId) : null;
    const bonus = saveBonus('con', tCtx, block);
    const auto = conditionEffects(
      { conditions: target.conditions, exhaustion: 0 },
      { role: 'self', kind: 'save', ability: 'con' },
    );
    const r = await roll(ctx, {
      who: target,
      kind: 'save',
      label: `Topple: ${target.name}`,
      bonus,
      target: outcome.save.dc,
      mode: 'normal',
    });
    const saved = !auto.autoFail && r.total >= outcome.save.dc;
    const conditions =
      saved || target.conditions.includes('prone') ? target.conditions : [...target.conditions, 'prone' as Condition];
    return { target: { ...target, conditions }, marks: [], rolls: [{ kind: 'topple', total: r.total, saved }] };
  }
  return { target, marks: [], rolls: [] };
}

/**
 * P5-12: the Unarmed Strike's grapple or shove. It spends one attack of the Attack action like any attack; the target
 * saves with the better of Strength and Dexterity, and fails automatically when its condition says so (Paralyzed,
 * Stunned, Unconscious, Petrified).
 */
async function unarmedAction(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const cur = currentId(ctx.loaded.combat);
  const attacker = combatantOf(ctx, id(ctx.body, 'attackerId', false) ?? cur ?? '');
  if (!controls(ctx, attacker)) throw new HttpError(403, `You do not control ${attacker.name}`);
  if (attacker.id !== cur) throw new HttpError(409, `It is not ${attacker.name}'s turn`);
  if (attacker.defeated || attacker.removed) throw new HttpError(409, `${attacker.name} is out of the fight`);
  const target = combatantOf(ctx, id(ctx.body, 'targetId')!);
  if (target.id === attacker.id) throw new HttpError(400, 'Choose another target');
  if (target.defeated || target.removed) throw new HttpError(409, `${target.name} is out of the fight`);
  const option = ctx.body.option;
  if (option !== 'grapple' && option !== 'shove') throw new HttpError(400, "option must be 'grapple' or 'shove'");
  const shove = ctx.body.shove === 'push' ? 'push' : 'prone';

  const { combat } = ctx.loaded;
  const distanceFt =
    attacker.x !== null && attacker.y !== null && target.x !== null && target.y !== null
      ? distanceBetween(
          { x: attacker.x, y: attacker.y },
          attacker.size,
          { x: target.x, y: target.y },
          target.size,
          combat.settings.diagonalRule,
          combat.grid.squareFt,
        )
      : 5;
  const allowed = (option === 'grapple' ? canGrapple : canShove)({
    attackerSize: attacker.size,
    targetSize: target.size,
    distanceFt,
  });
  if (!allowed.ok) throw new HttpError(409, allowed.reason ?? 'That cannot be done');

  let res = fullResources(attacker.resources);
  if (res.attacksRemaining < 1) {
    const taken = takeAction(res, { name: 'Attack' });
    if (!taken.ok) throw new HttpError(409, taken.error!);
    res = taken.resources;
  }
  const spent = spendAttack(res);
  if (!spent.ok) throw new HttpError(409, spent.error!);
  res = spent.resources;

  const aCtx = attacker.kind === 'character' ? await characterContext(attacker, ctx.deps, combat.campaignId) : null;
  const block = ctx.loaded.statBlocks[attacker.id] ?? null;
  const strMod = aCtx ? aCtx.computed.abilities.str.modifier : abilityModifier(block?.abilityScores?.str ?? 10);
  const dc = unarmedSaveDc(strMod, aCtx ? aCtx.computed.proficiencyBonus : 2);
  // the target picks: the better of its Strength and Dexterity saves
  const tCtx = target.kind === 'character' ? await characterContext(target, ctx.deps, combat.campaignId) : null;
  const tBlock = ctx.loaded.statBlocks[target.id] ?? null;
  const ability: Ability = saveBonus('dex', tCtx, tBlock) > saveBonus('str', tCtx, tBlock) ? 'dex' : 'str';
  const words = option === 'grapple' ? 'Grapple' : 'Shove';
  const save = await targetSave(ctx, target, ability, dc, `${words}: ${target.name}`);

  let after = target;
  let outcome: string;
  if (option === 'grapple') {
    const g = resolveGrapple(dc, save.saved ? dc : dc - 1);
    outcome = g.grappled ? 'grappled' : 'escaped';
    if (g.grappled && !target.conditions.includes('grappled'))
      after = { ...target, conditions: [...target.conditions, 'grappled'] };
  } else {
    const sh = resolveShove(dc, save.saved ? dc : dc - 1, shove);
    outcome = !sh.succeeded ? 'resisted' : shove === 'prone' ? 'prone' : 'pushed';
    if (sh.condition && !target.conditions.includes('prone'))
      after = { ...target, conditions: [...target.conditions, 'prone'] };
    if (sh.pushFt && attacker.x !== null && attacker.y !== null && target.x !== null && target.y !== null) {
      const to = { x: target.x + Math.sign(target.x - attacker.x), y: target.y + Math.sign(target.y - attacker.y) };
      const taken = ctx.loaded.combatants.some(
        c => c.id !== target.id && !c.removed && !c.defeated && c.x === to.x && c.y === to.y,
      );
      if (taken) outcome = 'blocked';
      else after = { ...after, x: to.x, y: to.y };
    }
  }

  const changed: CombatantRecord[] = [
    { ...attacker, resources: { ...keepExtras(attacker.resources, res), hiding: null } },
  ];
  if (after !== target) changed.push(after);
  const payload = {
    attackerId: attacker.hidden ? null : attacker.id,
    attacker: publicName(attacker),
    targetId: target.hidden ? null : target.id,
    target: publicName(target),
    option,
    ...(option === 'shove' ? { shove } : {}),
    outcome,
  };
  return await commit(ctx, {
    combatants: changed,
    log: [
      {
        kind: 'unarmed',
        payload,
        visibility: attacker.hidden && target.hidden ? 'dm' : 'public',
        roll_id: save.rollId,
      },
      {
        kind: 'unarmed_detail',
        payload: { ...payload, dc, ability, total: save.total, saved: save.saved },
        visibility: 'dm',
        roll_id: save.rollId,
      },
    ],
    result: {
      ...payload,
      dc,
      ability,
      saved: save.saved,
      ...(ctx.isDm || target.kind === 'character' ? { total: save.total } : {}),
    },
  });
}

async function dmHealth(ctx: Ctx): Promise<Response> {
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  const block = ctx.loaded.statBlocks[c.id] ?? null;
  const parts = ctx.action === 'apply_damage' ? damageParts(ctx.body) : null;
  const amount = parts ? parts.reduce((n, p) => n + p.amount, 0) : int(ctx.body, 'amount', 0, 9999);
  let updated: CombatantRecord;
  let detail: Record<string, unknown>;
  if (parts) {
    const d = damage(c, block, parts, ctx.body.critical === true);
    updated = d.record;
    detail = {
      dealt: d.result.total,
      type: parts[0].type,
      byType: d.result.dealt,
      concentrationDc: d.result.concentrationDc,
    };
  } else if (ctx.action === 'heal') {
    const h = heal(healthOf(c, block), amount, deathOf(c));
    updated = afterHealth(c, h.health, h.death, h.events, null);
    if (c.defeated && h.death.status !== 'dead' && h.healed > 0) updated = { ...updated, defeated: false };
    detail = { healed: h.healed };
  } else {
    const keep = ctx.body.keep === 'new' || ctx.body.keep === 'current' ? ctx.body.keep : 'higher';
    const t = gainTempHp(healthOf(c, block), amount, keep);
    updated = { ...c, hpTemp: t.temp };
    detail = { temp: t.temp };
  }
  const band =
    c.kind === 'character' ? { hp: updated.hpCurrent } : { healthBand: healthBand(updated.hpCurrent, updated.hpMax) };
  return await commit(ctx, {
    combatants: [updated],
    log: [
      {
        kind: ctx.action,
        payload: { combatantId: c.id, name: publicName(c), ...band },
        visibility: c.hidden ? 'dm' : 'public',
      },
      {
        kind: `${ctx.action}_detail`,
        payload: { combatantId: c.id, amount, ...detail, hpAfter: updated.hpCurrent },
        visibility: 'dm',
      },
    ],
    result: { combatantId: c.id, hp: updated.hpCurrent, temp: updated.hpTemp, ...detail },
  });
}

async function setCondition(ctx: Ctx): Promise<Response> {
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  const condition = ctx.body.condition;
  if (!isCondition(condition)) throw new HttpError(400, `condition must be one of ${CONDITIONS.join(', ')}`);
  const adding = ctx.action === 'apply_condition';
  const conditions = adding
    ? c.conditions.includes(condition)
      ? c.conditions
      : [...c.conditions, condition]
    : c.conditions.filter(x => x !== condition);
  let updated: CombatantRecord = { ...c, conditions };
  // P5-7: a timer that ends it, a save that ends it, or both; removing the condition removes its timers
  let marks = ctx.loaded.combat.marks.filter(
    m => !(m.kind === 'condition' && m.targetId === c.id && m.condition === condition),
  );
  const timer = adding ? conditionTimer(ctx, c, condition) : null;
  if (timer) marks = [...marks, timer];
  if (c.concentration?.spellId) {
    const after = concentrationAfterConditions({ spellId: c.concentration.spellId }, { conditions });
    if (after.ended) updated = { ...updated, concentration: null };
  }
  return await commit(ctx, {
    patch: { marks },
    combatants: [updated],
    log: [
      {
        kind: ctx.action,
        payload: { combatantId: c.id, name: publicName(c), condition },
        visibility: c.hidden ? 'dm' : 'public',
      },
      ...(timer
        ? [
            {
              kind: 'condition_timer',
              payload: { combatantId: c.id, condition, mark: timer },
              visibility: 'dm' as const,
            },
          ]
        : []),
    ],
    result: {
      combatantId: c.id,
      conditions,
      concentrationEnded: !!c.concentration?.spellId && !updated.concentration,
      markId: timer?.id ?? null,
    },
  });
}

async function deathSave(ctx: Ctx): Promise<Response> {
  const who = currentControlled(ctx, id(ctx.body, 'combatantId', false));
  if (!isDying(who)) throw new HttpError(409, `${who.name} is not dying`);
  if (who.resources.deathSaveDone) throw new HttpError(409, 'The Death Saving Throw of this turn is made');
  const r = await roll(ctx, {
    who,
    kind: 'death_save',
    label: `Death save: ${who.name}`,
    bonus: 0,
    target: 10,
    mode: 'normal',
  });
  const saved = resolveDeathSave(deathOf(who), r.total, r.kept);
  let updated: CombatantRecord = {
    ...who,
    deathSaves: saved.state,
    resources: { ...who.resources, deathSaveDone: true },
  };
  if (saved.outcome === 'regains_1_hp') {
    const h = heal(healthOf(who, null), 1, saved.state);
    updated = { ...afterHealth(updated, h.health, h.death, h.events, null), resources: updated.resources };
  }
  if (saved.outcome === 'dead') updated = { ...updated, defeated: true };
  // P5-10: other players see only that the character is still down, or how it ended; the successes and failures
  // (the pips) are for the character's player (in the view) and the DM (the detail entry)
  const final = ['stable', 'dead', 'regains_1_hp'].includes(saved.outcome);
  return await commit(ctx, {
    combatants: [updated],
    log: [
      {
        kind: 'death_save',
        payload: { combatantId: who.id, name: who.name, outcome: final ? saved.outcome : 'made' },
        visibility: 'public',
      },
      {
        kind: 'death_save_detail',
        payload: { combatantId: who.id, name: who.name, outcome: saved.outcome, state: saved.state, total: r.total },
        visibility: 'dm',
        roll_id: r.id,
      },
    ],
    result: { outcome: saved.outcome, state: saved.state, natural: r.kept, total: r.total },
  });
}

async function concentrationSave(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const who = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  if (!controls(ctx, who)) throw new HttpError(403, `You do not control ${who.name}`);
  const dc = who.concentration?.pendingDc;
  if (!who.concentration?.spellId || !dc) throw new HttpError(409, `${who.name} has no Concentration save to make`);
  const cc = who.kind === 'character' ? await characterContext(who, ctx.deps, ctx.loaded.combat.campaignId) : null;
  const bonus = saveBonus('con', cc, ctx.loaded.statBlocks[who.id] ?? null);
  const effects = withInjuries(
    conditionEffects(
      { conditions: who.conditions, exhaustion: cc?.record.exhaustion ?? 0 },
      { role: 'self', kind: 'save', ability: 'con' },
    ),
    cc,
    'con',
  );
  const mode = resolveRollMode({ advantage: effects.advantage, disadvantage: effects.disadvantage }).mode;
  const r = await roll(ctx, {
    who,
    kind: 'save',
    label: `Concentration: ${who.name}`,
    bonus: bonus + effects.d20Penalty,
    target: dc,
    mode,
  });
  const kept = r.total >= dc && !effects.autoFail;
  const after = concentrationAfterSave({ spellId: who.concentration.spellId }, kept);
  return await commit(ctx, {
    combatants: [{ ...who, concentration: after.ended ? null : { spellId: after.state.spellId, pendingDc: null } }],
    log: [
      {
        kind: 'concentration',
        payload: { combatantId: who.id, name: publicName(who), kept, dc },
        visibility: who.hidden ? 'dm' : 'public',
        roll_id: r.id,
      },
    ],
    result: { kept, total: r.total, dc, ended: after.ended },
  });
}

async function setHidden(ctx: Ctx): Promise<Response> {
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  if (typeof ctx.body.hidden !== 'boolean') throw new HttpError(400, 'hidden must be true or false');
  return await commit(ctx, {
    combatants: [{ ...c, hidden: ctx.body.hidden }],
    log: [
      ...(ctx.body.hidden
        ? []
        : [{ kind: 'revealed', payload: { combatantId: c.id, name: c.name }, visibility: 'public' as const }]),
      { kind: 'set_hidden', payload: { combatantId: c.id, hidden: ctx.body.hidden }, visibility: 'dm' },
    ],
    result: { combatantId: c.id, hidden: ctx.body.hidden },
  });
}

async function reorderInitiative(ctx: Ctx): Promise<Response> {
  const order = ids(ctx.body, 'order');
  const playing = ctx.loaded.combatants.filter(c => !c.removed && c.initiative !== null);
  if (!order || order.length !== playing.length || !playing.every(c => order.includes(c.id))) {
    throw new HttpError(400, 'order must list every combatant with Initiative, once each');
  }
  const updated = playing.map(c => ({ ...c, initiativeOrder: order.indexOf(c.id) }));
  const patch: CombatPatch = {};
  if (ctx.loaded.combat.status === 'active') {
    const cur = currentId(ctx.loaded.combat);
    patch.turn_order = order;
    patch.turn_index = cur ? Math.max(0, order.indexOf(cur)) : 0;
  }
  return await commit(ctx, {
    patch,
    combatants: updated,
    log: [{ kind: 'initiative_reordered', payload: {}, visibility: 'public' }],
    result: { order },
  });
}

async function undoLast(ctx: Ctx): Promise<Response> {
  const last = await ctx.deps.lastAction(ctx.loaded.combat.id);
  if (!last || last.undone || last.undoOf || !last.before) throw new HttpError(409, 'There is nothing to undo');
  const before = last.before;
  return await commit(ctx, {
    patch: before.combat,
    combatants: before.combatants,
    remove: before.added,
    log: [{ kind: 'undo', payload: { action: last.action }, visibility: 'public' }],
    result: { undone: last.action, key: last.key },
    undoable: false,
    undoOf: last.key,
  });
}

/** P5-10: the summary the DM confirms before ending: defeated monsters and their XP, the split, damage dealt and taken. */
async function summaryOf(ctx: Ctx) {
  const party = await ctx.deps.party(ctx.loaded.combat.campaignId);
  const summary = combatSummary(
    ctx.loaded.combatants.map(c => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      side: c.side,
      defeated: c.defeated,
      removed: c.removed,
      xp: c.kind === 'character' ? null : (ctx.loaded.statBlocks[c.id]?.xp ?? 0),
      tally: c.resources.tally ?? null,
    })),
    party.members,
  );
  return { ...summary, partyId: party.partyId, note: xpNote(ctx.loaded.combat.name, summary.monsters) };
}

async function endSummary(ctx: Ctx): Promise<Response> {
  return json(200, await summaryOf(ctx));
}

/**
 * P5-10: ends the combat. Timed conditions (the marks) come off, Concentration ends (its spells' conditions with it),
 * and the final hit points, temporary hit points, conditions and death state go to the sheets (combat_commit mirrors
 * the combatants of this commit). With awardXp, the defeated monsters' XP goes to the Party through public.award_xp
 * (source 'encounter'), as the DM.
 */
async function endCombat(ctx: Ctx): Promise<Response> {
  if (ctx.loaded.combat.status === 'ended') throw new HttpError(409, 'The combat has already ended');
  const award = ctx.body.awardXp === true;
  const summary = await summaryOf(ctx);
  if (award && summary.totalXp > 0 && (!summary.partyId || summary.members === 0)) {
    throw new HttpError(409, 'The Party has no members to share the XP');
  }
  const marks = ctx.loaded.combat.marks;
  const combatants: CombatantRecord[] = [];
  const freed: LogEntry[] = [];
  for (const c of ctx.loaded.combatants) {
    if (c.removed) continue;
    const timed = marks
      .filter(m => m.kind === 'condition' && m.targetId === c.id && m.condition)
      .map(m => m.condition!);
    const conditions = c.conditions.filter(x => !timed.includes(x));
    const resources: Resources = { ...c.resources, hiding: null, deathSaveDone: false, slotSpentTurn: null };
    const changed = conditions.length !== c.conditions.length || !!c.concentration;
    // characters always go into the commit, so the mirror writes their final numbers to the sheets
    if (c.kind === 'character' || changed) combatants.push({ ...c, conditions, concentration: null, resources });
    if (timed.length && !c.hidden && conditions.length !== c.conditions.length) {
      freed.push({
        kind: 'condition_ended',
        payload: { combatantId: c.id, name: c.name, conditions: timed },
        visibility: 'public',
      });
    }
  }
  const response = await commit(ctx, {
    patch: { status: 'ended', ended_at: ctx.deps.now(), marks: [] },
    combatants,
    log: [
      ...freed,
      {
        kind: 'combat_ended',
        payload: {
          round: ctx.loaded.combat.round,
          defeated: summary.monsters.filter(m => !isHiddenId(ctx, m.id)).map(m => m.name),
          xp: award ? summary.totalXp : 0,
          each: award ? summary.each : 0,
        },
        visibility: 'public',
      },
    ],
    result: { ended: true, summary, awarded: false },
    undoable: false,
  });
  if (response.status !== 200 || !award || summary.totalXp === 0) return response;
  const body = (await response.json()) as { version: number; result: Record<string, unknown>; replayed?: boolean };
  if (body.replayed) return json(200, body);
  const failed = await ctx.deps.awardXp(ctx.token, {
    partyId: summary.partyId!,
    amount: summary.totalXp,
    note: summary.note,
  });
  return json(200, {
    ...body,
    result: { ...body.result, awarded: !failed, ...(failed ? { awardError: failed.message } : {}) },
  });
}

const isHiddenId = (ctx: Ctx, id: string) => !!ctx.loaded.combatants.find(c => c.id === id)?.hidden;

/**
 * P5-10: stabilising a dying creature. 'medicine': the current combatant takes the Help action and makes a DC 10
 * Wisdom (Medicine) check, within 5 feet of the creature (SRD 5.2.1, Stabilizing a Character). 'effect': the DM
 * makes it Stable (a spell or feature that stabilises), with no roll.
 */
async function stabiliseAction(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const target = combatantOf(ctx, id(ctx.body, 'targetId')!);
  if (!isDying(target)) throw new HttpError(409, `${target.name} is not dying`);
  const method = ctx.body.method === 'effect' ? 'effect' : 'medicine';
  if (method === 'effect') {
    if (!ctx.isDm) throw new HttpError(403, 'Only the DM stabilises with an effect');
    const state = stabilise(deathOf(target));
    return await commit(ctx, {
      combatants: [{ ...target, deathSaves: state }],
      log: [
        {
          kind: 'stabilised',
          payload: { combatantId: target.id, name: publicName(target), by: null, ok: true },
          visibility: target.hidden ? 'dm' : 'public',
        },
      ],
      result: { ok: true, state },
    });
  }
  const helper = currentControlled(ctx, id(ctx.body, 'combatantId', false));
  if (helper.id === target.id) throw new HttpError(409, `${helper.name} cannot stabilise themselves`);
  if (ftBetween(ctx, helper, target) > 5)
    throw new HttpError(409, `${helper.name} must be within 5 ft of ${target.name}`);
  const spent = takeAction(fullResources(helper.resources), { name: 'feature', label: 'Help' });
  if (!spent.ok) throw new HttpError(409, spent.error!);
  let bonus: number;
  if (helper.kind === 'character') {
    const cc = await characterContext(helper, ctx.deps, ctx.loaded.combat.campaignId);
    bonus = cc.computed.skills.find(s => s.key === 'medicine')?.bonus ?? 0;
  } else {
    const block = ctx.loaded.statBlocks[helper.id];
    bonus =
      block?.skills?.find(s => s.name.toLowerCase() === 'medicine')?.bonus ??
      abilityModifier(block?.abilityScores?.wis ?? 10);
  }
  const r = await roll(ctx, {
    who: helper,
    kind: 'check',
    label: `Medicine: ${helper.name} stabilises ${publicName(target)}`,
    bonus,
    target: STABILIZE_DC,
    mode: 'normal',
  });
  const s = stabiliseWithMedicine(deathOf(target), r.total);
  const helperAfter = { ...helper, resources: keepExtras(helper.resources, spent.resources) };
  return await commit(ctx, {
    combatants: s.ok ? [helperAfter, { ...target, deathSaves: s.state }] : [helperAfter],
    log: [
      {
        kind: 'stabilised',
        payload: { combatantId: target.id, name: publicName(target), by: publicName(helper), ok: s.ok },
        visibility: helper.hidden && target.hidden ? 'dm' : 'public',
        roll_id: helper.kind === 'character' ? r.id : null,
      },
    ],
    result: { ok: s.ok, total: helper.kind === 'character' || ctx.isDm ? r.total : undefined, state: s.state },
  });
}

// P5-7: THE DM'S CONTROLS --------------------------------------------------------------------------------------------

/** Damage of several types: parts [{ amount, type }], or the older amount and type. */
function damageParts(body: Body): DamagePart[] {
  const raw = body.parts;
  if (raw === undefined) {
    const type = typeof body.type === 'string' ? damageType(body.type) : 'force';
    return [{ amount: int(body, 'amount', 0, 9999), type }];
  }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 13)
    throw new HttpError(400, 'parts must list 1 to 13 types');
  return raw.map(p => {
    const b = (p ?? {}) as Body;
    if (typeof b.type !== 'string') throw new HttpError(400, 'Each part needs a damage type');
    return { amount: int(b, 'amount', 0, 9999), type: damageType(b.type) };
  });
}

const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** The timer of a condition the DM applies: for some rounds, until a combatant's turn ends, and/or a repeated save. */
function conditionTimer(ctx: Ctx, target: CombatantRecord, condition: Condition): Mark | null {
  const d = (ctx.body.duration ?? null) as Body | null;
  const s = (ctx.body.save ?? null) as Body | null;
  if (!d && !s) return null;
  let save: Mark['save'];
  if (s) {
    if (!ABILITIES.includes(s.ability as Ability))
      throw new HttpError(400, 'save.ability must be str, dex, con, int, wis or cha');
    save = { ability: s.ability as Ability, dc: int(s, 'dc', 1, 40) };
  }
  const now = currentId(ctx.loaded.combat) ?? target.id;
  const base = {
    id: ctx.deps.newId(),
    kind: 'condition' as const,
    sourceId: now,
    targetId: target.id,
    condition,
    save,
  };
  if (d && d.rounds !== undefined) {
    // N rounds from now: it ends as the turn it was applied on comes round for the Nth time
    const rounds = int(d, 'rounds', 1, 100);
    return { ...base, at: 'start_of_turn', combatantId: now, turnsFromNow: rounds - 1 };
  }
  if (d && d.untilTurnEndOf !== undefined) {
    const who = combatantOf(ctx, id(d, 'untilTurnEndOf')!);
    return { ...base, at: 'end_of_turn', combatantId: who.id, turnsFromNow: 0 };
  }
  if (!save) throw new HttpError(400, 'duration needs rounds or untilTurnEndOf');
  return { ...base, at: 'end_of_turn', combatantId: target.id, turnsFromNow: 0, endless: true };
}

/** What damage would do, without doing it: resistances, temporary hit points, the result, and Concentration. */
function previewDamage(ctx: Ctx): Promise<Response> {
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  const block = ctx.loaded.statBlocks[c.id] ?? null;
  const parts = damageParts(ctx.body);
  const r = damage(c, block, parts, ctx.body.critical === true).result;
  return Promise.resolve(
    json(200, {
      byType: r.dealt,
      total: r.total,
      hpBefore: c.hpCurrent,
      tempBefore: c.hpTemp,
      hpAfter: r.health.hp,
      tempAfter: r.health.temp,
      down: r.health.hp === 0,
      concentration: c.concentration?.spellId ? { spellId: c.concentration.spellId, dc: r.concentrationDc } : null,
    }),
  );
}

/** The DM sets hit points directly (the screen asks for a confirmation first). */
async function setHp(ctx: Ctx): Promise<Response> {
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  const hp = int(ctx.body, 'hp', 0, c.hpMax);
  const updated: CombatantRecord = {
    ...c,
    hpCurrent: hp,
    defeated: c.kind !== 'character' && hp === 0 ? true : c.defeated && hp === 0,
  };
  const band = c.kind === 'character' ? { hp } : { healthBand: healthBand(hp, c.hpMax) };
  return await commit(ctx, {
    combatants: [updated],
    log: [
      {
        kind: 'set_hp',
        payload: { combatantId: c.id, name: publicName(c), ...band },
        visibility: c.hidden ? 'dm' : 'public',
      },
      { kind: 'set_hp_detail', payload: { combatantId: c.id, from: c.hpCurrent, to: hp }, visibility: 'dm' },
    ],
    result: { combatantId: c.id, hp },
  });
}

/** One target's saving throw against a DC, rolled by the server with its bonus and conditions. */
async function targetSave(
  ctx: Ctx,
  target: CombatantRecord,
  ability: Ability,
  dc: number,
  label: string,
  /** P5-8: cover adds to Dexterity saves. */
  extra = 0,
) {
  const tCtx =
    target.kind === 'character' ? await characterContext(target, ctx.deps, ctx.loaded.combat.campaignId) : null;
  const bonus = saveBonus(ability, tCtx, ctx.loaded.statBlocks[target.id] ?? null);
  const effects = withInjuries(
    conditionEffects(
      { conditions: target.conditions, exhaustion: tCtx?.record.exhaustion ?? 0 },
      { role: 'self', kind: 'save', ability },
    ),
    tCtx,
    ability,
  );
  const mode = resolveRollMode({ advantage: effects.advantage, disadvantage: effects.disadvantage }).mode;
  const r = await roll(ctx, {
    who: target,
    kind: 'save',
    label,
    bonus: bonus + effects.d20Penalty + extra,
    target: dc,
    mode,
  });
  return { saved: !effects.autoFail && r.total >= dc, total: r.total, rollId: r.id };
}

/** The repeated save of a timed condition: on a success the condition and its timer end. */
async function conditionSave(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const markId = id(ctx.body, 'markId')!;
  const mark = ctx.loaded.combat.marks.find(m => m.id === markId && m.kind === 'condition');
  if (!mark?.save || !mark.condition) throw new HttpError(409, 'That condition has no save to make');
  const target = combatantOf(ctx, mark.targetId);
  const s = await targetSave(
    ctx,
    target,
    mark.save.ability,
    mark.save.dc,
    `Save against ${mark.condition}: ${target.name}`,
  );
  const marks = s.saved ? ctx.loaded.combat.marks.filter(m => m.id !== markId) : ctx.loaded.combat.marks;
  const updated = s.saved ? { ...target, conditions: target.conditions.filter(c => c !== mark.condition) } : target;
  return await commit(ctx, {
    patch: { marks },
    combatants: [updated],
    log: [
      {
        kind: 'condition_save',
        payload: {
          combatantId: target.hidden ? null : target.id,
          name: publicName(target),
          condition: mark.condition,
          saved: s.saved,
        },
        visibility: target.hidden ? 'dm' : 'public',
        roll_id: s.rollId,
      },
    ],
    result: { saved: s.saved, total: s.total, dc: mark.save.dc, condition: mark.condition },
  });
}

/**
 * A monster's saving-throw action (a breath weapon and the like): the damage is rolled once, each target saves, a
 * failure takes it all and the conditions the text names, a success takes half when the text says so. It uses the
 * monster's action unless it is a legendary action (legendary: true).
 */
async function saveAction(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const attacker = combatantOf(ctx, id(ctx.body, 'attackerId')!);
  const block = ctx.loaded.statBlocks[attacker.id];
  const name = text(ctx.body, 'actionName', 80)!;
  const attack = block?.attacks?.find(a => a.name.toLowerCase() === name.toLowerCase());
  if (!block || !attack || attack.saveDc === undefined || !attack.saveAbility) {
    throw new HttpError(404, `${attacker.name} has no saving-throw action called ${name}`);
  }
  const targetIds = ids(ctx.body, 'targetIds');
  if (!targetIds || targetIds.length === 0 || targetIds.length > 40)
    throw new HttpError(400, 'targetIds must list 1 to 40 combatants');
  const targets = [...new Set(targetIds)].map(t => combatantOf(ctx, t));
  const secret = ctx.body.hidden === true;
  let attackerAfter = attacker;
  if (ctx.body.legendary !== true) {
    const spent = takeAction(fullResources(attacker.resources), { name: 'feature', label: attack.name });
    if (!spent.ok) throw new HttpError(409, spent.error!);
    attackerAfter = { ...attacker, resources: keepExtras(attacker.resources, spent.resources) };
  }
  const allText = [...(block.actions ?? []), ...(block.bonusActions ?? []), ...(block.legendaryActions ?? [])];
  const description =
    allText.find(a => a.name.split(' (')[0].toLowerCase() === attack.name.toLowerCase())?.description ?? '';
  const effects = saveActionEffects(description);
  // the dice once, for every target (SRD 5.2.1: one roll of damage for an area)
  const rolled = attack.damage.map(d => {
    const p = parseDice(d.dice);
    const amount = p ? (p.count > 0 ? rollDice(`${p.count}d${p.sides}`, ctx.deps.randomInt) + p.bonus : p.bonus) : 0;
    return { amount: Math.max(0, amount), type: damageType(d.type) };
  });
  const changed: CombatantRecord[] = [attackerAfter];
  const outcomes: Record<string, unknown>[] = [];
  const log: LogEntry[] = [
    {
      kind: 'save_action',
      payload: {
        attackerId: attacker.hidden ? null : attacker.id,
        attacker: publicName(attacker),
        action: attack.name,
      },
      visibility: secret || attacker.hidden ? 'dm' : 'public',
    },
  ];
  for (const t of targets) {
    // P5-8: behind Total Cover a target is out of reach; other cover helps a Dexterity save
    const cover = mapCover(ctx, attacker, t);
    if (cover === 'total') {
      outcomes.push({ combatantId: t.id, name: t.name, saved: true, total: null, damage: 0, conditions: [], cover });
      continue;
    }
    const coverBonus = attack.saveAbility === 'dex' ? COVER_BONUS[cover] : 0;
    const s = await targetSave(ctx, t, attack.saveAbility, attack.saveDc, `${attack.name}: ${t.name}`, coverBonus);
    const parts = s.saved
      ? effects.halfOnSuccess
        ? rolled.map(p => ({ ...p, amount: Math.floor(p.amount / 2) }))
        : []
      : rolled;
    let after = changed.find(c => c.id === t.id) ?? t;
    let dealt = 0;
    if (parts.length) {
      const d = damage(after, ctx.loaded.statBlocks[t.id] ?? null, parts, false, attacker.id);
      after = d.record;
      dealt = d.result.total;
    }
    const added = s.saved
      ? []
      : effects.failureConditions.filter(isCondition).filter(c => !after.conditions.includes(c));
    if (added.length) after = { ...after, conditions: [...after.conditions, ...added] };
    const at = changed.findIndex(c => c.id === t.id);
    if (at >= 0) changed[at] = after;
    else changed.push(after);
    const health =
      t.kind === 'character' ? { hp: after.hpCurrent } : { healthBand: healthBand(after.hpCurrent, after.hpMax) };
    outcomes.push({
      combatantId: t.id,
      name: t.name,
      saved: s.saved,
      total: s.total,
      damage: dealt,
      conditions: added,
      hpAfter: after.hpCurrent,
    });
    log.push({
      kind: 'save_result',
      payload: {
        combatantId: t.hidden ? null : t.id,
        name: publicName(t),
        action: attack.name,
        saved: s.saved,
        damage: dealt,
        conditions: added,
        down: after.hpCurrent === 0,
        ...health,
      },
      visibility: secret || t.hidden ? 'dm' : 'public',
      roll_id: s.rollId,
    });
  }
  log.push({
    kind: 'save_action_detail',
    payload: {
      attackerId: attacker.id,
      action: attack.name,
      dc: attack.saveDc,
      ability: attack.saveAbility,
      rolled,
      outcomes,
    },
    visibility: 'dm',
  });
  return await commit(ctx, {
    combatants: changed,
    log,
    result: {
      action: attack.name,
      dc: attack.saveDc,
      ability: attack.saveAbility,
      halfOnSuccess: effects.halfOnSuccess,
      rolled,
      outcomes,
    },
  });
}

const LOGGED_KINDS = ['legendary', 'lair', 'bonus', 'reaction', 'other'] as const;

/** Legendary, lair, bonus and reactions the screen does not run: logged by name, spending the bonus action or reaction. */
async function logAction(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  const kind = ctx.body.kind as (typeof LOGGED_KINDS)[number];
  if (!LOGGED_KINDS.includes(kind)) throw new HttpError(400, `kind must be one of ${LOGGED_KINDS.join(', ')}`);
  const name = text(ctx.body, 'name', 80)!;
  let resources = c.resources;
  const res = fullResources(c.resources);
  if (kind === 'reaction') {
    const r = takeReaction(res);
    if (!r.ok) throw new HttpError(409, r.error!);
    resources = keepExtras(c.resources, r.resources);
  } else if (kind === 'bonus') {
    if (res.bonusActions < 1) throw new HttpError(409, `${c.name} has no Bonus Action left this turn`);
    resources = keepExtras(c.resources, { ...res, bonusActions: res.bonusActions - 1 });
  }
  const secret = ctx.body.hidden === true;
  return await commit(ctx, {
    combatants: [{ ...c, resources }],
    log: [
      {
        kind: 'manual_action',
        payload: { combatantId: c.hidden ? null : c.id, name: publicName(c), kind, action: name },
        visibility: secret || c.hidden ? 'dm' : 'public',
      },
    ],
    result: { kind, name },
  });
}

/** The DM's private notes on a combatant. */
async function setNotes(ctx: Ctx): Promise<Response> {
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  const notes = typeof ctx.body.notes === 'string' ? ctx.body.notes.slice(0, 4000) : '';
  return await commit(ctx, {
    secrets: [{ combatant_id: c.id, stat_block: ctx.loaded.statBlocks[c.id] ?? null, notes }],
    log: [{ kind: 'notes', payload: { combatantId: c.id }, visibility: 'dm' }],
    result: { combatantId: c.id, notes },
    undoable: false,
  });
}

async function createCombat(deps: CombatDeps, userId: string, body: Body, key: string): Promise<Response> {
  const campaignId = id(body, 'campaignId')!;
  const combatId = id(body, 'combatId')!;
  const name = text(body, 'name', 80)!;
  const s = (body.settings ?? {}) as Body;
  const g = (body.grid ?? {}) as Body;
  const rule = s.diagonalRule === 'alternating' || s.diagonalRule === 'euclidean' ? s.diagonalRule : 'chebyshev';
  const outcome = await deps.commit({
    combatId,
    campaignId,
    actor: userId,
    key,
    action: 'create_combat',
    expectedVersion: 0,
    create: {
      name,
      map_id: id(body, 'mapId', false),
      grid: {
        squareFt: g.squareFt === undefined ? 5 : int(g, 'squareFt', 1, 100),
        pxPerSquare: g.pxPerSquare === undefined ? 70 : int(g, 'pxPerSquare', 8, 1000),
      },
      settings: {
        showMonsterOdds: s.showMonsterOdds !== false,
        groupedInitiative: s.groupedInitiative === true,
        diagonalRule: rule,
      },
    },
    patch: {},
    combatants: [],
    remove: [],
    secrets: [],
    log: [{ kind: 'combat_created', payload: { name }, visibility: 'dm' }],
    result: { combatId },
    before: null,
    undoOf: null,
  });
  return answer(outcome);
}

// THE ENTRY POINT -----------------------------------------------------------------------------------------------

// SPELLS (P5-9) -------------------------------------------------------------------------------------------------------

interface SpellPlan {
  spell: CombatSpell;
  caster: CombatantRecord;
  cc: CharacterContext;
  stats: { saveDc: number; attackBonus: number; abilityModifier: number };
  slotLevel: number | null;
  dice: { damage: string | null; healing: string | null };
  area: { template: AreaTemplate; origin: { x: number; y: number }; direction: number; cells: Set<string> } | null;
  /** The template the spell describes, placed or not. */
  template: AreaTemplate | null;
  targets: CombatantRecord[];
}

const turnKey = (combat: CombatRecord) => `${combat.round}:${combat.turnIndex}`;
const ftBetween = (ctx: Ctx, a: CombatantRecord, b: CombatantRecord) =>
  a.x === null || a.y === null || b.x === null || b.y === null
    ? 0
    : distanceBetween(
        { x: a.x, y: a.y },
        a.size,
        { x: b.x, y: b.y },
        b.size,
        ctx.loaded.combat.settings.diagonalRule,
        ctx.loaded.combat.grid.squareFt,
      );

/** The space a combatant fills, in squares: [x0, y0, x1, y1]. */
function spaceBox(c: CombatantRecord): [number, number, number, number] {
  const side = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 }[c.size];
  return [c.x ?? 0, c.y ?? 0, (c.x ?? 0) + side, (c.y ?? 0) + side];
}

/** Feet from the edge of a combatant's space to a point (0 when the point is on or inside it). */
function ftToPoint(ctx: Ctx, c: CombatantRecord, p: { x: number; y: number }): number {
  const [x0, y0, x1, y1] = spaceBox(c);
  const dx = Math.max(x0 - p.x, 0, p.x - x1);
  const dy = Math.max(y0 - p.y, 0, p.y - y1);
  return Math.hypot(dx, dy) * ctx.loaded.combat.grid.squareFt;
}

/** Works out a spell from the request: who casts it, at what level, where, and whom it reaches. Throws 4xx. */
async function planSpell(ctx: Ctx): Promise<SpellPlan> {
  const cur = currentId(ctx.loaded.combat);
  const caster = combatantOf(ctx, id(ctx.body, 'casterId', false) ?? cur ?? '');
  if (!controls(ctx, caster)) throw new HttpError(403, `You do not control ${caster.name}`);
  if (caster.kind !== 'character') {
    throw new HttpError(409, `Run ${caster.name}’s spells with the DM controls: a saving-throw action, or log it`);
  }
  const name = text(ctx.body, 'spell', 80)!;
  const spell = await ctx.deps.loadSpell(name);
  if (!spell) throw new HttpError(404, `There is no spell called ${name}`);
  const cc = await characterContext(caster, ctx.deps, ctx.loaded.combat.campaignId);
  const sheet = sheetOf(cc.record) as { spells?: { cantrips?: string[]; prepared?: string[] } };
  const known = spell.level === 0 ? (sheet.spells?.cantrips ?? []) : (sheet.spells?.prepared ?? []);
  if (!known.includes(spell.name)) {
    throw new HttpError(
      409,
      `${spell.name} is not one of ${caster.name}’s ${spell.level === 0 ? 'cantrips' : 'prepared spells'}`,
    );
  }
  const sc = cc.computed.spellcasting;
  if (!sc) throw new HttpError(409, `${caster.name} cannot cast spells`);
  let slotLevel: number | null = null;
  if (spell.level > 0)
    slotLevel = ctx.body.slotLevel === undefined ? spell.level : int(ctx.body, 'slotLevel', spell.level, 9);
  const stats = {
    saveDc: sc.saveDc,
    attackBonus: sc.attackBonus,
    abilityModifier: cc.computed.abilities[sc.ability].modifier,
  };
  const dice = spellDice(spell, slotLevel, cc.computed.level);
  const range = spellRange(spell.range);
  const limit = rangeLimitFt(range);
  const { grid } = ctx.loaded.combat;
  const template = hasMechanics(spell) ? spellArea(spell.text) : null;
  const everyone = ctx.loaded.combatants.filter(c => !c.removed && (ctx.isDm || !c.hidden));

  let area: SpellPlan['area'] = null;
  let targets: CombatantRecord[] = [];
  const a = ctx.body.area as Body | undefined;
  if (template && a) {
    if (caster.x === null || caster.y === null) throw new HttpError(409, `${caster.name} is not on the map`);
    const o = (a.origin ?? {}) as Body;
    const ox = o.x;
    const oy = o.y;
    if (typeof ox !== 'number' || typeof oy !== 'number' || !Number.isFinite(ox) || !Number.isFinite(oy)) {
      throw new HttpError(400, 'area.origin needs x and y');
    }
    if (Math.abs(ox) > 1000 || Math.abs(oy) > 1000) throw new HttpError(400, 'area.origin is off the map');
    const direction = typeof a.direction === 'number' && Number.isFinite(a.direction) ? a.direction % 360 : 0;
    let origin = { x: ox, y: oy };
    if (template.shape === 'emanation') {
      const [x0, y0, x1, y1] = spaceBox(caster);
      origin = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    } else {
      // a point within range; a shape that starts from the caster (range Self) starts on the edge of its space
      const reach = POINT_SHAPES.includes(template.shape) || range.kind !== 'self' ? limit : 0;
      const away = ftToPoint(ctx, caster, origin);
      if (away > reach + 1e-6) {
        throw new HttpError(
          409,
          reach === 0
            ? `${spell.name} starts from ${caster.name}: put its point on the edge of ${caster.name}’s space`
            : `That point is ${Math.round(away)} ft away; ${spell.name} reaches ${reach} ft`,
        );
      }
    }
    const cells = cellsInTemplate(template, origin, direction, grid, {
      from: { position: { x: caster.x, y: caster.y }, size: caster.size },
    });
    area = { template, origin, direction, cells };
    targets = creaturesInArea(
      cells,
      everyone.map(c => ({ ...c, position: c.x === null || c.y === null ? null : { x: c.x, y: c.y } })),
    ).map(c => everyone.find(e => e.id === c.id)!);
  }
  const listed = ids(ctx.body, 'targetIds');
  if (listed && (!area || ctx.isDm)) {
    // the DM may add or remove targets from an area; without an area the caster names the targets
    if (listed.length > 40) throw new HttpError(400, 'targetIds must list at most 40 combatants');
    targets = [...new Set(listed)].map(t => combatantOf(ctx, t));
    if (!area) {
      const max = ctx.isDm ? 40 : 1;
      if (targets.length > max) throw new HttpError(400, `${spell.name} has one target here`);
      for (const t of targets) {
        if (range.kind === 'self' && t.id !== caster.id)
          throw new HttpError(409, `${spell.name} affects only ${caster.name}`);
        const ft = ftBetween(ctx, caster, t);
        const reach = range.kind === 'self' ? 0 : limit;
        if (t.id !== caster.id && ft > reach) {
          throw new HttpError(
            409,
            `${t.hidden ? 'That target' : t.name} is ${ft} ft away; ${spell.name} reaches ${reach} ft`,
          );
        }
      }
    }
  }
  return { spell, caster, cc, stats, slotLevel, dice, area, template, targets };
}

const pixelsOf = (ctx: Ctx, p: { x: number; y: number }) => ({
  x: p.x * ctx.loaded.combat.grid.pxPerSquare,
  y: p.y * ctx.loaded.combat.grid.pxPerSquare,
});

/** The cover a target has from an area's point of origin (the obstacles on the map). */
function areaCover(ctx: Ctx, origin: { x: number; y: number }, t: CombatantRecord): CoverLevel {
  if (t.x === null || t.y === null) return 'none';
  const [x0, y0, x1, y1] = spaceBox(t);
  const obstacles = (ctx.loaded.features ?? [])
    .filter(f => f.kind === 'obstacle' && f.cover)
    .map(f => ({ points: f.points, cover: f.cover! }));
  return coverBetween(pixelsOf(ctx, origin), pixelsOf(ctx, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }), obstacles);
}

/** What casting the planned spell costs the caster now: its casting time, and the turn's one spell slot. */
function spellCost(ctx: Ctx, plan: SpellPlan) {
  return castingCost(fullResources(plan.caster.resources), {
    castingTime: plan.spell.castingTime,
    usesSlot: plan.slotLevel !== null,
    slotSpentThisTurn: plan.caster.resources.slotSpentTurn === turnKey(ctx.loaded.combat),
  });
}

async function previewSpell(ctx: Ctx): Promise<Response> {
  let plan: SpellPlan;
  try {
    plan = await planSpell(ctx);
  } catch (e) {
    // a target or point out of range is an answer, not a failure: the screen shows why
    if (e instanceof HttpError && e.status === 409) return json(200, { allowed: false, refusal: e.message });
    throw e;
  }
  const { spell, caster, area, targets, template } = plan;
  // the casting time and the one slot of the turn, as the cast would check them (on the caster's own turn)
  if (ctx.loaded.combat.turnOrder[ctx.loaded.combat.turnIndex] === caster.id) {
    const cost = spellCost(ctx, plan);
    if (!cost.ok) return json(200, { allowed: false, refusal: cost.error });
  }
  let attack: Record<string, unknown> | null = null;
  if (spell.mechanics?.attack && targets[0]) {
    const t = targets[0];
    const { input, distanceFt } = await attackInput(ctx, caster, t, spell.name, () =>
      spellAttackProfile(spell, { ...plan.stats, damageDice: plan.dice.damage }),
    );
    const p = attackPreview(input);
    const masked = !ctx.isDm && t.kind !== 'character' && !ctx.loaded.combat.settings.showMonsterOdds;
    attack = {
      bonus: p.bonus,
      allowed: p.allowed,
      refusal: p.refusal,
      mode: p.mode,
      band: p.band,
      cover: p.cover,
      distanceFt,
      notes: p.notes,
      ...(masked ? { chance: null, critChance: null } : { chance: p.chance, critChance: p.critChance }),
    };
  }
  return json(200, {
    allowed: true,
    spell: spell.name,
    level: spell.level,
    slotLevel: plan.slotLevel,
    castingTime: castingKind(spell.castingTime),
    range: spell.range,
    concentration: spell.concentration,
    components: componentsText(spell.components),
    manual: !hasMechanics(spell),
    attack,
    save: spell.mechanics?.save ? { ability: spell.mechanics.save.ability, dc: plan.stats.saveDc } : null,
    damageDice: plan.dice.damage,
    healingDice: plan.dice.healing,
    template,
    cells: area ? [...area.cells] : [],
    // names only: never a monster's numbers
    targets: targets.map(t => ({ id: t.id, name: publicName(t), side: t.side })),
  });
}

/** Rolls a dice expression with several parts ("8d6 + 2d8"). */
const rollAll = (expr: string, randomInt: (sides: number) => number) =>
  expr.split(' + ').reduce((n, part) => n + rollDice(part, randomInt), 0);

/** The timer of a condition a spell gives (see spellCondition): its rounds, the caster's next turn, or a save. */
function spellMark(ctx: Ctx, plan: SpellPlan, target: CombatantRecord, condition: Condition): Mark {
  const sc = spellCondition(plan.spell)!;
  const base = {
    id: ctx.deps.newId(),
    kind: 'condition' as const,
    sourceId: plan.caster.id,
    targetId: target.id,
    condition,
    spell: { casterId: plan.caster.id, name: plan.spell.name },
    ...(sc.repeatSave ? { save: { ability: plan.spell.mechanics!.save!.ability, dc: plan.stats.saveDc } } : {}),
  };
  if (sc.untilCasterNextTurnEnd) return { ...base, at: 'end_of_turn', combatantId: plan.caster.id, turnsFromNow: 1 };
  if (sc.rounds !== null && sc.rounds <= 100) {
    return { ...base, at: 'start_of_turn', combatantId: plan.caster.id, turnsFromNow: sc.rounds - 1 };
  }
  // no timer the fight can count: it lasts until a save, the end of Concentration, or the DM
  return { ...base, at: 'end_of_turn', combatantId: target.id, turnsFromNow: 0, endless: true };
}

async function castSpellAction(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const plan = await planSpell(ctx);
  const { spell, caster, area } = plan;
  const kind = castingKind(spell.castingTime);
  const cur = currentId(ctx.loaded.combat);
  if (kind !== 'reaction' && caster.id !== cur) throw new HttpError(409, `It is not ${caster.name}'s turn`);
  if (caster.defeated || caster.removed) throw new HttpError(409, `${caster.name} is out of the fight`);
  const mechanics = hasMechanics(spell);
  if (mechanics && plan.template && !area && !(ctx.isDm && ids(ctx.body, 'targetIds'))) {
    throw new HttpError(400, `Place ${spell.name}’s area on the grid first`);
  }
  if (mechanics && !plan.template && plan.targets.length === 0)
    throw new HttpError(400, `Choose a target for ${spell.name}`);

  // the casting time and the one slot of the turn
  const key = turnKey(ctx.loaded.combat);
  const cost = spellCost(ctx, plan);
  if (!cost.ok) throw new HttpError(409, cost.error!);
  const failed = await ctx.deps.spendSpell(ctx.token, {
    characterId: caster.characterId!,
    spell: spell.name,
    slotLevel: plan.slotLevel,
  });
  if (failed) throw new HttpError(ROLL_ERRORS[failed.code ?? ''] ?? 409, failed.message);

  const changed = new Map<string, CombatantRecord>();
  const get = (c: CombatantRecord) => changed.get(c.id) ?? c;
  const set = (c: CombatantRecord) => changed.set(c.id, c);
  let casterAfter: CombatantRecord = {
    ...caster,
    resources: {
      ...keepExtras(caster.resources, cost.resources),
      slotSpentTurn: plan.slotLevel !== null ? key : (caster.resources.slotSpentTurn ?? null),
    },
  };
  const log: LogEntry[] = [];
  const secret = ctx.isDm && ctx.body.hidden === true;
  const vis = (...who: CombatantRecord[]) =>
    (secret || who.some(w => w.hidden) ? 'dm' : 'public') as LogEntry['visibility'];
  if (spell.concentration) {
    casterAfter = { ...casterAfter, concentration: { spellId: spell.name, pendingDc: null } };
    log.push({
      kind: 'concentration_started',
      payload: {
        combatantId: caster.id,
        name: publicName(caster),
        spell: spell.name,
        ended: caster.concentration?.spellId ?? null,
      },
      visibility: vis(caster),
    });
  }
  set(casterAfter);
  log.push({
    kind: 'spell_cast',
    payload: {
      casterId: caster.hidden ? null : caster.id,
      caster: publicName(caster),
      spell: spell.name,
      slotLevel: plan.slotLevel,
      components: componentsText(spell.components),
      manual: !mechanics,
      targets: plan.targets.filter(t => !t.hidden).map(t => t.name),
    },
    visibility: vis(caster),
  });

  const outcomes: Record<string, unknown>[] = [];
  const detail: Record<string, unknown> = { dc: plan.stats.saveDc, slotLevel: plan.slotLevel };
  let marks = [...ctx.loaded.combat.marks];
  const healthOut = (t: CombatantRecord, after: CombatantRecord) =>
    t.kind === 'character' ? { hp: after.hpCurrent } : { healthBand: healthBand(after.hpCurrent, after.hpMax) };

  if (mechanics && spell.mechanics?.attack) {
    // an attack spell: one attack roll against its target, as a weapon attack is made
    const t = plan.targets[0];
    const { input, profile } = await attackInput(ctx, get(caster), get(t), spell.name, () =>
      spellAttackProfile(spell, { ...plan.stats, damageDice: plan.dice.damage }),
    );
    const setup = attackSetup(input);
    if (!setup.allowed) throw new HttpError(409, setup.refusal ?? 'That attack cannot be made');
    const r = await roll(ctx, {
      who: caster,
      kind: 'attack',
      label: `${caster.name}: ${spell.name}`,
      bonus: setup.bonus,
      target: null,
      mode: setup.mode.mode,
    });
    const d20 = setup.mode.mode === 'normal' ? [r.dice[0]] : r.dice.slice(0, 2);
    const first = resolveAttack(input, { d20, damage: profile.damage.map(() => 0) });
    const rolls = first.hit
      ? damageDice(profile, first.critical).map(expr => rollDice(expr, ctx.deps.randomInt))
      : undefined;
    const result = resolveAttack(input, { d20, damage: rolls });
    let after = get(t);
    let dealt = 0;
    if (result.damageParts.length) {
      const d = damage(after, ctx.loaded.statBlocks[t.id] ?? null, [...result.damageParts], result.critical, caster.id);
      after = d.record;
      dealt = d.result.total;
    }
    set(after);
    if (t.id !== caster.id) set({ ...get(caster), resources: { ...get(caster).resources, hiding: null } });
    const out = { combatantId: t.id, name: publicName(t), hit: result.hit, critical: result.critical, damage: dealt };
    outcomes.push({ ...out, ...(ctx.isDm || t.kind === 'character' ? { total: result.total } : {}) });
    log.push({
      kind: 'spell_result',
      payload: {
        ...out,
        combatantId: t.hidden ? null : t.id,
        spell: spell.name,
        down: after.hpCurrent === 0,
        ...healthOut(t, after),
      },
      visibility: vis(caster, t),
      roll_id: r.id,
    });
    detail.attack = { natural: result.natural, total: result.total, needed: result.needed, parts: result.damageParts };
  } else if (mechanics) {
    // damage and healing rolled once for every target; each target saves on its own
    const rolled = {
      ...(plan.dice.damage ? { damage: rollAll(plan.dice.damage, ctx.deps.randomInt) } : {}),
      ...(plan.dice.healing ? { healing: rollAll(plan.dice.healing, ctx.deps.randomInt) } : {}),
    };
    detail.rolled = rolled;
    const save = spell.mechanics?.save;
    const saves: { id: string; total: number | null; autoFail?: boolean; rollId?: string | null; cover: CoverLevel }[] =
      [];
    for (const t of plan.targets) {
      const cover = area ? areaCover(ctx, area.origin, t) : t.id === caster.id ? 'none' : mapCover(ctx, caster, t);
      if (!save) {
        saves.push({ id: t.id, total: null, cover });
        continue;
      }
      if (cover === 'total') {
        saves.push({ id: t.id, total: null, cover });
        continue;
      }
      const s = await targetSave(
        ctx,
        get(t),
        save.ability,
        plan.stats.saveDc,
        `${spell.name}: ${t.name}`,
        save.ability === 'dex' ? COVER_BONUS[cover] : 0,
      );
      // targetSave already treats an automatic failure as a failure: pass the verdict through the total
      saves.push({
        id: t.id,
        total: s.total,
        autoFail: !s.saved && s.total >= plan.stats.saveDc,
        rollId: s.rollId,
        cover,
      });
    }
    const results = resolveSpell({
      spell,
      saveDc: plan.stats.saveDc,
      abilityModifier: plan.stats.abilityModifier,
      targets: saves,
      rolled,
    });
    const type = damageType(spell.mechanics?.damage?.type ?? 'force');
    for (const o of results) {
      const t = plan.targets.find(x => x.id === o.id)!;
      let after = get(t);
      let dealt = 0;
      let healed = 0;
      if (o.damage > 0) {
        const d = damage(after, ctx.loaded.statBlocks[t.id] ?? null, [{ amount: o.damage, type }], false, caster.id);
        after = d.record;
        dealt = d.result.total;
      }
      if (o.healing > 0) {
        const h = heal(healthOf(after, ctx.loaded.statBlocks[t.id] ?? null), o.healing, deathOf(after));
        const healedRecord = afterHealth(after, h.health, h.death, h.events, null);
        after =
          after.defeated && h.death.status !== 'dead' && h.healed > 0
            ? { ...healedRecord, defeated: false }
            : healedRecord;
        healed = h.healed;
      }
      if (o.condition && !after.conditions.includes(o.condition)) {
        after = { ...after, conditions: [...after.conditions, o.condition] };
        marks.push(spellMark(ctx, plan, t, o.condition));
      }
      set(after);
      const s = saves.find(x => x.id === o.id)!;
      const out = {
        combatantId: t.id,
        name: publicName(t),
        saved: o.saved,
        damage: dealt,
        healing: healed,
        condition: o.condition,
        unreached: o.unreached,
      };
      // a player sees a character's save total, never a monster's
      outcomes.push({ ...out, ...(ctx.isDm || t.kind === 'character' ? { total: s.total } : {}) });
      log.push({
        kind: 'spell_result',
        payload: {
          ...out,
          combatantId: t.hidden ? null : t.id,
          spell: spell.name,
          down: after.hpCurrent === 0,
          ...healthOut(t, after),
        },
        visibility: vis(caster, t),
        ...(s.rollId ? { roll_id: s.rollId } : {}),
      });
    }
    detail.saves = saves.map(s => ({ id: s.id, total: s.total, cover: s.cover }));
  }
  log.push({
    kind: 'spell_detail',
    payload: {
      casterId: caster.id,
      spell: spell.name,
      ...detail,
      outcomes,
      area: area ? { ...area, cells: [...area.cells] } : null,
    },
    visibility: 'dm',
  });
  // the caster's own spell may have hit it: keep the latest record
  if (marks.length === ctx.loaded.combat.marks.length) marks = ctx.loaded.combat.marks;
  return await commit(ctx, {
    patch: { marks },
    combatants: [...changed.values()],
    log,
    result: {
      spell: spell.name,
      slotLevel: plan.slotLevel,
      manual: !mechanics,
      concentration: spell.concentration,
      ...(spell.mechanics?.save ? { save: { ability: spell.mechanics.save.ability, dc: plan.stats.saveDc } } : {}),
      outcomes,
    },
  });
}

/** Concentration can end at any time, no action needed (SRD 5.2.1, Concentration). */
async function endConcentration(ctx: Ctx): Promise<Response> {
  requireActive(ctx);
  const c = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  if (!controls(ctx, c)) throw new HttpError(403, `You do not control ${c.name}`);
  if (!c.concentration?.spellId) throw new HttpError(409, `${c.name} is not concentrating on a spell`);
  return await commit(ctx, {
    combatants: [{ ...c, concentration: null }],
    log: [],
    result: { ended: c.concentration.spellId },
  });
}

/** The DC and the odds of a pending Concentration save, for whoever rolls it. */
async function previewSave(ctx: Ctx): Promise<Response> {
  const who = combatantOf(ctx, id(ctx.body, 'combatantId')!);
  if (!controls(ctx, who)) throw new HttpError(403, `You do not control ${who.name}`);
  const dc = who.concentration?.pendingDc;
  if (!who.concentration?.spellId || !dc) throw new HttpError(409, `${who.name} has no Concentration save to make`);
  const cc = who.kind === 'character' ? await characterContext(who, ctx.deps, ctx.loaded.combat.campaignId) : null;
  const bonus = saveBonus('con', cc, ctx.loaded.statBlocks[who.id] ?? null);
  const effects = withInjuries(
    conditionEffects(
      { conditions: who.conditions, exhaustion: cc?.record.exhaustion ?? 0 },
      { role: 'self', kind: 'save', ability: 'con' },
    ),
    cc,
    'con',
  );
  const mode = resolveRollMode({ advantage: effects.advantage, disadvantage: effects.disadvantage }).mode;
  const chance = effects.autoFail
    ? 0
    : successChance({ kind: 'save', bonus: bonus + effects.d20Penalty, target: dc, mode }).final;
  return json(200, { spell: who.concentration.spellId, dc, bonus: bonus + effects.d20Penalty, mode, chance });
}

const HANDLERS: Record<Exclude<CombatAction, 'create_combat'>, (ctx: Ctx) => Promise<Response>> = {
  add_combatants: addCombatants,
  remove_combatant: removeCombatant,
  roll_initiative: rollInitiative,
  start,
  next_turn: endTurnAndNext,
  move,
  take_action: doAction,
  preview_attack: previewAttack,
  attack,
  apply_damage: dmHealth,
  heal: dmHealth,
  set_temp_hp: dmHealth,
  apply_condition: setCondition,
  remove_condition: setCondition,
  death_save: deathSave,
  concentration_save: concentrationSave,
  set_hidden: setHidden,
  reorder_initiative: reorderInitiative,
  undo_last: undoLast,
  end_combat: endCombat,
  end_summary: endSummary,
  stabilise: stabiliseAction,
  unarmed: unarmedAction,
  preview_damage: previewDamage,
  set_hp: setHp,
  condition_save: conditionSave,
  save_action: saveAction,
  log_action: logAction,
  set_notes: setNotes,
  preview_spell: previewSpell,
  cast_spell: castSpellAction,
  end_concentration: endConcentration,
  preview_save: previewSave,
};

export async function handle(req: Request, deps: CombatDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const userId = token ? await deps.userFromToken(token) : null;
    if (!userId) throw new HttpError(401, 'Sign in first');
    const body = (await req.json().catch(() => null)) as Body | null;
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Send a JSON object');
    const action = body.action as CombatAction;
    if (!READ_ONLY.includes(action) && !(MUTATING as readonly string[]).includes(action)) {
      throw new HttpError(400, 'Unknown action');
    }
    const campaignId = id(body, 'campaignId')!;
    const role = await deps.roleIn(campaignId, userId);
    if (!role) throw new HttpError(403, 'Only members of this campaign can do that');
    const isDm = role === 'dm';
    if (role === 'spectator') throw new HttpError(403, 'Spectators watch: they cannot act');
    if (DM_ONLY.includes(action) && !isDm) throw new HttpError(403, 'Only the DM can do that');

    let key = '';
    if (!READ_ONLY.includes(action)) {
      const k = body.idempotencyKey;
      if (typeof k !== 'string' || k.length < 8 || k.length > 100) {
        throw new HttpError(400, 'idempotencyKey of 8 to 100 characters is required');
      }
      key = k;
    }
    if (action === 'create_combat') return await createCombat(deps, userId, body, key);

    const combatId = id(body, 'combatId')!;
    if (!READ_ONLY.includes(action)) {
      // a repeated request gets the first answer, without rolling again
      const stored = await deps.findAction(combatId, key);
      if (stored) return json(200, { result: stored.result, replayed: true });
    }
    const loaded = await deps.loadCombat(combatId);
    if (!loaded || loaded.combat.campaignId !== campaignId) throw new HttpError(404, 'No such combat in this campaign');
    if (!READ_ONLY.includes(action)) {
      const version = body.version;
      if (typeof version !== 'number' || !Number.isInteger(version)) throw new HttpError(400, 'version is missing');
      if (version !== loaded.combat.version) {
        throw new HttpError(409, 'The combat changed: refresh and try again', { version: loaded.combat.version });
      }
    }
    return await HANDLERS[action]({ deps, token, userId, role, isDm, body, action, key, loaded });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message, ...e.extra });
    reportError(deps.log, 'unhandled error', e);
    return json(500, { error: 'Something went wrong on the server' });
  }
}
