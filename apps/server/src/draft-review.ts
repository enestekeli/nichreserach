import { z } from 'zod';
import { hookPhraseHints } from './case-script-research.js';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const text = z.string().trim().min(1).max(120_000);
const draftSchema = z.object({
  id,
  title: z.string().trim().min(1).max(300),
  language: z.enum(['en', 'es', 'pt', 'de', 'tr']),
  script: text,
  sources: z
    .array(
      z.object({
        claim: z.string().trim().min(1).max(1000),
        url: z.url().refine((value) => new URL(value).protocol === 'https:'),
      }),
    )
    .max(200),
});
const archiveSchema = z
  .array(z.object({ id, language: draftSchema.shape.language, script: text }))
  .max(50);

function tokens(value: string) {
  return (
    value
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function shingles(words: readonly string[]) {
  const result = new Set<string>();
  for (let i = 0; i + 5 <= words.length; i++) {
    result.add(words.slice(i, i + 5).join(' '));
  }
  return result;
}

function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  let shared = 0;
  for (const item of a) {
    if (b.has(item)) shared += 1;
  }
  return shared;
}

/** Local authoring review; measurements do not establish truth, ownership or YPP status. */
export function reviewDraft(input: unknown, archiveInput: unknown) {
  const draft = draftSchema.parse(input);
  const archive = archiveSchema.parse(archiveInput);
  const ids = new Set<string>();
  for (const row of archive) {
    if (ids.has(row.id)) throw new Error('Duplicate archive ID');
    ids.add(row.id);
  }
  const words = tokens(draft.script);
  const grams = shingles(words);
  const eligible = words.length >= 100;
  const opening = words.slice(0, 100);
  const rawTokens = [...draft.script.matchAll(/[\p{L}\p{N}]+/gu)];
  const lastOpeningToken = rawTokens[99];
  const openingText = lastOpeningToken
    ? draft.script.slice(0, lastOpeningToken.index + lastOpeningToken[0].length)
    : draft.script;
  const titleTerms = new Set(tokens(draft.title).filter((word) => word.length >= 4));
  const openingTerms = new Set(opening);
  const titleMatches = overlap(titleTerms, openingTerms);
  const paragraphs = draft.script.split(/\n\s*\n/u).map(tokens);
  const paragraphGroups = new Map<string, number[]>();
  for (let i = 0; i < paragraphs.length; i++) {
    const paragraph = paragraphs[i] ?? [];
    if (paragraph.length < 20) continue;
    const key = paragraph.join(' ');
    const locations = paragraphGroups.get(key) ?? [];
    locations.push(i + 1);
    paragraphGroups.set(key, locations);
  }
  const duplicateParagraphs = [...paragraphGroups.values()].filter((group) => group.length > 1);
  const comparisons = archive
    .filter((row) => row.id !== draft.id && row.language === draft.language)
    .map((row) => {
      const prior = tokens(row.script);
      const other = shingles(prior);
      const shared = overlap(grams, other);
      return {
        id: row.id,
        comparable: eligible && prior.length >= 100,
        sharedUniqueFiveGrams: shared,
        draftContainment: eligible && prior.length >= 100 ? shared / grams.size : null,
        archiveContainment: eligible && prior.length >= 100 ? shared / other.size : null,
      };
    })
    .sort((a, b) => (b.draftContainment ?? -1) - (a.draftContainment ?? -1));
  const findings = [];
  if (!eligible) findings.push('short_draft_insufficient_for_repetition_metrics');
  if (duplicateParagraphs.length) findings.push('identical_long_paragraphs_review');
  if (comparisons.some((row) => (row.draftContainment ?? 0) >= 0.3)) {
    findings.push('substantial_literal_archive_overlap_review');
  }
  if (!comparisons.some((row) => row.comparable)) findings.push('no_comparable_archive');
  if (!draft.sources.length) findings.push('source_ledger_empty');
  if (titleTerms.size && titleMatches === 0) findings.push('opening_title_term_overlap_absent');
  return {
    schema: 'hype-radar.draft-review.v1',
    draftId: draft.id,
    language: draft.language,
    wordCount: words.length,
    repeatedParagraphLocations: duplicateParagraphs,
    withinScriptRepeatedFiveGramShare:
      eligible && grams.size ? 1 - grams.size / (words.length - 4) : null,
    opening: {
      tokens: opening.length,
      titleTerms: titleTerms.size,
      matchedTitleTerms: titleMatches,
      titleTermOverlap: titleTerms.size ? titleMatches / titleTerms.size : null,
      phraseHints: hookPhraseHints(openingText, draft.language),
      timingMeasured: false as const,
    },
    sources: {
      listedClaims: draft.sources.length,
      uniqueUrls: new Set(draft.sources.map((source) => source.url)).size,
      verifiedClaims: 0,
      status: draft.sources.length ? 'unverified_ledger' : 'missing_ledger',
    },
    archive: {
      supplied: archive.length,
      excludedSelf: archive.filter((row) => row.id === draft.id).length,
      excludedDifferentLanguage: archive.filter(
        (row) => row.id !== draft.id && row.language !== draft.language,
      ).length,
      comparisons,
    },
    findings,
    manualReviewRequired: true as const,
    calibrated: false as const,
    policyComplianceVerified: false as const,
    caveats: [
      'Opening uses the first 100 lexical tokens, not spoken seconds.',
      'Literal overlap can reflect quotations, shared facts or common terminology.',
      'The 30% archive overlap threshold is an exploratory review trigger.',
      'Source URLs are not fetched or authenticated; claims and title payoff require human review.',
      'No cross-language or semantic comparison, retention prediction or policy verdict.',
      'Only author-provided or authorized scripts should be used; no raw script text is exported.',
    ],
  };
}
