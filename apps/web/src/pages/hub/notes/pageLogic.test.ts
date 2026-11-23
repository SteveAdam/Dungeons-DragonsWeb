import { describe, expect, it } from 'vitest';
import type { Page } from '../../../data/pages';
import { filterPages, NO_FOLDER, pageLabel, timelineEntries } from './pageLogic';

const page = (over: Partial<Page>): Page => ({
  id: 'g',
  campaignId: 'c1',
  kind: 'note',
  title: 'Untitled',
  body: '',
  tags: [],
  visibleToPlayers: true,
  folderId: null,
  sessionNo: null,
  realDate: null,
  ingameDay: null,
  attendees: [],
  legacyDate: null,
  updatedAt: 'v1',
  ...over,
});

const fire = page({
  id: 'a',
  title: 'The harbour burns',
  body: 'Fire on the **pier**.',
  tags: ['harbour'],
  folderId: 'f1',
});
const fog = page({ id: 'b', title: 'A bargain in the fog', body: 'See [[Port Vellum|the port]].', tags: ['act 2'] });

describe('the page list', () => {
  it('search needs every word, in the title, the text (without its marks) or the tags', () => {
    expect(filterPages([fire, fog], { search: 'pier harbour', tags: [], folder: null }).map(p => p.id)).toEqual(['a']);
    expect(filterPages([fire, fog], { search: 'the port', tags: [], folder: null }).map(p => p.id)).toEqual(['b']);
    expect(filterPages([fire, fog], { search: '#act', tags: [], folder: null }).map(p => p.id)).toEqual(['b']);
  });

  it('tags and folders narrow it', () => {
    expect(filterPages([fire, fog], { search: '', tags: ['harbour'], folder: null })).toEqual([fire]);
    expect(filterPages([fire, fog], { search: '', tags: [], folder: 'f1' })).toEqual([fire]);
    expect(filterPages([fire, fog], { search: '', tags: [], folder: NO_FOLDER })).toEqual([fog]);
  });

  it('a session shows its number', () => {
    expect(pageLabel(page({ kind: 'session', sessionNo: 12, title: 'The harbour burns' }))).toBe(
      '#12 The harbour burns',
    );
    expect(pageLabel(fog)).toBe('A bargain in the fog');
  });
});

describe('the timeline', () => {
  it('orders world events and dated sessions by day, events first on the same day; undated sessions stay off', () => {
    const s = page({ id: 's', kind: 'session', sessionNo: 1, ingameDay: 10 });
    const undated = page({ id: 'u', kind: 'session', sessionNo: 2 });
    const event = {
      id: 'w',
      campaignId: 'c1',
      day: 10,
      title: 'The fleet sails',
      description: '',
      visibleToPlayers: true,
    };
    const early = { ...event, id: 'w0', day: 3 };
    expect(timelineEntries([event, early], [s, undated, fog]).map(e => e.key)).toEqual(['e:w0', 'e:w', 's:s']);
  });
});
