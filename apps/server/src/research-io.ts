import { randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const researchRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const researchExports = () =>
  resolve(process.env.HYPE_RESEARCH_EXPORTS_DIR || resolve(researchRoot, 'exports'));
export const monetizationDirectory = () => resolve(researchExports(), 'monetization');
export const researchTranscriptsDb = () =>
  resolve(process.env.HYPE_RESEARCH_TRANSCRIPTS_DB || resolve(researchRoot, 'data/transcripts.db'));

const MAX_BYTES = 16 * 1024 * 1024;

export function readResearchJson(path: string | URL, maxBytes = MAX_BYTES): unknown {
  const info = statSync(path);
  if (!info.isFile() || info.size > maxBytes) throw new Error('Invalid research file size or type');
  const data = readFileSync(path);
  if (data.length > maxBytes) throw new Error('Research file exceeds size limit');
  return JSON.parse(data.toString('utf8'));
}

export function readOptionalResearchJson(path: string | URL, fallback: unknown): unknown {
  try {
    return readResearchJson(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw error;
  }
}

export function readResearchArray(path: string | URL): unknown[] {
  const value = readOptionalResearchJson(path, []);
  if (!Array.isArray(value)) throw new Error('Invalid research array');
  return value;
}

export function writeResearchJson(path: string, value: unknown) {
  const data = JSON.stringify(value, null, 2);
  if (Buffer.byteLength(data) > MAX_BYTES) throw new Error('Research report exceeds size limit');
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, data, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}
