import type { MarketDraft } from './local-intelligence.js';

// Detect clear encoding damage, not legitimate accented letters by themselves.
const BROKEN_TEXT = /\uFFFD|[ÃÂ][\u0080-\u00bf]|[ÄÅ][\u0080-\u00bf]|Ã[€-™]/u;

const normalizeQuery = (query: string) => query.normalize('NFKC').trim().toLowerCase();

export function deduplicateQueries(queries: string[]): string[] {
  const seen = new Set<string>();
  return queries.filter((query) => {
    const key = normalizeQuery(query);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function queryQualityIssues(draft: MarketDraft): string[] {
  const issues: string[] = [];
  const primary = new Map<string, string>();
  for (const [language, queries] of Object.entries(draft.sorgular)) {
    const normalized = queries.map(normalizeQuery);
    if (new Set(normalized).size !== normalized.length) issues.push(`${language}:duplicate_query`);
    if (queries.some((query) => BROKEN_TEXT.test(query))) issues.push(`${language}:encoding`);
    const first = normalized[0];
    if (first && first.split(/\s+/).length >= 3) {
      const previous = primary.get(first);
      if (previous) issues.push(`${language}:same_primary_as_${previous}`);
      primary.set(first, language);
    }
  }
  return issues;
}
