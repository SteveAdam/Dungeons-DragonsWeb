import { describe, expect, it } from 'vitest';
import { inviteLink, lastSeenText } from './members';

describe('lastSeenText', () => {
  const now = new Date(2026, 11, 20, 9, 0);
  it.each([
    [new Date(2026, 11, 20, 0, 5), 'last seen today'],
    [new Date(2026, 11, 19, 23, 55), 'last seen yesterday'],
    [new Date(2026, 11, 17, 12, 0), 'last seen 3 days ago'],
    [new Date(2026, 11, 20, 9, 1), 'last seen today'], // a clock a minute ahead
  ])('%s', (seen, text) => {
    expect(lastSeenText(seen.toISOString(), false, now)).toBe(text);
  });
  it('gives the date after a month', () => {
    expect(lastSeenText(new Date(2026, 9, 1).toISOString(), false, now)).toMatch(/^last seen on .*2026/);
  });
  it('says so for someone here now, or never seen', () => {
    expect(lastSeenText(null, true, now)).toBe('here now');
    expect(lastSeenText(null, false, now)).toBe('not seen yet');
    expect(lastSeenText('nonsense', false, now)).toBe('not seen yet');
  });
});

it('the invite link carries the code, escaped', () => {
  expect(inviteLink('7F 3A', 'https://table.test')).toBe('https://table.test/campaigns?join=7F%203A');
});
