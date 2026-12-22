import { BRANNOC, BRANNOC_ITEMS } from '@dnd-manager/rules-engine';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as featuresApi from '../../data/battleFeatures';
import * as combatApi from '../../data/combat';
import type { CombatView, ViewCombatant } from '../../data/combat';
import { onCombatCue } from '../../state/combatCues';
import { axeViolations } from '../../test/axe';
import { dmView, HOUND, LURKER } from '../../test/dmCombat';
import CombatPage from './CombatPage';

vi.mock('../../data/combat', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/combat')>()),
  getCombatView: vi.fn(),
  getCombatDm: vi.fn(),
  combatAction: vi.fn(),
  previewAttack: vi.fn(),
  previewSpell: vi.fn(),
  previewSave: vi.fn(),
}));
// P5-9: Aldric's spells (made up), instead of his sheet, the SRD and the spell state
let casterSpells: import('../../hooks/useCombatSpells').CasterSpells = {
  ready: true,
  spells: [],
  slotsLeft: Array(9).fill(0),
};
vi.mock('../../hooks/useCombatSpells', async importOriginal => ({
  ...(await importOriginal<typeof import('../../hooks/useCombatSpells')>()),
  useCasterSpells: () => casterSpells,
}));
let role = 'player';
vi.mock('../../data/battleFeatures', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/battleFeatures')>()),
  listBattleFeatures: vi.fn(async () => []),
  createBattleFeature: vi.fn(async () => ({})),
}));
vi.mock('../../hooks/useMembers', () => ({ useMyRole: () => ({ data: role }) }));
// P5-11: 3D dice are off unless a test turns them on
const dice3d = vi.hoisted(() => ({
  on: false,
  play: vi.fn<(values: readonly number[]) => Promise<string>>(async () => 'landed'),
}));
vi.mock('../../hooks/useDice3d', () => ({ useDice3d: () => dice3d }));
vi.mock('../../hooks/useMapView', () => ({
  useMap: (id?: string) => ({ data: id ? { width: 1400, height: 840, imagePath: null } : undefined }),
  useMapImageUrl: () => ({ data: undefined }),
}));
vi.mock('../../data/characters', () => ({
  getCharacter: vi.fn(async (id: string) => ({ id, campaignId: 'c1', ownerId: 'u1', name: 'Aldric', sheet: BRANNOC })),
}));
vi.mock('../../hooks/useCampaigns', () => ({
  useCampaign: () => ({ data: { gameSeconds: 0, settings: { itemStatRequirements: true } } }),
}));
vi.mock('../../hooks/useItems', () => ({
  useItems: () => ({
    data: BRANNOC_ITEMS.map(i => ({ ...i, equipped: true, ownerType: 'character', ownerId: 'ch1' })),
  }),
}));

const base = {
  kind: 'character' as const,
  size: 'medium' as const,
  conditions: [],
  defeated: false,
  characterId: null,
  mine: false,
};
const ALDRIC: ViewCombatant = {
  ...base,
  id: 'a',
  name: 'Aldric',
  side: 'party',
  x: 2,
  y: 2,
  initiative: 15,
  characterId: 'ch1',
  mine: true,
  hp: 12,
  hpMax: 12,
  ac: 16,
  speed: 30,
  resources: { actions: 1, bonusActions: 1, reactions: 1, movementRemainingFt: 30, attacksRemaining: 0, speedFt: 30 },
};
const WOLF: ViewCombatant = {
  ...base,
  id: 'w',
  kind: 'monster',
  name: 'Wolf 1',
  side: 'enemy',
  x: 4,
  y: 2,
  initiative: 12,
  healthBand: 'unhurt',
};
const BRIN: ViewCombatant = {
  ...base,
  id: 'b',
  name: 'Brin',
  side: 'party',
  x: 2,
  y: 4,
  initiative: 8,
  hp: 9,
  hpMax: 9,
};

