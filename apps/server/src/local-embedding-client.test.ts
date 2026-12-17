import { describe, expect, it, vi } from 'vitest';
import { createLocalEmbeddingClient } from './local-embedding-client.js';

const digest = 'a'.repeat(64);
function json(value: unknown) {
  return new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
}

describe('local embedding transport', () => {
  it('checks identity and sends bounded local batches without truncation', async () => {
    const request = vi.fn<typeof fetch>();
    request
      .mockResolvedValueOnce(json({ models: [{ name: 'bge-m3:latest', digest }] }))
      .mockResolvedValueOnce(json({ version: '1.0.0' }))
      .mockResolvedValueOnce(
        json({
          embeddings: [
            [1, 2],
            [3, 4],
          ],
        }),
      );
    const client = createLocalEmbeddingClient(request);
    expect(await client.identity()).toContain(digest);
    expect(await client.embed(['first', 'second'])).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(request.mock.calls[2]?.[0]).toBe('http://127.0.0.1:11434/api/embed');
    expect(JSON.parse(String(request.mock.calls[2]?.[1]?.body))).toMatchObject({
      truncate: false,
      keep_alive: '2m',
      options: { num_thread: 4 },
    });
  });

  it('rejects missing models, HTTP failures and mismatched dimensions', async () => {
    const request = vi.fn<typeof fetch>();
    request.mockResolvedValueOnce(json({ models: [] }));
    const client = createLocalEmbeddingClient(request);
    await expect(client.identity()).rejects.toThrow('digest unavailable');
    request.mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    await expect(client.embed(['text'])).rejects.toThrow('HTTP 503');
    request.mockResolvedValueOnce(json({ embeddings: [[1], [2, 3]] }));
    await expect(client.embed(['first', 'second'])).rejects.toThrow('dimensions differ');
  });

  it('rejects oversized responses and inputs before accepting results', async () => {
    const request = vi.fn<typeof fetch>();
    const client = createLocalEmbeddingClient(request);
    await expect(client.embed(['x'.repeat(12_001)])).rejects.toThrow('batch limits');
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(new Response('x'.repeat(4 * 1024 * 1024 + 1)));
    await expect(client.embed(['text'])).rejects.toThrow('size limit');
  });
});
