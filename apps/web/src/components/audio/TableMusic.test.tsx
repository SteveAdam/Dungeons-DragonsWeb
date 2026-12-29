import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../data/tableMusic';
import { useListening } from '../../hooks/useTableMusic';
import { loadYouTubeApi, type YTPlayer, type YTPlayerOptions } from '../../lib/youtubeApi';
import { TableMusic } from './TableMusic';

vi.mock('../../data/tableMusic', () => ({ getTableMusic: vi.fn(), setTableMusic: vi.fn(), stopTableMusic: vi.fn() }));
vi.mock('../../lib/youtubeApi', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/youtubeApi')>()),
  loadYouTubeApi: vi.fn(),
}));

const CAMPAIGN = 'c1';
// made-up fixtures, shaped like YouTube ids
const VIDEO = 'abcDEF12_-3';
const NOW = Date.parse('2026-12-29T12:00:10.000Z');
const tavern = {
  videoId: VIDEO,
  playlistId: null,
  index: 0,
  label: 'Tavern',
  playing: true,
  position: 20,
  updatedAt: '2026-12-29T12:00:00.000Z',
};

/** A stand-in for YouTube's player: records what it was told, and reports a time and state a test sets. */
class FakePlayer implements YTPlayer {
  static last: FakePlayer | null = null;
  options: YTPlayerOptions;
  time = 0;
  state = -1;
  calls: [string, unknown?][] = [];
  constructor(_: HTMLElement, options: YTPlayerOptions) {
    this.options = options;
    FakePlayer.last = this;
  }
  playVideo = () => void this.calls.push(['play']);
  pauseVideo = () => void this.calls.push(['pause']);
  seekTo = (s: number) => void this.calls.push(['seek', s]);
  getCurrentTime = () => this.time;
  getPlayerState = () => this.state;
  getPlaylistIndex = () => 0;
  loadVideoById = (o: unknown) => void this.calls.push(['loadVideo', o]);
  cueVideoById = (o: unknown) => void this.calls.push(['cueVideo', o]);
  loadPlaylist = (o: unknown) => void this.calls.push(['loadPlaylist', o]);
  cuePlaylist = (o: unknown) => void this.calls.push(['cuePlaylist', o]);
  setVolume = (v: number) => void this.calls.push(['volume', v]);
  mute = () => void this.calls.push(['mute']);
  unMute = () => void this.calls.push(['unmute']);
  destroy = () => void this.calls.push(['destroy']);
  ready() {
    act(() => this.options.events?.onReady?.({ target: this }));
  }
}

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const show = (isDm: boolean) => render(<TableMusic campaignId={CAMPAIGN} isDm={isDm} minimised={false} />, { wrapper });

beforeEach(() => {
  vi.clearAllMocks();
  FakePlayer.last = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(loadYouTubeApi).mockResolvedValue({ Player: FakePlayer });
  vi.mocked(api.getTableMusic).mockResolvedValue({ state: null, skewMs: 0 });
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
  useListening.setState({ campaignId: null });
});

