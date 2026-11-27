import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  ClusterReportSchema,
  type IntelligenceDashboardData,
  ResearchReportSchema,
} from '@hype/shared';
import { CacheSchema } from './local-intelligence.js';

const MAX_BYTES = 16 * 1024 * 1024;
type Missing = { status: 'missing' | 'invalid' | 'too_large' };
type Loaded<T> = { status: 'ready'; data: T } | Missing;

async function readReport<T>(
  directory: string | undefined,
  name: string,
  parse: (value: unknown) => T,
): Promise<Loaded<T>> {
  if (!directory) return { status: 'missing' };
  try {
    const file = await open(resolve(directory, name), 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile()) return { status: 'invalid' };
      if (stat.size > MAX_BYTES) return { status: 'too_large' };
      // Bounded read, including if a writer grows the file after stat.
      const buffer = Buffer.alloc(stat.size + 1);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== stat.size) return { status: 'invalid' };
      const data = parse(JSON.parse(buffer.subarray(0, bytesRead).toString('utf8')));
      return { status: 'ready', data };
    } finally {
      await file.close();
    }
  } catch (error) {
    return { status: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid' };
  }
}

function summarizeClassifications(value: unknown) {
  const entries = Object.values(CacheSchema.parse(value));
  const categories = new Map<string, number>();
  let lastAnalyzedAt: string | null = null;
  for (const entry of entries) {
    const category = entry.analysis.kategori;
    categories.set(category, (categories.get(category) ?? 0) + 1);
    if (
      Number.isFinite(Date.parse(entry.analyzedAt)) &&
      (lastAnalyzedAt === null || Date.parse(entry.analyzedAt) > Date.parse(lastAnalyzedAt))
    ) {
      lastAnalyzedAt = new Date(entry.analyzedAt).toISOString();
    }
  }
  return {
    cachedChannels: entries.length,
    categories: [...categories.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    lastAnalyzedAt,
  };
}

export async function readIntelligence(directory?: string): Promise<IntelligenceDashboardData> {
  const [classifications, clusters, manual, local] = await Promise.all([
    readReport(directory, 'siniflama-yerel.json', summarizeClassifications),
    readReport(directory, 'nis-kumeleri.json', (value) => ClusterReportSchema.parse(value)),
    readReport(directory, 'market/firsat-raporu.json', (value) => {
      const report = ResearchReportSchema.parse(value);
      if (report.evidenceMode !== 'manual') throw new Error('Wrong evidence mode');
      return report;
    }),
    readReport(directory, 'market/firsat-raporu-yerel.json', (value) => {
      const report = ResearchReportSchema.parse(value);
      if (report.evidenceMode === 'manual') throw new Error('Wrong evidence mode');
      return report;
    }),
  ]);
  return { classifications, clusters, manual, local };
}
