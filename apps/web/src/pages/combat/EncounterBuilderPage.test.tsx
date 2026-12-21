import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncounterPlan } from '../../data/combat';
import type { LibraryEntry } from '../../hooks/useEncounter';
import { axeViolations } from '../../test/axe';
import EncounterBuilderPage from './EncounterBuilderPage';
import type { EncounterPreload } from './encounterDraft';

const role = { isSuccess: true, data: 'dm' as string | null };
vi.mock('../../hooks/useMembers', () => ({ useMyRole: () => role }));
vi.mock('../../hooks/useCampaigns', () => ({
  useCampaign: () => ({ isSuccess: true, data: { name: 'The Sunken Crown' } }),
}));
vi.mock('../../hooks/useMaps', () => ({
  useMaps: () => ({ data: [{ id: 'map-wood', name: 'Mourning Wood' }] }),
}));
vi.mock('../../hooks/useMapView', () => ({
  useMap: (id: string | undefined) => ({ data: id ? { id, imagePath: 'p', width: 1400, height: 700 } : undefined }),
  useMapImageUrl: () => ({ data: 'blob:map' }),
}));
vi.mock('../../hooks/useParty', () => ({
  useParty: () => ({ data: { id: 'party', name: 'The Party', memberIds: ['ch1', 'ch2'] } }),
}));
vi.mock('../../hooks/useHere', () => ({
  usePartyGroups: () => ({
    data: [{ id: 'g1', name: 'Group 1', characterIds: ['ch1'], mapId: 'map-wood' }],
  }),
}));
vi.mock('../../hooks/useCharacters', () => ({
  useCharacters: () => ({
    data: [
      { id: 'ch1', name: 'Brannoc' },
      { id: 'ch2', name: 'Sera' },
    ],
  }),
}));

const stats = { hp: 11, ac: 12, attackBonus: 4, damagePerRound: 5.5 };
const ENTRIES: LibraryEntry[] = [
  {
    ref: 'custom:thornwolf',
    name: 'Thornwolf',
    size: 'medium',
    xp: 50,
    source: 'Custom',
    challengeRating: '1/4',
    stats,
  },
  { ref: 'custom:lurker', name: 'Bog Lurker', size: 'large', xp: 450, source: 'Custom', challengeRating: '2', stats },
  { ref: 'srd:wolf', name: 'Wolf', size: 'medium', xp: 50, source: 'SRD', challengeRating: '1/4', stats },
];
const mutate = vi.fn();
vi.mock('../../hooks/useEncounter', () => ({
  useEncounterLibrary: () => ({ entries: ENTRIES, isLoading: false, error: null }),
  usePartyDangerStats: (_: string, ids: string[]) =>
    new Map(ids.map(id => [id, { hp: 44, ac: 18, attackBonus: 7, damagePerRound: 8.5 }])),
  useStartEncounter: () => ({ mutate, isPending: false, isError: false }),
}));

