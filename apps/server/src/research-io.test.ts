import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readOptionalResearchJson,
  readResearchArray,
  readResearchJson,
  writeResearchJson,
} from './research-io.js';

const dirs: string[] = [];
function location() {
  const dir = mkdtempSync(join(tmpdir(), 'hype-io-'));
  dirs.push(dir);
  return { dir, path: join(dir, 'report.json') };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('shared research I/O', () => {
  it('distinguishes absent files from invalid JSON', () => {
    const { path } = location();
    expect(readOptionalResearchJson(path, null)).toBeNull();
    expect(readResearchArray(path)).toEqual([]);
    writeFileSync(path, '{broken');
    expect(() => readOptionalResearchJson(path, null)).toThrow();
  });

  it('replaces reports atomically without leaving temporary files', () => {
    const { dir, path } = location();
    writeResearchJson(path, { value: 1 });
    writeResearchJson(path, { value: 2 });
    expect(readResearchJson(path)).toEqual({ value: 2 });
    expect(readdirSync(dir)).toEqual(['report.json']);
  });

  it('rejects oversized and nonarray inputs', () => {
    const { path } = location();
    writeResearchJson(path, { value: 123 });
    expect(() => readResearchJson(path, 2)).toThrow();
    expect(() => readResearchArray(path)).toThrow();
  });
});
