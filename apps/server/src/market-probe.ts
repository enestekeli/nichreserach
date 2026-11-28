import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RawVideoCard } from '@hype/shared';
import { z } from 'zod';
import { MARKET_LANGS, PlanSchema, SupplySchema } from './market-gap.js';

const SampleSchema = SupplySchema.extend({ region: z.string().optional() });
const MAX_WINDOWS = 10;
const MAX_AGE = 24 * 3_600_000;
const MAX_BYTES = 16 * 1024 * 1024;
const read = (path: string) => {
  const raw = readFileSync(path, 'utf8');
  if (Buffer.byteLength(raw) > MAX_BYTES) throw new Error('Market file too large');
  return raw;
};

type Options = {
  region: string;
  signal: AbortSignal;
  search: (query: string, window: 'week' | 'year', signal: AbortSignal) => Promise<RawVideoCard[]>;
  output: (line: string) => void;
  now?: () => number;
};

/** Incremental, manually approved first-page samples; no retries or independent HTTP client. */
export async function sampleMarket(directory: string, options: Options): Promise<number> {
  const now = options.now ?? Date.now;
  const planPath = resolve(directory, 'market', 'nisler.json');
  const rawPath = resolve(directory, 'market', 'arz-ham.json');
  const planRaw = read(planPath);
  const plan = PlanSchema.parse(JSON.parse(planRaw));
  if (new Set(plan.map((niche) => niche.anahtar)).size !== plan.length) {
    throw new Error('Duplicate niche keys');
  }
  let raw = existsSync(rawPath) ? read(rawPath) : null;
  let samples = z.array(SampleSchema).parse(raw === null ? [] : JSON.parse(raw));
  let completed = 0;
  let planned = 0;
  for (const niche of plan) {
    for (const lang of MARKET_LANGS) {
      const query = niche.sorgular[lang]?.[0];
      if (!query) continue;
      for (const window of ['week', 'year'] as const) {
        options.signal.throwIfAborted();
        const label = window === 'week' ? 'bu hafta' : 'bu yıl';
        const alias = window === 'week' ? 'hafta_uzun' : 'yil_uzun';
        const matches = (sample: z.infer<typeof SampleSchema>) =>
          sample.nis === niche.anahtar &&
          sample.dil === lang &&
          sample.sorgu === query &&
          (sample.pencere === label || sample.pencere === alias);
        planned++;
        const latest = samples.filter(matches).at(-1);
        const age = now() - Date.parse(latest?.observedAt ?? '');
        if (
          latest?.sonuclar !== undefined &&
          latest.hata === undefined &&
          latest.region === options.region &&
          age >= 0 &&
          age < MAX_AGE
        ) {
          continue;
        }
        if (completed >= MAX_WINDOWS) return completed;
        if (read(planPath) !== planRaw) throw new Error('Market plan changed');
        const cards = await options.search(query, window, options.signal);
        options.signal.throwIfAborted();
        // An empty page can mean a temporary restriction; do not treat it as zero supply.
        if (cards.length === 0) throw new Error('Empty market response; sampling stopped');
        const sample = SampleSchema.parse({
          nis: niche.anahtar,
          dil: lang,
          pencere: label,
          sorgu: query,
          region: options.region,
          observedAt: new Date(now()).toISOString(),
          sonuclar: cards.map((card) => ({
            id: card.videoId,
            baslik: card.title,
            kanal_id: card.channelId,
            izlenme: card.viewsApprox,
            yas_gun: card.publishedAgeDays,
            sure_dk: card.durationSec === null ? null : card.durationSec / 60,
          })),
        });
        const next = [...samples.filter((item) => !matches(item)), sample];
        const serialized = JSON.stringify(next, null, 2);
        if (Buffer.byteLength(serialized) > MAX_BYTES) throw new Error('Market file too large');
        if (read(planPath) !== planRaw || (existsSync(rawPath) ? read(rawPath) : null) !== raw) {
          throw new Error('Market files changed during sampling');
        }
        const temp = `${rawPath}.${randomUUID()}.tmp`;
        try {
          writeFileSync(temp, serialized, { encoding: 'utf8', flag: 'wx' });
          renameSync(temp, rawPath);
        } finally {
          rmSync(temp, { force: true });
        }
        samples = next;
        raw = serialized;
        completed++;
        options.output(
          `${niche.anahtar} | ${lang} | ${window} | ${cards.length} | ${options.region}`,
        );
      }
    }
  }
  options.output(`Market samples: ${completed} new; ${planned} planned windows`);
  return completed;
}
