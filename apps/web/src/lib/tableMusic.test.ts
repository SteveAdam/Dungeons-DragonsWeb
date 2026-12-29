import { describe, expect, it } from 'vitest';
import {
  clockSkew,
  expectedPosition,
  parseYouTubeLink,
  sameSource,
  tableMusicStateSchema,
  type TableMusicState,
} from './tableMusic';

// made-up ids, shaped like YouTube's
const VIDEO = 'abcDEF12_-3';
const LIST = 'PLfakeList0123';

describe('parseYouTubeLink', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${VIDEO}`, VIDEO, null],
    [`https://youtu.be/${VIDEO}`, VIDEO, null],
    [`youtube.com/watch?v=${VIDEO}`, VIDEO, null],
    [`https://m.youtube.com/watch?v=${VIDEO}`, VIDEO, null],
    [`https://music.youtube.com/watch?v=${VIDEO}`, VIDEO, null],
    [`https://www.youtube.com/embed/${VIDEO}`, VIDEO, null],
    [`https://www.youtube.com/shorts/${VIDEO}`, VIDEO, null],
    [`https://www.youtube.com/live/${VIDEO}`, VIDEO, null],
    [VIDEO, VIDEO, null],
    [`https://www.youtube.com/playlist?list=${LIST}`, null, LIST],
    [`https://www.youtube.com/watch?v=${VIDEO}&list=${LIST}`, VIDEO, LIST],
  ])('reads %s', (link, videoId, playlistId) => {
    expect(parseYouTubeLink(link)).toMatchObject({ videoId, playlistId });
  });

  it('reads the place in a playlist, counting from 0', () => {
    expect(parseYouTubeLink(`https://www.youtube.com/watch?v=${VIDEO}&list=${LIST}&index=3`)?.index).toBe(2);
    expect(parseYouTubeLink(`https://www.youtube.com/watch?v=${VIDEO}&index=3`)?.index).toBe(0);
  });

  it('reads a start time', () => {
    expect(parseYouTubeLink(`https://youtu.be/${VIDEO}?t=90`)?.start).toBe(90);
    expect(parseYouTubeLink(`https://youtu.be/${VIDEO}?t=1m30s`)?.start).toBe(90);
    expect(parseYouTubeLink(`https://www.youtube.com/watch?v=${VIDEO}&t=1h2m3s`)?.start).toBe(3723);
    expect(parseYouTubeLink(`https://youtu.be/${VIDEO}?t=soon`)?.start).toBe(0);
  });

  it.each([
    '',
    'not a link',
    'https://vimeo.com/123456',
    `https://evil.example/watch?v=${VIDEO}`,
    'https://youtu.be/short',
  ])('refuses %s', link => expect(parseYouTubeLink(link)).toBeNull());
});

const state = (s: Partial<TableMusicState> = {}): TableMusicState => ({
  videoId: VIDEO,
  playlistId: null,
  index: 0,
  label: null,
  playing: true,
  position: 10,
  updatedAt: '2026-12-29T12:00:00.000Z',
  ...s,
});

describe('expectedPosition', () => {
  const at = Date.parse('2026-12-29T12:00:05.000Z');
  it('moves on while playing', () => expect(expectedPosition(state(), at)).toBe(15));
  it('stays put while paused', () => expect(expectedPosition(state({ playing: false }), at)).toBe(10));
  it('never goes back for a clock that is behind', () =>
    expect(expectedPosition(state(), Date.parse('2026-12-29T11:59:00.000Z'))).toBe(10));
});

describe('the rest', () => {
  it('measures how far ahead the database clock is', () =>
    expect(clockSkew('2026-12-29T12:00:01.500Z', Date.parse('2026-12-29T12:00:00.000Z'))).toBe(1500));

  it('compares what two states play', () => {
    expect(sameSource(state(), state({ position: 99 }))).toBe(true);
    expect(sameSource(state(), state({ videoId: 'zzzzzzzzzzz' }))).toBe(false);
    expect(sameSource(state({ playlistId: LIST, index: 1 }), state({ playlistId: LIST, index: 2 }))).toBe(false);
  });

  it('checks a state from the database', () => {
    expect(tableMusicStateSchema.safeParse(state()).success).toBe(true);
    expect(tableMusicStateSchema.safeParse(state({ videoId: null })).success).toBe(false);
    expect(tableMusicStateSchema.safeParse({ ...state(), extra: 1 }).success).toBe(false);
  });
});
