// P5-5: setting a combat up through the combat Edge Function (P5-4). The client sends intent only; the server rolls.
import { supabase } from '../lib/supabase';
import { DataError, toDataError } from './errors';
import { functionError } from './rolls';

export type CombatSide = 'party' | 'enemy' | 'neutral';

/** One combatant to add: a character, or a monster or ally from the library. Positions are grid cells. */
export type PlannedCombatant = { x: number | null; y: number | null; hidden: boolean } & (
  { characterId: string } | { monsterRef: string; name: string; side: CombatSide; kind: 'monster' | 'npc' }
);

export interface EncounterPlan {
  /** Becomes the combat's id, and the root of every idempotency key, so starting again after a failure is safe. */
  planId: string;
  campaignId: string;
  name: string;
  mapId: string | null;
  grid: { squareFt: number; pxPerSquare: number };
  settings: { showMonsterOdds: boolean; groupedInitiative: boolean };
  combatants: PlannedCombatant[];
  /** The sides that are surprised: they roll Initiative with Disadvantage. */
  surprised: CombatSide[];
}

interface Answer {
  result?: Record<string, unknown>;
  version?: number;
  replayed?: boolean;
}

async function call(body: Record<string, unknown>): Promise<Answer> {
  const { data, error } = await supabase.functions.invoke('combat', { body });
  if (error) throw await functionError(error);
  return (data ?? {}) as Answer;
}

export type StartStep = 'create' | 'add' | 'initiative' | 'start';

/**
 * Creates the combat, adds everyone, rolls Initiative (with the surprised sides at Disadvantage) and starts it.
 * Each step has its own key built from the plan id, so calling this again after a failure replays the steps that
 * went through and carries on from the one that did not. The combat is new and only the DM sets it up, so each step
 * expects the version the one before it made: 0, 1, 2 and 3. Returns the combat's id.
 */
export async function startEncounter(plan: EncounterPlan, onStep?: (step: StartStep) => void): Promise<string> {
  const base = { campaignId: plan.campaignId, combatId: plan.planId };
  const key = (step: StartStep) => `${plan.planId}-${step}`;

  onStep?.('create');
  await call({
    ...base,
    action: 'create_combat',
    version: 0,
    idempotencyKey: key('create'),
    name: plan.name,
    ...(plan.mapId ? { mapId: plan.mapId } : {}),
    grid: plan.grid,
    settings: { ...plan.settings, diagonalRule: 'chebyshev' },
  });

  onStep?.('add');
  const added = await call({
    ...base,
    action: 'add_combatants',
    version: 1,
    idempotencyKey: key('add'),
    combatants: plan.combatants,
  });
  const ids = ((added.result?.added ?? []) as { id: string }[]).map(a => a.id);
  const surprised = new Set(plan.surprised);
  const surprisedIds = plan.combatants.flatMap((c, i) =>
    surprised.has('characterId' in c ? 'party' : c.side) && ids[i] ? [ids[i]] : [],
  );

  onStep?.('initiative');
  await call({
    ...base,
    action: 'roll_initiative',
    version: 2,
    idempotencyKey: key('initiative'),
    ...(surprisedIds.length ? { surprised: surprisedIds } : {}),
  });

  onStep?.('start');
  await call({ ...base, action: 'start', version: 3, idempotencyKey: key('start') });
  return plan.planId;
}

// P5-6: THE COMBAT SCREEN ------------------------------------------------------------------------------------------

export type CreatureSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';
export type DiagonalRule = 'chebyshev' | 'alternating' | 'euclidean';
export type HealthBand = 'unhurt' | 'wounded' | 'bloodied' | 'near_death' | 'down';

/** What a combatant may still do this turn. The function fills in what is missing; so does fullTurnResources. */
export interface TurnResources {
  actions: number;
  bonusActions: number;
  reactions: number;
  movementRemainingFt: number;
  attacksRemaining: number;
  attacksPerAction: number;
  speedFt: number;
}

/**
 * One combatant as a member sees it. Hidden combatants are never sent. Characters show their hit points to the
 * table; their owner also gets armour class, Speed and the action economy. Monsters show a health band only.
 */
