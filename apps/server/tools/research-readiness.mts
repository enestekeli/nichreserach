import { cpus, freemem, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { type DbHandle, openDatabase, openReadOnlyDatabase } from '@hype/db';
import type { RawVideoCard } from '@hype/shared';
import { auditDiscovery } from '../src/discovery-audit.js';
import { researchExports, researchRoot, writeResearchJson } from '../src/research-io.js';
import { buildResearchPack } from '../src/research-pack.js';

const args = process.argv.slice(2);
const fixture = args[0] === '--fixture';
if ((fixture && args.length !== 2) || (!fixture && args.length !== 0)) {
  throw new Error('Usage: pnpm research:readiness [--fixture <channel count>]');
}
const count = fixture ? Number(args[1]) : 0;
if (fixture && (!Number.isSafeInteger(count) || count < 10 || count > 10000)) {
  throw new Error('Fixture channel count must be 10–10000');
}
const now = Date.now();
const day = 86_400_000;

function seed(handle: DbHandle, n: number) {
  const raw = handle.raw;
  raw
    .prepare(
      `insert into runs (run_id, status, config_json, app_version, started_at, ended_at)
     values ('fixture', 'completed', '{}', 'benchmark', ?, ?)`,
    )
    .run(now - day, now);
  const channel = raw.prepare(
    `insert into channels
     (channel_id, name, uploads_json, snapshot_fetched_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?)`,
  );
  const card = raw.prepare(
    `insert into videos (video_id, run_id, channel_id, title, duration_sec, views, vpd,
      projected_views, published_age_days, score_type, vsr, depth, seed_query, status,
      status_changed_at, caught_at)
     values (?, 'fixture', ?, ?, 1500, 20000, 4000, 20000, 5, 'channel', 2, 0,
      'ancient sailors', 'pooled', ?, ?)`,
  );
  raw.transaction(() => {
    for (let i = 0; i < n; i++) {
      const id = `UC${String(i).padStart(22, '0')}`;
      const title = 'How the ancient sailors crossed the ocean';
      const uploads: RawVideoCard[] = Array.from({ length: 8 }, (_, j) => ({
        videoId: String(i * 8 + j).padStart(11, '0'),
        title,
        channelId: id,
        channelName: id,
        kind: 'video',
        durationSec: 1500 + j,
        viewsApprox: 20_000 + j,
        publishedAgeDays: 5 + j,
        thumbnailUrl: null,
        sourceNodeType: 'fixture',
      }));
      channel.run(id, id, JSON.stringify(uploads), now, now, now);
      card.run(uploads[0]?.videoId, id, title, now, now);
    }
  })();
}

const handle = fixture
  ? openDatabase(':memory:')
  : openReadOnlyDatabase(process.env.HYPE_DB ?? resolve(researchRoot, 'data/hype.db'));

try {
  if (fixture) seed(handle, count);
  const raw = handle.raw;
  const integrity = raw.pragma('quick_check', { simple: true });
  if (integrity !== 'ok') throw new Error('SQLite quick_check failed');
  const before = process.memoryUsage();
  const cpu = process.cpuUsage();
  const start = performance.now();
  const pack = buildResearchPack(raw, fixture ? undefined : researchExports());
  const packMs = performance.now() - start;
  const afterPack = process.memoryUsage();
  const auditStart = performance.now();
  const audit = raw.transaction(() => auditDiscovery(raw, Date.now(), 3))();
  const auditMs = performance.now() - auditStart;
  const afterAudit = process.memoryUsage();
  const used = process.cpuUsage(cpu);
  const included = pack.scope.includedChannels;
  const opportunities = pack.nicheIntelligence.opportunityCandidates;
  if (
    pack.channels.length !== included ||
    new Set(pack.channels.map((channel) => channel.id)).size !== included ||
    opportunities.some((row) => row.evidenceScore < 0 || row.evidenceScore > 100)
  ) {
    throw new Error('Research report invariant failed');
  }
  if (
    fixture &&
    (included !== count ||
      pack.nicheIntelligence.qualifiedChannels !== count ||
      audit.pool.channelsWithCacheRow !== count ||
      opportunities.length === 0)
  ) {
    throw new Error('Fixture coverage mismatch');
  }
  const report = {
    schema: 'hype-radar.research-readiness.v1',
    createdAt: new Date().toISOString(),
    mode: fixture ? 'synthetic_fixture' : 'local_read_only',
    sqliteIntegrity: integrity,
    host: {
      platform: process.platform,
      logicalCpus: cpus().length,
      totalmem: totalmem(),
      freemem: freemem(),
    },
    timings: { packMs, auditMs, cpuUserMs: used.user / 1000, cpuSystemMs: used.system / 1000 },
    memory: { before, afterPack, afterAudit },
    scope: pack.scope,
    qualifiedChannels: pack.nicheIntelligence.qualifiedChannels,
    opportunityCount: opportunities.length,
    measuredRuns: pack.discovery.measuredRuns,
    trackingSummary: pack.trackingSummary,
    trackingCoverage: pack.trackingCoverage,
    momentumSummary: pack.momentumSummary,
    competitorEvidenceSummary: {
      sources: pack.competitorEvidence.sources,
      counts: pack.competitorEvidence.counts,
    },
    reeditedContentSummary: {
      candidates: pack.reeditedContentLeads.candidateCount,
      ambiguousEdges: pack.reeditedContentLeads.ambiguousEdges,
      skippedDenseWindows: pack.reeditedContentLeads.skippedDenseWindows,
    },
    microNicheSummary: {
      candidates: pack.nicheIntelligence.microNicheEvidence.candidates.length,
      singleChannelLeads: pack.nicheIntelligence.microNicheEvidence.singleChannelLeads,
      repeatedTitleOnly: pack.nicheIntelligence.microNicheEvidence.repeatedTitleOnly,
    },
    channelReviewSummary: {
      total: pack.channelReviewQueue.total,
      groups: pack.channelReviewQueue.groups.map(({ action, count }) => ({ action, count })),
    },
    audit,
    caveat:
      'Point-in-time memory samples, not peak RSS. No network calls or live market validation.',
  };
  if (!fixture) {
    const output = resolve(researchExports(), 'research-readiness.json');
    writeResearchJson(output, report);
    console.log(output);
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  handle.close();
}
