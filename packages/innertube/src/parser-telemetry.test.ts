import { expect, it, vi } from 'vitest';
import { createParserWarningLimiter } from './parser-telemetry.js';

it('preserves first warning, limits repeated events and reports suppressed count', () => {
  let now = 0;
  const emit = vi.fn();
  const warn = createParserWarningLimiter(emit, () => now);
  const first = { errorType: 'class_not_found', className: 'Unknown' };
  warn(first);
  warn(first);
  warn({ ...first, className: 'Other' });
  expect(emit).toHaveBeenCalledTimes(2);
  now = 60_000;
  warn(first);
  expect(emit).toHaveBeenLastCalledWith(first, 1);
});
