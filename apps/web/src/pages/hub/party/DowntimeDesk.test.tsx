import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterSummary } from '../../../data/characters';
import * as downtime from '../../../data/downtime';
import { axeViolations } from '../../../test/axe';
import { DowntimeDesk } from './DowntimeDesk';

vi.mock('../../../data/downtime', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/downtime')>()),
  listPeriods: vi.fn(),
  listActivities: vi.fn(),
  subscribeToDowntime: vi.fn(() => () => undefined),
  clockWarnings: vi.fn(),
  openPeriod: vi.fn(),
  closePeriod: vi.fn(),
  approveActivity: vi.fn(),
  editActivity: vi.fn(),
  requestActivityCheck: vi.fn(),
  completeActivity: vi.fn(),
  cancelActivity: vi.fn(),
}));
// a made-up SRD-shaped armour: 10 gp, base AC 12
vi.mock('../../../hooks/useLibrary', () => ({
  useSrdWeapons: () => ({ data: [] }),
  useSrdArmor: () => ({
    data: [
      {
        id: 'test-hide',
        name: 'Test Hide',
        category: 'medium',
        baseAc: 12,
        strength: null,
        stealthDisadvantage: false,
        weightLb: 12,
        cost: { amount: 10, coin: 'gp' },
      },
    ],
  }),
}));

const characters = [
  { id: 'ch1', name: 'Dara' },
  { id: 'ch2', name: 'Bo' },
] as CharacterSummary[];

const PERIOD: downtime.DowntimePeriod = {
  id: 'p1',
  campaignId: 'c1',
  name: 'Winter',
  days: 10,
  openedAtSeconds: 0,
  clockMoved: true,
  status: 'open',
  createdAt: '2026-12-23T09:00:00Z',
  closedAt: null,
};

const activity = (over: Partial<downtime.DowntimeActivity> = {}): downtime.DowntimeActivity => ({
  id: 'a1',
  campaignId: 'c1',
  periodId: 'p1',
  characterId: 'ch1',
  kind: 'training',
  title: 'Learn the lute',
  description: 'Lessons with Mother Ilse',
  daysRequired: 7,
  daysDone: 0,
  cost: {},
  status: 'proposed',
  check: null,
  outcome: null,
  linkedItemRef: null,
  checkRequestId: null,
  pathStepId: null,
  createdAt: '2026-12-23T10:00:00Z',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(downtime.listPeriods).mockResolvedValue([PERIOD]);
  vi.mocked(downtime.listActivities).mockResolvedValue([]);
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DowntimeDesk campaignId="c1" characters={characters} />
    </QueryClientProvider>,
  );
}

