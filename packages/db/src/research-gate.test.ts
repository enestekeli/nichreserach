import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openResearchGate } from './research-gate.js';

function fixture(run: (path: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'research-gate-'));
  try {
    run(join(dir, 'gate.db'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('shared research admission', () => {
  it('keeps exclusive ownership across connections and rejects stale tokens', () => {
    fixture((path) => {
      const a = openResearchGate(path);
      const b = openResearchGate(path);
      try {
        const token = a.acquire('scripts');
        expect(token).not.toBeNull();
        expect(b.acquire('visual')).toBeNull();
        expect(b.release('wrong')).toBe(false);
        expect(b.owner()?.stage).toBe('scripts');
        expect(a.release(token ?? '')).toBe(true);
        const next = b.acquire('visual');
        expect(next).not.toBeNull();
        expect(a.release(token ?? '')).toBe(false);
        expect(() => a.reserve(token ?? '', 'public_request')).toThrow();
      } finally {
        a.close();
        b.close();
      }
    });
  });

  it('preserves the rolling budget across process ownership changes', () => {
    fixture((path) => {
      let at = 1000;
      const first = openResearchGate(path, () => at);
      const token = first.acquire('signals') ?? '';
      expect(first.reserve(token, 'public_request')).toBe(true);
      expect(first.reserve(token, 'public_request')).toBe(false);
      first.release(token);
      first.close();
      const next = openResearchGate(path, () => at);
      try {
        const owner = next.acquire('leads') ?? '';
        expect(next.reserve(owner, 'public_request')).toBe(false);
        for (let i = 1; i < 40; i++) {
          at += 3000;
          expect(next.reserve(owner, 'public_request')).toBe(true);
        }
        at += 3000;
        expect(next.reserve(owner, 'public_request')).toBe(false);
        at += 3_600_000;
        expect(next.reserve(owner, 'public_request')).toBe(true);
      } finally {
        next.close();
      }
    });
  });

  it('does not automatically steal ownership after a long interruption', () => {
    fixture((path) => {
      const first = openResearchGate(path, () => 1000);
      const token = first.acquire('frames') ?? '';
      first.close();
      const second = openResearchGate(path, () => 9_000_000);
      try {
        expect(second.acquire('semantic')).toBeNull();
        expect(second.release(token)).toBe(true);
        expect(second.acquire('semantic')).not.toBeNull();
      } finally {
        second.close();
      }
    });
  });
});
