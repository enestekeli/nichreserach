import { expect, it } from 'vitest';
import { normalizeJson3 } from './transcript-normalize.js';

it('preserves timestamps and merges only overlapping identical cues', () => {
  const segments = normalizeJson3({
    events: [
      { tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'Hello ' }, { utf8: 'world' }] },
      { tStartMs: 500, dDurationMs: 1000, segs: [{ utf8: 'Hello world' }] },
      { tStartMs: 2000, dDurationMs: 500, segs: [{ utf8: 'Hello world' }] },
    ],
  });
  expect(segments).toEqual([
    { startMs: 0, endMs: 1500, text: 'Hello world' },
    { startMs: 2000, endMs: 2500, text: 'Hello world' },
  ]);
});
