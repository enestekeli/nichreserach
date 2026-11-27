import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  CacheSchema,
  fingerprint,
  InputSchema,
  LOCAL_MODELS,
  LocalOllama,
  normalizeInput,
  PROMPT_VERSION,
} from '../src/local-intelligence.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(root, 'exports');
const path = resolve(out, 'siniflama-yerel.json');
const model = z.enum(LOCAL_MODELS).parse(process.env.HYPE_LOCAL_MODEL ?? 'qwen3:8b');
const limit = z.coerce
  .number()
  .int()
  .min(1)
  .max(10000)
  .parse(process.argv[2] ?? '25');
const input = z
  .array(InputSchema)
  .parse(JSON.parse(readFileSync(resolve(out, 'siniflama-girdi.json'), 'utf8')));
const cache = (() => {
  try {
    return CacheSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return CacheSchema.parse({});
    throw error; // Never overwrite a corrupt cache.
  }
})();

mkdirSync(out, { recursive: true });
const ollama = new LocalOllama();
const digest = await ollama.digest(model);
let completed = 0;
let failed = 0;
let skipped = 0;
for (const raw of input) {
  if (completed + failed >= limit) break;
  const item = normalizeInput(raw);
  const key = fingerprint(item, digest);
  if (item.basliklar.length === 0 || cache[item.id]?.fingerprint === key) {
    skipped += 1;
    continue;
  }
  try {
    const analysis = await ollama.classify(model, item);
    cache[item.id] = {
      fingerprint: key,
      model,
      modelDigest: digest,
      promptVersion: PROMPT_VERSION,
      analyzedAt: new Date().toISOString(),
      analysis,
    };
    writeFileSync(`${path}.tmp`, JSON.stringify(cache, null, 2), 'utf8');
    renameSync(`${path}.tmp`, path);
    completed += 1;
    console.log(`${completed}: ${item.id} | ${analysis.kategori} | ${analysis.alt_nis}`);
  } catch (error) {
    failed += 1;
    console.error(`${item.id}: ${String(error)}`);
    if (failed >= 3) break;
  }
}
console.log(`Local analysis: ${completed} completed, ${skipped} skipped, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
