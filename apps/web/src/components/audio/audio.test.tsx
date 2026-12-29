// P4-9: the mini player, the sound panel and the scene toast.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartyGroup } from '../../data/partyGroups';
import { usePlaceGroup } from '../../hooks/useGroupMap';
import type { StoredPlaylist } from '../../lib/audio/library';
import { audioEngine, soundOut, useAudioPlayer } from '../../state/audioPlayer';
import { useAudioSettings } from '../../state/audioSettings';
import { useToasts } from '../../state/toasts';
import { axeViolations } from '../../test/axe';
import { ToastRegion } from '../ToastRegion';
import { MiniPlayer } from './MiniPlayer';
import SoundPanel from './SoundPanel';

vi.mock('../../data/groupTokens', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/groupTokens')>()),
  placeGroup: vi.fn(async () => []),
}));
vi.mock('../../data/campaigns', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/campaigns')>()),
  getCampaign: vi.fn(async () => ({ id: 'c', name: 'C' })),
}));
vi.mock('../../data/characters', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/characters')>()),
  listCharacters: vi.fn(async () => []),
}));
vi.mock('../../data/maps', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/maps')>()),
  listMaps: vi.fn(async () => [{ id: 'm', name: 'Harbour' }]),
}));
vi.mock('../../data/regions', async importOriginal => ({
  ...(await importOriginal<typeof import('../../data/regions')>()),
  listRegions: vi.fn(async () => [{ id: 'r', name: 'Docks' }]),
}));

const battle: StoredPlaylist = {
  id: 'battle',
  userId: 'me',
  name: 'Battle',
  kind: 'music',
  rootName: 'Music',
  path: ['Battle'],
  tracks: [
    { file: '1.mp3', title: 'Drums', seconds: 187 },
    { file: '2.mp3', title: 'Horns', seconds: 60 },
  ],
  shuffle: false,
  repeat: 'all',
  scene: { name: 'Ambush!', link: { campaignId: 'c', mapId: 'm', regionId: 'r', label: 'Docks, Harbour' } },
  root: null,
};

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);
const settings = () => useAudioSettings.getState();

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  settings().loadFor('me');
  settings().setIsDm(false);
  useToasts.setState({ toasts: [] });
  useAudioPlayer.setState({
    userId: 'me',
    playlists: [battle],
    access: { battle: 'ready' },
    status: 'stopped',
    playlistId: null,
    track: null,
    problem: null,
    panelOpen: false,
  });
});

