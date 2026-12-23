import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as downtime from '../../../data/downtime';
import * as paths from '../../../data/paths';
import { axeViolations } from '../../../test/axe';
import { DowntimePanel } from './DowntimePanel';

vi.mock('../../../data/downtime', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/downtime')>()),
  listPeriods: vi.fn(),
  listActivities: vi.fn(),
  subscribeToDowntime: vi.fn(() => () => undefined),
  proposeActivity: vi.fn(),
  spendDays: vi.fn(),
  cancelActivity: vi.fn(),
  linkActivityStep: vi.fn(),
}));
// P6-7: the paths an activity can count toward
vi.mock('../../../data/paths', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/paths')>()),
  listMyPaths: vi.fn(async () => []),
}));
vi.mock('../../../hooks/useMembers', () => ({ useMyRole: () => ({ data: 'player' }) }));
// a made-up SRD-shaped weapon: 50 gp
vi.mock('../../../hooks/useLibrary', () => ({
  useSrdWeapons: (enabled: boolean) => ({
    data: enabled
      ? [
          {
            id: 'test-crossbow',
            name: 'Test Crossbow',
            category: 'martial',
            kind: 'ranged',
            damage: { dice: '1d10', type: 'piercing' },
            properties: [],
            mastery: 'push',
            weightLb: 18,
            cost: { amount: 50, coin: 'gp' },
          },
        ]
      : undefined,
  }),
  useSrdArmor: () => ({ data: [] }),
}));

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
  description: '',
  daysRequired: 7,
  daysDone: 0,
  cost: { gp: 50 },
  status: 'approved',
  check: { skill: 'performance', dc: 12, showOdds: true },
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
      <DowntimePanel campaignId="c1" characterId="ch1" />
    </QueryClientProvider>,
  );
}

