import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as charactersApi from '../../../data/characters';
import * as paths from '../../../data/paths';
import * as rolls from '../../../data/rolls';
import { useMessagePanel } from '../../../state/messagePanel';
import { axeViolations } from '../../../test/axe';
import { PathsTab } from './PathsTab';

vi.mock('../../../data/paths', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/paths')>()),
  listMyPaths: vi.fn(),
  listPathRequests: vi.fn(),
  listPathNotices: vi.fn(),
  requestPath: vi.fn(),
  markPathNoticesSeen: vi.fn(),
  subscribeToPaths: vi.fn(() => () => undefined),
}));
vi.mock('../../../data/characters');
vi.mock('../../../data/rolls');
vi.mock('../../../hooks/useMembers', () => ({ useMyRole: () => ({ data: role }) }));
vi.mock('../../../auth/authContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
// made-up library rows in the SRD's shape
vi.mock('../../../hooks/useLibrary', () => ({
  useSrdSpells: () => ({
    data: [
      { id: 'test-regrowth', name: 'Test Regrowth', level: 7, classes: ['Cleric'] },
      { id: 'test-renewal', name: 'Test Renewal', level: 2, classes: ['Cleric'] },
    ],
  }),
  useSrdClasses: () => ({ data: [{ name: 'Cleric', firstSlotAt: { '2': 3, '7': 13 } }] }),
}));

let role = 'player';

// a made-up path, as get_my_paths gives it: the revealed steps only
const MENDING: paths.PlayerPath = {
  id: 'p1',
  characterId: 'ch1',
  name: 'The Art of Mending',
  goal: { kind: 'spell', ref: 'Test Regrowth' },
  mode: 'variant',
  status: 'active',
  reward: { kind: 'add_spell', params: { spell: 'Test Regrowth' } },
  rewardResult: null,
  requirements: [
    { requirement: { kind: 'knows_spell', spell: 'Test Renewal' }, met: true, actual: true },
    { requirement: { kind: 'level_at_least', level: 13 }, met: false, actual: 5 },
  ],
  steps: [
    {
      id: 's1',
      order: 0,
      kind: 'meet_npc',
      title: 'Find the Moonwell elder',
      params: {},
      state: 'done',
      optional: false,
      dependsOn: [],
      result: {
        note: 'Met in Mourning Wood',
        auto: true,
        event: { id: 1, kind: 'meet_npc', text: 'Heard the Moonwell elder speak', at: '' },
      },
    },
    {
      id: 's3',
      order: 2,
      kind: 'downtime_days',
      title: 'Study',
      params: { days: 10 },
      state: 'in_progress',
      optional: false,
      dependsOn: [],
      result: null,
    },
    {
      id: 's4',
      order: 3,
      kind: 'pass_check',
      title: 'Final trial',
      params: { skill: 'medicine', dc: 18 },
      state: 'revealed',
      optional: false,
      dependsOn: ['s3'],
      result: null,
    },
  ],
  createdAt: '2026-12-23T09:00:00Z',
  completedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  role = 'player';
  useMessagePanel.setState({ open: false, playerId: null });
  vi.mocked(charactersApi.getCharacter).mockResolvedValue({
    id: 'ch1',
    campaignId: 'c1',
    ownerId: 'u1',
    name: 'Tolin',
    createdAt: '',
    sheet: {} as never,
  });
  vi.mocked(paths.listMyPaths).mockResolvedValue([MENDING]);
  vi.mocked(paths.listPathRequests).mockResolvedValue([]);
  vi.mocked(paths.listPathNotices).mockResolvedValue([]);
  vi.mocked(rolls.previewRoll).mockResolvedValue({
    label: 'Medicine',
    bonus: 6,
    bonusBreakdown: [],
    mode: 'normal',
    reasons: [],
    chance: 0.45,
    critChance: 0.05,
    autoFail: null,
    notes: [],
  });
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PathsTab campaignId="c1" characterId="ch1" />
    </QueryClientProvider>,
  );
}

