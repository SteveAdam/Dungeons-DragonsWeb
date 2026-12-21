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

export type CombatActionName = 'move' | 'take_action' | 'attack' | 'next_turn';

/**
 * One action of the current turn. It carries the version the screen last saw, so an action made against an old
 * picture of the table is refused (CombatConflict) instead of applied. Each call has its own key.
 */
export async function combatAction(
  view: Pick<CombatView, 'combat'>,
  campaignId: string,
  action: CombatActionName,
  args: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const answer = await invokeCombat({
    ...args,
    action,
    campaignId,
    combatId: view.combat.id,
    version: view.combat.version,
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
