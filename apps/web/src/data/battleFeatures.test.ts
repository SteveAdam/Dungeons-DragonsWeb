import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import {
  createBattleFeature,
  deleteBattleFeature,
  listBattleFeatures,
  updateBattleFeature,
  validateFeature,
} from './battleFeatures';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn() } }));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
beforeEach(() => vi.clearAllMocks());

const ROW = {
  id: 'f1',
  map_id: 'm1',
  kind: 'obstacle',
  points: [
    { x: 10, y: 10 },
    { x: 10, y: 90 },
  ],
  cover_level: 'half',
  label: 'Low wall',
};

describe('battle features', () => {
  it('lists a map’s features, keeping only well-formed points', async () => {
    const q = from({
      data: [ROW, { ...ROW, id: 'f2', kind: 'difficult_terrain', cover_level: null, points: [{ x: 'a' }] }],
      error: null,
    });
    const list = await listBattleFeatures('m1');
    expect(q.eq).toHaveBeenCalledWith('map_id', 'm1');
    expect(list[0]).toEqual({
      id: 'f1',
      mapId: 'm1',
      kind: 'obstacle',
      points: ROW.points,
      cover: 'half',
      label: 'Low wall',
    });
    expect(list[1]).toMatchObject({ kind: 'difficult_terrain', cover: null, points: [] });
  });

  it('creates one with snake_case columns', async () => {
    const q = from({ data: ROW, error: null });
    await createBattleFeature({ mapId: 'm1', kind: 'obstacle', points: ROW.points, cover: 'half', label: 'Low wall' });
    expect(q.insert).toHaveBeenCalledWith({
      map_id: 'm1',
      kind: 'obstacle',
      points: ROW.points,
      cover_level: 'half',
      label: 'Low wall',
    });
  });

  it('edits the label and cover, and deletes', async () => {
    const q = from({ data: { ...ROW, label: 'Wall' }, error: null });
    expect((await updateBattleFeature('f1', { label: ' Wall ', cover: 'three_quarters' })).label).toBe('Wall');
    expect(q.update).toHaveBeenCalledWith({ label: 'Wall', cover_level: 'three_quarters' });
    const d = from({ data: null, error: null });
    await deleteBattleFeature('f1');
    expect(d.delete).toHaveBeenCalled();
    expect(d.eq).toHaveBeenCalledWith('id', 'f1');
  });

  it('reports a refusal', async () => {
    from({ data: null, error: { code: '42501', message: 'permission denied' } });
    await expect(listBattleFeatures('m1')).rejects.toBeTruthy();
  });
});

describe('validateFeature', () => {
  const map = { width: 100, height: 50 };
  it('rounds the points and keeps them on the map', () => {
    const f = validateFeature(
      {
        mapId: 'm1',
        kind: 'difficult_terrain',
        label: ' Bog ',
        cover: 'half',
        points: [
          { x: -4, y: 2.6 },
          { x: 140, y: 10 },
          { x: 50, y: 70 },
        ],
      },
      map,
    );
    expect(f).toEqual({
      mapId: 'm1',
      kind: 'difficult_terrain',
      label: 'Bog',
      cover: null,
      points: [
        { x: 0, y: 3 },
        { x: 100, y: 10 },
        { x: 50, y: 50 },
      ],
    });
  });
  it('needs enough points, and a cover level for an obstacle', () => {
    const two = [
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ];
    expect(() =>
      validateFeature({ mapId: 'm1', kind: 'difficult_terrain', label: '', cover: null, points: two }, map),
    ).toThrow(/three points/);
    expect(() => validateFeature({ mapId: 'm1', kind: 'obstacle', label: '', cover: null, points: two }, map)).toThrow(
      /cover/,
    );
    expect(
      validateFeature({ mapId: 'm1', kind: 'obstacle', label: '', cover: 'total', points: two }, map).points,
    ).toHaveLength(2);
  });
});
