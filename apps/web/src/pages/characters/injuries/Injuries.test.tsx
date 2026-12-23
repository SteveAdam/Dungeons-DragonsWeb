import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as injuries from '../../../data/injuries';
import * as paths from '../../../data/paths';
import { axeViolations } from '../../../test/axe';
import { ApplyInjuryDialog } from './ApplyInjuryDialog';
import { CureOffers } from './CureOffers';
import { InjuriesCard } from './InjuriesCard';

vi.mock('../../../data/injuries', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/injuries')>()),
  applyInjury: vi.fn(),
  cureInjury: vi.fn(),
  undoInjury: vi.fn(),
  dismissCureOffer: vi.fn(),
  listInjuriesDm: vi.fn(),
}));
vi.mock('../../../data/paths', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../data/paths')>()),
  listMyPaths: vi.fn(),
  listPathsDm: vi.fn(),
}));
// made-up library rows in the SRD's shape
vi.mock('../../../hooks/useLibrary', () => ({
  useSrdSpells: () => ({ data: [{ name: 'Test Regrowth', level: 7, classes: ['Cleric'] }] }),
  useSrdClasses: () => ({ data: [{ name: 'Cleric', firstSlotAt: { '7': 13 } }] }),
}));

// a made-up injury in the shape get_my_injuries returns: a visible spell cure, a visible path cure (another
// character's path) and a hinted cure; the hidden one never arrives
const LOST_ARM: injuries.PlayerInjury = {
  id: 'i1',
  characterId: 'ch1',
  name: 'Lost left arm',
  bodyPart: 'Arm',
  context: 'after a critical bite in round 3',
  status: 'active',
  createdAt: '',
  curedAt: null,
  consequences: [
    { kind: 'lock_items', tags: ['two_handed', 'shield'] },
    { kind: 'disadvantage', on: 'check', skill: 'athletics' },
  ],
  cures: [
    { id: 'c1', kind: 'spell', ref: 'Test Regrowth', visibility: 'visible' },
    {
      id: 'c2',
      kind: 'path',
      pathId: 'p9',
      visibility: 'visible',
      label: 'Limb Mending',
      hintText: 'A rare ritual. Ask Tolin.',
      pathName: 'The Art of Mending',
      pathCharacterId: 'ch2',
      pathCharacterName: 'Tolin',
      pathStatus: 'active',
      stepsDone: 1,
      stepsTotal: 3,
    },
    { id: 'c3', visibility: 'hint', hintText: 'A smith in Port Vellum may help.' },
  ],
};

const DM_ARM: injuries.DmInjury = {
  ...LOST_ARM,
  characterName: 'Brannoc',
  cures: [
    { id: 'c1', kind: 'spell', ref: 'Test Regrowth', visibility: 'visible' },
    { id: 'c4', kind: 'item', itemRef: 'Smith prosthetic', visibility: 'hidden' },
  ],
  curedByCure: null,
  notes: 'The bite was cursed',
  offers: [
    {
      id: 'o1',
      cureId: 'c1',
      sourceKind: 'spell',
      sourceId: 's1',
      message: 'Tolin cast Test Regrowth. Cure Brannoc’s Lost left arm?',
      createdAt: '',
    },
  ],
  log: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(paths.listMyPaths).mockResolvedValue([]);
  vi.mocked(paths.listPathsDm).mockResolvedValue([{ id: 'p1', name: 'The Art of Mending', steps: [] } as never]);
  vi.mocked(injuries.applyInjury).mockResolvedValue('i2');
  vi.mocked(injuries.cureInjury).mockResolvedValue();
  vi.mocked(injuries.dismissCureOffer).mockResolvedValue();
  vi.mocked(injuries.listInjuriesDm).mockResolvedValue([DM_ARM]);
});

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const card = (over: Partial<Parameters<typeof InjuriesCard>[0]> = {}) => (
  <InjuriesCard
    campaignId="c1"
    characterId="ch1"
    characterName="Brannoc"
    injuries={[LOST_ARM]}
    lockedItems={[{ id: 'g1', name: 'Greatsword of the Drowned', reasons: ['Lost left arm'] }]}
    knownSpells={[]}
    carried={[]}
    dmMode={false}
    {...over}
  />
);

