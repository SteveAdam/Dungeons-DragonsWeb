import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as rest from '../../../data/rest';
import { axeViolations } from '../../../test/axe';
import { RestPanel } from './RestPanel';

vi.mock('../../../data/rest', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/rest')>()),
  listRestRequests: vi.fn(),
  listRestLog: vi.fn(),
  subscribeToRests: vi.fn(() => () => undefined),
  requestRest: vi.fn(),
  cancelRestRequest: vi.fn(),
  approveRest: vi.fn(),
  submitHitDice: vi.fn(),
  completeRest: vi.fn(),
}));

const role = { current: 'player' as 'player' | 'dm' };
vi.mock('../../../hooks/useMembers', () => ({ useMyRole: () => ({ data: role.current }) }));
vi.mock('../../../auth/authContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
// a made-up level 3 Fighter: d10 Hit Point Dice, 2 of 3 left, Constitution 14 (+2), 8 of 30 hit points
vi.mock('../../../hooks/useCharacters', () => ({
  useCharacter: () => ({
    data: {
      id: 'ch1',
      campaignId: 'c1',
      ownerId: 'u1',
      name: 'Annet',
      sheet: {
        abilityScores: { str: 15, dex: 12, con: 14, int: 10, wis: 10, cha: 8 },
        hp: { max: 30, current: 8, temp: 0 },
        hitDice: { die: 'd10', total: 3, spent: 1 },
      },
    },
  }),
  useCharacters: () => ({
    data: [
      { id: 'ch1', name: 'Annet' },
      { id: 'ch2', name: 'Bo' },
    ],
  }),
}));

const request = (over: Partial<rest.RestRequest> = {}): rest.RestRequest => ({
  id: 'r1',
  campaignId: 'c1',
  groupId: 'g1',
  characterId: null,
  kind: 'short',
  requestedBy: 'u1',
  status: 'pending',
  note: '',
  moveClock: true,
  members: ['ch1', 'ch2'],
  hitDiceChoices: {},
  startedAtSeconds: null,
  dueAt: null,
  createdAt: '2026-12-22T10:00:00Z',
  resolvedAt: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  role.current = 'player';
  vi.mocked(rest.listRestRequests).mockResolvedValue([]);
  vi.mocked(rest.listRestLog).mockResolvedValue([]);
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RestPanel campaignId="c1" characterId="ch1" />
    </QueryClientProvider>,
  );
}

describe('RestPanel', () => {
  it('a player asks for a short rest for their group, with a note for the DM', async () => {
    vi.mocked(rest.requestRest).mockResolvedValue({ request: request(), started: false });
    show();
    await userEvent.type(await screen.findByLabelText('Note for the DM (optional)'), 'Camp by the river');
    await userEvent.click(screen.getByRole('button', { name: 'Ask for a short rest' }));
    expect(rest.requestRest).toHaveBeenCalledWith({ characterId: 'ch1' }, 'short', 'Camp by the river');
    expect(screen.getByRole('button', { name: 'Ask for a long rest' })).toBeInTheDocument();
  });

  it('shows a waiting request, which whoever asked can cancel', async () => {
    vi.mocked(rest.listRestRequests).mockResolvedValue([request()]);
    vi.mocked(rest.cancelRestRequest).mockResolvedValue(request({ status: 'cancelled' }));
    show();
    expect(await screen.findByText('Waiting for the DM to approve the short rest.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the request' }));
    expect(rest.cancelRestRequest).toHaveBeenCalledWith('r1');
  });

  it('during a short rest, the dialog previews the healing and sends the choice', async () => {
    vi.mocked(rest.listRestRequests).mockResolvedValue([request({ status: 'awaiting_choices' })]);
    vi.mocked(rest.submitHitDice).mockResolvedValue({ log: null, request: null, waitingFor: ['Bo'] });
    show();
    expect(await screen.findByText('Waiting for: Annet, Bo.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Choose Hit Point Dice' }));
    const dialog = screen.getByRole('dialog', { name: 'Annet: spend Hit Point Dice' });
    // a d10 + 2 heals 3 to 12, 7.5 on average
    expect(screen.getByText('About 7.5 hit points (3 to 12).')).toBeInTheDocument();
    const dice = screen.getByLabelText('Hit Point Dice to spend');
    await userEvent.clear(dice);
    await userEvent.type(dice, '2');
    expect(
      screen.getByText('About 15 hit points (6 to 24); you regain at most the 22 you are missing.'),
    ).toBeInTheDocument();
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.type(dice, '{backspace}3');
    expect(screen.getByText('Choose from 0 to 2.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Spend/ })).toBeDisabled();
    await userEvent.clear(dice);
    await userEvent.type(dice, '2');
    await userEvent.click(screen.getByRole('button', { name: 'Spend 2 Hit Point Dice' }));
    expect(rest.submitHitDice).toHaveBeenCalledWith('r1', 'ch1', 2);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows what the last rest gave back', async () => {
    vi.mocked(rest.listRestLog).mockResolvedValue([
      {
        id: 'l1',
        requestId: 'r0',
        groupName: 'The Lanterns',
        kind: 'long',
        startedAtSeconds: 0,
        endedAtSeconds: 8 * 3600,
        clockMoved: true,
        clockAdvancedSeconds: 8 * 3600,
        interrupted: false,
        characterIds: ['ch1'],
        results: {
          ch1: { name: 'Annet', benefit: 'long', hp: 30, healed: 22, exhaustionBefore: 2, exhaustion: 1 },
        },
        encounter: null,
        createdAt: '2026-12-22T09:00:00Z',
      },
    ]);
    show();
    const card = await screen.findByRole('region', { name: 'Last rest' });
    expect(card).toHaveTextContent('Last rest: Long rest, 8 hours');
    expect(card).toHaveTextContent('Hit points back to full (30): 22 hit points regained.');
    expect(card).toHaveTextContent('Exhaustion down from 2 to 1.');
  });

  it('the DM starts a rest at once; another group busy -> rest without moving the clock', async () => {
    role.current = 'dm';
    vi.mocked(rest.approveRest)
      .mockRejectedValueOnce(new rest.RestWarning('Another group is busy', ['The Others have the spotlight.']))
      .mockResolvedValueOnce(request({ status: 'approved', kind: 'long', moveClock: false }));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Start a long rest now' }));
    expect(rest.approveRest).toHaveBeenCalledWith(
      { startNow: true, kind: 'long', characterId: 'ch1' },
      { moveClock: true },
    );
    expect(await screen.findByText('The Others have the spotlight.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Rest without moving the clock' }));
    expect(rest.approveRest).toHaveBeenLastCalledWith(
      { startNow: true, kind: 'long', characterId: 'ch1' },
      { moveClock: false, acknowledgeWarnings: true },
    );
    expect(screen.queryByLabelText('Note for the DM (optional)')).not.toBeInTheDocument();
  });

  it('says why a request was refused', async () => {
    vi.mocked(rest.requestRest).mockRejectedValue(
      new (await import('../../../data/errors')).DataError(
        'validation',
        'Bo is in a combat: a rest cannot start until the combat ends.',
      ),
    );
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for a long rest' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bo is in a combat');
  });
});
