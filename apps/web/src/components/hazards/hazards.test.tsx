import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as dialogue from '../../data/dialogue';
import * as hazards from '../../data/hazards';
import type { HazardSubject } from '../../data/hazards';
import type { HereWeather } from '../../data/weather';
import { axeViolations } from '../../test/axe';
import { WeatherView } from '../WeatherCard';
import { HazardsPanel } from './HazardsPanel';
import { DEFAULT_PARAMS, outcomeFor, resultLine, suggestedHazard } from './hazardText';

vi.mock('../../data/hazards', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/hazards')>()),
  listHazardSubjects: vi.fn(),
  listHazardLog: vi.fn(),
  applyHazard: vi.fn(),
}));
vi.mock('../../data/dialogue', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/dialogue')>()),
  offerCheck: vi.fn(),
}));

// made-up characters
const FALLER: HazardSubject = {
  id: 'ch1',
  name: 'Faller',
  conModifier: 2,
  size: 'medium',
  mediumOrHeavyArmor: false,
  exhaustion: 0,
  hp: { current: 20, max: 20, temp: 3 },
};
const KNIGHT: HazardSubject = { ...FALLER, id: 'ch2', name: 'Knight', mediumOrHeavyArmor: true, conModifier: 0 };

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(hazards.listHazardSubjects).mockResolvedValue([FALLER, KNIGHT]);
  vi.mocked(hazards.listHazardLog).mockResolvedValue([]);
  vi.mocked(dialogue.offerCheck).mockResolvedValue('req1');
});

describe('hazard sums (P6-10)', () => {
  it('works out each hazard for a character', () => {
    expect(outcomeFor('fall', FALLER, { ...DEFAULT_PARAMS, heightFt: 30 }).text).toMatch(
      /^3d6 Bludgeoning damage, landing Prone/,
    );
    expect(outcomeFor('suffocation', FALLER, DEFAULT_PARAMS).text).toMatch(
      /Holds its breath for 3 minutes; .* dying after 6 turns/,
    );
    const heat = outcomeFor('heat', KNIGHT, { ...DEFAULT_PARAMS, hours: 3, armored: new Set(['ch2']) }, 2);
    expect(heat.save).toEqual({ dc: 6, disadvantage: true, reason: 'Medium or Heavy armour in extreme heat' });
    expect(outcomeFor('cold', FALLER, { ...DEFAULT_PARAMS, resistant: new Set(['ch1']) }).save).toBeNull();
    expect(outcomeFor('thirst', FALLER, { ...DEFAULT_PARAMS, gallons: 0.25 }).autoExhaustion).toBe(1);
    expect(outcomeFor('hunger', FALLER, { ...DEFAULT_PARAMS, pounds: 0.25 }).save?.dc).toBe(10);
    expect(outcomeFor('hunger', FALLER, { ...DEFAULT_PARAMS, daysWithoutFood: 5 }).autoExhaustion).toBe(1);
  });

  it('suggests a hazard from extreme weather (app rule)', () => {
    expect(suggestedHazard({ temperature: 'freezing', condition: 'clear' })).toBe('cold');
    expect(suggestedHazard({ temperature: 'cold', condition: 'blizzard' })).toBe('cold');
    expect(suggestedHazard({ temperature: 'scorching', condition: 'clear' })).toBe('heat');
    expect(suggestedHazard({ temperature: 'mild', condition: 'rain' })).toBeNull();
  });

  it('says what happened', () => {
    expect(
      resultLine({
        characterId: 'ch1',
        name: 'Faller',
        damage: 12,
        rolls: [4, 2, 6],
        hpBefore: 20,
        hpAfter: 11,
        conditionsAdded: ['prone'],
      }),
    ).toBe('Faller: 12 damage (4, 2, 6), 20 → 11 hit points, Prone.');
    expect(resultLine({ characterId: 'ch1', name: 'Faller', damage: 0, exhaustionBefore: 0, exhaustionAfter: 1 })).toBe(
      'Faller: Exhaustion 0 → 1.',
    );
  });
});

