import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import {
  CombatConflict,
  combatAction,
  fullTurnResources,
  getCombatView,
  previewAttack,
  startEncounter,
  type EncounterPlan,
} from './combat';

vi.mock('../lib/supabase', () => ({
  supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } },
}));

const invoke = vi.mocked(supabase.functions.invoke);
const PLAN: EncounterPlan = {
  planId: '11111111-1111-4111-8111-111111111111',
  campaignId: 'c1',
  name: 'Mourning Wood',
  mapId: 'm1',
  grid: { squareFt: 5, pxPerSquare: 64 },
  settings: { showMonsterOdds: false, groupedInitiative: true },
  combatants: [
    { characterId: 'ch1', x: 0, y: 0, hidden: false },
    { monsterRef: 'srd:wolf', name: 'Wolf 1', side: 'enemy', kind: 'monster', x: 5, y: 0, hidden: false },
    { monsterRef: 'srd:wolf', name: 'Wolf 2', side: 'enemy', kind: 'monster', x: 5, y: 1, hidden: true },
  ],
  surprised: ['enemy'],
};
const ok = (data: object) => ({ data, error: null }) as never;
const bodies = () => invoke.mock.calls.map(c => (c[1] as { body: Record<string, unknown> }).body);

beforeEach(() => {
  invoke.mockReset();
  invoke
    .mockResolvedValueOnce(ok({ result: { combatId: PLAN.planId }, version: 1 }))
    .mockResolvedValueOnce(ok({ result: { added: [{ id: 'x1' }, { id: 'x2' }, { id: 'x3' }] }, version: 2 }))
    .mockResolvedValueOnce(ok({ result: {}, version: 3 }))
    .mockResolvedValueOnce(ok({ result: {}, version: 4 }));
});

describe('startEncounter', () => {
  it('creates, adds, rolls Initiative and starts, each with the version before it and a key of its own', async () => {
    const steps: string[] = [];
    await expect(startEncounter(PLAN, s => steps.push(s))).resolves.toBe(PLAN.planId);
    expect(steps).toEqual(['create', 'add', 'initiative', 'start']);
    const sent = bodies();
    expect(sent.map(b => [b.action, b.version, b.idempotencyKey])).toEqual([
      ['create_combat', 0, `${PLAN.planId}-create`],
      ['add_combatants', 1, `${PLAN.planId}-add`],
      ['roll_initiative', 2, `${PLAN.planId}-initiative`],
      ['start', 3, `${PLAN.planId}-start`],
    ]);
    expect(sent.every(b => b.combatId === PLAN.planId && b.campaignId === 'c1')).toBe(true);
    expect(invoke.mock.calls.every(c => c[0] === 'combat')).toBe(true);
  });

  it('sends the map, grid and settings, and only intent: no bonuses, dice or damage', async () => {
    await startEncounter(PLAN);
    const [create, add] = bodies();
    expect(create).toMatchObject({
      name: 'Mourning Wood',
      mapId: 'm1',
      grid: { squareFt: 5, pxPerSquare: 64 },
      settings: { showMonsterOdds: false, groupedInitiative: true, diagonalRule: 'chebyshev' },
    });
    expect(add.combatants).toEqual(PLAN.combatants);
    expect(JSON.stringify(bodies())).not.toMatch(/bonus|damage|dice/i);
  });

  it('marks the combatants of a surprised side by the ids the server gave them', async () => {
    await startEncounter(PLAN);
    expect(bodies()[2].surprised).toEqual(['x2', 'x3']);
  });

  it('a surprised party means the characters', async () => {
    await startEncounter({ ...PLAN, surprised: ['party'] });
    expect(bodies()[2].surprised).toEqual(['x1']);
  });

  it('nobody surprised sends no list', async () => {
    await startEncounter({ ...PLAN, surprised: [] });
    expect(bodies()[2]).not.toHaveProperty('surprised');
  });

  it('starting again after a failure sends the same keys, so the server replays what went through', async () => {
    invoke.mockReset();
    invoke
      .mockResolvedValueOnce(ok({ result: { combatId: PLAN.planId }, version: 1 }))
      .mockResolvedValueOnce({ data: null, error: new Error('network') } as never);
    await expect(startEncounter(PLAN)).rejects.toBeTruthy();
    const first = bodies().map(b => b.idempotencyKey);
    invoke.mockReset();
    invoke
      .mockResolvedValueOnce(ok({ result: { combatId: PLAN.planId }, replayed: true }))
      .mockResolvedValueOnce(ok({ result: { added: [{ id: 'x1' }, { id: 'x2' }, { id: 'x3' }] }, version: 2 }))
      .mockResolvedValueOnce(ok({ result: {}, version: 3 }))
      .mockResolvedValueOnce(ok({ result: {}, version: 4 }));
    await startEncounter(PLAN);
    expect(
      bodies()
        .map(b => b.idempotencyKey)
        .slice(0, 2),
    ).toEqual(first);
  });
});