const view = (over: Partial<CombatView['combat']> = {}): CombatView => ({
  combat: {
    id: 'k1',
    name: 'Mourning Wood',
    status: 'active',
    round: 1,
    version: 6,
    mapId: null,
    grid: { squareFt: 5, pxPerSquare: 70 },
    settings: { showMonsterOdds: true, diagonalRule: 'chebyshev' },
    currentCombatantId: 'a',
    ...over,
  },
  combatants: [ALDRIC, WOLF, BRIN],
  log: [
    { seq: 1, kind: 'combat_started', payload: {}, createdAt: '', roll: null },
    {
      seq: 2,
      kind: 'initiative',
      payload: { name: 'Aldric', total: 15 },
      createdAt: '',
      roll: { dice: [13], kept: 13, bonus: 2, total: 15, mode: 'normal' },
    },
    { seq: 3, kind: 'turn', payload: { round: 1, name: 'Aldric' }, createdAt: '', roll: null },
  ],
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/campaigns/c1/combat/k1']}>
        <Routes>
          <Route path="/campaigns/:campaignId/combat/:combatId" element={<CombatPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const cues: unknown[] = [];
let stop = () => {};
beforeEach(() => {
  role = 'player';
  casterSpells = { ready: true, spells: [], slotsLeft: Array(9).fill(0) };
  cues.length = 0;
  stop = onCombatCue(c => cues.push(c));
  vi.mocked(combatApi.getCombatView).mockReset().mockResolvedValue(view());
  vi.mocked(combatApi.combatAction).mockReset().mockResolvedValue({ feet: 5, opportunityAttacks: [] });
  vi.mocked(combatApi.previewAttack)
    .mockReset()
    .mockResolvedValue({
      weapon: 'Longsword +1',
      bonus: 7,
      allowed: true,
      refusal: null,
      mode: { mode: 'normal', reasons: [] },
      band: 'reach',
      cover: 'none',
      distanceFt: 5,
      notes: [],
      chance: 0.65,
      critChance: 0.05,
    });
});
afterEach(() => stop());

const myToken = () => screen.findByRole('button', { name: /^Aldric, party, at column 3, row 3/ });

describe('CombatPage: the player’s turn', () => {
  it('says it is your turn (and raises the cue once), with the order, the economy and the log newest first', async () => {
    const { container } = renderPage();
    expect(await screen.findByText('Your turn, Aldric')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Mourning Wood' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeInTheDocument();
    expect(cues).toEqual([{ type: 'your_turn', combatId: 'k1', combatantId: 'a', name: 'Aldric' }]);
    const log = within(screen.getByRole('log', { name: 'Combat log' })).getAllByRole('listitem');
    expect(log.map(l => l.textContent)).toEqual([
      'Round 1: Aldric’s turn.',
      'Aldric rolled 15 for Initiative. d20 13 + 2 = 15',
      'The combat began.',
    ]);
    expect(screen.getByText('30 of 30 ft')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('moves with the arrow keys, refuses a taken square, and confirms with Enter', async () => {
    const user = userEvent.setup();
    renderPage();
    (await myToken()).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('group', { name: 'Move' })).toHaveTextContent('Move 5 ft to column 4, row 3');
    // the wolf stands on the next square
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('group', { name: 'Move' })).toHaveTextContent('column 4, row 3');
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('group', { name: 'Move' })).toHaveTextContent('Move 5 ft to column 4, row 2');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(combatApi.combatAction).toHaveBeenCalledWith(
        expect.objectContaining({ combat: expect.anything() }),
        'c1',
        'move',
        {
          path: [{ x: 3, y: 1 }],
        },
      ),
    );
    expect(await screen.findByText('Moved 5 ft.')).toBeInTheDocument();
    // Escape drops a planned move
    (await myToken()).focus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('group', { name: 'Move' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Move' })).not.toBeInTheDocument();
  });

  it('choosing a target shows the odds from the function, then attacks with the chosen weapon', async () => {
    const user = userEvent.setup();
    renderPage();
    await myToken();
    const wolf = screen.getByRole('button', { name: 'Wolf 1, enemy, at column 5, row 3' });
    await user.click(wolf);
    const tip = await screen.findByRole('tooltip');
    await waitFor(() => expect(tip).toHaveTextContent('Hit chance65%'));
    expect(wolf).toHaveAttribute('aria-describedby', tip.id);
    expect(combatApi.previewAttack).toHaveBeenCalledWith(
      expect.objectContaining({ attackerId: 'a', targetId: 'w', combatId: 'k1', campaignId: 'c1' }),
    );
    vi.mocked(combatApi.combatAction).mockResolvedValueOnce({ hit: true, damage: 9 });
    const attack = await screen.findByRole('button', { name: /^Attack Wolf 1 with / });
    await user.click(attack);
    await waitFor(() =>
      expect(combatApi.combatAction).toHaveBeenCalledWith(
        expect.anything(),
        'c1',
        'attack',
        expect.objectContaining({ targetId: 'w' }),
      ),
    );
    expect(await screen.findByText('A hit for 9 damage.')).toBeInTheDocument();
  });

  it('with 3D dice on, the attack’s d20 are thrown first; the words are the server’s (P5-11)', async () => {
    const user = userEvent.setup();
    dice3d.on = true;
    let land: () => void = () => {};
    dice3d.play.mockImplementationOnce(() => new Promise(resolve => (land = () => resolve('landed'))));
    renderPage();
    await myToken();
    await user.click(screen.getByRole('button', { name: 'Wolf 1, enemy, at column 5, row 3' }));
    vi.mocked(combatApi.combatAction).mockResolvedValueOnce({ hit: false, natural: 4, dice: [4, 15] });
    await user.click(await screen.findByRole('button', { name: /^Attack Wolf 1 with / }));
    await waitFor(() => expect(dice3d.play).toHaveBeenCalledWith([4, 15]));
    expect(screen.queryByText('A miss.')).not.toBeInTheDocument();
    land();
    expect(await screen.findByText('A miss.')).toBeInTheDocument();
    dice3d.on = false;
  });

  it('a stale picture of the table: says the table moved on and refetches', async () => {
    const user = userEvent.setup();
    vi.mocked(combatApi.combatAction).mockRejectedValueOnce(new combatApi.CombatConflict());
    renderPage();
    await myToken();
    await user.click(screen.getByRole('button', { name: 'Dodge' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The table moved on; try again.');
    await waitFor(() => expect(combatApi.getCombatView).toHaveBeenCalledTimes(2));
  });

  it('the list view stands in for the grid, and targets from there', async () => {
    const user = userEvent.setup();
    renderPage();
    await myToken();
    await user.click(screen.getByRole('button', { name: 'Show as a list' }));
    const list = screen.getByRole('list', { name: 'Combatants' });
    expect(list).toHaveTextContent('Wolf 1 enemy, column 5, row 3, unhurt');
    expect(list).toHaveTextContent('Brin party, column 3, row 5, 9 of 9 hit points');
    await user.click(within(list).getByRole('button', { name: 'Target Wolf 1' }));
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Wolf 1, enemy/ })).not.toBeInTheDocument();
  });
});

describe('CombatPage: someone else’s turn', () => {
  it('is read only: no actions, no movement, no odds, and no cue', async () => {
    const user = userEvent.setup();
    vi.mocked(combatApi.getCombatView).mockResolvedValue(view({ currentCombatantId: 'w' }));
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Wolf 1’s turn' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End turn' })).not.toBeInTheDocument();
    expect(screen.queryByText('Your turn, Aldric')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Wolf 1, enemy/ }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(combatApi.previewAttack).not.toHaveBeenCalled();
    const items = within(screen.getByRole('list', { name: 'Initiative order' })).getAllByRole('listitem');
    expect(items[1]).toHaveAttribute('aria-current', 'true');
    expect(cues).toEqual([]);
  });

  it('says so when the combat cannot be read', async () => {
    vi.mocked(combatApi.getCombatView).mockRejectedValue(new Error('gone'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('CombatPage: the DM’s view (P5-7)', () => {
  beforeEach(() => {
    role = 'dm';
    vi.mocked(combatApi.getCombatDm).mockReset().mockResolvedValue(dmView());
    vi.mocked(combatApi.combatAction).mockReset().mockResolvedValue({});
  });

  it('reads the DM’s view: hidden combatants marked, exact hit points and armour class', async () => {
    const { container } = renderPage();
    const hidden = await screen.findByRole('button', { name: /^Mirehound 2, enemy, at column 6, row 6, hidden/ });
    expect(hidden).toHaveAttribute('data-hidden');
    expect(combatApi.getCombatView).not.toHaveBeenCalled();
    const panel = screen.getByRole('region', { name: 'Mirehound' });
    expect(within(panel).getByText('13 / 13')).toBeInTheDocument();
    expect(within(panel).getByText('12')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('Next turn and Undo go through the function ', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Undo last action' }));
    expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'undo_last', undefined);
    await user.click(screen.getByRole('button', { name: 'Next turn' }));
    expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'next_turn', undefined);
  });

  it('Undo waits until there is something to undo', async () => {
    vi.mocked(combatApi.getCombatDm).mockResolvedValue(dmView({ canUndo: false }));
    renderPage();
    expect(await screen.findByRole('button', { name: 'Undo last action' })).toBeDisabled();
  });

  it('choosing a combatant shows its controls; hide, reveal and notes go through the function', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Combatant' }), 'Mirehound 2 (hidden)');
    const panel = screen.getByRole('region', { name: /Mirehound 2/ });
    await user.click(within(panel).getByRole('button', { name: 'Reveal Mirehound 2' }));
    expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'set_hidden', {
      combatantId: LURKER.id,
      hidden: false,
    });
    await user.type(within(panel).getByRole('textbox', { name: /DM notes/ }), 'Waits in the reeds');
    await user.click(within(panel).getByRole('button', { name: 'Save notes' }));
    expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'set_notes', {
      combatantId: LURKER.id,
      notes: 'Waits in the reeds',
    });
    expect(await within(panel).findByText('Notes saved.')).toBeInTheDocument();
  });

  it('removing a combatant asks first', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Remove from the fight' }));
    expect(combatApi.combatAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yes, remove Mirehound' }));
    expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'remove_combatant', {
      combatantId: HOUND.id,
    });
  });

  it('shows the prompts to deal with and answers them', async () => {
    const user = userEvent.setup();
    vi.mocked(combatApi.getCombatDm).mockResolvedValue(
      dmView({
        combatants: [{ ...dmView().combatants[0], concentration: { spellId: 'bless', pendingDc: 10 } }, HOUND, LURKER],
      }),
    );
    renderPage();
    const prompts = await screen.findByRole('region', { name: 'To deal with' });
    await user.click(within(prompts).getByRole('button', { name: 'Roll Tamsin’s Concentration save' }));
    expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'concentration_save', {
      combatantId: 't',
    });
  });
});

describe('CombatPage: terrain and obstacles (P5-8)', () => {
  const BOG = {
    id: 'f1',
    mapId: 'm1',
    kind: 'difficult_terrain' as const,
    cover: null,
    label: 'Bog',
    points: [
      { x: 210, y: 0 },
      { x: 700, y: 0 },
      { x: 700, y: 700 },
      { x: 210, y: 700 },
    ],
  };

  it('a player sees the features listed and the reachable area shrinks in the bog', async () => {
    vi.mocked(combatApi.getCombatView).mockResolvedValue(view({ mapId: 'm1' }));
    vi.mocked(featuresApi.listBattleFeatures).mockResolvedValue([BOG]);
    renderPage();
    const list = await screen.findByRole('region', { name: 'Terrain and obstacles' });
    await waitFor(() => expect(list).toHaveTextContent('Difficult terrain “Bog”: columns 4 to 10'));
    expect(featuresApi.listBattleFeatures).toHaveBeenCalledWith('m1');
    // Aldric (column 3) has 30 ft: into the bog every square costs 10
    await waitFor(() => expect(screen.getByText(/30 ft of movement left/)).toBeInTheDocument());
    const me = await myToken();
    me.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('group', { name: 'Move' })).toHaveTextContent('Move 10 ft to column 4, row 3');
  });

  it('the DM draws difficult terrain by clicking the map, and saves it', async () => {
    role = 'dm';
    vi.mocked(combatApi.getCombatDm).mockResolvedValue(dmView({}, { mapId: 'm1' }));
    vi.mocked(featuresApi.listBattleFeatures).mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Draw difficult terrain' }));
    const surface = screen.getByTestId('combat-surface');
    surface.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 1280,
      height: 768,
      right: 1280,
      bottom: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    // at the default zoom a square is 64 pixels on screen and 70 on the map image
    for (const [x, y] of [
      [64, 64],
      [192, 64],
      [192, 192],
    ]) {
      fireEvent.pointerDown(surface, { button: 0, clientX: x, clientY: y, pointerType: 'mouse' });
      fireEvent.pointerUp(surface, { button: 0, clientX: x, clientY: y, pointerType: 'mouse' });
    }
    const form = screen.getByRole('form', { name: 'The feature being drawn' });
    expect(within(form).getByRole('status')).toHaveTextContent('3 of at least 3 points');
    await user.click(within(form).getByRole('button', { name: 'Finish' }));
    await waitFor(() =>
      expect(featuresApi.createBattleFeature).toHaveBeenCalledWith({
        mapId: 'm1',
        kind: 'difficult_terrain',
        cover: null,
        label: '',
        points: [
          { x: 70, y: 70 },
          { x: 210, y: 70 },
          { x: 210, y: 210 },
        ],
      }),
    );
  });
});

describe('CombatPage: spells (P5-9)', () => {
  const BURST = {
    name: 'Emberburst',
    level: 3,
    castingKind: 'action' as const,
    concentration: false,
    range: { kind: 'feet' as const, feet: 120 },
    rangeText: '120 feet',
    template: { shape: 'sphere' as const, sizeFt: 10 },
    attack: false,
    healing: false,
    manual: false,
  };

  it('places an area spell on the board, shows whom it reaches, and casts it', async () => {
    casterSpells = { ready: true, spells: [BURST], slotsLeft: [0, 0, 2, 0, 0, 0, 0, 0, 0] };
    vi.mocked(combatApi.previewSpell).mockResolvedValue({
      allowed: true,
      save: { ability: 'dex', dc: 13 },
      damageDice: '6d6',
      targets: [{ id: 'w', name: 'Wolf 1', side: 'enemy' }],
    });
    vi.mocked(combatApi.combatAction).mockResolvedValue({
      spell: 'Emberburst',
      outcomes: [{ combatantId: 'w', name: 'Wolf 1', saved: false, damage: 21 }],
    });
    const user = userEvent.setup();
    renderPage();
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Spell' }), 'Emberburst');
    // a click on the map, near the corner at (5, 3) (64 pixels a square)
    const surface = screen.getByTestId('combat-surface');
    surface.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 1280,
      height: 768,
      right: 1280,
      bottom: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(surface, { button: 0, clientX: 5 * 64 + 10, clientY: 3 * 64 - 8, pointerType: 'mouse' });
    fireEvent.pointerUp(surface, { button: 0, clientX: 5 * 64 + 10, clientY: 3 * 64 - 8, pointerType: 'mouse' });
    expect(await screen.findByText('Centred on the corner at column 6, row 4.', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByTestId('aim').length).toBeGreaterThan(0);
    await waitFor(() =>
      expect(combatApi.previewSpell).toHaveBeenLastCalledWith({
        campaignId: 'c1',
        combatId: 'k1',
        casterId: 'a',
        spell: 'Emberburst',
        slotLevel: 3,
        area: { origin: { x: 5, y: 3 }, direction: 0 },
      }),
    );
    expect(await screen.findByText('In the area: Wolf 1.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^Wolf 1, enemy, .*In the spell’s area$/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cast Emberburst' }));
    await waitFor(() =>
      expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'cast_spell', {
        casterId: 'a',
        spell: 'Emberburst',
        slotLevel: 3,
        area: { origin: { x: 5, y: 3 }, direction: 0 },
      }),
    );
    expect(await screen.findByRole('list', { name: 'Results of Emberburst' })).toHaveTextContent(
      'Wolf 1 failed the save, took 21 damage.',
    );
  });

  it('a concentrating character shows the save due with its odds; the player rolls it', async () => {
    vi.mocked(combatApi.getCombatView).mockResolvedValue({
      ...view({ currentCombatantId: 'w' }),
      combatants: [{ ...ALDRIC, concentration: { spellId: 'Stilling Gaze', pendingDc: 12 } }, WOLF, BRIN],
    });
    vi.mocked(combatApi.previewSave).mockResolvedValue({
      spell: 'Stilling Gaze',
      dc: 12,
      bonus: 2,
      mode: 'normal',
      chance: 0.55,
    });
    const user = userEvent.setup();
    renderPage();
    const banner = await screen.findByRole('region', { name: 'Aldric’s Concentration' });
    await waitFor(() => expect(banner).toHaveTextContent('(55% chance to succeed)'));
    await user.click(within(banner).getByRole('button', { name: 'Roll Aldric’s Concentration save' }));
    await waitFor(() =>
      expect(combatApi.combatAction).toHaveBeenLastCalledWith(expect.anything(), 'c1', 'concentration_save', {
        combatantId: 'a',
      }),
    );
  });
});
