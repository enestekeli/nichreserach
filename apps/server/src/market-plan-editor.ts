import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import type { MarketPlanEdit, MarketPlanView } from '@hype/shared';
import { z } from 'zod';
import { MarketDraftSchema } from './local-intelligence.js';
import { MARKET_LANGS, PlanSchema } from './market-gap.js';
import { queryQualityIssues } from './query-quality.js';

const MAX_BYTES = 4 * 1024 * 1024;
const DraftCacheSchema = z.record(
  z.string(),
  z.object({ draft: MarketDraftSchema, promptVersion: z.string() }),
);
export class MarketPlanConflict extends Error {}

function readOptional(path: string): string | null {
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Invalid market plan file size');
    const bytes = Buffer.alloc(stat.size + 1);
    let total = 0;
    while (total < bytes.length) {
      const count = readSync(fd, bytes, total, bytes.length - total, total);
      if (count === 0) break;
      total += count;
    }
    if (total !== stat.size) throw new Error('Market plan changed during read');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, total));
  } finally {
    closeSync(fd);
  }
}

const revision = (raw: string) => createHash('sha256').update(raw).digest('hex');

function readPlan(directory: string) {
  const path = resolve(directory, 'market', 'nisler.json');
  const raw = readOptional(path);
  const plan = raw === null ? [] : PlanSchema.parse(JSON.parse(raw));
  if (new Set(plan.map((item) => item.anahtar)).size !== plan.length) {
    throw new Error('Duplicate niche keys');
  }
  return { path, raw, plan };
}

export function readMarketPlan(directory: string): MarketPlanView {
  const { raw, plan } = readPlan(directory);
  const draftText = readOptional(resolve(directory, 'market', 'nis-onerileri.json'));
  const drafts = DraftCacheSchema.parse(draftText === null ? {} : JSON.parse(draftText));
  return {
    revision: revision(raw ?? ''),
    entries: plan.map((item) => {
      const draft = drafts[item.anahtar];
      return {
        niche: item.anahtar,
        name: item.ad,
        queries: item.sorgular,
        suggestion: draft
          ? {
              name: draft.draft.ad,
              queries: draft.draft.sorgular,
              promptVersion: draft.promptVersion,
            }
          : null,
      };
    }),
  };
}

/** Synchronous bounded read/compare/write prevents interleaving with in-server job starts. */
export function saveMarketPlan(directory: string, edit: MarketPlanEdit): MarketPlanView {
  const { path, raw, plan } = readPlan(directory);
  if (raw === null || revision(raw) !== edit.revision) {
    throw new MarketPlanConflict('plan_changed');
  }
  const target = plan.find((item) => item.anahtar === edit.niche);
  if (!target) throw new MarketPlanConflict('niche_missing');
  const issues = queryQualityIssues({ ad: edit.name, sorgular: edit.queries });
  if (issues.length > 0) throw new MarketPlanConflict(issues.join(', '));
  // Existing non-target languages and every other niche are preserved.
  target.ad = edit.name;
  for (const lang of MARKET_LANGS) target.sorgular[lang] = edit.queries[lang];
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(plan, null, 2), { encoding: 'utf8', flag: 'wx' });
    if (readOptional(path) !== raw) throw new MarketPlanConflict('plan_changed');
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return readMarketPlan(directory);
}
