import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterSummary } from '../../../data/characters';
import * as rest from '../../../data/rest';
import { axeViolations } from '../../../test/axe';
import { RestQueue } from './RestQueue';

vi.mock('../../../data/rest', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/rest')>()),
  listRestRequests: vi.fn(),
  listRestLog: vi.fn(),
  subscribeToRests: vi.fn(() => () => undefined),
  approveRest: vi.fn(),
  declineRest: vi.fn(),
  completeRest: vi.fn(),
  interruptRest: vi.fn(),
}));
vi.mock('../../../hooks/useHere', () => ({
  usePartyGroups: () => ({
    data: [
      { id: 'g1', name: 'The Lanterns', characterIds: ['ch1', 'ch2'] },
      { id: 'g2', name: 'Empty', characterIds: [] },
    ],
  }),
}));

const characters = [
  { id: 'ch1', name: 'Annet' },
  { id: 'ch2', name: 'Bo' },
  { id: 'ch3', name: 'Lone' },
] as CharacterSummary[];

const request = (over: Partial<rest.RestRequest> = {}): rest.RestRequest => ({
  id: 'r1',
  campaignId: 'c1',
  groupId: 'g1',
  characterId: null,
  kind: 'short',
  requestedBy: 'u1',
  status: 'pending',
  note: 'By the river',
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
  vi.mocked(rest.listRestRequests).mockResolvedValue([]);
  vi.mocked(rest.listRestLog).mockResolvedValue([]);
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RestQueue campaignId="c1" characters={characters} />
    </QueryClientProvider>,
  );
}

describe('RestQueue', () => {
  it('approves a request: the clock moves, players get 10 minutes to choose', async () => {
    vi.mocked(rest.listRestRequests).mockResolvedValue([request()]);
    vi.mocked(rest.approveRest).mockResolvedValue(request({ status: 'awaiting_choices' }));
    show();
    const item = (await screen.findByText('Short rest: The Lanterns')).closest('li')!;
    expect(item).toHaveTextContent('“By the river”');
    await userEvent.click(within(item).getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog', { name: 'Approve the short rest: The Lanterns' });
    expect(within(dialog).getByRole('checkbox', { name: 'Move the game clock 1 hour' })).toBeChecked();
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(rest.approveRest).toHaveBeenCalledWith({ requestId: 'r1' }, { moveClock: true, minutes: 10 });
  });

  it('another group busy: the DM is warned and can rest without moving the clock', async () => {
    vi.mocked(rest.listRestRequests).mockResolvedValue([request({ kind: 'long' })]);
    vi.mocked(rest.approveRest)
      .mockRejectedValueOnce(
        new rest.RestWarning('Moving the clock now would cut across another group', [
          'The Others have the spotlight.',
          'The combat “Bridge” is under way.',
        ]),
      )
      .mockResolvedValueOnce(request({ kind: 'long', status: 'approved', moveClock: false }));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    expect(rest.approveRest).toHaveBeenCalledWith({ requestId: 'r1' }, { moveClock: true, minutes: null });
    const warning = await screen.findByRole('dialog', { name: 'Moving the clock affects other groups' });
    expect(warning).toHaveTextContent('The Others have the spotlight.');
    expect(warning).toHaveTextContent('The combat “Bridge” is under way.');
    expect(await axeViolations(warning)).toEqual([]);
    await userEvent.click(within(warning).getByRole('button', { name: 'Rest without moving the clock' }));
    expect(rest.approveRest).toHaveBeenLastCalledWith({ requestId: 'r1' }, { moveClock: false, minutes: null });
  });

  it('declines a request', async () => {
    vi.mocked(rest.listRestRequests).mockResolvedValue([request()]);
    vi.mocked(rest.declineRest).mockResolvedValue(request({ status: 'declined' }));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(rest.declineRest).toHaveBeenCalledWith('r1', undefined);
  });

  it('shows who has chosen during a short rest, and ends it now', async () => {
    vi.mocked(rest.listRestRequests).mockResolvedValue([
      request({ status: 'awaiting_choices', hitDiceChoices: { ch1: 2 } }),
    ]);
    vi.mocked(rest.completeRest).mockResolvedValue({ log: null, request: null, waitingFor: [] });
    show();
    expect(await screen.findByText('Hit Point Dice chosen: Annet (2); waiting for Bo.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'End the rest now' }));
    expect(rest.completeRest).toHaveBeenCalledWith('r1');
  });

  it('interrupts a long rest after some hours, with a random encounter roll', async () => {
    vi.mocked(rest.listRestRequests).mockResolvedValue([request({ id: 'r2', kind: 'long', status: 'approved' })]);
    vi.mocked(rest.interruptRest).mockResolvedValue({
      log: null,
      request: null,
      waitingFor: [],
      encounter: { results: [{ name: 'Wolf', count: 2 }] },
    });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Interrupt…' }));
    const dialog = screen.getByRole('dialog', { name: 'Interrupt the long rest' });
    const hours = within(dialog).getByLabelText('Hours rested before the interruption (less than 8)');
    await userEvent.clear(hours);
    await userEvent.type(hours, '3');
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Roll a random encounter for the group’s region' }),
    );
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Interrupt the rest' }));
    expect(rest.interruptRest).toHaveBeenCalledWith('r2', 3, true);
    expect(await screen.findByText('The rest is interrupted. Encounter: Wolf ×2.')).toBeInTheDocument();
  });

  it('starts a rest for a group or a lone character, and lists the rest log', async () => {
    vi.mocked(rest.approveRest).mockResolvedValue(request({ status: 'approved', kind: 'long' }));
    vi.mocked(rest.listRestLog).mockResolvedValue([
      {
        id: 'l1',
        requestId: 'r0',
        groupName: 'The Lanterns',
        kind: 'short',
        startedAtSeconds: 0,
        endedAtSeconds: 3600,
        clockMoved: true,
        clockAdvancedSeconds: 3600,
        interrupted: false,
        characterIds: ['ch1'],
        results: {
          ch1: { name: 'Annet', benefit: 'short', hp: 16, healed: 8, perDie: [{ die: 'd10', roll: 6, healed: 8 }] },
        },
        encounter: null,
        createdAt: '2026-12-22T09:00:00Z',
      },
    ]);
    show();
    expect(await screen.findByText('Short rest, The Lanterns (1 hour); the clock moved 1 hour.')).toBeInTheDocument();
    const who = screen.getByLabelText('Start a rest for');
    expect(
      within(who)
        .getAllByRole('option')
        .map(o => o.textContent),
    ).toEqual(['The Lanterns', 'Lone (alone)']);
    await userEvent.selectOptions(who, 'Lone (alone)');
    await userEvent.selectOptions(screen.getByLabelText('Kind of rest'), 'long');
    await userEvent.click(screen.getByRole('button', { name: 'Start rest now' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Start a long rest' })).getByRole('button', { name: 'Start the rest' }),
    );
    expect(rest.approveRest).toHaveBeenCalledWith(
      { startNow: true, kind: 'long', characterId: 'ch3' },
      { moveClock: true, minutes: null },
    );
  });
});
