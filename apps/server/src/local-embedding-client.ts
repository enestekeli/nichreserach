import { z } from 'zod';

const MODEL = 'bge-m3';
const ENDPOINT = 'http://127.0.0.1:11434';
const MAX_RESPONSE = 4 * 1024 * 1024;
const tagsSchema = z.object({
  models: z.array(z.object({ name: z.string(), digest: z.string() })).max(1000),
});
const versionSchema = z.object({ version: z.string().min(1).max(100) });
const embeddingSchema = z.object({
  embeddings: z.array(z.array(z.number().finite()).min(1).max(8192)).max(10),
});

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);
  if (!response.body) throw new Error('Ollama response missing body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_RESPONSE) throw new Error('Ollama response exceeds size limit');
      chunks.push(chunk.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Local-only client; no implicit pull, retry or external fallback. */
export function createLocalEmbeddingClient(fetcher: typeof fetch = fetch) {
  async function get(path: string) {
    return boundedJson(
      await fetcher(ENDPOINT + path, {
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      }),
    );
  }
  return {
    async identity() {
      const tags = tagsSchema.parse(await get('/api/tags'));
      const tag = tags.models.find((row) => row.name === MODEL || row.name === `${MODEL}:latest`);
      if (!tag || !/^(?:sha256:)?[a-f0-9]{64}$/.test(tag.digest)) {
        throw new Error('Local BGE-M3 model digest unavailable');
      }
      const version = versionSchema.parse(await get('/api/version'));
      return JSON.stringify([MODEL, tag.digest, version.version, 'embed-no-truncate-v2']);
    },
    async embed(texts: string[]) {
      if (
        texts.length < 1 ||
        texts.length > 10 ||
        texts.some((text) => !text.trim() || text.length > 12_000)
      ) {
        throw new Error('Embedding input outside local batch limits');
      }
      const response = await fetcher(`${ENDPOINT}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: MODEL,
          input: texts,
          truncate: false,
          keep_alive: '2m',
          options: { num_thread: 4 },
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(120_000),
      });
      const result = embeddingSchema.parse(await boundedJson(response));
      if (result.embeddings.length !== texts.length) throw new Error('Embedding count mismatch');
      if (new Set(result.embeddings.map((vector) => vector.length)).size !== 1) {
        throw new Error('Embedding dimensions differ');
      }
      return result.embeddings;
    },
  };
}