export interface ViewCombatant {
  id: string;
  kind: 'character' | 'monster' | 'npc';
  name: string;
  side: CombatSide;
  size: CreatureSize;
  x: number | null;
  y: number | null;
  initiative: number | null;
  conditions: string[];
  defeated: boolean;
  characterId: string | null;
  mine: boolean;
  hp?: number;
  hpMax?: number;
  hpTemp?: number;
  healthBand?: HealthBand;
  ac?: number;
  speed?: number;
  resources?: Partial<TurnResources> & Record<string, unknown>;
  /** P5-9: the spell held with Concentration, and the save due; for the DM and the character's own player. */
  concentration?: { spellId: string | null; pendingDc?: number | null } | null;
  /** P5-10: the death saves (the pips): for the DM and the character's own player only. */
  deathSaves?: DeathSaves | null;
  /** P5-7: only in the DM's view: players never receive a hidden combatant at all. */
  hidden?: boolean;
}

/** The dice of a public roll: the d20s, which one counted, the bonus and the total. */
export interface LogRoll {
  dice: number[];
  kept: number;
  bonus: number;
  total: number;
  mode: 'normal' | 'advantage' | 'disadvantage';
}

export interface LogEntry {
  seq: number;
  kind: string;
  payload: Record<string, unknown>;
  createdAt: string;
  roll: LogRoll | null;
}

export interface CombatView {
  combat: {
    id: string;
    name: string;
    status: 'setup' | 'active' | 'ended';
    round: number;
    version: number;
    mapId: string | null;
    grid: { squareFt: number; pxPerSquare: number };
    settings: { showMonsterOdds: boolean; diagonalRule: DiagonalRule };
    /** Null between turns, before the start, and on a hidden combatant's turn. */
    currentCombatantId: string | null;
  };
  /** In the order of play. */
  combatants: ViewCombatant[];
  /** Public entries, oldest first. */
  log: LogEntry[];
}

/** get_combat_view: what any member may see of a combat, masked by the database (0039, 0040). */
export async function getCombatView(combatId: string): Promise<CombatView> {
  const { data, error } = await supabase.rpc('get_combat_view', { p_combat: combatId });
  if (error) throw toDataError(error);
  const view = (data ?? {}) as Partial<CombatView>;
  if (!view.combat) throw new DataError('not-found', 'We could not find that combat.');
  return {
    combat: {
      ...view.combat,
      grid: { squareFt: view.combat.grid?.squareFt ?? 5, pxPerSquare: view.combat.grid?.pxPerSquare ?? 70 },
    },
    combatants: (view.combatants ?? []).map(c => ({ ...c, conditions: c.conditions ?? [] })),
    log: (view.log ?? []).map(l => ({ ...l, roll: l.roll ?? null })),
  };
}

/** The economy with the function's defaults filled in (a fresh turn: one of each, the full Speed). */
export function fullTurnResources(c: Pick<ViewCombatant, 'resources' | 'speed'>): TurnResources {
  const r = c.resources ?? {};
  const speed = typeof r.speedFt === 'number' ? r.speedFt : (c.speed ?? 30);
  const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
  return {
    actions: num(r.actions, 1),
    bonusActions: num(r.bonusActions, 1),
    reactions: num(r.reactions, 1),
    movementRemainingFt: num(r.movementRemainingFt, speed),
    attacksRemaining: num(r.attacksRemaining, 0),
    attacksPerAction: num(r.attacksPerAction, 1),
    speedFt: speed,
  };
}

/** Someone else changed the combat first: the screen refetches and the player tries again. */
export class CombatConflict extends Error {
  constructor() {
    super('The table moved on; try again.');
    this.name = 'CombatConflict';
  }
}

async function invokeCombat(body: Record<string, unknown>): Promise<Answer> {
  const { data, error } = await supabase.functions.invoke('combat', { body });
  if (error) {
    // the function answers a stale version with 409 and the version it has; other 409s are the rules refusing
    const e = error as { name?: string; context?: Response };
    if (e.name === 'FunctionsHttpError' && e.context?.status === 409) {
      const parsed = await e.context
        .clone()
        .json()
        .catch(() => null);
      if (parsed && typeof parsed === 'object' && 'version' in parsed) throw new CombatConflict();
    }
    throw await functionError(error);
  }
  return (data ?? {}) as Answer;
}