describe('the Paths tab, for the character’s player', () => {
  it('lists the paths, and shows the chain with its states in words', async () => {
    show();
    expect(await screen.findByRole('button', { name: /The Art of Mending/ })).toHaveAttribute('aria-current', 'true');
    const chain = screen.getByRole('list', { name: 'The road to Test Regrowth' });
    expect(
      within(chain)
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual(['Test Renewal: Learned', 'Quest: 1 of 3 steps', 'Test Regrowth: Goal']);
    expect(screen.getByRole('img', { name: /The road to Test Regrowth/ })).toBeInTheDocument();
    expect(screen.getByText('DM variant')).toBeInTheDocument();
    expect(screen.getByText('Tier 3 (levels 11 to 16)')).toBeInTheDocument();
  });

  it('requirements with the actual values, steps with their notes, and the odds of the final check', async () => {
    show();
    const reqs = await screen.findByRole('region', { name: 'Requirements' });
    expect(within(reqs).getByText('You are level 5')).toBeInTheDocument();
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(within(steps).getByText('Met in Mourning Wood')).toBeInTheDocument();
    expect(within(steps).getByText('Done by itself: Heard the Moonwell elder speak')).toBeInTheDocument();
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    expect(
      await screen.findByText(/Your bonus \+6: 45% chance\. Opens once the steps before it are done\./),
    ).toBeInTheDocument();
    expect(rolls.previewRoll).toHaveBeenCalledWith({
      campaignId: 'c1',
      characterId: 'ch1',
      kind: 'check',
      key: 'medicine',
      target: 18,
    });
  });

  it('keeps the percentage to the DM when the step hides the odds', async () => {
    vi.mocked(paths.listMyPaths).mockResolvedValue([
      { ...MENDING, steps: [{ ...MENDING.steps[2], params: { skill: 'medicine', dc: 18, showOdds: false } }] },
    ]);
    show();
    expect(await screen.findByText(/The DM keeps the odds of this one to themselves/)).toBeInTheDocument();
    expect(rolls.previewRoll).not.toHaveBeenCalled();
  });

  it('“Ask the DM” opens the message thread', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Ask the DM' }));
    expect(useMessagePanel.getState().open).toBe(true);
  });

  it('asks for a path to a spell from the library, and lists the request', async () => {
    vi.mocked(paths.requestPath).mockResolvedValue({} as paths.PathRequest);
    vi.mocked(paths.listPathRequests).mockResolvedValue([
      {
        id: 'r1',
        campaignId: 'c1',
        characterId: 'ch1',
        goal: { kind: 'feature', text: 'Speak with wolves' },
        reason: '',
        status: 'declined',
        decisionNote: 'Not in this campaign',
        decidedAt: null,
        pathId: null,
        createdAt: '',
      },
    ]);
    const user = userEvent.setup();
    show();
    const form = await screen.findByRole('form', { name: 'Ask for a path' });
    await user.type(within(form).getByLabelText(/Spell \(search the library/), 'rene');
    await user.click(within(form).getByRole('button', { name: 'Test Renewal (level 2, tier 1)' }));
    await user.type(within(form).getByLabelText(/Why your character wants it/), 'To heal the grove');
    await user.click(within(form).getByRole('button', { name: 'Send the request' }));
    expect(paths.requestPath).toHaveBeenCalledWith('ch1', { kind: 'spell', ref: 'Test Renewal' }, 'To heal the grove');
    expect(await within(form).findByText('Sent to the DM.')).toBeInTheDocument();
    const mine = screen.getByRole('list', { name: 'Your requests' });
    expect(within(mine).getByText('The DM: Not in this campaign')).toBeInTheDocument();
    expect(within(mine).getByText('Declined')).toBeInTheDocument();
  });

  it('lists path news and marks it seen', async () => {
    vi.mocked(paths.listPathNotices).mockResolvedValue([
      {
        id: 'n1',
        characterId: 'ch1',
        pathId: 'p1',
        kind: 'step_revealed',
        message: 'A new step on The Art of Mending: Final trial.',
        createdAt: '',
        seen: false,
      },
    ]);
    show();
    expect(await screen.findByText('A new step on The Art of Mending: Final trial.')).toBeInTheDocument();
    await vi.waitFor(() => expect(paths.markPathNoticesSeen).toHaveBeenCalledWith('ch1'));
  });

  it('has no axe violations', async () => {
    const { container } = show();
    await screen.findByRole('region', { name: 'Steps' });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('another player sees no paths, and nothing is asked of the server', async () => {
    vi.mocked(charactersApi.getCharacter).mockResolvedValue({
      id: 'ch1',
      campaignId: 'c1',
      ownerId: 'someone-else',
      name: 'Tolin',
      createdAt: '',
      sheet: {} as never,
    });
    show();
    expect(await screen.findByText('Only Tolin’s player and the DM see Tolin’s paths.')).toBeInTheDocument();
    expect(paths.listMyPaths).not.toHaveBeenCalled();
  });
});
