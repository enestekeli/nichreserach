import { describe, expect, it } from 'vitest';
import { clusterChannels, embeddingKey, unitVector } from './niche-clusters.js';

describe('local niche clustering', () => {
  it('groups similar cross-language channels and preserves singletons', () => {
    const result = clusterChannels([
      { id: 'a', language: 'JA', vector: [1, 0] },
      { id: 'b', language: 'EN', vector: [0.99, 0.1] },
      { id: 'c', language: 'KO', vector: [0, 1] },
    ]);
    expect(result.map((group) => group.members)).toEqual([['a', 'b'], ['c']]);
    expect(result[0]?.languages).toEqual({ JA: 1, EN: 1 });
    expect(result[1]?.minimumSimilarity).toBeNull();
  });

  it('does not chain incompatible endpoints through a similar middle vector', () => {
    const result = clusterChannels([
      { id: 'a', language: 'JA', vector: [1, 0] },
      { id: 'b', language: 'EN', vector: [0.8, 0.6] },
      { id: 'c', language: 'KO', vector: [0.28, 0.96] },
    ]);
    expect(result.map((group) => group.members)).toEqual([['a', 'b'], ['c']]);
  });

  it('is deterministic under input permutation', () => {
    const points = [
      { id: 'a', language: 'JA', vector: [1, 0] },
      { id: 'b', language: 'EN', vector: [1, 0.1] },
    ];
    expect(clusterChannels(points)).toEqual(clusterChannels([...points].reverse()));
  });

  it('rejects zero, mixed dimensions and invalid thresholds', () => {
    expect(() => unitVector([0, 0])).toThrow();
    expect(() =>
      clusterChannels([
        { id: 'a', language: 'JA', vector: [1, 0] },
        { id: 'b', language: 'EN', vector: [1, 0, 0] },
      ]),
    ).toThrow('dimension');
    expect(() => clusterChannels([], 0)).toThrow();
  });

  it('invalidates cache on model or input changes', () => {
    expect(embeddingKey('title', 'a')).not.toBe(embeddingKey('title', 'b'));
    expect(embeddingKey('title', 'a')).not.toBe(embeddingKey('other', 'a'));
  });
});
