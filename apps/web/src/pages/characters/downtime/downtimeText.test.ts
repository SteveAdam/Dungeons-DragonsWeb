import { describe, expect, it } from 'vitest';
import type { DowntimeActivity } from '../../../data/downtime';
import { activityStatus, checkText, coinsText, cpToCoins, outcomeLines } from './downtimeText';

const activity = (over: Partial<DowntimeActivity> = {}): DowntimeActivity => ({
  id: 'a1',
  campaignId: 'c1',
  periodId: 'p1',
  characterId: 'ch1',
  kind: 'training',
  title: 'Learn the lute',
  description: '',
  daysRequired: 7,
  daysDone: 0,
  cost: {},
  status: 'proposed',
  check: null,
  outcome: null,
  linkedItemRef: null,
  checkRequestId: null,
  pathStepId: null,
  createdAt: '2026-12-23T10:00:00Z',
  ...over,
});

describe('downtime in words', () => {
  it('writes coins biggest first, and nothing as free', () => {
    expect(coinsText({ gp: 50 })).toBe('50 gp');
    expect(coinsText({ sp: 5, pp: 1 })).toBe('1 pp, 5 sp');
    expect(coinsText({})).toBe('free');
    expect(coinsText(cpToCoins(2_505))).toBe('25 gp, 5 cp');
  });

  it('says where an activity stands', () => {
    expect(activityStatus(activity())).toBe('Waiting for the DM');
    expect(activityStatus(activity({ status: 'in_progress', daysDone: 3 }))).toBe('Under way');
    expect(activityStatus(activity({ status: 'in_progress', daysDone: 7 }))).toBe(
      'Days done: waiting for the DM to complete it',
    );
    expect(
      activityStatus(
        activity({
          status: 'in_progress',
          daysDone: 7,
          check: { skill: 'performance', dc: 12, showOdds: true },
          checkRequestId: 'r1',
        }),
      ),
    ).toBe('Days done: roll Performance when asked');
  });

  it('hides a DC the DM hid, from players only', () => {
    const check = { skill: 'arcana', dc: 15, showOdds: false };
    expect(checkText(check, false)).toBe('Arcana');
    expect(checkText(check, true)).toBe('Arcana, DC 15');
  });

  it('tells the outcome', () => {
    expect(
      outcomeLines({
        note: 'Dara plays at the Gilded Goose.',
        check: { requestId: 'r', rollId: 'x', skill: 'performance', dc: 12, total: 15, success: true },
        itemId: 'i1',
        itemName: 'Lute',
      }),
    ).toEqual(['Performance check: 15 against DC 12, a success.', 'Dara plays at the Gilded Goose.', 'Gained: Lute.']);
  });
});
