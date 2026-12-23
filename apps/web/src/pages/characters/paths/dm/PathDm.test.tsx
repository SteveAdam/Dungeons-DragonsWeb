import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as charactersApi from '../../../../data/characters';
import * as custom from '../../../../data/customContent';
import * as items from '../../../../data/items';
import * as paths from '../../../../data/paths';
import { axeViolations } from '../../../../test/axe';
import { CompletePathDialog } from './CompletePathDialog';
import { PathEditor } from './PathEditor';
import { PathRequestQueue } from './PathRequestQueue';

vi.mock('../../../../data/paths', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../data/paths')>()),
  listPathRequests: vi.fn(),
  listPathTemplates: vi.fn(),
  approveRequest: vi.fn(),
  declineRequest: vi.fn(),
  savePathTemplate: vi.fn(),
  updatePath: vi.fn(),
  revealStep: vi.fn(),
  hideStep: vi.fn(),
  undoStep: vi.fn(),
  completeStep: vi.fn(),
  requestStepCheck: vi.fn(),
  completePath: vi.fn(),
  subscribeToPaths: vi.fn(() => () => undefined),
}));
vi.mock('../../../../data/characters');
vi.mock('../../../../data/customContent');
vi.mock('../../../../data/items', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../data/items')>()),
  listCharacterItems: vi.fn(),
}));
// made-up library rows in the SRD's shape
vi.mock('../../../../hooks/useLibrary', () => ({
  useSrdSpells: () => ({ data: [{ id: 'test-regrowth', name: 'Test Regrowth', level: 7, classes: ['Cleric'] }] }),
  useSrdClasses: () => ({ data: [{ name: 'Cleric', firstSlotAt: { '7': 13 } }] }),
}));

const REQUEST: paths.PathRequest = {
  id: 'r1',
  campaignId: 'c1',
  characterId: 'ch1',
  goal: { kind: 'spell', ref: 'Moonwell Mending' },
  reason: 'Tolin dreams of the moonwell',
  status: 'pending',
  decisionNote: '',
  decidedAt: null,
  pathId: null,
  createdAt: '',
};

const step = (over: Partial<paths.DmPathStep>): paths.DmPathStep => ({
  id: 's1',
  order: 0,
  kind: 'dm_approval',
  title: '',
  params: {},
  state: 'hidden',
  optional: false,
  dependsOn: [],
  result: null,
  checkRequestId: null,
  doneAt: null,
  ...over,
});