export type CombatActionName =
  | 'move'
  | 'take_action'
  | 'attack'
  | 'next_turn'
  // P5-7: the DM's
  | 'apply_damage'
  | 'heal'
  | 'set_temp_hp'
  | 'set_hp'
  | 'apply_condition'
  | 'remove_condition'
  | 'condition_save'
  | 'concentration_save'
  | 'set_hidden'
  | 'set_notes'
  | 'reorder_initiative'
  | 'add_combatants'
  | 'remove_combatant'
  | 'roll_initiative'
  | 'save_action'
  | 'log_action'
  | 'undo_last'
  // P5-9: spells
  | 'cast_spell'
  | 'end_concentration'
  // P5-10: the downed flow and the end
  | 'death_save'
  | 'stabilise'
  | 'end_combat'
  // P5-12: grapple and shove
  | 'unarmed';

/**
 * One action of the current turn. It carries the version the screen last saw, so an action made against an old
 * picture of the table is refused (CombatConflict) instead of applied. Each call has its own key.
 */
export async function combatAction(
  view: Pick<CombatView, 'combat'>,
  campaignId: string,
  action: CombatActionName,
  args: Record<string, unknown> = {},
  /** P5-7: a macro's later steps expect the versions its earlier steps made. */
  version: number = view.combat.version,
): Promise<Record<string, unknown>> {
  const answer = await invokeCombat({
    ...args,
    action,
    campaignId,
    combatId: view.combat.id,
    version,
    idempotencyKey: crypto.randomUUID(),
  });
  return answer.result ?? {};
}

export interface RollModeReason {
  text: string;
  kind: 'advantage' | 'disadvantage';
  cancelled: boolean;
}

/** preview_attack: the odds the server will roll with. Chance and critChance are null when the DM hides them. */
export interface AttackPreview {
  weapon: string;
  bonus: number;
  allowed: boolean;
  refusal: string | null;
  mode: { mode: 'normal' | 'advantage' | 'disadvantage'; reasons: RollModeReason[] };
  band: 'reach' | 'normal' | 'long' | 'out';
  cover: 'none' | 'half' | 'three_quarters' | 'total';
  distanceFt: number;
  notes: string[];
  chance: number | null;
  critChance: number | null;
}

export async function previewAttack(args: {
  campaignId: string;
  combatId: string;
  attackerId: string;
  targetId: string;
  weaponId: string;
}): Promise<AttackPreview> {
  const { data, error } = await supabase.functions.invoke('combat', { body: { action: 'preview_attack', ...args } });
  if (error) throw await functionError(error);
  return data as AttackPreview;
}

// P5-9: SPELLS ----------------------------------------------------------------------------------------------------

export interface SpellAreaTemplate {
  shape: 'sphere' | 'cube' | 'cone' | 'line' | 'cylinder' | 'emanation';
  sizeFt: number;
  widthFt?: number;
  heightFt?: number;
}

/** Where an area spell goes: a point in squares (corners are whole numbers) and a direction in degrees. */
export interface SpellAim {
  origin: { x: number; y: number };
  direction: number;
}

/** What a spell would do, from the function: whom it reaches (names only), its save or attack odds, or why not. */
export interface SpellPreview {
  allowed: boolean;
  refusal?: string;
  spell?: string;
  level?: number;
  slotLevel?: number | null;
  castingTime?: 'action' | 'bonus' | 'reaction' | 'long';
  range?: string;
  concentration?: boolean;
  components?: string;
  manual?: boolean;
  attack?: Omit<AttackPreview, 'weapon'> | null;
  save?: { ability: string; dc: number } | null;
  damageDice?: string | null;
  healingDice?: string | null;
  template?: SpellAreaTemplate | null;
  cells?: string[];
  targets?: { id: string; name: string; side: CombatSide }[];
}

export interface SpellCastRequest {
  casterId: string;
  spell: string;
  slotLevel?: number | null;
  targetIds?: string[];
  area?: SpellAim;
}

export async function previewSpell(args: SpellCastRequest & { campaignId: string; combatId: string }) {
  const { data, error } = await supabase.functions.invoke('combat', { body: { action: 'preview_spell', ...args } });
  if (error) throw await functionError(error);
  return data as SpellPreview;
}