describe('the Injuries card (player)', () => {
  it('shows the consequences, the locked items and the ways to mend it, with hints as hints only', async () => {
    show(card());
    const entry = screen.getByRole('article', { name: 'Lost left arm' });
    expect(screen.getByText('1 active')).toBeInTheDocument();
    const does = within(entry).getByRole('list', { name: 'What Lost left arm does' });
    expect(
      within(does)
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual(['Cannot use two-handed weapons or a shield', 'Disadvantage on Athletics checks']);
    expect(within(entry).getByText('The Greatsword of the Drowned is locked while this lasts.')).toBeInTheDocument();
    const ways = within(entry).getByRole('list', { name: 'Ways to mend Lost left arm' });
    expect(within(ways).getByText('Test Regrowth')).toBeInTheDocument();
    expect(
      within(ways).getByText('A level 7 spell. Needs a caster of level 13. Not yet available.'),
    ).toBeInTheDocument();
    expect(within(ways).getByText('Limb Mending')).toBeInTheDocument();
    expect(within(ways).getByText('On Tolin’s path: 1 of 3 steps done.')).toBeInTheDocument();
    expect(within(ways).getByText('A smith in Port Vellum may help.')).toBeInTheDocument();
    // Tolin's path is not this player's to open; no DM buttons for a player
    expect(within(ways).queryByRole('link', { name: 'View path' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /mended|Apply an injury/i })).not.toBeInTheDocument();
    expect(await axeViolations(entry)).toEqual([]);
  });

  it('links a path cure on the character’s own path, and says when the spell is in reach', () => {
    const own = {
      ...LOST_ARM,
      cures: [LOST_ARM.cures[0], { ...LOST_ARM.cures[1], pathCharacterId: 'ch1' } as injuries.PlayerInjuryCure],
    };
    show(card({ injuries: [own], knownSpells: ['Test Regrowth'] }));
    expect(screen.getByRole('link', { name: 'View path' })).toHaveAttribute(
      'href',
      '/campaigns/c1/characters/ch1/paths',
    );
    expect(screen.getByText(/You can cast it\./)).toBeInTheDocument();
  });

  it('shows nothing for a character with no injuries', () => {
    const { container } = show(card({ injuries: [] }));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the Injuries card (DM)', () => {
  it('shows every cure, the prompt with its one-click cure, and the notes', async () => {
    const user = userEvent.setup();
    show(card({ dmMode: true }));
    const entry = await screen.findByRole('article', { name: 'Lost left arm' });
    expect(within(entry).getByText('Smith prosthetic')).toBeInTheDocument();
    expect(within(entry).getByText('Hidden: only you know')).toBeInTheDocument();
    expect(within(entry).getByText('Your notes: The bite was cursed')).toBeInTheDocument();
    expect(within(entry).getByText('Tolin cast Test Regrowth. Cure Brannoc’s Lost left arm?')).toBeInTheDocument();
    await user.click(within(entry).getByRole('button', { name: 'Cure Lost left arm' }));
    expect(injuries.cureInjury).toHaveBeenCalledWith('i1', { offerId: 'o1', cureId: undefined, note: undefined });
    await user.click(within(entry).getByRole('button', { name: 'Mended by Smith prosthetic' }));
    expect(injuries.cureInjury).toHaveBeenLastCalledWith('i1', { cureId: 'c4', offerId: undefined, note: undefined });
    expect(await axeViolations(entry)).toEqual([]);
  });

  it('opens the apply dialog', async () => {
    const user = userEvent.setup();
    show(card({ dmMode: true, injuries: [] }));
    await user.click(await screen.findByRole('button', { name: 'Apply an injury' }));
    expect(screen.getByRole('dialog', { name: 'Apply an injury' })).toBeInTheDocument();
  });
});

describe('the apply dialog', () => {
  it('builds Lost left arm from the vocabulary, with a preview in the player’s words, and applies it', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    show(
      <ApplyInjuryDialog
        campaignId="c1"
        characterId="ch1"
        characterName="Brannoc"
        context="after a critical bite in round 3"
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Apply an injury' });
    // nothing filled in: it says what is missing
    await user.click(within(dialog).getByRole('button', { name: 'Apply injury' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Name the injury.');
    expect(injuries.applyInjury).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText('Injury'), 'Lost left arm');
    await user.type(within(dialog).getByLabelText('Body part'), 'Arm');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Cannot use: two-handed weapons' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Cannot use: shields' }));
    await user.selectOptions(within(dialog).getByLabelText('Add a consequence'), 'disadvantage');
    const preview = within(dialog).getByRole('list', { name: 'What the player will read' });
    expect(
      within(preview)
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual(['Cannot use two-handed weapons or a shield', 'Disadvantage on Athletics checks']);

    // a visible SRD spell, and a hidden path cure
    await user.click(within(dialog).getByRole('button', { name: 'Add a cure' }));
    const cure1 = within(dialog).getByRole('group', { name: 'Cure 1' });
    await user.type(within(cure1).getByLabelText(/^Spell/), 'Regenerate');
    await user.click(within(dialog).getByRole('button', { name: 'Add a cure' }));
    const cure2 = within(dialog).getByRole('group', { name: 'Cure 2' });
    await user.selectOptions(within(cure2).getByLabelText('Kind'), 'path');
    await user.selectOptions(await within(cure2).findByLabelText('Path'), 'p1');
    await user.selectOptions(within(cure2).getByLabelText('Who sees it'), 'hidden');
    expect(await axeViolations(dialog)).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: 'Apply injury' }));
    expect(injuries.applyInjury).toHaveBeenCalledWith('ch1', {
      name: 'Lost left arm',
      bodyPart: 'Arm',
      context: 'after a critical bite in round 3',
      notes: '',
      consequences: [
        { kind: 'lock_items', tags: ['two_handed', 'shield'] },
        { kind: 'disadvantage', on: 'check', skill: 'athletics' },
      ],
      cures: [
        { kind: 'spell', ref: 'Regenerate', visibility: 'visible' },
        { kind: 'path', pathId: 'p1', label: 'The Art of Mending', visibility: 'hidden' },
      ],
    });
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe('the Party tab prompts', () => {
  it('lists every open prompt with its two buttons', async () => {
    const user = userEvent.setup();
    show(<CureOffers campaignId="c1" />);
    expect(await screen.findByText('Tolin cast Test Regrowth. Cure Brannoc’s Lost left arm?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Brannoc' })).toHaveAttribute('href', '/campaigns/c1/characters/ch1');
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(injuries.dismissCureOffer).toHaveBeenCalledWith('o1');
  });
});
