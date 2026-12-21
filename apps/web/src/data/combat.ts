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

/** The part of get_combat_view the placeholder combat screen shows: the order of play and whose turn it is. */
export interface CombatOverview {
  id: string;
  name: string;
  status: 'setup' | 'active' | 'ended';
  round: number;
  currentCombatantId: string | null;
  combatants: { id: string; name: string; side: CombatSide; initiative: number | null }[];
}

/** What any member may see of a combat: hidden combatants are left out, monsters show no numbers. */
export async function getCombatOverview(combatId: string): Promise<CombatOverview> {
  const { data, error } = await supabase.rpc('get_combat_view', { p_combat: combatId });
  if (error) throw toDataError(error);
  const view = (data ?? {}) as {
    combat?: Omit<CombatOverview, 'combatants'>;
    combatants?: CombatOverview['combatants'];
  };
  if (!view.combat) throw new DataError('not-found', 'We could not find that combat.');
  return {
    ...view.combat,
    combatants: (view.combatants ?? []).map(({ id, name, side, initiative }) => ({ id, name, side, initiative })),
  };
}