/** One target's part in a cast, as the function answered it. Totals only for characters (or for the DM). */
export interface SpellOutcome {
  combatantId: string;
  name: string;
  saved?: boolean | null;
  hit?: boolean;
  critical?: boolean;
  damage: number;
  healing?: number;
  condition?: string | null;
  unreached?: boolean;
  total?: number | null;
}

/** The DC and the odds of a pending Concentration save. */
export interface SavePreview {
  spell: string;
  dc: number;
  bonus: number;
  mode: 'normal' | 'advantage' | 'disadvantage';
  chance: number;
}

export async function previewSave(args: { campaignId: string; combatId: string; combatantId: string }) {
  const { data, error } = await supabase.functions.invoke('combat', { body: { action: 'preview_save', ...args } });
  if (error) throw await functionError(error);
  return data as SavePreview;
}

// P5-7: THE DM'S VIEW ---------------------------------------------------------------------------------------------

/** A stat block as the combat function stored it: the library's monster shape (SRD or the DM's own). */
export type CombatStatBlock = Record<string, unknown> & {
  name?: string;
  attacks?: {
    name: string;
    attackBonus?: number;
    reachOrRange?: string;
    damage: { dice: string; type: string }[];
    saveDc?: number;
    saveAbility?: string;
    limited?: boolean;
  }[];
  actions?: { name: string; description: string }[];
  bonusActions?: { name: string; description: string }[];
  reactions?: { name: string; description: string }[];
  legendaryActions?: { name: string; description: string }[];
  traits?: { name: string; description: string }[];
};

/** Everything about a combatant, for the DM only. */
/** A character's death saves: dying with successes and failures, stable, dead, or up. */
export interface DeathSaves {
  status: 'up' | 'dying' | 'stable' | 'dead';
  successes: number;
  failures: number;
}

export interface DmCombatant extends ViewCombatant {
  hidden: boolean;
  hp: number;
  hpMax: number;
  hpTemp: number;
  ac: number;
  speed: number;
  monsterRef: string | null;
  statBlock: CombatStatBlock | null;
  notes: string;
  concentration: { spellId: string; pendingDc: number | null } | null;
}

/** A timer on the combat: a Weapon Mastery mark, or (P5-7) a timed condition with its repeated save. */
export interface CombatMark {
  id: string;
  kind: 'sap' | 'slow' | 'vex' | 'condition';
  sourceId: string;
  targetId: string;
  at: 'start_of_turn' | 'end_of_turn';
  combatantId: string;
  turnsFromNow: number;
  condition?: string;
  endless?: boolean;
  save?: { ability: string; dc: number };
}

export interface DmLogEntry extends LogEntry {
  visibility: 'public' | 'dm';
}

export interface CombatDmView extends CombatView {
  combat: CombatView['combat'] & { marks: CombatMark[] };
  combatants: DmCombatant[];
  log: DmLogEntry[];
  canUndo: boolean;
}

interface DmRow {
  id: string;
  kind: ViewCombatant['kind'];
  name: string;
  side: CombatSide;
  size: CreatureSize;
  x: number | null;
  y: number | null;
  initiative: number | null;
  conditions: string[] | null;
  defeated: boolean;
  removed: boolean;
  hidden: boolean;
  character_id: string | null;
  monster_ref: string | null;
  hp_current: number;
  hp_max: number;
  hp_temp: number;
  ac: number;
  speed: number;
  resources: ViewCombatant['resources'];
  concentration: DmCombatant['concentration'];
  death_saves: DeathSaves | null;
  statBlock: CombatStatBlock | null;
  notes: string | null;
}

