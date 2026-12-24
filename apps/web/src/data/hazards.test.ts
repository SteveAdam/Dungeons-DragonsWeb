import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import { applyHazard, listHazardLog, listHazardSubjects } from './hazards';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn(), functions: { invoke: vi.fn() } } }));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
beforeEach(() => vi.clearAllMocks());

describe('hazards (P6-10)', () => {
  it('applies a hazard through the roll function and returns each character’s result', async () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValue({
      data: { hazard: 'fall', results: [{ characterId: 'ch1', name: 'Faller', damage: 12, rolls: [4, 2, 6] }] },
      error: null,
    } as never);
    const results = await applyHazard({
      campaignId: 'c1',
      hazard: 'fall',
      heightFt: 30,
      targets: [{ characterId: 'ch1', exhaustion: 0 }],
    });
    expect(supabase.functions.invoke).toHaveBeenCalledWith('roll', {
      body: {
        action: 'hazard',
        campaignId: 'c1',
        hazard: 'fall',
        heightFt: 30,
        targets: [{ characterId: 'ch1', exhaustion: 0 }],
      },
    });
    expect(results[0]).toMatchObject({ damage: 12, rolls: [4, 2, 6] });
  });

  it('refuses a hazard with no one to apply it to, without calling the server', async () => {
    await expect(applyHazard({ campaignId: 'c1', hazard: 'fall', targets: [] })).rejects.toMatchObject({
      kind: 'validation',
    });
    await expect(
      applyHazard({ campaignId: 'c1', hazard: 'cold', targets: [{ characterId: 'ch1', exhaustion: 0 }] }),
    ).rejects.toMatchObject({ kind: 'validation' });
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('reads the hazard log, newest first', async () => {
    const q = from({
      data: [
        {
          id: 2,
          character_id: 'ch1',
          character_name: 'Faller',
          hazard: 'fall',
          damage: 12,
          hp_before: 20,
          hp_after: 11,
          exhaustion_before: 0,
          exhaustion_after: 0,
          conditions_added: ['prone'],
          details: { rolls: [4, 2, 6] },
          at: '2026-12-23T10:00:00Z',
        },
      ],
      error: null,
    });
    const [entry] = await listHazardLog('c1');
    expect(q.order).toHaveBeenCalledWith('id', { ascending: false });
    expect(entry).toMatchObject({
      hazard: 'fall',
      hpAfter: 11,
      conditionsAdded: ['prone'],
      details: { rolls: [4, 2, 6] },
    });
  });

  it('reads what the hazards need from each sheet', async () => {
    from({
      data: [
        {
          id: 'ch1',
          name: 'Faller',
          exhaustion: 1,
          sheet: {
            abilityScores: { con: 14 },
            size: 'small',
            armor: { dexCap: 2 },
            hp: { current: 9, max: 12, temp: 0 },
          },
        },
        { id: 'ch2', name: 'Bare', exhaustion: 0, sheet: {} },
      ],
      error: null,
    });
    const [a, b] = await listHazardSubjects('c1');
    expect(a).toMatchObject({
      conModifier: 2,
      size: 'small',
      mediumOrHeavyArmor: true,
      exhaustion: 1,
      hp: { current: 9 },
    });
    expect(b).toMatchObject({ conModifier: 0, size: 'medium', mediumOrHeavyArmor: false });
  });
});
