import { describe, expect, it } from 'vitest';
import {
  compareSemanticSamples,
  embedSample,
  type SemanticSample,
  semanticWindows,
  unitVector,
} from './script-semantic.js';

const text = Array.from({ length: 25 }, (_, i) => `word${i}`).join(' ');
const sample: SemanticSample = {
  channelId: 'UCabcdefghijklmnopqrstuv',
  videoId: 'abcdefghijk',
  language: 'en',
  durationSec: 600,
  cues: [
    { startMs: 0, endMs: 10_000, text },
    { startMs: 29_000, endMs: 31_000, text },
    { startMs: 120_000, endMs: 130_000, text },
    { startMs: 180_000, endMs: 190_000, text },
    { startMs: 240_000, endMs: 250_000, text },
  ],
};

describe('semantic script comparisons', () => {
  it('keeps time windows separate and excludes crossing captions', () => {
    const windows = semanticWindows(sample);
    expect(windows.map((w) => w.key)).toEqual(['hook30', 'hook60', 'body0', 'body1', 'body2']);
    expect(windows[0]?.text).toBe(text);
    expect(windows[1]?.text).toBe(`${text} ${text}`);
    expect(semanticWindows({ ...sample, cues: [] })).toEqual([]);
  });

  it('normalizes embeddings and rejects invalid vectors', () => {
    expect(unitVector([3, 4])).toEqual([0.6, 0.8]);
    expect(() => unitVector([0, 0])).toThrow();
    expect(() => unitVector([Number.NaN, 1])).toThrow();
    expect(() => unitVector(['1', 2])).toThrow();
  });

  it('compares matching positions across languages without exporting transcripts', async () => {
    const embed = async (texts: string[]) => texts.map(() => [1, 0]);
    const a = await embedSample(sample, embed);
    const b = await embedSample(
      { ...sample, videoId: 'abcdefghij2', language: 'es', channelId: 'UC1234567890123456789012' },
      embed,
    );
    const result = compareSemanticSamples([a, b]);
    expect(result.comparedPairs).toBe(1);
    expect(result.pairs[0]?.crossLanguage).toBe(true);
    expect(result.pairs[0]?.bodyMeanCosine).toBe(1);
    expect(result.pairs[0]?.bodyWindowsCompared).toBe(3);
    expect(result.calibrated).toBe(false);
    expect(JSON.stringify(result)).not.toContain(text);
  });

  it('does not compare multiple language tracks of the same video as separate videos', async () => {
    const embed = async (texts: string[]) => texts.map(() => [1, 0]);
    const a = await embedSample(sample, embed);
    const b = await embedSample({ ...sample, language: 'de' }, embed);
    expect(compareSemanticSamples([a, b]).comparedPairs).toBe(0);
  });

  it('does not infer a body score from insufficient coverage', async () => {
    const embed = async (texts: string[]) => texts.map(() => [0, 1]);
    const a = await embedSample(sample, embed);
    const b = await embedSample(
      { ...sample, videoId: 'abcdefghij3', cues: sample.cues.slice(0, 3) },
      embed,
    );
    const result = compareSemanticSamples([a, b]);
    expect(result.pairs[0]?.bodyWindowsCompared).toBe(1);
    expect(result.pairs[0]?.bodyMeanCosine).toBeNull();
  });

  it('fails explicitly when the embedding provider returns incomplete or inconsistent output', async () => {
    await expect(embedSample(sample, async () => [[1, 0]])).rejects.toThrow();
    await expect(
      embedSample(sample, async (texts) => texts.map((_, i) => (i ? [1, 0] : [1]))),
    ).rejects.toThrow();
  });
});
