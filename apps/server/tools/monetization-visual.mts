import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compareVisualFingerprints,
  fingerprintImage,
  parseVisualManifest,
  type VisualFingerprint,
} from '../src/visual-fingerprint.js';

const [manifestPath, ...extra] = process.argv.slice(2);
if (!manifestPath || extra.length) {
  throw new Error('Usage: pnpm monetization:visual <local-manifest.json>');
}
const manifest = resolve(manifestPath);
const now = Date.now();
if (statSync(manifest).size > 1024 * 1024) throw new Error('Manifest exceeds 1 MiB');
const rows = parseVisualManifest(JSON.parse(readFileSync(manifest, 'utf8')), now);
const fingerprints: VisualFingerprint[] = [];
const unavailable: { videoId: string; reason: string }[] = [];
for (const row of rows) {
  if (!row.authorized) {
    unavailable.push({ videoId: row.videoId, reason: 'not_authorized' });
    continue;
  }
  try {
    const path = resolve(dirname(manifest), row.file);
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) {
      throw new Error('Invalid image file size or type');
    }
    const hash = await fingerprintImage(readFileSync(path));
    fingerprints.push({
      channelId: row.channelId,
      videoId: row.videoId,
      language: row.language,
      capturedAt: row.capturedAt,
      ...hash,
    });
  } catch {
    unavailable.push({ videoId: row.videoId, reason: 'image_unavailable_or_invalid' });
  }
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports', 'monetization');
mkdirSync(directory, { recursive: true });
const path = resolve(directory, 'visual-fingerprints.json');
const temp = `${path}.${process.pid}.tmp`;
const report = {
  schema: 'hype-radar.visual-fingerprints.v1',
  createdAt: new Date(now).toISOString(),
  scope: {
    requested: rows.length,
    measured: fingerprints.length,
    unavailable: unavailable.length,
  },
  unavailable,
  fingerprints,
  ...compareVisualFingerprints(fingerprints),
};
try {
  if (existsSync(temp)) throw new Error('Temporary file already exists');
  writeFileSync(temp, JSON.stringify(report, null, 2), { encoding: 'utf8', flag: 'wx' });
  renameSync(temp, path);
} finally {
  rmSync(temp, { force: true });
}
console.log(JSON.stringify({ ...report.scope, candidatePairs: report.candidatePairs, path }));
