import { resolve } from 'node:path';
import { reviewDraft } from '../src/draft-review.js';
import { monetizationDirectory, readResearchJson, writeResearchJson } from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';

const [draftPath, archivePath, ...extra] = process.argv.slice(2);
if (!draftPath || extra.length) {
  throw new Error('Usage: pnpm monetization:preflight <draft.json> [own-archive.json]');
}
acquireResearchStage('preflight');
function readJson(path: string): unknown {
  return readResearchJson(resolve(path), 8 * 1024 * 1024);
}

const report = reviewDraft(readJson(draftPath), archivePath ? readJson(archivePath) : []);
const directory = resolve(monetizationDirectory(), 'draft-reviews');
const output = resolve(directory, `${report.draftId}.json`);
writeResearchJson(output, { ...report, createdAt: new Date().toISOString() });
console.log(
  JSON.stringify({ draftId: report.draftId, findings: report.findings, output }, null, 2),
);
