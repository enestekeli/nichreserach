import { freemem, totalmem } from 'node:os';
import { RESEARCH_JOB_KINDS, type ResearchJobKind } from '@hype/db';

const GIB = 1024 ** 3;

export function eligibleResearchKinds(free = freemem(), total = totalmem()): ResearchJobKind[] {
  if (!Number.isFinite(free) || !Number.isFinite(total) || total <= 0 || free < 0) return [];
  const reserve = Math.max(GIB, total * 0.08);
  return RESEARCH_JOB_KINDS.filter((kind) => free >= reserve + (kind === 'semantic' ? 2 * GIB : 0));
}
