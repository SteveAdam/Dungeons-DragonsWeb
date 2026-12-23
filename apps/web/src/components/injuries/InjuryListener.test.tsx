import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useInjuriesLive } from '../../hooks/useInjuries';
import { useMyRole } from '../../hooks/useMembers';
import { useToasts } from '../../state/toasts';
import InjuryListener from './InjuryListener';

vi.mock('../../hooks/useInjuries', () => ({ useInjuriesLive: vi.fn() }));
vi.mock('../../hooks/useMembers', () => ({ useMyRole: vi.fn() }));

const live = vi.mocked(useInjuriesLive);
const role = (r: string) => vi.mocked(useMyRole).mockReturnValue({ data: r } as never);
const show = () =>
  render(
    <MemoryRouter>
      <InjuryListener campaignId="c1" />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useToasts.setState({ toasts: [] } as never);
});

describe('InjuryListener (P6-8)', () => {
  it('a player is told of their injuries, with a button to the sheet', () => {
    role('player');
    show();
    const [campaignId, enabled, onNotice, onOffer] = live.mock.calls[0];
    expect([campaignId, enabled, onOffer]).toEqual(['c1', true, undefined]);
    onNotice!({ characterId: 'ch1', message: 'The DM noted an injury: Lost left arm' });
    expect(useToasts.getState().toasts.map(t => t.message)).toEqual(['The DM noted an injury: Lost left arm']);
  });

  it('the DM is told of each new cure prompt; a spectator listens to nothing', () => {
    role('dm');
    show();
    const [, enabled, onNotice, onOffer] = live.mock.calls[0];
    expect([enabled, onNotice]).toEqual([true, undefined]);
    onOffer!('Tolin cast Regenerate. Cure Brannoc’s Lost left arm?');
    expect(useToasts.getState().toasts).toHaveLength(1);
    live.mockClear();
    role('spectator');
    show();
    expect(live.mock.calls[0][1]).toBe(false);
  });
});
