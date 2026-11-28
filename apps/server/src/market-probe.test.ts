import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RawVideoCard } from '@hype/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleMarket } from './market-probe.js';

let dir: string;
const card = {
  kind: 'video',
  videoId: 'v1',
  title: 'Example documentary',
  channelId: 'c1',
  viewsApprox: 300,
  publishedAgeDays: 3,
  durationSec: 1200,
} as RawVideoCard;
const now = () => Date.parse('2026-11-28T08:00:00Z');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hype-market-probe-'));
  mkdirSync(join(dir, 'market'));
  writeFileSync(
    join(dir, 'market', 'nisler.json'),
    JSON.stringify([
      { anahtar: 'a', ad: 'History', sorgular: { en: ['history documentary'], es: [] } },
    ]),
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('bounded market samples', () => {
  it('uses approved primary queries and skips fresh matching samples', async () => {
    const search = vi.fn(async (_query: string, _window: 'week' | 'year', _signal: AbortSignal) => [
      card,
    ]);
    const options = {
      region: 'US',
      signal: new AbortController().signal,
      search,
      now,
      output: vi.fn(),
    };
    expect(await sampleMarket(dir, options)).toBe(2);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ['history documentary', 'week'],
      ['history documentary', 'year'],
    ]);
    expect(await sampleMarket(dir, options)).toBe(0);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('preserves a completed sample if the next response is empty', async () => {
    const search = vi.fn().mockResolvedValueOnce([card]).mockResolvedValueOnce([]);
    await expect(
      sampleMarket(dir, {
        region: 'US',
        signal: new AbortController().signal,
        search,
        now,
        output: vi.fn(),
      }),
    ).rejects.toThrow('Empty market response');
    const rows = JSON.parse(readFileSync(join(dir, 'market', 'arz-ham.json'), 'utf8'));
    expect(rows).toHaveLength(1);
    expect(rows[0].pencere).toBe('bu hafta');
    expect(rows[0].region).toBe('US');
  });

  it('does not make requests after cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    const search = vi.fn();
    await expect(
      sampleMarket(dir, { region: 'US', signal: controller.signal, search, now, output: vi.fn() }),
    ).rejects.toThrow();
    expect(search).not.toHaveBeenCalled();
  });
});
