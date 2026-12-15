import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, freemem, tmpdir, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { cachedEmbeddings, createEmbeddingCache } from '../src/embedding-cache.js';
import { createLocalEmbeddingClient } from '../src/local-embedding-client.js';
import { acquireResearchStage } from '../src/research-stage.js';

if (process.argv.length !== 2) throw new Error('Usage: pnpm monetization:ollama-smoke');
acquireResearchStage('ollama-smoke');
const directory = mkdtempSync(resolve(tmpdir(), 'hype-ollama-smoke-'));
try {
  const client = createLocalEmbeddingClient();
  const identity = await client.identity();
  const texts = [
    'A synthetic test of an astronomy documentary about the motion of planets.',
    'Una prueba sintética de un documental sobre el movimiento de los planetas.',
    'An unrelated synthetic example about replacing a bicycle tire.',
  ];
  const path = resolve(directory, 'embeddings.json');
  const cache = createEmbeddingCache(path);
  let providerCalls = 0;
  async function provider(batch: string[]) {
    providerCalls += 1;
    const result = await client.embed(batch);
    assert.equal(await client.identity(), identity);
    return result;
  }
  const start = performance.now();
  const first = await cachedEmbeddings(texts, identity, cache, provider);
  const coldMs = performance.now() - start;
  assert.equal(first.length, texts.length);
  const dimensions = first[0]?.length ?? 0;
  assert.ok(dimensions > 0);
  for (const vector of first) {
    assert.equal(vector.length, dimensions);
    assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-9);
  }
  cache.flush();
  const restored = createEmbeddingCache(path);
  assert.equal(await client.identity(), identity);
  const warmStart = performance.now();
  const second = await cachedEmbeddings(texts, identity, restored, provider);
  const warmMs = performance.now() - warmStart;
  assert.equal(providerCalls, 1);
  assert.equal(restored.stats().hits, texts.length);
  for (const [index, vector] of second.entries()) {
    const original = first[index];
    assert.ok(original);
    assert.ok(vector.every((value, i) => Math.abs(value - (original[i] ?? 0)) < 1e-9));
  }
  console.log(
    JSON.stringify(
      {
        fixture: 'synthetic',
        modelIdentity: identity,
        dimensions,
        coldMs,
        warmMs,
        providerCalls,
        cache: restored.stats(),
        logicalWorkers: availableParallelism(),
        totalMemoryBytes: totalmem(),
        freeMemoryBytes: freemem(),
        nodeRssBytes: process.memoryUsage().rss,
        gpuPlacementVerified: false,
      },
      null,
      2,
    ),
  );
  console.log('PASS: real local Ollama embedding and persistent cache');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
