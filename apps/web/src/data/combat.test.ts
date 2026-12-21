import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { getCombatOverview, startEncounter, type EncounterPlan } from './combat';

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

describe('getCombatOverview', () => {
  it('reads the masked view and keeps the order, names and Initiative', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce(
      ok({
        combat: { id: 'k1', name: 'Mourning Wood', status: 'active', round: 1, currentCombatantId: 'a' },
        combatants: [
          { id: 'a', name: 'Wolf 1', side: 'enemy', initiative: 17, healthBand: 'unhurt' },
          { id: 'b', name: 'Brannoc', side: 'party', initiative: 12, hp: 44 },
        ],
      }),
    );
    const view = await getCombatOverview('k1');
    expect(supabase.rpc).toHaveBeenCalledWith('get_combat_view', { p_combat: 'k1' });
    expect(view.combatants).toEqual([
      { id: 'a', name: 'Wolf 1', side: 'enemy', initiative: 17 },
      { id: 'b', name: 'Brannoc', side: 'party', initiative: 12 },
    ]);
    expect(view.currentCombatantId).toBe('a');
  });

  it('an empty answer is not found', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce(ok({}));
    await expect(getCombatOverview('k1')).rejects.toMatchObject({ kind: 'not-found' });
  });
});