function renderPage(state?: EncounterPreload) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/campaigns/c1/combat/new', state }]}>
      <Routes>
        <Route path="/campaigns/:campaignId/combat/new" element={<EncounterBuilderPage />} />
        <Route path="/campaigns/:campaignId" element={<p>The hub</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const combatants = () =>
  within(screen.getByRole('list', { name: 'Combatants' }))
    .getAllByRole('listitem')
    .map(li => li.querySelector('b')?.textContent);

async function addFromLibrary(user: ReturnType<typeof userEvent.setup>, query: string, count: number, name: string) {
  const search = screen.getByLabelText('Search the library');
  await user.clear(search);
  await user.type(search, query);
  const howMany = screen.getByLabelText('How many');
  await user.clear(howMany);
  await user.type(howMany, String(count));
  await user.click(screen.getByRole('button', { name: `Add ${count} ${name}` }));
}

beforeEach(() => {
  role.data = 'dm';
  mutate.mockReset();
});

describe('EncounterBuilderPage', () => {
  it('sends a player back to the campaign', () => {
    role.data = 'player';
    renderPage();
    expect(screen.getByText('The hub')).toBeInTheDocument();
  });

  it('builds the Mourning Wood fight: the party, three thornwolves numbered, one bog lurker', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.selectOptions(screen.getByLabelText('Characters from'), 'party');
    await user.click(screen.getByRole('button', { name: 'Add the characters' }));
    await addFromLibrary(user, 'thorn', 3, 'Thornwolf');
    await addFromLibrary(user, 'bog', 1, 'Bog Lurker');
    expect(combatants()).toEqual(['Brannoc', 'Sera', 'Thornwolf 1', 'Thornwolf 2', 'Thornwolf 3', 'Bog Lurker']);
    // 3 × 50 + 450 XP between two characters
    expect(screen.getByText('600')).toBeInTheDocument();
    expect(screen.getByText('300 XP')).toBeInTheDocument();
    const danger = screen.getByRole('region', { name: 'Danger estimate' });
    expect(within(danger).getByText(/^Danger: /)).toBeInTheDocument();
    expect(within(danger).getByText(/Guidance only/)).toBeInTheDocument();
  });

  it('numbers again when a creature is removed', async () => {
    const user = userEvent.setup();
    renderPage();
    await addFromLibrary(user, 'thorn', 3, 'Thornwolf');
    await user.click(screen.getByRole('button', { name: 'Remove Thornwolf 1' }));
    expect(combatants()).toEqual(['Thornwolf 1', 'Thornwolf 2']);
  });

  it('hides one combatant with its own toggle, and sends it hidden', async () => {
    const user = userEvent.setup();
    renderPage();
    await addFromLibrary(user, 'thorn', 2, 'Thornwolf');
    await user.click(screen.getByRole('switch', { name: 'Hide Thornwolf 2' }));
    expect(screen.getByRole('switch', { name: 'Hide Thornwolf 2' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Hide Thornwolf 1' })).not.toBeChecked();
    expect(screen.getByLabelText('Hidden from the players')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start the combat' }));
    const plan = mutate.mock.calls[0][0].plan as EncounterPlan;
    expect(plan.combatants.map(c => ('name' in c ? [c.name, c.hidden] : null))).toEqual([
      ['Thornwolf 1', false],
      ['Thornwolf 2', true],
    ]);
  });

  it('defaults the map to the chosen group’s, places everyone in rows, and starts with the settings', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.selectOptions(screen.getByLabelText('Characters from'), 'g1');
    await user.click(screen.getByRole('button', { name: 'Add the characters' }));
    expect(screen.getByLabelText('Map')).toHaveValue('map-wood');
    await addFromLibrary(user, 'wolf', 1, 'Wolf');
    await user.click(screen.getByRole('button', { name: 'Auto-place in rows' }));
    expect(screen.getByRole('button', { name: 'Brannoc, at column 1, row 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Wolf, at column 20, row 1' })).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'The enemy is surprised' }));
    await user.click(screen.getByRole('switch', { name: 'Show players their odds against monsters' }));
    await user.click(screen.getByRole('button', { name: 'Start the combat' }));
    const plan = mutate.mock.calls[0][0].plan as EncounterPlan;
    expect(plan).toMatchObject({
      campaignId: 'c1',
      mapId: 'map-wood',
      grid: { squareFt: 5, pxPerSquare: 70 },
      settings: { showMonsterOdds: false, groupedInitiative: false },
      surprised: ['enemy'],
    });
    expect(plan.combatants).toEqual([
      { characterId: 'ch1', x: 0, y: 0, hidden: false },
      { monsterRef: 'srd:wolf', name: 'Wolf', side: 'enemy', kind: 'monster', x: 19, y: 0, hidden: false },
    ]);
  });

  it('places a chosen combatant on a clicked square and moves it with the arrow keys', async () => {
    const user = userEvent.setup();
    renderPage();
    await addFromLibrary(user, 'wolf', 1, 'Wolf');
    await user.click(screen.getByRole('button', { name: 'Auto-place in rows' }));
    const token = screen.getByRole('button', { name: 'Wolf, at column 20, row 1' });
    token.focus();
    await user.keyboard('{ArrowDown}{ArrowLeft}');
    expect(screen.getByRole('button', { name: 'Wolf, at column 19, row 2' })).toBeInTheDocument();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    // off the edge of the board: refused
    expect(screen.getByRole('button', { name: 'Wolf, at column 20, row 2' })).toBeInTheDocument();
  });

  it('a random encounter arrives with its creatures and names what it could not link', async () => {
    renderPage({
      preload: [{ monsterRef: 'custom:thornwolf', count: 3 }],
      unlinked: ['Witch light × 1'],
      mapId: 'map-wood',
      name: 'Mourning Wood',
    });
    expect(await screen.findByText('Thornwolf 3')).toBeInTheDocument();
    expect(combatants()).toEqual(['Thornwolf 1', 'Thornwolf 2', 'Thornwolf 3']);
    expect(screen.getByLabelText('Name')).toHaveValue('Mourning Wood encounter');
    expect(screen.getByLabelText('Map')).toHaveValue('map-wood');
    expect(screen.getByText(/Witch light × 1, with no monster linked/)).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const user = userEvent.setup();
    const { container } = renderPage();
    await addFromLibrary(user, 'wolf', 2, 'Wolf');
    expect(await axeViolations(container)).toEqual([]);
  });
});
