import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

const MAX_BYTES = 16 * 1024 * 1024;

export function researchCacheKey(namespace: string, content: string | Buffer) {
  return createHash('sha256').update(namespace).update('\0').update(content).digest('hex');
}

/** Disposable, bounded, local cache. Invalid entries are misses, not research evidence. */
export class ResearchCache<T> {
  private readonly entries = new Map<string, T>();
  private dirty = false;
  private hits = 0;
  private misses = 0;
  private invalid = 0;
  private evicted = 0;
  private readError = false;
  private writeError = false;

  constructor(
    private readonly path: string,
    private readonly maxEntries: number,
    private readonly validate: (value: unknown) => T | null,
  ) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 2000) {
      throw new Error('Invalid cache capacity');
    }
    try {
      if (!existsSync(path)) return;
      if (statSync(path).size > MAX_BYTES) throw new Error('Cache exceeds size limit');
      const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
      if (!Array.isArray(data)) throw new Error('Invalid cache file');
      for (const row of data) {
        if (!Array.isArray(row) || row.length !== 2 || !this.validKey(row[0])) {
          this.invalid += 1;
          continue;
        }
        const value = this.checked(row[1]);
        if (value === null) {
          this.invalid += 1;
          continue;
        }
        this.entries.delete(row[0]);
        this.entries.set(row[0], value);
        this.trim();
      }
    } catch {
      this.entries.clear();
      this.readError = true;
    }
  }

  private validKey(key: unknown): key is string {
    return typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);
  }

  private checked(value: unknown): T | null {
    try {
      return this.validate(value);
    } catch {
      return null;
    }
  }

  private trim() {
    while (this.entries.size > this.maxEntries) {
      const first = this.entries.keys().next().value;
      if (first === undefined) break;
      this.entries.delete(first);
      this.evicted += 1;
      this.dirty = true;
    }
  }

  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value === undefined) {
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    this.entries.delete(key);
    this.entries.set(key, value);
    this.dirty = true;
    return value;
  }

  set(key: string, input: unknown) {
    const value = this.checked(input);
    if (!this.validKey(key) || value === null) throw new Error('Invalid cache entry');
    this.entries.delete(key);
    this.entries.set(key, value);
    this.dirty = true;
    this.trim();
  }

  flush() {
    if (!this.dirty) return;
    const temp = `${this.path}.${randomUUID()}.tmp`;
    try {
      let data = JSON.stringify([...this.entries]);
      while (Buffer.byteLength(data) > MAX_BYTES && this.entries.size) {
        const first = this.entries.keys().next().value;
        if (first === undefined) break;
        this.entries.delete(first);
        this.evicted += 1;
        data = JSON.stringify([...this.entries]);
      }
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(temp, data, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      renameSync(temp, this.path);
      this.dirty = false;
    } catch {
      this.writeError = true;
    } finally {
      try {
        rmSync(temp, { force: true });
      } catch {
        this.writeError = true;
      }
    }
  }

  stats() {
    return {
      hits: this.hits,
      misses: this.misses,
      entries: this.entries.size,
      invalid: this.invalid,
      evicted: this.evicted,
      readError: this.readError,
      writeError: this.writeError,
    };
  }
}