/** get_combat_dm: the whole combat, hidden combatants, exact numbers, stat blocks, notes and the full log. */
export async function getCombatDm(combatId: string): Promise<CombatDmView> {
  const { data, error } = await supabase.rpc('get_combat_dm', { p_combat: combatId });
  if (error) throw toDataError(error);
  const raw = (data ?? {}) as {
    combat?: Record<string, unknown>;
    combatants?: DmRow[];
    log?: {
      seq: number;
      kind: string;
      payload: Record<string, unknown>;
      created_at: string;
      visibility: 'public' | 'dm';
    }[];
    canUndo?: boolean;
  };
  const c = raw.combat;
  if (!c) throw new DataError('not-found', 'We could not find that combat.');
  const order = (c.turn_order as string[] | null) ?? [];
  const settings = (c.settings ?? {}) as Partial<CombatView['combat']['settings']>;
  const grid = (c.grid ?? {}) as Partial<CombatView['combat']['grid']>;
  const status = c.status as CombatView['combat']['status'];
  const combatants = (raw.combatants ?? [])
    .filter(r => !r.removed)
    .map((r): DmCombatant => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      side: r.side,
      size: r.size,
      x: r.x,
      y: r.y,
      initiative: r.initiative,
      conditions: r.conditions ?? [],
      defeated: r.defeated,
      characterId: r.character_id,
      mine: false,
      hidden: r.hidden,
      hp: r.hp_current,
      hpMax: r.hp_max,
      hpTemp: r.hp_temp,
      ac: r.ac,
      speed: r.speed,
      resources: r.resources,
      monsterRef: r.monster_ref,
      statBlock: r.statBlock,
      notes: r.notes ?? '',
      concentration: r.concentration,
      deathSaves: r.death_saves,
    }));
  return {
    combat: {
      id: c.id as string,
      name: c.name as string,
      status,
      round: c.round as number,
      version: c.version as number,
      mapId: (c.map_id as string | null) ?? null,
      grid: { squareFt: grid.squareFt ?? 5, pxPerSquare: grid.pxPerSquare ?? 70 },
      settings: {
        showMonsterOdds: settings.showMonsterOdds ?? true,
        diagonalRule: settings.diagonalRule ?? 'chebyshev',
      },
      currentCombatantId: status === 'active' ? (order[(c.turn_index as number) ?? 0] ?? null) : null,
      marks: (c.marks as CombatMark[] | null) ?? [],
    },
    combatants,
    log: (raw.log ?? []).map(l => ({
      seq: l.seq,
      kind: l.kind,
      payload: l.payload ?? {},
      createdAt: l.created_at,
      roll: null,
      visibility: l.visibility,
    })),
    canUndo: !!raw.canUndo,
  };
}

export interface DamagePreview {
  byType: Record<string, number>;
  total: number;
  hpBefore: number;
  tempBefore: number;
  hpAfter: number;
  tempAfter: number;
  down: boolean;
  concentration: { spellId: string; dc: number | null } | null;
}

/** preview_damage: what damage would do, resistances and all, without doing it (DM only). */
export async function previewDamage(args: {
  campaignId: string;
  combatId: string;
  combatantId: string;
  parts: { amount: number; type: string }[];
  critical: boolean;
}): Promise<DamagePreview> {
  const { data, error } = await supabase.functions.invoke('combat', { body: { action: 'preview_damage', ...args } });
  if (error) throw await functionError(error);
  return data as DamagePreview;
}

// P5-10: THE END OF A COMBAT ----------------------------------------------------------------------------------------

/** What the DM confirms before ending: the defeated monsters and their XP, the Party's split, damage dealt and taken. */
export interface EndSummary {
  monsters: { id: string; name: string; xp: number }[];
  totalXp: number;
  members: number;
  each: number;
  remainder: number;
  combatants: { id: string; name: string; side: string; dealt: number; taken: number }[];
  unsourced: number;
  partyId: string | null;
  note: string;
}

/** The combat function's end summary (DM only). */
export async function getEndSummary(args: { campaignId: string; combatId: string }): Promise<EndSummary> {
  const { data, error } = await supabase.functions.invoke('combat', { body: { action: 'end_summary', ...args } });
  if (error) throw await functionError(error);
  return data as EndSummary;
}

export interface CombatHistoryRow {
  id: string;
  name: string;
  status: 'setup' | 'active' | 'ended';
  round: number;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

/** list_combats: every combat for the DM; for a player, the combats their characters were in. Newest first. */
export async function listCombats(campaignId: string): Promise<CombatHistoryRow[]> {
  const { data, error } = await supabase.rpc('list_combats', { p_campaign: campaignId });
  if (error) throw toDataError(error);
  return (data ?? []).map(r => ({
    id: r.id,
    name: r.name,
    status: r.status as CombatHistoryRow['status'],
    round: r.round,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    createdAt: r.created_at,
  }));
}
