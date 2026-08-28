import type { PoolItem } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { comparePool } from './PoolGrid.js';

/** Sıralama için gereken en az alanla kanal kartı. */
function card(over: {
  videoId: string;
  vsr: number;
  age: number | null;
  median: number;
  hitRate?: number;
  caughtAt?: number | null;
}): PoolItem {
  return {
    videoId: over.videoId,
    runId: 'run1',
    title: 'başlık',
    thumbnailUrl: null,
    durationSec: 600,
    channelId: `UC_${over.videoId}`,
    channelName: 'kanal',
    subsText: null,
    subsApprox: 1000,
    views: 1000,
    ageDays: 5,
    vpd: 100,
    score: {
      type: 'channel',
      value: over.vsr,
      hitRate: over.hitRate ?? 1,
      uploads: 10,
      channelAgeDays: over.age,
      lowConfidence: false,
      lowConfidenceReasons: [],
    },
    receipts: { baselineN: 10, baselineMedian: over.median, baselineSamples: [] },
    channelIsHot: false,
    suspectedBoughtTraffic: false,
    topicScore: null,
    topicMatches: [],
    seedQuery: null,
    caughtAt: over.caughtAt ?? 1_000,
  } as unknown as PoolItem;
}

describe('havuz sıralaması', () => {
  const genc = card({ videoId: 'genc', vsr: 5, age: 15, median: 20_000, caughtAt: 100 });
  const yuksekCarpan = card({ videoId: 'carpan', vsr: 61, age: 80, median: 30_000, caughtAt: 200 });
  const buyukMedyan = card({ videoId: 'medyan', vsr: 2, age: 85, median: 900_000, caughtAt: 300 });
  const hepsi = [buyukMedyan, genc, yuksekCarpan];

  it('çarpan sıralaması en yüksek oranı öne alır', () => {
    expect([...hepsi].sort(comparePool('multiplier'))[0]?.videoId).toBe('carpan');
  });

  it('medyan sıralaması en çok izleneni öne alır', () => {
    expect([...hepsi].sort(comparePool('median'))[0]?.videoId).toBe('medyan');
  });

  it('yaş sıralaması ARTAN: en genç önce', () => {
    expect([...hepsi].sort(comparePool('age'))[0]?.videoId).toBe('genc');
  });

  it('yakalanma sıralaması havuza en son gireni öne alır', () => {
    expect([...hepsi].sort(comparePool('caught'))[0]?.videoId).toBe('medyan');
  });

  it('momentum ÇARPANA bakmaz — genç ve istikrarlı olan önde', () => {
    /*
     * "61x neden altta?" sorusunun cevabı: momentum çarpanı hiç okumuyor,
     * genç + istikrarlı + gerçekten izlenen üçlüsünü soruyor.
     */
    expect([...hepsi].sort(comparePool('momentum'))[0]?.videoId).toBe('genc');
  });

  it('yaşı bilinmeyen kart en genç sıralamasında sona düşer', () => {
    const bilinmeyen = card({ videoId: 'bilinmeyen', vsr: 9, age: null, median: 50_000 });
    const sirali = [bilinmeyen, genc].sort(comparePool('age'));
    expect(sirali[sirali.length - 1]?.videoId).toBe('bilinmeyen');
  });
});
