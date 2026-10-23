import { CHANNEL_RADAR_DEFAULT_CONFIG, FACELESS_DEFAULT_EXCLUDES } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { scoreChannel } from '../scoring/channel-score.js';
import { makeCard, makeSnapshot } from '../testing/factories.js';
import { channelExcludedTerm } from './topic.js';

const uploads = (titles: string[]) => titles.map((title) => ({ title }));
const excludes = [...FACELESS_DEFAULT_EXCLUDES];

describe('channelExcludedTerm — kanal düzeyi yasak terim', () => {
  it('masum kartla gelen film kanalını son başlıklarından yakalar', () => {
    const term = channelExcludedTerm(
      {
        name: 'Mayfair Nocturnes',
        recentUploads: uploads([
          'The Maid Who Saw Everything',
          '【Full Movie】I Was Hired as a Billionaire’s Maid',
          'Full Movie: The CEO’s Secret Wife',
          'The Last Letter',
        ]),
      },
      excludes,
    );
    expect(term).toBe('movie');
  });

  it('oyun ve çocuk kanallarını yakalar', () => {
    expect(
      channelExcludedTerm(
        {
          name: 'Blox Tales',
          recentUploads: uploads(['Roblox but I am a king', 'Escape Roblox prison']),
        },
        excludes,
      ),
    ).toBe('roblox');
    expect(channelExcludedTerm({ name: 'Fun Kids TV', recentUploads: [] }, excludes)).toBe('kids');
  });

  it('harita tarihi kanalı "cartoons" yüzünden ELENMEZ', () => {
    expect(
      channelExcludedTerm(
        {
          name: 'Cartography Explained',
          recentUploads: uploads([
            'Why Medieval Maps Put Jerusalem at the Center',
            'The Cartographer Who Invented the Atlantic',
          ]),
        },
        excludes,
      ),
    ).toBeNull();
  });

  it('arada bir yasak kelime geçen belgesel kanalı ELENMEZ (%25 altı)', () => {
    expect(
      channelExcludedTerm(
        {
          name: 'Rome Unscrolled',
          recentUploads: uploads([
            'What Romans Ate for Breakfast',
            'Why the Roman Empire Was Almost Impossible to Defeat',
            'The Roman Film Industry That Never Was',
            'How Roman Soldiers Were Paid',
            'What Happened When a Roman Soldier Left the Army?',
          ]),
        },
        excludes,
      ),
    ).toBeNull();
  });
});

describe('scoreChannel — 8 dakika kuralı', () => {
  const snapshot = makeSnapshot({
    recentUploads: [
      ...[1, 2, 3, 4].map((i) =>
        makeCard({
          videoId: `long${i}`,
          durationSec: 1500,
          viewsApprox: 20_000,
          publishedAgeDays: 5 + i,
        }),
      ),
      ...[1, 2, 3, 4, 5].map((i) =>
        makeCard({
          videoId: `clip${i}`,
          durationSec: 120,
          viewsApprox: 900_000,
          publishedAgeDays: 5 + i,
        }),
      ),
    ],
  });

  it('kısa klipler uzun videoların medyanını şişirmez', () => {
    const outcome = scoreChannel(snapshot, { minChannelUploads: 4, minLongVideoSec: 480 });
    expect(outcome.kind === 'scored' && outcome.score.medianViews).toBe(20_000);
    expect(outcome.kind === 'scored' && outcome.score.n).toBe(4);
  });

  it('sınır yoksa eski davranış', () => {
    const outcome = scoreChannel(snapshot, { minChannelUploads: 4 });
    expect(outcome.kind === 'scored' && outcome.score.n).toBe(9);
  });

  it('kanal radarı varsayılanı 8 dakika ve 180 gün', () => {
    expect(CHANNEL_RADAR_DEFAULT_CONFIG.minLongVideoSec).toBe(480);
    expect(CHANNEL_RADAR_DEFAULT_CONFIG.maxChannelAgeDays).toBe(180);
    expect(CHANNEL_RADAR_DEFAULT_CONFIG.seedQueries).toContain('was never a');
    expect(CHANNEL_RADAR_DEFAULT_CONFIG.seedQueries.length).toBeLessThanOrEqual(50);
  });
});