describe('DowntimeDesk', () => {
  it('opens a 10-day period, warning first when another group is busy', async () => {
    vi.mocked(downtime.listPeriods).mockResolvedValue([]);
    vi.mocked(downtime.clockWarnings).mockResolvedValue(['The combat “Ambush at the ford” is under way.']);
    vi.mocked(downtime.openPeriod).mockResolvedValue(PERIOD);
    show();
    const form = await screen.findByRole('form', { name: 'Open a downtime period' });
    await userEvent.type(within(form).getByLabelText('Name'), 'Winter');
    expect(within(form).getByRole('checkbox', { name: 'Move the game clock 10 days' })).toBeChecked();
    await userEvent.click(within(form).getByRole('button', { name: 'Open the period' }));
    const warning = await screen.findByRole('dialog', { name: 'Moving the clock affects other groups' });
    expect(warning).toHaveTextContent('The combat “Ambush at the ford” is under way.');
    expect(await axeViolations(warning)).toEqual([]);
    await userEvent.click(within(warning).getByRole('button', { name: 'Move the clock anyway' }));
    expect(downtime.openPeriod).toHaveBeenCalledWith({
      campaignId: 'c1',
      name: 'Winter',
      days: 10,
      moveClock: true,
      acknowledge: true,
    });
  });

  it('opens without asking when nothing is in the way, or without moving the clock', async () => {
    vi.mocked(downtime.listPeriods).mockResolvedValue([]);
    vi.mocked(downtime.openPeriod).mockResolvedValue(PERIOD);
    show();
    const form = await screen.findByRole('form', { name: 'Open a downtime period' });
    await userEvent.click(within(form).getByRole('checkbox', { name: /Move the game clock/ }));
    await userEvent.click(within(form).getByRole('button', { name: 'Open the period' }));
    expect(downtime.clockWarnings).not.toHaveBeenCalled();
    expect(downtime.openPeriod).toHaveBeenCalledWith(expect.objectContaining({ name: 'Downtime', moveClock: false }));
  });

  it('approves a proposal with a 50 gp cost and a check', async () => {
    vi.mocked(downtime.listActivities).mockResolvedValue([activity()]);
    vi.mocked(downtime.approveActivity).mockResolvedValue(activity({ status: 'approved' }));
    show();
    const proposed = await screen.findByRole('list', { name: 'Proposed activities' });
    expect(within(proposed).getByText('Dara: Learn the lute')).toBeInTheDocument();
    await userEvent.click(within(proposed).getByRole('button', { name: 'Approve…' }));
    const dialog = screen.getByRole('dialog', { name: 'Approve: Learn the lute' });
    await userEvent.type(within(dialog).getByLabelText('Cost in gp'), '50');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Ask for a check when the days are done' }));
    await userEvent.selectOptions(within(dialog).getByLabelText('Skill or ability'), 'Performance');
    const dc = within(dialog).getByLabelText('DC');
    await userEvent.clear(dc);
    await userEvent.type(dc, '12');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve and charge 50 gp' }));
    expect(downtime.approveActivity).toHaveBeenCalledWith(
      'a1',
      {
        title: 'Learn the lute',
        description: 'Lessons with Mother Ilse',
        days: 7,
        check: { skill: 'performance', dc: 12, showOdds: true },
      },
      { gp: 50 },
    );
  });

  it('asks for the check once the days are done, before it can be completed', async () => {
    const check = { skill: 'performance', dc: 12, showOdds: true };
    vi.mocked(downtime.listActivities).mockResolvedValue([
      activity({ status: 'in_progress', daysDone: 7, cost: { gp: 50 }, check }),
      activity({
        id: 'a2',
        characterId: 'ch2',
        title: 'Odd jobs',
        status: 'in_progress',
        daysDone: 2,
        daysRequired: 4,
      }),
    ]);
    vi.mocked(downtime.requestActivityCheck).mockResolvedValue('r1');
    show();
    const underWay = await screen.findByRole('list', { name: 'Activities under way' });
    expect(within(underWay).getByRole('progressbar', { name: 'Odd jobs: 2 of 4 days' })).toBeInTheDocument();
    await userEvent.click(within(underWay).getByRole('button', { name: 'Ask for the Performance, DC 12 check' }));
    expect(downtime.requestActivityCheck).toHaveBeenCalledWith('a1');
    expect(within(underWay).queryAllByRole('button', { name: 'Complete…' })).toHaveLength(0);
  });

  it('completes a crafting activity with the SRD item it made', async () => {
    vi.mocked(downtime.listActivities).mockResolvedValue([
      activity({
        kind: 'crafting',
        title: 'Craft Test Hide',
        status: 'in_progress',
        daysDone: 1,
        daysRequired: 1,
        linkedItemRef: 'a:test-hide',
      }),
    ]);
    vi.mocked(downtime.completeActivity).mockResolvedValue(activity({ status: 'completed' }));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Complete…' }));
    const dialog = screen.getByRole('dialog', { name: 'Complete: Craft Test Hide' });
    expect(within(dialog).getByRole('checkbox', { name: 'Give Dara the Test Hide' })).toBeChecked();
    await userEvent.type(within(dialog).getByLabelText('What came of it'), 'Sturdy work.');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Complete' }));
    expect(downtime.completeActivity).toHaveBeenCalledWith('a1', {
      note: 'Sturdy work.',
      item: {
        name: 'Test Hide',
        kind: 'armor',
        definition: { armor: { category: 'medium', baseAc: 12, strength: null, stealthDisadvantage: false } },
        quantity: 1,
        weight: 12,
        valueCp: 1000,
        srdRef: 'test-hide',
      },
      effect: null,
    });
  });

  it('closes the period after saying what that does', async () => {
    vi.mocked(downtime.closePeriod).mockResolvedValue({ ...PERIOD, status: 'closed' });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Close the period…' }));
    const dialog = screen.getByRole('dialog', { name: 'Close Winter' });
    expect(dialog).toHaveTextContent('Proposals still waiting are cancelled');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close the period' }));
    expect(downtime.closePeriod).toHaveBeenCalledWith('p1');
  });
});
