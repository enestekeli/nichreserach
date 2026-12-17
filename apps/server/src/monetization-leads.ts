import { z } from 'zod';

const httpsUrl = z.url().refine((value) => new URL(value).protocol === 'https:');
const leadSchema = z.object({
  url: httpsUrl,
  title: z.string().trim().min(1).max(1000),
  discoveredAt: z.iso.datetime(),
  indexedAt: z.iso.datetime().nullable(),
  source: z.enum(['gdelt', 'curated']),
  language: z.string().max(80).nullable(),
});
export type CaseLead = z.infer<typeof leadSchema>;

function canonicalUrl(value: string): string {
  const url = new URL(value);
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || ['fbclid', 'gclid'].includes(key)) {
      url.searchParams.delete(key);
    }
  }
  return url.toString();
}

export function parseCaseLeads(input: unknown, now: number) {
  const leads = new Map<string, CaseLead>();
  let invalidRows = 0;
  let duplicateRows = 0;
  if (!Array.isArray(input)) return { leads: [], invalidRows: 1, duplicateRows };
  for (const row of input) {
    const parsed = leadSchema.safeParse(row);
    if (
      !parsed.success ||
      Date.parse(parsed.data.discoveredAt) > now ||
      (parsed.data.indexedAt !== null && Date.parse(parsed.data.indexedAt) > now)
    ) {
      invalidRows += 1;
      continue;
    }
    const lead = { ...parsed.data, url: canonicalUrl(parsed.data.url) };
    const existing = leads.get(lead.url);
    if (existing) {
      duplicateRows += 1;
      if (Date.parse(existing.discoveredAt) <= Date.parse(lead.discoveredAt)) continue;
    }
    leads.set(lead.url, lead);
  }
  return { leads: [...leads.values()], invalidRows, duplicateRows };
}

const articleSchema = z.object({
  url: z.string(),
  title: z.string(),
  seendate: z.string().optional(),
  language: z.string().optional(),
});

function indexedDate(value: string | undefined): string | null {
  if (!value || !/^\d{8}T\d{6}Z$/.test(value)) return null;
  const iso = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}Z`;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  return new Date(at).toISOString().replace('.000Z', 'Z') === iso ? iso : null;
}

export function parseGdeltArticles(input: unknown, now: number) {
  const envelope = z.object({ articles: z.array(z.unknown()) }).safeParse(input);
  if (!envelope.success) throw new Error('Unexpected GDELT article response');
  const rows: CaseLead[] = [];
  let invalidArticles = 0;
  for (const item of envelope.data.articles) {
    const parsed = articleSchema.safeParse(item);
    if (!parsed.success) {
      invalidArticles += 1;
      continue;
    }
    rows.push({
      url: parsed.data.url,
      title: parsed.data.title,
      indexedAt: indexedDate(parsed.data.seendate),
      discoveredAt: new Date(now).toISOString(),
      source: 'gdelt',
      language: parsed.data.language ?? null,
    });
  }
  const result = parseCaseLeads(rows, now);
  return { ...result, invalidRows: result.invalidRows + invalidArticles };
}

export function pendingCaseLeads(
  leads: readonly CaseLead[],
  reviewedUrls: ReadonlySet<string>,
  limit = 50,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 250) {
    throw new Error('Review limit must be between 1 and 250');
  }
  const reviewed = new Set([...reviewedUrls].map(canonicalUrl));
  const pending = leads
    .filter((lead) => !reviewed.has(lead.url))
    .sort(
      (a, b) =>
        Date.parse(b.indexedAt ?? b.discoveredAt) - Date.parse(a.indexedAt ?? a.discoveredAt) ||
        a.url.localeCompare(b.url),
    );
  return {
    pendingCount: pending.length,
    items: pending.slice(0, limit),
    caveat: 'Unverified source leads. Article index dates are not enforcement event dates.',
  };
}
