import { describe, expect, it } from 'vitest';
import { makeCard } from '../testing/factories.js';
import { summarizeFormat, titleFormatSignals } from './format-signals.js';

describe('format evidence', () => {
  it('recognizes explicit multilingual music and episode markers', () => {
    expect(titleFormatSignals('Luis Miguel — Grandes Éxitos')).toContain('compilation');
    expect(titleFormatSignals('Película completa')).toContain('episodic');
    expect(titleFormatSignals('My full podcast')).toContain('podcast');
  });

  it('keeps documentary topics distinct from production formats', () => {
    expect(titleFormatSignals('The History of Podcast Advertising')).toEqual([]);
    expect(titleFormatSignals('Why Roblox Became a Billion Dollar Business')).toEqual([]);
    expect(titleFormatSignals('How Ancient Musicians Worked')).toEqual([]);
  });

  it('requires repeated evidence before marking a channel off-format', () => {
    const titles = [
      'Grandes éxitos 1990',
      'Grandes éxitos 1991',
      'Mejores canciones 1992',
      'History of music',
    ];
    const videos = titles.map((title, i) => makeCard({ videoId: String(i), title }));
    expect(summarizeFormat(videos).repeatedOffFormat).toBe(true);
    expect(summarizeFormat(videos.slice(0, 3)).repeatedOffFormat).toBe(false);
  });
});
