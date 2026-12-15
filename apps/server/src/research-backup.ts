import { createHash, randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { backupResearchDatabase, verifyResearchDatabase } from '@hype/db';
import { z } from 'zod';
import { readResearchJson, writeResearchJson } from './research-io.js';

const names = [
  'cases.json',
  'case-script-videos.json',
  'control-script-videos.json',
  'authorized-captions.json',
  'case-leads.json',
  'reviewed-lead-urls.json',
  'public-signals.json',
  'unslop-reports.json',
  'audit-attempts.json',
  'case-script-research.json',
  'case-hook-comparison.json',
  'hook-patterns.json',
  'case-semantic.json',
  'visual-fingerprints.json',
  'video-frame-research.json',
  'media-review.json',
  'media-benchmark-labels.json',
  'media-benchmark.json',
  'transcripts.db',
] as const;
const maxBytes = 512 * 1024 * 1024;
const entry = z.object({
  name: z.enum(names),
  bytes: z.number().int().nonnegative().max(maxBytes),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const manifestSchema = z.object({
  schema: z.literal('hype-radar.research-backup.v1'),
  createdAt: z.iso.datetime(),
  files: z.array(entry).max(names.length),
});

function inspect(directory: string, name: (typeof names)[number]) {
  const path = resolve(directory, name);
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error('Invalid backup file');
  const bytes = readFileSync(path);
  if (bytes.length !== stat.size) throw new Error('File changed during backup');
  return { name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export async function createResearchBackup(
  directory: string,
  transcripts: string,
  parent: string,
) {
  mkdirSync(parent, { recursive: true });
  const id = randomUUID();
  const destination = resolve(parent, id);
  const temporary = resolve(parent, `.${id}.tmp`);
  mkdirSync(temporary);
  try {
    const files: z.infer<typeof entry>[] = [];
    for (const name of names) {
      if (name === 'transcripts.db') continue;
      const source = resolve(directory, name);
      if (!existsSync(source)) continue;
      readResearchJson(source);
      copyFileSync(source, resolve(temporary, name));
      files.push(inspect(temporary, name));
    }
    if (existsSync(transcripts)) {
      if (statSync(transcripts).size > maxBytes) throw new Error('Transcript database too large');
      await backupResearchDatabase(transcripts, resolve(temporary, 'transcripts.db'));
      files.push(inspect(temporary, 'transcripts.db'));
    }
    writeResearchJson(resolve(temporary, 'manifest.json'), {
      schema: 'hype-radar.research-backup.v1',
      createdAt: new Date().toISOString(),
      files,
    });
    verifyResearchBackup(temporary);
    renameSync(temporary, destination);
    return destination;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function verifyResearchBackup(directory: string) {
  const manifest = manifestSchema.parse(readResearchJson(resolve(directory, 'manifest.json')));
  const seen = new Set<string>();
  for (const expected of manifest.files) {
    if (seen.has(expected.name)) throw new Error('Duplicate backup entry');
    seen.add(expected.name);
    const actual = inspect(directory, expected.name);
    if (actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) {
      throw new Error(`Backup checksum mismatch: ${expected.name}`);
    }
    if (expected.name === 'transcripts.db') {
      verifyResearchDatabase(resolve(directory, expected.name));
    } else {
      readResearchJson(resolve(directory, expected.name));
    }
  }
  return manifest;
}

/** Restore only into a newly created, isolated directory; never replace live data. */
export function restoreResearchBackup(source: string, destination: string) {
  const manifest = verifyResearchBackup(source);
  mkdirSync(destination);
  try {
    const exportsDir = resolve(destination, 'exports');
    const directory = resolve(exportsDir, 'monetization');
    mkdirSync(directory, { recursive: true });
    for (const file of manifest.files) {
      const target = file.name === 'transcripts.db' ? destination : directory;
      copyFileSync(resolve(source, file.name), resolve(target, file.name));
      const copied = inspect(target, file.name);
      if (copied.sha256 !== file.sha256 || copied.bytes !== file.bytes) {
        throw new Error('Restored file checksum mismatch');
      }
    }
    return { exportsDir, transcriptsDb: resolve(destination, 'transcripts.db') };
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}
