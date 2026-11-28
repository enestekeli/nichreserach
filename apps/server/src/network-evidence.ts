import type { NetworkEvidenceSchema } from '@hype/shared';
import type { z } from 'zod';

type Channel = { id: string; name: string | null; titles: readonly string[] };
type Evidence = z.infer<typeof NetworkEvidenceSchema>;

function normalize(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function prefix(channel: Channel): string | null {
  const token = normalize(channel.name ?? '').split(' ')[0];
  if (
    !token ||
    token.length < 3 ||
    ['the', 'official', 'history', 'world', 'daily'].includes(token)
  ) {
    return null;
  }
  return token;
}

/** Conservative duplicate-title evidence, not proof of a shared owner. */
export function assessChannelNetwork(channels: readonly Channel[]): Evidence {
  const points = [...channels]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((channel) => ({
      id: channel.id,
      prefix: prefix(channel),
      titles: new Set(channel.titles.map(normalize).filter((title) => title.length >= 15)),
    }));
  type Point = (typeof points)[number];
  const groups: Point[][] = [];
  const shared = (a: Point, b: Point) =>
    [...a.titles].filter((title) => b.titles.has(title)).length;
  function matches(a: Point, b: Point): boolean {
    const count = shared(a, b);
    const samePrefix = a.prefix !== null && a.prefix === b.prefix;
    const denominator = Math.max(a.titles.size, b.titles.size);
    return denominator > 0 && count >= (samePrefix ? 2 : 3) && count / denominator >= 0.6;
  }
  for (const point of points) {
    const group = groups.find((members) => members.every((member) => matches(member, point)));
    if (group) group.push(point);
    else groups.push([point]);
  }
  const suspectedGroups = groups
    .filter((group) => group.length >= 2)
    .map((group) => {
      let minimum = Number.POSITIVE_INFINITY;
      for (const [index, left] of group.entries()) {
        for (const right of group.slice(index + 1))
          minimum = Math.min(minimum, shared(left, right));
      }
      const first = group[0]?.prefix ?? null;
      return {
        members: group.map((member) => member.id),
        sharedTitleCount: minimum,
        namePrefix: group.every((member) => member.prefix === first) ? first : null,
      };
    });
  return { evidenceGroups: groups.length, suspectedGroups };
}