const PATH: paths.DmPath = {
  id: 'p1',
  characterId: 'ch1',
  name: 'The Art of Mending',
  goal: { kind: 'spell', ref: 'Moonwell Mending' },
  mode: 'variant',
  status: 'active',
  reward: { kind: 'add_spell', params: { spell: 'Moonwell Mending' } },
  rewardResult: null,
  requestId: 'r1',
  requirements: [],
  dmNotes: 'The elder is Tolin’s aunt',
  hiddenDetails: {},
  createdAt: '',
  completedAt: null,
  steps: [
    step({ id: 's1', kind: 'meet_npc', title: 'Find the Moonwell elder', state: 'done' }),
    step({ id: 's2', kind: 'obtain_item', title: 'Bring a heartroot bloom', state: 'revealed' }),
    step({ id: 's3', kind: 'dm_approval', title: 'The elder’s price', state: 'hidden' }),
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(paths.listPathRequests).mockResolvedValue([REQUEST]);
  vi.mocked(paths.listPathTemplates).mockResolvedValue([]);
  vi.mocked(paths.approveRequest).mockResolvedValue('p1');
  vi.mocked(custom.listCustomContent).mockResolvedValue([
    { id: 'cc1', campaignId: 'c1', kind: 'spell', name: 'Moonwell Mending', parentRef: null, definition: {} } as never,
  ]);
  vi.mocked(items.listCharacterItems).mockResolvedValue([]);
  vi.mocked(charactersApi.getCharacter).mockResolvedValue({
    id: 'ch1',
    campaignId: 'c1',
    ownerId: 'u1',
    name: 'Tolin',
    createdAt: '',
    sheet: {
      className: 'Cleric',
      levelApplied: 5,
      xp: 6500,
      abilityScores: { str: 10, dex: 12, con: 14, int: 10, wis: 18, cha: 11 },
      spells: { cantrips: [], prepared: ['Bless'] },
    } as never,
  });
});

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('the approvals queue and the wizard', () => {
  it('creates a path from a request: a variant with a hidden step, a custom spell, and a template', async () => {
    const user = userEvent.setup();
    show(<PathRequestQueue campaignId="c1" characters={[{ id: 'ch1', name: 'Tolin' }]} />);
    expect(await screen.findByText('Tolin: Moonwell Mending')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create path from request…' }));
    const wizard = screen.getByRole('form', { name: 'Path from Tolin’s request' });

    // 1. start
    expect(within(wizard).getByText(/Tolin dreams of the moonwell/)).toBeInTheDocument();
    await user.clear(within(wizard).getByLabelText('Name'));
    await user.type(within(wizard).getByLabelText('Name'), 'The Art of Mending');
    await user.click(within(wizard).getByRole('radio', { name: /DM variant/ }));
    await user.click(within(wizard).getByRole('button', { name: 'Next' }));
    // 2. requirements
    await user.selectOptions(within(wizard).getByLabelText('Add a requirement'), 'level_at_least');
    await user.click(within(wizard).getByRole('button', { name: 'Add' }));
    await user.click(within(wizard).getByRole('button', { name: 'Next' }));
    // 3. steps
    await user.selectOptions(within(wizard).getByLabelText('Add a step'), 'meet_npc');
    await user.click(within(wizard).getByRole('button', { name: 'Add step' }));
    await user.type(within(wizard).getByLabelText('Step 1 title'), 'Find the Moonwell elder');
    await user.click(within(wizard).getByRole('checkbox', { name: 'Shown to the player' }));
    await user.selectOptions(within(wizard).getByLabelText('Add a step'), 'dm_approval');
    await user.click(within(wizard).getByRole('button', { name: 'Add step' }));
    await user.type(within(wizard).getByLabelText('Step 2 title'), 'The elder’s price');
    await user.click(within(wizard).getByRole('checkbox', { name: 'Waits on the step before' }));
    await user.click(within(wizard).getByRole('button', { name: 'Next' }));
    // 4. reward: a custom spell, since the mode is a variant
    await user.selectOptions(await within(wizard).findByLabelText('Custom spell'), 'Moonwell Mending');
    await user.click(within(wizard).getByRole('button', { name: 'Next' }));
    // 5. reveal and save
    expect(within(wizard).getByText(/The player will see 1 of 2 steps/)).toBeInTheDocument();
    await user.type(within(wizard).getByLabelText(/DM notes/), 'The elder is Tolin’s aunt');
    await user.type(within(wizard).getByLabelText(/Also save as a template/), 'Moonwell road');
    await user.click(within(wizard).getByRole('button', { name: 'Approve and save' }));

    const path = {
      name: 'The Art of Mending',
      goal: { kind: 'spell', ref: 'Moonwell Mending' },
      mode: 'variant',
      requirements: [{ kind: 'level_at_least', level: 5 }],
      reward: { kind: 'add_spell', params: { spell: 'Moonwell Mending' } },
      steps: [
        {
          kind: 'meet_npc',
          title: 'Find the Moonwell elder',
          params: {},
          state: 'revealed',
          dependsOn: [],
          optional: false,
        },
        {
          kind: 'dm_approval',
          title: 'The elder’s price',
          params: {},
          state: 'hidden',
          dependsOn: ['#0'],
          optional: false,
        },
      ],
      dmNotes: 'The elder is Tolin’s aunt',
    };
    await vi.waitFor(() => expect(paths.approveRequest).toHaveBeenCalledWith('r1', path, false));
    await vi.waitFor(() =>
      expect(paths.savePathTemplate).toHaveBeenCalledWith(
        'c1',
        'Moonwell road',
        expect.objectContaining({ mode: 'variant', steps: expect.any(Array) }),
      ),
    );
    expect(vi.mocked(paths.savePathTemplate).mock.calls[0][2]).not.toHaveProperty('dmNotes');
  });

  it('will not save without what the path needs', async () => {
    const user = userEvent.setup();
    show(<PathRequestQueue campaignId="c1" characters={[{ id: 'ch1', name: 'Tolin' }]} />);
    await user.click(await screen.findByRole('button', { name: 'Create path from request…' }));
    const wizard = screen.getByRole('form', { name: 'Path from Tolin’s request' });
    await user.clear(within(wizard).getByLabelText('Name'));
    await user.click(within(wizard).getByRole('button', { name: '5. Reveal and save' }));
    await user.click(within(wizard).getByRole('button', { name: 'Approve and save' }));
    expect(within(wizard).getByRole('alert')).toHaveTextContent('Give the path a name.');
    expect(paths.approveRequest).not.toHaveBeenCalled();
    expect(await axeViolations(wizard)).toEqual([]);
  });

  it('declines with a note', async () => {
    vi.mocked(paths.declineRequest).mockResolvedValue();
    const user = userEvent.setup();
    show(<PathRequestQueue campaignId="c1" characters={[{ id: 'ch1', name: 'Tolin' }]} />);
    await user.click(await screen.findByRole('button', { name: 'Decline…' }));
    await user.type(screen.getByLabelText('A note for the player (optional)'), 'Not yet');
    await user.click(screen.getByRole('button', { name: 'Decline the request' }));
    expect(paths.declineRequest).toHaveBeenCalledWith('r1', 'Not yet');
  });
});

describe('the path editor', () => {
  it('reveals, hides and undoes steps, and reads the DM notes', async () => {
    vi.mocked(paths.revealStep).mockResolvedValue();
    vi.mocked(paths.hideStep).mockResolvedValue();
    vi.mocked(paths.undoStep).mockResolvedValue();
    const user = userEvent.setup();
    show(<PathEditor campaignId="c1" characterName="Tolin" path={PATH} />);
    expect(screen.getByText('The elder is Tolin’s aunt')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Steps, in order' });
    const [first, second, third] = within(list).getAllByRole('listitem');
    expect(within(first).getByRole('checkbox', { name: 'Shown to the player' })).toBeDisabled();
    await user.click(within(third).getByRole('checkbox', { name: 'Shown to the player' }));
    expect(paths.revealStep).toHaveBeenCalledWith('s3');
    await user.click(within(second).getByRole('checkbox', { name: 'Shown to the player' }));
    expect(paths.hideStep).toHaveBeenCalledWith('s2');
    await user.click(within(first).getByRole('button', { name: 'Undo' }));
    expect(paths.undoStep).toHaveBeenCalledWith('s1');
  });

  it('reorders from the keyboard and saves the order', async () => {
    vi.mocked(paths.updatePath).mockResolvedValue();
    const user = userEvent.setup();
    show(<PathEditor campaignId="c1" characterName="Tolin" path={PATH} />);
    await user.click(screen.getByRole('button', { name: 'Move The elder’s price up' }));
    expect(screen.getByRole('status')).toHaveTextContent('The elder’s price is now step 2 of 3.');
    await user.click(screen.getByRole('button', { name: 'Save the order' }));
    const sent = vi.mocked(paths.updatePath).mock.calls[0];
    expect(sent[0]).toBe('p1');
    expect(sent[1].steps?.map(s => s.id)).toEqual(['s1', 's3', 's2']);
  });

  it('ticks off a step with a note', async () => {
    vi.mocked(paths.completeStep).mockResolvedValue();
    const user = userEvent.setup();
    show(<PathEditor campaignId="c1" characterName="Tolin" path={PATH} />);
    const second = within(screen.getByRole('list', { name: 'Steps, in order' })).getAllByRole('listitem')[1];
    await user.click(within(second).getByRole('button', { name: 'Mark done…' }));
    await user.type(screen.getByLabelText(/A short note the player sees/), 'Delivered, session 12');
    await user.click(screen.getByRole('button', { name: 'Mark it done' }));
    expect(paths.completeStep).toHaveBeenCalledWith('s2', 'Delivered, session 12', false);
  });
});

describe('the completion confirmation', () => {
  it('lists what completing does, then completes', async () => {
    vi.mocked(paths.completePath).mockResolvedValue({ kind: 'add_spell', note: '' });
    const ready = { ...PATH, status: 'ready' as const, steps: PATH.steps.map(s => ({ ...s, state: 'done' as const })) };
    const onClose = vi.fn();
    const user = userEvent.setup();
    show(<CompletePathDialog campaignId="c1" path={ready} onClose={onClose} />);
    const ops = await screen.findByRole('list', { name: 'What completing it does' });
    expect(
      within(ops).getByText('Adds Moonwell Mending to the sheet (custom spell), always prepared.'),
    ).toBeInTheDocument();
    expect(await axeViolations(screen.getByRole('dialog'))).toEqual([]);
    await user.type(screen.getByLabelText(/A note for the log/), 'The well answers');
    await user.click(screen.getByRole('button', { name: 'Complete and apply the reward' }));
    expect(paths.completePath).toHaveBeenCalledWith('p1', 'The well answers');
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('a standard spell the class learns later is refused before the server is asked', async () => {
    const standard = {
      ...PATH,
      mode: 'standard' as const,
      status: 'ready' as const,
      reward: { kind: 'add_spell' as const, params: { spell: 'Test Regrowth' } },
      steps: [],
    };
    show(<CompletePathDialog campaignId="c1" path={standard} onClose={() => undefined} />);
    expect(
      await screen.findByText('A Cleric learns Test Regrowth at level 13; this one is level 5'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Complete and apply the reward' })).toBeDisabled();
  });

  it('steps left say so', async () => {
    show(<CompletePathDialog campaignId="c1" path={PATH} onClose={() => undefined} />);
    expect(await screen.findByText('2 required steps not done')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Complete and apply the reward' })).toBeDisabled();
  });
});
