import { beforeEach, describe, expect, it } from 'vitest';
import { campaignToContinue, isResume, LAST_TAB_KEY, RESUME, useLastTabStore } from './lastTab';

describe('the last open tab', () => {
  beforeEach(() => {
    localStorage.clear();
    useLastTabStore.setState({ tabs: {}, last: null });
  });

  it('is kept per campaign and per place, in this browser', () => {
    const { remember } = useLastTabStore.getState();
    remember('c1', 'hub', 'notes');
    remember('c1', 'phone', 'pack');
    remember('c2', 'hub', 'maps');
    remember('c1', 'hub', 'party');
    const tabs = { c1: { hub: 'party', phone: 'pack' }, c2: { hub: 'maps' } };
    expect(useLastTabStore.getState().tabs).toEqual(tabs);
    expect(JSON.parse(localStorage.getItem(LAST_TAB_KEY) as string).state).toEqual({ tabs, last: 'c1' });
  });

  it('remembers which campaign was open last, even when its tab did not change', () => {
    const { remember } = useLastTabStore.getState();
    remember('c1', 'hub', 'notes');
    remember('c2', 'hub', 'maps');
    expect(useLastTabStore.getState().last).toBe('c2');
    remember('c1', 'hub', 'notes');
    expect(useLastTabStore.getState().last).toBe('c1');
  });

  it('only a link that says so resumes', () => {
    expect(isResume(RESUME)).toBe(true);
    expect(isResume(null)).toBe(false);
    expect(isResume({ from: '/x' })).toBe(false);
  });

  it('continues the campaign opened last, or else the first one', () => {
    const a = { id: 'c1' };
    const b = { id: 'c2' };
    expect(campaignToContinue([a, b], 'c2')).toBe(b);
    expect(campaignToContinue([a, b], 'gone')).toBe(a);
    expect(campaignToContinue([a, b], null)).toBe(a);
    expect(campaignToContinue([], 'c2')).toBeUndefined();
  });
});
