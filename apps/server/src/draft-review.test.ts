import { describe, expect, it } from 'vitest';
import { reviewDraft } from './draft-review.js';

const passage = Array.from({ length: 120 }, (_, i) => `term${i}`).join(' ');
const draft = {
  id: 'draft-1',
  title: 'Ancient history evidence',
  language: 'en',
  script: passage,
  sources: [],
};

describe('prepublication script review', () => {
  it('reports duplicate long paragraphs and literal overlap without claiming infringement', () => {
    const result = reviewDraft(
      { ...draft, script: `${passage}\n\n${passage}` },
      [{ id: 'old', language: 'en', script: passage }],
    );
    expect(result.repeatedParagraphLocations).toEqual([[1, 2]]);
    expect(result.withinScriptRepeatedFiveGramShare).toBeGreaterThan(0.4);
    expect(result.archive.comparisons[0]?.archiveContainment).toBe(1);
    expect(result.findings).toContain('substantial_literal_archive_overlap_review');
    expect(result.policyComplianceVerified).toBe(false);
    expect(result.manualReviewRequired).toBe(true);
  });

  it('keeps self and different language records out of lexical comparisons', () => {
    const result = reviewDraft(draft, [
      { id: draft.id, language: 'en', script: passage },
      { id: 'es', language: 'es', script: passage },
    ]);
    expect(result.archive.excludedSelf).toBe(1);
    expect(result.archive.excludedDifferentLanguage).toBe(1);
    expect(result.archive.comparisons).toEqual([]);
    expect(result.findings).toContain('no_comparable_archive');
  });

  it('preserves insufficient data rather than returning a passing score', () => {
    const result = reviewDraft({ ...draft, script: 'A short draft.' }, []);
    expect(result.withinScriptRepeatedFiveGramShare).toBeNull();
    expect(result.findings).toContain('short_draft_insufficient_for_repetition_metrics');
    expect(result.sources.status).toBe('missing_ledger');
    expect(result.manualReviewRequired).toBe(true);
  });

  it('keeps opening phrase evidence separate from actual video timing', () => {
    const result = reviewDraft(
      { ...draft, script: `Did you know? You won't believe this. ${passage}` },
      [],
    );
    expect(result.opening.phraseHints?.find((h) => h.kind === 'curiosity_phrase')?.count).toBe(1);
    expect(result.opening.phraseHints?.find((h) => h.kind === 'sensational_phrase')?.count).toBe(1);
    expect(result.opening.timingMeasured).toBe(false);
    expect(JSON.stringify(result)).not.toContain(passage);
  });

  it('counts source ledger entries without verifying the claims', () => {
    const result = reviewDraft(
      {
        ...draft,
        sources: [{ claim: 'Original claim', url: 'https://example.com/source' }],
      },
      [],
    );
    expect(result.sources.listedClaims).toBe(1);
    expect(result.sources.verifiedClaims).toBe(0);
    expect(result.sources.status).toBe('unverified_ledger');
    expect(JSON.stringify(result)).not.toContain('Original claim');
  });

  it('rejects invalid IDs, non-HTTPS sources and duplicate archive entries', () => {
    expect(() => reviewDraft({ ...draft, id: '../invalid' }, [])).toThrow();
    expect(() =>
      reviewDraft(
        { ...draft, sources: [{ claim: 'Test', url: 'http://example.com' }] },
        [],
      ),
    ).toThrow();
    const row = { id: 'duplicate', language: 'en', script: passage };
    expect(() => reviewDraft(draft, [row, row])).toThrow();
  });
});
