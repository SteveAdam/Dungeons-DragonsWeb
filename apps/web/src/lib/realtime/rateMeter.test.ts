import { expect, it } from 'vitest';
import { createRateMeter } from './rateMeter';

it('averages over the last five seconds and keeps the total', () => {
  let time = 0;
  const meter = createRateMeter(() => time);
  expect(meter.perSecond()).toBe(0);
  for (let i = 0; i < 10; i++) meter.tick();
  expect(meter.perSecond()).toBe(2);
  time = 5000;
  meter.tick();
  expect(meter.perSecond()).toBe(0.2);
  expect(meter.total()).toBe(11);
});
