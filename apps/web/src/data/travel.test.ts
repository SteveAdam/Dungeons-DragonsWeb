import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { fakeQuery } from '../test/fakeQuery';
import {
  advanceTravelDay,
  listRoutes,
  listTravelDays,
  saveRoute,
  startJourney,
  validateRouteDraft,
  type RouteDraft,
} from './travel';

vi.mock('../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } },
}));

const from = (result: { data: unknown; error: unknown }) => {
  const q = fakeQuery(result);
  vi.mocked(supabase.from).mockReturnValueOnce(q as never);
  return q;
};
beforeEach(() => vi.clearAllMocks());

const DRAFT: RouteDraft = {
  name: '  To the marsh ',
  points: [
    { x: 10.4, y: 100 },
    { x: 700.6, y: 99.5 },
  ],
  pace: 'fast',
  hoursPerDay: 8,
  groupId: null,
};

describe('travel routes (P6-9)', () => {
  it('reads the routes of a map, oldest first', async () => {
    const q = from({
      data: [
        {
          id: 'r1',
          campaign_id: 'c1',
          map_id: 'm1',
          group_id: 'g1',
          name: 'To the marsh',
          points: [
            { x: 0, y: 0 },
            { x: 5, y: 5 },
          ],
          pace: 'fast',
          hours_per_day: 8,
          status: 'active',
          day_index: 1,
          share_route: true,
        },
      ],
      error: null,
    });
    const [route] = await listRoutes('m1');
    expect(route).toMatchObject({ id: 'r1', groupId: 'g1', pace: 'fast', status: 'active', dayIndex: 1, shared: true });
    expect(route.points).toHaveLength(2);
    expect(q.eq).toHaveBeenCalledWith('map_id', 'm1');
  });

  it('checks a draft before sending it', () => {
    expect(validateRouteDraft(DRAFT)).toBeNull();
    expect(validateRouteDraft({ ...DRAFT, name: ' ' })).toMatch(/name/);
    expect(validateRouteDraft({ ...DRAFT, points: [{ x: 1, y: 1 }] })).toMatch(/twice/);
    expect(validateRouteDraft({ ...DRAFT, hoursPerDay: 25 })).toMatch(/1 to 24/);
  });

  it('saves a route through save_route, with whole-pixel points and a trimmed name', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: 'r9', error: null } as never);
    expect(await saveRoute('m1', DRAFT)).toBe('r9');
    expect(supabase.rpc).toHaveBeenCalledWith('save_route', {
      p_route: null,
      p_map: 'm1',
      p_name: 'To the marsh',
      p_points: [
        { x: 10, y: 100 },
        { x: 701, y: 100 },
      ],
      p_pace: 'fast',
      p_hours: 8,
      p_group: null,
    });
    await expect(saveRoute('m1', { ...DRAFT, points: [] })).rejects.toMatchObject({ kind: 'validation' });
  });

  it('passes on a refusal', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({
      data: null,
      error: { code: '22023', message: 'That group is already on a journey' },
    } as never);
    await expect(startJourney('r1', 'g1')).rejects.toThrow('That group is already on a journey');
  });
});

describe('travel days (P6-9)', () => {
  it('advances a day through the roll function and reads what happened', async () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({
      data: {
        dayIndex: 1,
        arrived: false,
        clock: 172800,
        regions: [{ id: 'reg', name: 'Grey Marsh' }],
        encounters: [
          { regionId: 'reg', regionName: 'Grey Marsh', isDay: true, results: [{ name: 'Bog hag', count: 1 }] },
        ],
        revealed: ['Sunken shrine'],
        day: { index: 1, of: 3, fromMile: 30, toMile: 52, hours: 8 },
        forcedMarchDcs: [],
        weather: null,
      },
      error: null,
    } as never);
    const out = await advanceTravelDay('c1', 'r1', 'travel');
    expect(supabase.functions.invoke).toHaveBeenCalledWith('roll', {
      body: { action: 'travel-day', campaignId: 'c1', routeId: 'r1', clock: 'travel' },
    });
    expect(out.revealed).toEqual(['Sunken shrine']);
    expect(out.day.of).toBe(3);
    expect(out.encounters[0].results[0].name).toBe('Bog hag');
  });

  it('tries once more after a server error, and no more', async () => {
    const down = { name: 'FunctionsHttpError', context: new Response('{}', { status: 503 }) };
    vi.mocked(supabase.functions.invoke)
      .mockResolvedValueOnce({ data: null, error: down } as never)
      .mockResolvedValueOnce({
        data: { dayIndex: 0, day: { index: 0, of: 1, fromMile: 0, toMile: 5, hours: 2 } },
        error: null,
      } as never);
    expect((await advanceTravelDay('c1', 'r1', 'day')).day.toMile).toBe(5);
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(2);

    vi.mocked(supabase.functions.invoke).mockClear();
    const refused = {
      name: 'FunctionsHttpError',
      context: new Response('{"error":"The journey is over"}', { status: 409 }),
    };
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({ data: null, error: refused } as never);
    await expect(advanceTravelDay('c1', 'r1', 'day')).rejects.toThrow('The journey is over');
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
  });

  it('lists the recorded days', async () => {
    from({
      data: [
        {
          id: 'd1',
          day_index: 0,
          from_mile: '0',
          to_mile: '30',
          clock_from: 0,
          clock_to: 86400,
          results: { regions: [], encounters: [], revealed: ['Old well'] },
        },
      ],
      error: null,
    });
    const [day] = await listTravelDays('r1');
    expect(day).toMatchObject({ dayIndex: 0, toMile: 30, clockTo: 86400, revealed: ['Old well'] });
  });
});
