import { beforeEach, describe, expect, it } from 'vitest';
import { isResume, LAST_TAB_KEY, RESUME, useLastTabStore } from './lastTab';

describe('the last open tab', () => {
  beforeEach(() => {
    localStorage.clear();
    useLastTabStore.setState({ tabs: {} });
  });

  it('is kept per campaign and per place, in this browser', () => {
    const { remember } = useLastTabStore.getState();
    remember('c1', 'hub', 'notes');
    remember('c1', 'phone', 'pack');
    remember('c2', 'hub', 'maps');
    remember('c1', 'hub', 'party');
    const tabs = { c1: { hub: 'party', phone: 'pack' }, c2: { hub: 'maps' } };
    expect(useLastTabStore.getState().tabs).toEqual(tabs);
    expect(JSON.parse(localStorage.getItem(LAST_TAB_KEY) as string).state).toEqual({ tabs });
  });

  it('only a link that says so resumes', () => {
    expect(isResume(RESUME)).toBe(true);
    expect(isResume(null)).toBe(false);
    expect(isResume({ from: '/x' })).toBe(false);
  });
});
