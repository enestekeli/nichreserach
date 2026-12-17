import { describe, expect, it } from 'vitest';
import { readPersistedCooldown } from './persisted-cooldown.js';

function kv(value: string | null) {
  return {
    get: async () => value,
    set: async () => undefined,
  };
}

describe('persisted cooldown', () => {
  it('reads the JSON written by the crawler and handles expired deadlines', async () => {
    const record = { until: 1234, level: 2, cause: 'http_429' };
    expect(await readPersistedCooldown(kv(JSON.stringify(record)))).toEqual(record);
    const active = await readPersistedCooldown(kv(JSON.stringify(record)));
    expect((active?.until ?? 0) <= 1235).toBe(true);
  });

  it('supports legacy numeric deadlines and missing records', async () => {
    expect(await readPersistedCooldown(kv('1234'))).toMatchObject({ until: 1234 });
    expect(await readPersistedCooldown(kv(null))).toBeNull();
  });

  it.each(['null', '{}', '{"until":"1234"}', 'broken'])(
    'rejects corrupt record %s',
    async (raw) => {
      await expect(readPersistedCooldown(kv(raw))).rejects.toThrow();
    },
  );
});
