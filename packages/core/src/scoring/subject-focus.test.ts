import type { RawVideoCard } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { makeCard, makeSnapshot } from '../testing/factories.js';
import { SUBJECT_FOCUS_MIN_TITLES, subjectFocus } from './subject-focus.js';

function uploads(titles: string[]): RawVideoCard[] {
  return titles.map((title, i) => makeCard({ videoId: `up_${i}`, title }));
}

/** Ölçüm zeminini geçmek için doldurma başlıkları; hepsi farklı konuda. */
function padded(titles: string[]): string[] {
  const filler = [
    'Roman aqueducts and the engineering behind them',
    'Deep sea creatures nobody has filmed',
    'The forgotten famine of 1876',
    'Cold war satellites still in orbit',
    'Volcanoes that changed human migration',
    'Medieval banking and its collapse',
    'Antarctic research stations in winter',
    'The invention of the shipping container',
  ];
  return [...titles, ...filler].slice(0, Math.max(titles.length, SUBJECT_FOCUS_MIN_TITLES));
}

describe('konu yoğunluğu', () => {
  it('tek olaya kilitlenmiş kanalı yüksek oranla işaretler', () => {
    // Canlı veriden alınan desen: 30 başlığın 29'unda aynı kişi adı.
    const focus = subjectFocus(
      makeSnapshot({
        name: 'Unsolved Files',
        recentUploads: uploads([
          'Nolan Wells: New Audio Changes Everything',
          'Nolan Wells Update — Friend Speaks',
          'What Really Happened to Nolan Wells',
          'Nolan Wells Case: Forensic Expert Reacts',
          'Nolan Wells Timeline Rebuilt',
          'Nolan Wells: FBI Statement',
          'Nolan Wells — Boat Footage',
          'Nolan Wells: Mother Breaks Silence',
        ]),
      }),
    );

    expect(focus?.term).toBe('nolan');
    expect(focus?.ratio).toBe(1);
  });

  it('konusu çeşitli belgesel kanalını düşük oranda bırakır', () => {
    const focus = subjectFocus(
      makeSnapshot({ name: 'Documentary Empire', recentUploads: uploads(padded([])) }),
    );

    expect(focus).not.toBeNull();
    expect(focus?.ratio).toBeLessThan(0.5);
  });

  it('kanal adındaki kelimeler KONU sayılmaz — imzadır', () => {
    /*
     * "Extinct World" kanalının her başlığında "extinct" geçer. Bunu konu
     * sayarsak kanal %100 çıkar ve tam da aradığımız belgesel kanalı elenir.
     */
    const focus = subjectFocus(
      makeSnapshot({
        name: 'Extinct World',
        recentUploads: uploads(
          padded([
            'Extinct World: Dinosaurs of the Arctic',
            'Extinct World: The Last Mammoths',
            'Extinct World: Giant Sea Scorpions',
          ]),
        ),
      }),
    );

    expect(focus?.term).not.toBe('extinct');
    expect(focus?.ratio).toBeLessThan(0.7);
  });

  it('hashtag ve dil etiketleri konu sayılmaz', () => {
    const focus = subjectFocus(
      makeSnapshot({
        name: 'Story Channel',
        recentUploads: uploads(
          padded([
            'The rise of the silk road #sciencedocumentary | Hindi',
            'How glass was first made #sciencedocumentary | Hindi',
            'The last steam locomotives #sciencedocumentary | Hindi',
          ]),
        ),
      }),
    );

    expect(focus?.term).not.toBe('sciencedocumentary');
    expect(focus?.term).not.toBe('hindi');
  });

  it('BAŞLIK KALIBI konu sayılmaz — kalıp, formatın imzasıdır', () => {
    /*
     * Canlı ölçümde çıkan kusur: "Every USB Port Explained in 8 Minutes" gibi
     * kalıplı kanallar %100 çıkıp eleniyordu. Oysa o kalıp tek konuya
     * kilitlenmenin değil, sağlam bir faceless FORMATIN işareti — yani ölçüm
     * aradığı şeyin en net sinyalini ceza olarak okuyordu. Konu her başlıkta
     * DEĞİŞİYOR; sabit olan yalnızca çerçeve.
     */
    const focus = subjectFocus(
      makeSnapshot({
        name: 'Byte Sized Explainer',
        recentUploads: uploads([
          'Every Illegal Operating System Explained in 11 Minutes',
          'Every USB Port Color Explained in 8 Minutes',
          'Every Computer Keyboard Explained in 8 Minutes',
          'Every Router Antenna Explained in 9 Minutes',
          'Every Screen Panel Explained in 12 Minutes',
          'Every Battery Chemistry Explained in 7 Minutes',
          'Every Printer Type Explained in 10 Minutes',
          'Every Cable Standard Explained in 6 Minutes',
        ]),
      }),
    );

    expect(focus?.term).not.toBe('every');
    expect(focus?.term).not.toBe('minutes');
    expect(focus?.ratio).toBeLessThan(0.7);
  });

  it('aynı terim, farklı yoğunluk: konu kanalı elenir, konuyu ANLATAN kanal geçer', () => {
    /*
     * "india" iki kanalda da baskın terim. Ayrımı oran yapıyor: birinde
     * başlıkların %93'ü, diğerinde yarısı. Kapı buna göre ayırabilmeli.
     */
    const tekKonu = subjectFocus(
      makeSnapshot({
        name: 'Inconnect News',
        recentUploads: uploads([
          'India Bangladesh Tensions Rise',
          'Why India Is Winning In Kashmir',
          'India Brahmos Missile Deal',
          'India Pakistan Border Standoff',
          'India Turkey Diplomatic Rift',
          'India Israel Defence Pact',
          'India China Himalaya Dispute',
          'India Russia Oil Trade',
        ]),
      }),
    );
    const cesitli = subjectFocus(
      makeSnapshot({
        name: 'Anjali Joshi',
        recentUploads: uploads([
          'India Polymer Notes Rollout',
          'India Semiconductor Push',
          'Why Argentina Devalued Again',
          'Nordic Sovereign Funds Compared',
          'Suez Canal Traffic Collapse',
          'Brazil Ethanol Programme',
          'Japan Bond Market Stress',
          'India Rupee Internationalisation',
        ]),
      }),
    );

    expect(tekKonu?.term).toBe('india');
    expect(tekKonu?.ratio).toBeGreaterThan(0.7);
    expect(cesitli?.ratio).toBeLessThanOrEqual(0.7);
  });

  it('yeterli başlık yoksa ÖLÇÜLMEZ — az veriyle kanal damgalanmaz', () => {
    const focus = subjectFocus(
      makeSnapshot({
        name: 'Yeni Kanal',
        recentUploads: uploads(['Nolan Wells Update', 'Nolan Wells Again', 'Nolan Wells Timeline']),
      }),
    );

    expect(focus).toBeNull();
  });

  it('aynı veriyle aynı sonucu verir — makbuz deterministik olmalı', () => {
    const snapshot = makeSnapshot({
      name: 'Kanal',
      recentUploads: uploads(padded(['Apollo program budgets', 'Apollo landing sites mapped'])),
    });

    expect(subjectFocus(snapshot)).toEqual(subjectFocus(snapshot));
  });
});