describe('DowntimePanel', () => {
  it('says when no period is open', async () => {
    vi.mocked(downtime.listPeriods).mockResolvedValue([{ ...PERIOD, status: 'closed' }]);
    show();
    expect(await screen.findByText('No downtime period is open.')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Propose an activity' })).not.toBeInTheDocument();
  });

  it('shows the days left, each activity with its progress, and spends days', async () => {
    vi.mocked(downtime.listActivities).mockResolvedValue([
      activity({ daysDone: 3, status: 'in_progress' }),
      activity({ id: 'a2', characterId: 'ch2', daysDone: 5, title: 'Not mine' }),
    ]);
    vi.mocked(downtime.spendDays).mockResolvedValue(activity({ daysDone: 7 }));
    show();
    expect(await screen.findByText('Winter: 7 days left of 10.')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Activities' });
    expect(within(list).queryByText('Not mine')).not.toBeInTheDocument();
    expect(within(list).getByText(/Training · Under way · 50 gp · check: Performance, DC 12/)).toBeInTheDocument();
    const bar = within(list).getByRole('progressbar', { name: '3 of 7 days' });
    expect(bar).toHaveAttribute('value', '3');
    const days = within(list).getByLabelText('Days to spend');
    expect(days).toHaveValue(4);
    await userEvent.click(within(list).getByRole('button', { name: 'Spend' }));
    expect(downtime.spendDays).toHaveBeenCalledWith('a1', 4);
    expect(await axeViolations(screen.getByRole('region', { name: 'Downtime' }))).toEqual([]);
  });

  it('links an activity to a downtime step the player can see (P6-7)', async () => {
    vi.mocked(downtime.listActivities).mockResolvedValue([activity({ status: 'in_progress' })]);
    vi.mocked(downtime.linkActivityStep).mockResolvedValue(activity({ pathStepId: 's2' }));
    vi.mocked(paths.listMyPaths).mockResolvedValue([
      {
        id: 'p1',
        characterId: 'ch1',
        name: 'The Art of Mending',
        goal: { kind: 'spell', ref: 'Regrowth' },
        mode: 'variant',
        status: 'active',
        reward: { kind: 'custom', params: {} },
        rewardResult: null,
        requirements: [],
        steps: [
          {
            id: 's1',
            order: 0,
            kind: 'visit_place',
            title: 'The wood',
            params: {},
            state: 'done',
            optional: false,
            dependsOn: [],
            result: null,
          },
          {
            id: 's2',
            order: 1,
            kind: 'downtime_days',
            title: 'Study',
            params: { days: 7 },
            state: 'revealed',
            optional: false,
            dependsOn: [],
            result: null,
          },
        ],
        createdAt: '',
        completedAt: null,
      },
    ]);
    show();
    const select = await screen.findByLabelText('Counts toward a path step');
    expect(
      within(select)
        .getAllByRole('option')
        .map(o => o.textContent),
    ).toEqual(['None', 'The Art of Mending: Study']);
    await userEvent.selectOptions(select, 's2');
    expect(downtime.linkActivityStep).toHaveBeenCalledWith('a1', 's2');
  });

  it('proposes an activity', async () => {
    vi.mocked(downtime.proposeActivity).mockResolvedValue(activity({ status: 'proposed' }));
    show();
    const form = await screen.findByRole('form', { name: 'Propose an activity' });
    await userEvent.type(within(form).getByLabelText('Title'), 'Learn the lute');
    await userEvent.type(within(form).getByLabelText('What it involves (optional)'), 'Lessons with Mother Ilse');
    const days = within(form).getByLabelText('Days (1 to 10)');
    await userEvent.clear(days);
    await userEvent.type(days, '7');
    await userEvent.click(within(form).getByRole('button', { name: 'Propose' }));
    expect(downtime.proposeActivity).toHaveBeenCalledWith({
      periodId: 'p1',
      characterId: 'ch1',
      kind: 'training',
      title: 'Learn the lute',
      description: 'Lessons with Mother Ilse',
      days: 7,
      linkedItemRef: null,
    });
    expect(await within(form).findByText('Sent to the DM.')).toBeInTheDocument();
  });

  it('offers the SRD crafting numbers for an SRD item', async () => {
    vi.mocked(downtime.proposeActivity).mockResolvedValue(activity({ status: 'proposed', kind: 'crafting' }));
    show();
    const form = await screen.findByRole('form', { name: 'Propose an activity' });
    await userEvent.selectOptions(within(form).getByLabelText('Kind'), 'crafting');
    await userEvent.selectOptions(within(form).getByLabelText('SRD item to craft (optional)'), 'Test Crossbow');
    expect(within(form).getByLabelText('Title')).toHaveValue('Craft Test Crossbow');
    expect(
      within(form).getByText(/SRD: 5 days of work and 25 gp of raw materials, with proficiency in the tool/),
    ).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Ask for 5 days' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Propose' }));
    expect(downtime.proposeActivity).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'crafting', days: 5, linkedItemRef: 'w:test-crossbow' }),
    );
  });

  it('withdraws a proposal, and shows a finished activity’s outcome', async () => {
    vi.mocked(downtime.listActivities).mockResolvedValue([
      activity({ status: 'proposed', cost: {} }),
      activity({
        id: 'a2',
        title: 'Odd jobs',
        kind: 'work',
        status: 'completed',
        daysDone: 7,
        outcome: {
          note: 'Dara plays at the Gilded Goose.',
          check: { requestId: 'r', rollId: 'x', skill: 'performance', dc: 12, total: 15, success: true },
        },
      }),
    ]);
    vi.mocked(downtime.cancelActivity).mockResolvedValue(activity({ status: 'cancelled' }));
    show();
    const outcome = await screen.findByRole('list', { name: 'Outcome: Odd jobs' });
    expect(outcome).toHaveTextContent('Performance check: 15 against DC 12, a success.');
    expect(outcome).toHaveTextContent('Dara plays at the Gilded Goose.');
    await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(downtime.cancelActivity).toHaveBeenCalledWith('a1');
  });

  it('shows the server’s refusal', async () => {
    vi.mocked(downtime.listActivities).mockResolvedValue([activity()]);
    vi.mocked(downtime.spendDays).mockRejectedValue(
      new (await import('../../../data/errors')).DataError(
        'validation',
        'Only 2 days of downtime left for this character',
      ),
    );
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Spend' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only 2 days of downtime left for this character');
  });
});
