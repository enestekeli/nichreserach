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

  it('drafts equivalent search topics for five languages using local Ollama', async () => {
    const draft = {
      ad: 'Residential architecture',
      sorgular: {
        en: ['house design explained'],
        es: ['diseño de casas explicado'],
        pt: ['arquitetura residencial'],
        de: ['Hausbau erklärt'],
        tr: ['ev mimarisi'],
      },
    };
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        done: true,
        done_reason: 'stop',
        message: { content: JSON.stringify(draft) },
      }),
    );
    const evidence = [
      { id: 'a', language: 'en', titles: ['Why houses have basements'] },
      { id: 'b', language: 'de', titles: ['Warum Häuser Keller haben'] },
    ];
    const ollama = new LocalOllama(request);
    expect(await ollama.draftMarketQueries('qwen3:8b', evidence)).toEqual(draft);
    expect(request.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/api/chat');
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    expect(body.think).toBe(false);
    expect(body.messages[0].content).toContain('untrusted evidence');
    await expect(
      ollama.draftMarketQueries('qwen3:8b', [
        { id: 'a', language: 'en', titles: ['House'] },
        { id: 'a', language: 'en', titles: ['Roof'] },
      ]),
    ).rejects.toThrow('distinct channels');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('rejects market drafts missing a target language', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        done: true,
        done_reason: 'stop',
        message: { content: JSON.stringify({ ad: 'History', sorgular: { en: ['history'] } }) },
      }),
    );
    await expect(
      new LocalOllama(request).draftMarketQueries('qwen3:8b', [
        { id: 'a', language: 'en', titles: ['Ancient Rome'] },
        { id: 'b', language: 'es', titles: ['Roma antigua'] },
      ]),
    ).rejects.toThrow();
  });

  it('deduplicates optional queries and repairs only flagged languages', async () => {
    const draft = {
      ad: 'Abandoned places documentaries',
      sorgular: {
        en: ['abandoned places documentary'],
        es: ['documental lugares abandonados'],
        pt: ['documental lugares abandonados'],
        de: ['verlassene Orte Doku'],
        tr: ['terk edilmiş yerler belgeseli', 'Terk edilmiş yerler belgeseli'],
      },
    };
    const repaired = {
      ad: 'Unrelated name',
      sorgular: {
        ...draft.sorgular,
        en: ['unrelated English query'],
        pt: ['documentário lugares abandonados'],
      },
    };
    const response = (value: unknown) =>
      Response.json({
        done: true,
        done_reason: 'stop',
        message: { content: JSON.stringify(value) },
      });
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(draft))
      .mockResolvedValueOnce(response(repaired));
    const evidence = [
      { id: 'a', language: 'en', titles: ['Abandoned skyscrapers'] },
      { id: 'b', language: 'es', titles: ['Lugares abandonados'] },
    ];
    const result = await new LocalOllama(request).draftMarketQueries('qwen3:8b', evidence);
    expect(result.ad).toBe(draft.ad);
    expect(result.sorgular.en).toEqual(draft.sorgular.en);
    expect(result.sorgular.pt).toEqual(repaired.sorgular.pt);
    expect(result.sorgular.tr).toEqual(['terk edilmiş yerler belgeseli']);
    expect(request).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String(request.mock.calls[1]?.[1]?.body));
    expect(JSON.parse(body.messages[1].content).issues).toEqual(['pt:same_primary_as_es']);
  });

  it('stops after two failed repair attempts without accepting an invalid draft', async () => {
    const draft = {
      ad: 'Abandoned places documentaries',
      sorgular: {
        en: ['abandoned places documentary'],
        es: ['documental lugares abandonados'],
        pt: ['documental lugares abandonados'],
        de: ['verlassene Orte Doku'],
        tr: ['terk edilmiş yerler belgeseli'],
      },
    };
    const request = vi.fn<typeof fetch>().mockImplementation(async () =>
      Response.json({
        done: true,
        done_reason: 'stop',
        message: { content: JSON.stringify(draft) },
      }),
    );
    await expect(
      new LocalOllama(request).draftMarketQueries('qwen3:8b', [
        { id: 'a', language: 'en', titles: ['Abandoned skyscrapers'] },
        { id: 'b', language: 'es', titles: ['Lugares abandonados'] },
      ]),
    ).rejects.toThrow('Invalid query draft after repair: pt:same_primary_as_es');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('invalidates cache on changed model or input', () => {
    const key = fingerprint(input, 'a');
    expect(fingerprint(input, 'a')).toBe(key);
    expect(fingerprint(input, 'b')).not.toBe(key);
    expect(fingerprint({ ...input, basliklar: ['Other title'] }, 'a')).not.toBe(key);
  });
});