describe('the mini player', () => {
  const playing = { status: 'playing', playlistId: 'battle', track: 0 } as const;

  it('shows the scene and track, and has the controls', async () => {
    const toggle = vi.fn(async () => {});
    const next = vi.fn(async () => {});
    useAudioPlayer.setState({ ...playing, toggle, next });
    settings().change({ minimised: false });
    const { container } = render(<MiniPlayer campaignId="c" canPlayMusic />, { wrapper });
    const player = screen.getByRole('region', { name: 'Sound' });
    expect(player).toHaveTextContent('Ambush!');
    expect(player).toHaveTextContent('Drums');
    await userEvent.click(screen.getByRole('button', { name: 'Pause music' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next track' }));
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('can be minimised, and still pauses', async () => {
    useAudioPlayer.setState(playing);
    settings().change({ minimised: false });
    render(<MiniPlayer campaignId="c" canPlayMusic />, { wrapper });
    await userEvent.click(screen.getByRole('button', { name: 'Minimise the player' }));
    expect(screen.queryByRole('slider', { name: 'Volume' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause music' })).toBeInTheDocument();
    expect(settings().minimised).toBe(true);
  });

  it('mutes everything', async () => {
    settings().change({ minimised: false });
    render(<MiniPlayer campaignId="c" canPlayMusic />, { wrapper });
    const mute = screen.getByRole('button', { name: 'Mute all sound' });
    await userEvent.click(mute);
    expect(mute).toHaveAttribute('aria-pressed', 'true');
    expect(settings().muted.master).toBe(true);
  });

  it('has no music controls for a player', () => {
    settings().change({ minimised: false });
    render(<MiniPlayer campaignId={undefined} canPlayMusic={false} />, { wrapper });
    expect(screen.queryByRole('button', { name: /music/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sound settings' })).toBeInTheDocument();
  });
});

describe('the sound panel', () => {
  it('lists tracks with their lengths, and searches them', async () => {
    render(<SoundPanel campaignId="c" canPlayMusic />, { wrapper });
    await userEvent.click(screen.getByRole('button', { name: /Ambush!.*2 tracks, for Docks, Harbour/ }));
    const tracks = screen.getByRole('list', { name: 'Tracks in Battle' });
    expect(
      within(tracks)
        .getAllByRole('button')
        .map(b => b.textContent),
    ).toEqual(['Drums3:07', 'Horns1:00']);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search these tracks' }), 'horn');
    expect(
      within(tracks)
        .getAllByRole('button')
        .map(b => b.textContent),
    ).toEqual(['Horns1:00']);
  });

  it('links a scene to a map and a region', async () => {
    const update = vi.fn();
    const plain = { ...battle, scene: { name: 'Ambush!', link: null } };
    useAudioPlayer.setState({ playlists: [plain], update });
    const { rerender } = render(<SoundPanel campaignId="c" canPlayMusic />, { wrapper });
    await userEvent.click(screen.getByRole('button', { name: /Ambush!.*2 tracks/ }));
    await screen.findByRole('option', { name: 'Harbour' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Offer it on this map' }), 'Harbour');
    const onMap = { name: 'Ambush!', link: { campaignId: 'c', mapId: 'm', regionId: null, label: 'Harbour' } };
    expect(update).toHaveBeenLastCalledWith('battle', { scene: onMap });
    act(() => useAudioPlayer.setState({ playlists: [{ ...plain, scene: onMap }] }));
    rerender(<SoundPanel campaignId="c" canPlayMusic />);
    await screen.findByRole('option', { name: 'Docks' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Region' }), 'Docks');
    expect(update).toHaveBeenLastCalledWith('battle', {
      scene: { name: 'Ambush!', link: { ...onMap.link, regionId: 'r', label: 'Docks, Harbour' } },
    });
  });

  it('tells the DM who hears the music and whose responsibility it is', async () => {
    const { container } = render(<SoundPanel campaignId="c" canPlayMusic />, { wrapper });
    await userEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByText(/You are responsible for having the right to use your tracks/)).toBeInTheDocument();
    expect(screen.getByText(/through Discord or your screen share/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('gives a player task sounds only, off until they turn them on', async () => {
    render(<SoundPanel campaignId={undefined} canPlayMusic={false} />, { wrapper });
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByText(/Crossfade/)).not.toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: /Play task sounds/ });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(settings().taskSounds).toBe(true);
    await userEvent.click(screen.getByRole('switch', { name: /Dice roll/ }));
    expect(settings().silenced).toEqual(['dice']);
  });

  it('closes on Escape', async () => {
    useAudioPlayer.setState({ panelOpen: true });
    render(<SoundPanel campaignId="c" canPlayMusic />, { wrapper });
    await userEvent.keyboard('{Escape}');
    expect(useAudioPlayer.getState().panelOpen).toBe(false);
  });

  it('closes on a press outside it, but not on one inside it or on the mini player', async () => {
    useAudioPlayer.setState({ panelOpen: true });
    render(
      <>
        <p>The page</p>
        <MiniPlayer campaignId="c" canPlayMusic />
        <SoundPanel campaignId="c" canPlayMusic />
      </>,
      { wrapper },
    );
    await userEvent.click(screen.getByRole('heading', { name: 'Music and sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open the player' }));
    expect(useAudioPlayer.getState().panelOpen).toBe(true);
    await userEvent.click(screen.getByText('The page'));
    expect(useAudioPlayer.getState().panelOpen).toBe(false);
  });
});

describe('task sounds', () => {
  it('follow the person’s choices', () => {
    const play = vi.spyOn(audioEngine, 'playSound').mockReturnValue(true);
    const roll = { type: 'roll', crit: false } as const;
    expect(soundOut(roll)).toBe(false);
    settings().setIsDm(true);
    expect(soundOut(roll)).toBe(true);
    settings().change({ silenced: ['dice'] });
    expect(soundOut(roll)).toBe(false);
    expect(soundOut({ type: 'roll', crit: true })).toBe(true);
    settings().change({ taskSounds: false });
    expect(soundOut({ type: 'level_up' })).toBe(false);
    expect(play.mock.calls).toEqual([['dice'], ['crit']]);
  });
});

describe('the scene toast', () => {
  const group = { id: 'g', name: 'The Party', characterIds: [], mapId: 'm', regionId: null } as unknown as PartyGroup;
  const enter = async (move: { mapId: string; regionId: string | null } | null) => {
    const { result } = renderHook(() => usePlaceGroup('c'), { wrapper });
    await act(async () => void (await result.current.mutateAsync({ group, point: { x: 1, y: 1 }, move })));
  };

  it('offers the scene of the region a group enters, and only plays it when asked', async () => {
    const playPlaylist = vi.fn(async () => {});
    useAudioPlayer.setState({ playPlaylist });
    render(<ToastRegion />);
    await enter({ mapId: 'm', regionId: 'r' });
    expect(screen.getByRole('status')).toHaveTextContent('The Party has entered the place for “Ambush!”.');
    expect(playPlaylist).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Play scene' }));
    expect(playPlaylist).toHaveBeenCalledWith('battle');
    await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
  });

  it('says nothing for a move within a place, or to a place with no scene', async () => {
    render(<ToastRegion />);
    await enter(null);
    await enter({ mapId: 'm', regionId: 'elsewhere' });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
