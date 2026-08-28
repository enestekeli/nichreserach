import { FACELESS_DEFAULT_EXCLUDES } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { checkTopic, normalizeTopicText, topicDriftLimit } from './topic.js';

describe('konu kapısı', () => {
  it('Türkçe karakterleri normalize edip dahil terimi bulur', () => {
    const result = checkTopic(
      'Elektrikli otomobil batarya incelemesi',
      'Sürüş Günlüğü',
      ['elektrikli otomobil', 'şarj'],
      [],
    );
    expect(result.verdict).toBe('accepted');
    expect(result.matchedTerms).toEqual(['elektrikli otomobil']);
    expect(result.score).toBeGreaterThanOrEqual(0.5);
  });

  it('hariç terimi dahil eşleşmeden önce uygular', () => {
    const result = checkTopic(
      'Elektrikli otomobil için gece sürüş müziği',
      null,
      ['elektrikli otomobil'],
      ['müzik'],
    );
    expect(result.verdict).toBe('excluded');
    expect(result.excludedTerm).toBe('müzik');
  });

  it('niş kapalıysa konuyu elemez', () => {
    expect(checkTopic('Herhangi bir video', null, [], []).verdict).toBe('accepted');
    expect(checkTopic('Herhangi bir video', null, [], []).score).toBeNull();
  });

  it('katılık modlarını 0/1/3 köprü adımına çevirir', () => {
    expect(topicDriftLimit('strict')).toBe(0);
    expect(topicDriftLimit('balanced')).toBe(1);
    expect(topicDriftLimit('explore')).toBe(3);
  });

  it('normalizasyon noktalama ve aksanı kaldırır', () => {
    expect(normalizeTopicText('ŞARJ & Sürüş!')).toBe('sarj surus');
  });
});

describe('film/dizi türü varsayılan olarak elenir', () => {
  /*
   * Film özeti ve drama kanalları iki kapıdan da geçiyor ve çarpanları çok
   * yüksek çıkıyor (61x, 56x) ama aranan format değiller. Canlı ölçümde
   * havuzun 131 kartından 22’si bu gruptandı, hiçbiri yanlış pozitif değildi.
   */
  const excludes = [...FACELESS_DEFAULT_EXCLUDES];

  it('başlıktaki tür adını yakalar', () => {
    expect(
      checkTopic(
        'The Girl They Said Could Never Fly | Full African Movie',
        'Moon Fire tales',
        [],
        excludes,
      ).verdict,
    ).toBe('excluded');
    expect(
      checkTopic('Agle 5 Seconds | Movie Explained in Hindi', 'Mahraj Explainer', [], excludes)
        .verdict,
    ).toBe('excluded');
  });

  it('KANAL ADINDAKİ tür adını da yakalar', () => {
    expect(checkTopic('Bir bölüm daha', '4K Dizi Kuşağı', [], excludes).verdict).toBe('excluded');
    expect(checkTopic('Yeni video', 'Onyx Drama Films', [], excludes).verdict).toBe('excluded');
  });

  it('gerçek belgesel kanallarına dokunmaz', () => {
    expect(checkTopic('The Rise and Fall of Nokia', 'Mythforge', [], excludes).verdict).not.toBe(
      'excluded',
    );
    expect(
      checkTopic('How Millions of Coconuts Become Jelly', 'Beyond Factory', [], excludes).verdict,
    ).not.toBe('excluded');
    expect(
      checkTopic('The Life and Art of Klimt', 'Art History Explained', [], excludes).verdict,
    ).not.toBe('excluded');
  });
});
