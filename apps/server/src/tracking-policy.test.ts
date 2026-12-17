import { expect, it } from 'vitest';
import { trackingPauseMinutes } from './tracking-policy.js';

it('adds at most five minutes to an enabled pause under measured backlog', () => {
  expect(trackingPauseMinutes(15, { duePriority: 200, overdue24h: 100 })).toBe(20);
  expect(trackingPauseMinutes(15, { duePriority: 19, overdue24h: 19 })).toBe(15);
  expect(trackingPauseMinutes(15, { duePriority: 0, overdue24h: 20 })).toBe(20);
  expect(trackingPauseMinutes(15, null)).toBe(15);
  expect(trackingPauseMinutes(0, { duePriority: 200, overdue24h: 100 })).toBe(0);
});