describe('HazardsPanel (P6-10)', () => {
  it('a 30-foot fall: the server rolls and applies it, and the panel shows what happened', async () => {
    vi.mocked(hazards.applyHazard).mockResolvedValue([
      {
        characterId: 'ch1',
        name: 'Faller',
        damage: 12,
        rolls: [4, 2, 6],
        hpBefore: 20,
        hpAfter: 11,
        conditionsAdded: ['prone'],
      },
    ]);
    const user = userEvent.setup();
    show(<HazardsPanel campaignId="c1" />);
    await user.click(await screen.findByRole('checkbox', { name: /Faller/ }));
    expect(screen.getByText(/3d6 Bludgeoning damage/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Roll the damage and apply' }));
    await waitFor(() =>
      expect(hazards.applyHazard).toHaveBeenCalledWith(
        expect.objectContaining({
          campaignId: 'c1',
          hazard: 'fall',
          heightFt: 30,
          targets: [{ characterId: 'ch1', exhaustion: 0, halved: false }],
        }),
      ),
    );
    expect(await screen.findByText('Faller: 12 damage (4, 2, 6), 20 → 11 hit points, Prone.')).toBeInTheDocument();
  });

  it('extreme heat: asks for the save (armour rolls with Disadvantage), then applies Exhaustion to who failed', async () => {
    vi.mocked(hazards.applyHazard).mockResolvedValue([]);
    const user = userEvent.setup();
    show(<HazardsPanel campaignId="c1" initial="heat" />);
    await user.click(await screen.findByRole('checkbox', { name: /Faller/ }));
    await user.click(screen.getByRole('checkbox', { name: /Knight/ }));
    await user.click(screen.getByRole('button', { name: 'Ask for the save' }));
    await waitFor(() => expect(dialogue.offerCheck).toHaveBeenCalledTimes(2));
    expect(dialogue.offerCheck).toHaveBeenCalledWith(
      expect.objectContaining({ characterIds: ['ch1'], key: 'con', kind: 'save', dc: 5, mode: 'normal' }),
    );
    expect(dialogue.offerCheck).toHaveBeenCalledWith(
      expect.objectContaining({
        characterIds: ['ch2'],
        dc: 5,
        mode: 'disadvantage',
        reason: 'Medium or Heavy armour in extreme heat',
      }),
    );
    const apply = screen.getByRole('button', { name: 'Apply Exhaustion to those who failed' });
    expect(apply).toBeDisabled();
    const knight = screen.getByRole('checkbox', { name: /Knight/ }).closest('li')!;
    await user.click(within(knight as HTMLElement).getByRole('checkbox', { name: 'Failed the save' }));
    await user.click(apply);
    await waitFor(() =>
      expect(hazards.applyHazard).toHaveBeenCalledWith(
        expect.objectContaining({ hazard: 'heat', targets: [{ characterId: 'ch2', exhaustion: 1 }] }),
      ),
    );
  });

  it('has no accessibility problems', async () => {
    const { container } = show(<HazardsPanel campaignId="c1" />);
    await screen.findByRole('checkbox', { name: /Faller/ });
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('the weather card’s suggested hazard (P6-10)', () => {
  const weather = {
    condition: 'clear',
    temperature: 'freezing',
    wind: 'calm',
    trend: 'steady',
    day: 3,
    zoneId: 'z1',
  } as HereWeather;

  it('links the DM to the Hazards panel with extreme cold chosen; nobody else sees it', () => {
    const { rerender } = show(<WeatherView weather={weather} calendar={null} suggestFor="c1" />);
    expect(screen.getByRole('link', { name: /Suggested hazard: Extreme cold/ })).toHaveAttribute(
      'href',
      '/campaigns/c1?hazard=cold#hazards',
    );
    rerender(
      <MemoryRouter>
        <WeatherView weather={weather} calendar={null} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: /Suggested hazard/ })).not.toBeInTheDocument();
  });
});
