import { describe, expect, it, vi } from 'vitest';
import { type AnalysisInput, fingerprint, LocalOllama } from './local-intelligence.js';

const input: AnalysisInput = {
  id: 'UC_test',
  ad: 'Architecture',
  dil: 'JA',
  basliklar: ['なぜ日本の家には軒があるのか？', 'Why houses have basements'],
};

describe('local intelligence', () => {
  it('calls loopback only and validates structured metadata', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        done: true,
        done_reason: 'stop',
        message: {
          content: JSON.stringify({
            kategori: 'mimari',
            alt_nis: 'Residential architecture',
            icerik_formulu: 'Why buildings differ',
            guven: 'orta',
            kanit_indeksleri: [0, 1],
          }),
        },
      }),
    );
    const result = await new LocalOllama(request).classify('qwen3:8b', input);
    expect(result.kategori).toBe('mimari');
    expect(request.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/api/chat');
    expect(request.mock.calls[0]?.[1]?.redirect).toBe('error');
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe('qwen3:8b');
    expect(body.stream).toBe(false);
    expect(body.format.type).toBe('object');
    expect(body.messages[0].role).toBe('system');
  });

  it('rejects invented evidence indices', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        done: true,
        done_reason: 'stop',
        message: {
          content: JSON.stringify({
            kategori: 'mimari',
            alt_nis: 'Residential architecture',
            icerik_formulu: 'Why buildings differ',
            guven: 'orta',
            kanit_indeksleri: [9],
          }),
        },
      }),
    );
    await expect(new LocalOllama(request).classify('qwen3:8b', input)).rejects.toThrow('Evidence');
  });

  it('requests local embeddings and rejects incomplete batches', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ embeddings: [Array.from({ length: 1024 }, () => 0.1)] }),
      );
    const ollama = new LocalOllama(request);
    expect(await ollama.embed(['title'])).toHaveLength(1);
    expect(request.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/api/embed');
    await expect(ollama.embed(['first', 'second'])).rejects.toThrow('Incomplete');
  });

  it('rejects truncated model output', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ done: true, done_reason: 'length', message: { content: '{}' } }),
      );
    await expect(new LocalOllama(request).classify('qwen3:8b', input)).rejects.toThrow();
  });

  it('rejects an incorrect embedding dimension', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ embeddings: [[1, 2]] }));
    await expect(new LocalOllama(request).embed(['title'])).rejects.toThrow();
  });

  it('invalidates cache on changed model or input', () => {
    const key = fingerprint(input, 'a');
    expect(fingerprint(input, 'a')).toBe(key);
    expect(fingerprint(input, 'b')).not.toBe(key);
    expect(fingerprint({ ...input, basliklar: ['Other title'] }, 'a')).not.toBe(key);
  });
});
