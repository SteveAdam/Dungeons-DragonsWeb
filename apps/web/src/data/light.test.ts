import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import { addLight, lightProblem, listLights, removeLight, setAmbientLight, updateLight } from './light';

vi.mock('../lib/supabase', () => ({ supabase: { from: vi.fn() } }));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
beforeEach(() => vi.clearAllMocks());

const row = { id: 'l1', map_id: 'm1', x: '700', y: 700, bright_ft: 20, dim_ft: 20, label: 'Torch', color: 'flame' };

describe('map lights (P6-10)', () => {
  it('reads a map’s lights, numbers as numbers and an unknown colour as flame', async () => {
    const q = from({ data: [row, { ...row, id: 'l2', color: 'neon' }], error: null });
    const lights = await listLights('m1');
    expect(q.eq).toHaveBeenCalledWith('map_id', 'm1');
    expect(lights[0]).toEqual({
      id: 'l1',
      mapId: 'm1',
      x: 700,
      y: 700,
      brightFt: 20,
      dimFt: 20,
      label: 'Torch',
      color: 'flame',
    });
    expect(lights[1].color).toBe('flame');
  });

  it('places a light, rounded to whole pixels, with a trimmed name', async () => {
    const q = from({ data: row, error: null });
    await addLight('c1', 'm1', { x: 700.4, y: 699.6, brightFt: 20, dimFt: 20, label: ' Torch ', color: 'flame' });
    expect(q.insert).toHaveBeenCalledWith({
      campaign_id: 'c1',
      map_id: 'm1',
      x: 700,
      y: 700,
      bright_ft: 20,
      dim_ft: 20,
      label: 'Torch',
      color: 'flame',
    });
  });

  it('refuses a light that sheds nothing, before asking the database', async () => {
    expect(lightProblem({ label: 'Nothing', brightFt: 0, dimFt: 0 })).toMatch(/some Bright or Dim Light/);
    expect(lightProblem({ label: '', brightFt: 5, dimFt: 5 })).toMatch(/Name the light/);
    expect(lightProblem({ label: 'Sun', brightFt: 1.5, dimFt: 5 })).toMatch(/whole number/);
    await expect(
      addLight('c1', 'm1', { x: 1, y: 1, brightFt: 0, dimFt: 0, label: 'Nothing', color: 'flame' }),
    ).rejects.toMatchObject({ kind: 'validation' });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('changes and removes a light; a change nobody may make is forbidden', async () => {
    const q = from({ data: { ...row, bright_ft: 30 }, error: null });
    const changed = await updateLight('l1', { brightFt: 30, dimFt: 30, label: 'Lantern', color: 'moon' });
    expect(q.update).toHaveBeenCalledWith({ bright_ft: 30, dim_ft: 30, label: 'Lantern', color: 'moon' });
    expect(changed.brightFt).toBe(30);
    from({ data: null, error: null });
    await expect(updateLight('l1', { brightFt: 30, dimFt: 30, label: 'Lantern', color: 'moon' })).rejects.toMatchObject(
      {
        kind: 'forbidden',
      },
    );
    const d = from({ data: null, error: null });
    await removeLight('l1');
    expect(d.delete).toHaveBeenCalled();
  });

  it('sets the map’s ambient light; a player’s change reaches no row', async () => {
    const q = from({ data: [{ id: 'm1' }], error: null });
    await setAmbientLight('m1', 'auto');
    expect(q.update).toHaveBeenCalledWith({ ambient_light: 'auto' });
    from({ data: [], error: null });
    await expect(setAmbientLight('m1', 'dark')).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(setAmbientLight('m1', 'gloomy' as never)).rejects.toMatchObject({ kind: 'validation' });
  });
});