describe('table music for a player', () => {
  it('shows nothing while nothing is shared', async () => {
    const { container } = show(false);
    await waitFor(() => expect(api.getTableMusic).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('loads no YouTube player until the player chooses to listen', async () => {
    vi.mocked(api.getTableMusic).mockResolvedValue({ state: tavern, skewMs: 0 });
    show(false);
    expect(await screen.findByText('The DM is playing Tavern for the table')).toBeInTheDocument();
    expect(loadYouTubeApi).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(FakePlayer.last).not.toBeNull());
    const player = FakePlayer.last!;
    expect(player.options.playerVars).toMatchObject({ controls: 0, disablekb: 1 });
    player.ready();
    // shared 10 seconds ago at 20 seconds in
    expect(player.calls).toContainEqual(['loadVideo', { videoId: VIDEO, startSeconds: 30 }]);
  });

  it('follows the DM: catches up when out of step, pauses when they pause', async () => {
    vi.mocked(api.getTableMusic).mockResolvedValue({ state: tavern, skewMs: 0 });
    useListening.setState({ campaignId: CAMPAIGN });
    show(false);
    await waitFor(() => expect(FakePlayer.last).not.toBeNull());
    const player = FakePlayer.last!;
    player.ready();
    player.time = 12;
    player.state = 1;
    // the DM seeks back a second: this player, at 12, is far behind 29
    act(() =>
      client.setQueryData(['campaigns', CAMPAIGN, 'table-music'], { state: { ...tavern, position: 19 }, skewMs: 0 }),
    );
    await waitFor(() => expect(player.calls).toContainEqual(['seek', 29]));
    player.time = 30;
    act(() =>
      client.setQueryData(['campaigns', CAMPAIGN, 'table-music'], {
        state: { ...tavern, playing: false, position: 30 },
        skewMs: 0,
      }),
    );
    await waitFor(() => expect(player.calls.at(-1)).toEqual(['pause']));
  });

  it('stops listening, and the player goes', async () => {
    vi.mocked(api.getTableMusic).mockResolvedValue({ state: tavern, skewMs: 0 });
    useListening.setState({ campaignId: CAMPAIGN });
    show(false);
    await waitFor(() => expect(FakePlayer.last).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Stop listening' }));
    expect(FakePlayer.last!.calls).toContainEqual(['destroy']);
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
  });

  it('says so when YouTube cannot be reached', async () => {
    vi.mocked(loadYouTubeApi).mockRejectedValue(new Error('YouTube could not be reached.'));
    vi.mocked(api.getTableMusic).mockResolvedValue({ state: tavern, skewMs: 0 });
    show(false);
    await userEvent.click(await screen.findByRole('button', { name: 'Listen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('YouTube could not be reached.');
    act(() =>
      client.setQueryData(['campaigns', CAMPAIGN, 'table-music'], { state: { ...tavern, playing: false }, skewMs: 0 }),
    );
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });

  it('says why a video cannot be played, until another is chosen', async () => {
    vi.mocked(api.getTableMusic).mockResolvedValue({ state: tavern, skewMs: 0 });
    useListening.setState({ campaignId: CAMPAIGN });
    show(false);
    await waitFor(() => expect(FakePlayer.last).not.toBeNull());
    act(() => FakePlayer.last!.options.events?.onError?.({ data: 150 }));
    expect(screen.getByRole('alert')).toHaveTextContent('does not allow it to be played outside YouTube');
    act(() =>
      client.setQueryData(['campaigns', CAMPAIGN, 'table-music'], {
        state: { ...tavern, videoId: 'zyxWVU98_-7' },
        skewMs: 0,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});

describe('table music for a DM', () => {
  it('refuses a link that is not YouTube', async () => {
    show(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Share YouTube music' }));
    await userEvent.type(screen.getByLabelText('YouTube link'), 'https://example.com/song');
    await userEvent.click(screen.getByRole('button', { name: 'Play for the table' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Paste a link to a YouTube video or playlist.');
    expect(api.setTableMusic).not.toHaveBeenCalled();
  });

  it('shares a video, and their player leads with its own controls', async () => {
    vi.mocked(api.setTableMusic).mockResolvedValue(tavern);
    show(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Share YouTube music' }));
    await userEvent.type(screen.getByLabelText('YouTube link'), `https://youtu.be/${VIDEO}?t=20`);
    await userEvent.type(screen.getByLabelText('Name for the table (optional)'), 'Tavern');
    await userEvent.click(screen.getByRole('button', { name: 'Play for the table' }));
    expect(api.setTableMusic).toHaveBeenCalledWith(CAMPAIGN, {
      videoId: VIDEO,
      playlistId: null,
      index: 0,
      start: 20,
      label: 'Tavern',
      playing: true,
      position: 20,
    });
    await waitFor(() => expect(FakePlayer.last).not.toBeNull());
    const player = FakePlayer.last!;
    expect(player.options.playerVars).toMatchObject({ controls: 1 });
    player.ready();

    // the DM pauses on YouTube's own controls: the table is told
    player.time = 31;
    act(() => player.options.events?.onStateChange?.({ data: 2, target: player }));
    await waitFor(() =>
      expect(api.setTableMusic).toHaveBeenLastCalledWith(
        CAMPAIGN,
        expect.objectContaining({ playing: false, position: 31 }),
      ),
    );
  });

  it('closes the share form even when the table hears of the music before the reply comes', async () => {
    let reply: (state: typeof tavern) => void = () => {};
    vi.mocked(api.setTableMusic).mockImplementation(() => new Promise(resolve => (reply = resolve)));
    show(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Share YouTube music' }));
    await userEvent.type(screen.getByLabelText('YouTube link'), `https://youtu.be/${VIDEO}`);
    await userEvent.click(screen.getByRole('button', { name: 'Play for the table' }));
    // the 'music' event first...
    client.setQueryData(['campaigns', CAMPAIGN, 'table-music'], { state: tavern, skewMs: 0 });
    // the screen moves to the playing view, where the form is a new one
    await waitFor(() => expect(screen.getByLabelText('YouTube link')).toHaveValue(''));
    // ...then the database's reply
    await act(async () => reply(tavern));
    expect(await screen.findByRole('button', { name: 'Stop the music for everyone' })).toBeInTheDocument();
    expect(screen.queryByLabelText('YouTube link')).not.toBeInTheDocument();
  });

  it('stops the music for everyone', async () => {
    vi.mocked(api.getTableMusic).mockResolvedValue({ state: tavern, skewMs: 0 });
    vi.mocked(api.stopTableMusic).mockResolvedValue();
    useListening.setState({ campaignId: CAMPAIGN });
    show(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Stop the music for everyone' }));
    expect(api.stopTableMusic).toHaveBeenCalledWith(CAMPAIGN);
  });
});
