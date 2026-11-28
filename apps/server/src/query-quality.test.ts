import { describe, expect, it } from 'vitest';
import { assessChannelNetwork } from './network-evidence.js';
import { queryQualityIssues } from './query-quality.js';

const titles = [
  'MY HOUSE IS FULL OF HUNGRY WORM... Hidden Cameras',
  'HIDING IN CLOSETS FROM BLUEY AT 3:00 A.M.',
  'I FOUND RUMI UNCONSCIOUS',
];

describe('duplicate-content evidence', () => {
  it('groups matching branded channels without treating names as language evidence', () => {
    const result = assessChannelNetwork([
      { id: 'a', name: 'BRN Malay', titles },
      { id: 'b', name: 'BRN German', titles: [titles[1] ?? '', titles[0] ?? '', 'Another scare'] },
      { id: 'c', name: 'Other documentary', titles: ['Prehistoric life documentary'] },
    ]);
    expect(result.evidenceGroups).toBe(2);
    expect(result.suspectedGroups).toEqual([
      { members: ['a', 'b'], sharedTitleCount: 2, namePrefix: 'brn' },
    ]);
  });

  it('does not group on branding or a single copied title alone', () => {
    expect(
      assessChannelNetwork([
        { id: 'a', name: 'BRN Malay', titles },
        { id: 'b', name: 'BRN German', titles: [titles[0] ?? '', 'Unrelated topics entirely'] },
      ]).suspectedGroups,
    ).toEqual([]);
  });

  it('keeps all original channel ids and handles empty evidence', () => {
    expect(
      assessChannelNetwork([
        { id: 'a', name: 'BRN Malay', titles: [] },
        { id: 'b', name: 'BRN German', titles: [] },
      ]),
    ).toEqual({ evidenceGroups: 2, suspectedGroups: [] });
  });
});

describe('query output quality gates', () => {
  const draft = {
    ad: 'Biblical mysteries',
    sorgular: {
      en: ['biblical mysteries explained'],
      es: ['misterios bíblicos explicados'],
      pt: ['mistérios bíblicos explicados'],
      de: ['biblische Geheimnisse erklärt'],
      tr: ['İncil gizemleri açıklaması'],
    },
  };

  it('accepts correct accents and equivalent native queries', () => {
    expect(queryQualityIssues(draft)).toEqual([]);
  });

  it('flags repeated queries and obvious encoding corruption', () => {
    expect(
      queryQualityIssues({
        ...draft,
        sorgular: { ...draft.sorgular, es: ['cÃ¡maras ocultas', 'cÃ¡maras ocultas'] },
      }),
    ).toEqual(['es:duplicate_query', 'es:encoding']);
  });

  it('flags a copied English primary query across target languages', () => {
    expect(
      queryQualityIssues({
        ...draft,
        sorgular: { ...draft.sorgular, tr: ['biblical mysteries explained'] },
      }),
    ).toContain('tr:same_primary_as_en');
  });
});