describe('getCombatView', () => {
  it('reads the masked view: the order, the log with its dice, and the grid with its defaults', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce(
      ok({
        combat: { id: 'k1', name: 'Mourning Wood', status: 'active', round: 1, version: 5, currentCombatantId: 'a' },
        combatants: [
          { id: 'a', name: 'Wolf 1', side: 'enemy', initiative: 17, healthBand: 'unhurt' },
          { id: 'b', name: 'Brannoc', side: 'party', initiative: 12, hp: 44, conditions: ['prone'] },
        ],
        log: [
          { seq: 1, kind: 'turn', payload: { round: 1 }, createdAt: 't' },
          { seq: 2, kind: 'attack', payload: {}, createdAt: 't', roll: { dice: [14], kept: 14, bonus: 5, total: 19 } },
        ],
      }),
    );
    const view = await getCombatView('k1');
    expect(supabase.rpc).toHaveBeenCalledWith('get_combat_view', { p_combat: 'k1' });
    expect(view.combatants.map(c => c.name)).toEqual(['Wolf 1', 'Brannoc']);
    expect(view.combatants[0].conditions).toEqual([]);
    expect(view.combatants[1].conditions).toEqual(['prone']);
    expect(view.combat.grid).toEqual({ squareFt: 5, pxPerSquare: 70 });
    expect(view.log.map(l => l.roll?.total ?? null)).toEqual([null, 19]);
  });

  it('an empty answer is not found', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce(ok({}));
    await expect(getCombatView('k1')).rejects.toMatchObject({ kind: 'not-found' });
  });
});

describe('combatAction', () => {
  const view = { combat: { id: 'k1', version: 7 } } as never;
  const httpError = (status: number, body: object) =>
    ({
      data: null,
      error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(body), { status }) },
    }) as never;

  it('sends the version the screen saw and a fresh key each time', async () => {
    invoke.mockReset();
    invoke.mockResolvedValue(ok({ result: { feet: 10 }, version: 8 }));
    await expect(combatAction(view, 'c1', 'move', { path: [{ x: 1, y: 0 }] })).resolves.toEqual({ feet: 10 });
    await combatAction(view, 'c1', 'next_turn');
    const [a, b] = bodies();
    expect(a).toMatchObject({ action: 'move', campaignId: 'c1', combatId: 'k1', version: 7, path: [{ x: 1, y: 0 }] });
    expect(String(a.idempotencyKey).length).toBeGreaterThanOrEqual(8);
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey);
  });

  it('a stale version is a conflict; the rules refusing is an ordinary error with the reason', async () => {
    invoke.mockReset();
    invoke.mockResolvedValueOnce(httpError(409, { error: 'The combat changed: refresh and try again', version: 9 }));
    await expect(combatAction(view, 'c1', 'attack')).rejects.toBeInstanceOf(CombatConflict);
    invoke.mockResolvedValueOnce(httpError(409, { error: 'It is not Wolf 1’s turn' }));
    await expect(combatAction(view, 'c1', 'attack')).rejects.toMatchObject({
      kind: 'validation',
      message: 'It is not Wolf 1’s turn',
    });
  });
});

describe('previewAttack and the economy', () => {
  it('asks the function for the odds without a version or key', async () => {
    invoke.mockReset();
    invoke.mockResolvedValueOnce(ok({ weapon: 'Shortbow', bonus: 5, chance: null }));
    const args = { campaignId: 'c1', combatId: 'k1', attackerId: 'a', targetId: 'b', weaponId: 'w' };
    await expect(previewAttack(args)).resolves.toMatchObject({ weapon: 'Shortbow', chance: null });
    expect(bodies()[0]).toEqual({ action: 'preview_attack', ...args });
  });

  it('fills a fresh turn from the Speed', () => {
    expect(fullTurnResources({ speed: 25 })).toEqual({
      actions: 1,
      bonusActions: 1,
      reactions: 1,
      movementRemainingFt: 25,
      attacksRemaining: 0,
      attacksPerAction: 1,
      speedFt: 25,
    });
    expect(fullTurnResources({ speed: 30, resources: { actions: 0, movementRemainingFt: 10 } })).toMatchObject({
      actions: 0,
      movementRemainingFt: 10,
      speedFt: 30,
    });
  });
});
