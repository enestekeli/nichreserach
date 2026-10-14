import { describe, expect, it } from 'vitest';
import { isIndicCard, isIndicChannel, isIndicText } from './indic.js';

describe('isIndicText', () => {
  it.each([
    ['Devanagari başlık', 'गरीब की बेटी | हिंदी कहानी'],
    ['Tamil alfabesi', 'அம்மா கதை'],
    ['Hindi kelimesi', 'Movie Explained in Hindi'],
    ['dublaj', 'Pushpa 2 Full Movie Hindi Dubbed'],
    ['Latin harfli hikâye', 'Garib Ki Beti | Kahani'],
    ['Bollywood', 'Bollywood Gossip Today'],
    ['iki Hinglish kelime', 'Bhoot Wali Haveli Ka Sach'],
    ['web series', 'New Web Series Episode 4'],
    ['moral stories', 'Best Moral Stories for Kids'],
  ])('%s → Hint içeriği', (_, text) => {
    expect(isIndicText(text)).toBe(true);
  });

  it.each([
    ['İngilizce belgesel', 'How Rolex Makes Watches | Inside the Factory'],
    ['Türkçe başlık', 'Bu Köyde Kimse Yaşamıyor Ki — Belgesel'],
    ['Türkçe dizi', '4K Dizi Kuşağı | Yazlık Dizi Kulübü'],
    ['SaaS iş içeriği', 'How This SaaS Startup Hit $1M ARR'],
    ['tek Hinglish kelime', 'The Ghar Project: Building a Tiny House'],
    ['Almanca', 'Die geheime Welt des deutschen Adels'],
    ['boş', ''],
  ])('%s → temiz', (_, text) => {
    expect(isIndicText(text)).toBe(false);
  });

  it('null/undefined güvenli', () => {
    expect(isIndicText(null)).toBe(false);
    expect(isIndicText(undefined)).toBe(false);
  });
});

describe('isIndicCard', () => {
  it('başlık temizse kanal adına bakar', () => {
    expect(isIndicCard('Top 10 Facts', 'Hindi Facts Duniya')).toBe(true);
    expect(isIndicCard('Top 10 Facts', 'Facts Lab')).toBe(false);
  });
});

describe('isIndicChannel', () => {
  const uploads = (titles: string[]) => titles.map((title) => ({ title }));

  it('İngilizce başlıklı tek kartla gelen Hint film kanalını son başlıklarından tanır', () => {
    expect(
      isIndicChannel({
        name: 'Cine Junction',
        recentUploads: uploads([
          'The Hunt Begins',
          'Pushpa Full Movie Hindi Dubbed',
          'South Movie 2026',
          'Garib Ki Kahani',
        ]),
      }),
    ).toBe(true);
  });

  it('arada bir Hint başlığı olan kanalı ELEMEZ (%25 altı)', () => {
    expect(
      isIndicChannel({
        name: 'World Food Documentary',
        recentUploads: uploads([
          'Inside a Japanese Sushi Factory',
          'How Cheese Is Made',
          'Street Food in Hindi Markets',
          'The Rise and Fall of Subway',
          'How Coca-Cola Is Made',
        ]),
      }),
    ).toBe(false);
  });

  it('kanal adı tek başına yeter', () => {
    expect(isIndicChannel({ name: 'Bhojpuri Hits', recentUploads: [] })).toBe(true);
  });

  it('yüklemesi olmayan temiz kanal geçer', () => {
    expect(isIndicChannel({ name: 'Space Facts', recentUploads: [] })).toBe(false);
  });
});
