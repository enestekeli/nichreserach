import { createHash } from 'node:crypto';

export const EMBEDDING_MODEL = 'bge-m3:latest';
export const EMBEDDING_VERSION = 'titles-v1';
export const DEFAULT_SIMILARITY = 0.78;

export interface ChannelVector {
  id: string;
  language: string;
  vector: readonly number[];
}

export interface NicheCluster {
  id: string;
  members: string[];
  languages: Record<string, number>;
  minimumSimilarity: number | null;
}

export function embeddingKey(text: string, digest: string): string {
  return createHash('sha256')
    .update(JSON.stringify([EMBEDDING_VERSION, digest, text]))
    .digest('hex');
}

export function unitVector(vector: readonly number[]): Float64Array {
  if (vector.length === 0 || vector.some((value) => !Number.isFinite(value))) {
    throw new Error('Invalid vector');
  }
  const norm = Math.hypot(...vector);
  if (norm === 0 || !Number.isFinite(norm)) throw new Error('Invalid vector norm');
  return Float64Array.from(vector, (value) => value / norm);
}

function dot(a: Float64Array, b: Float64Array): number {
  if (a.length !== b.length) throw new Error('Embedding dimension mismatch');
  let score = 0;
  for (let i = 0; i < a.length; i += 1) {
    score += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return Math.max(-1, Math.min(1, score));
}

/** Deterministic greedy complete-link grouping. No transitive similarity chaining. */
export function clusterChannels(
  channels: readonly ChannelVector[],
  threshold = DEFAULT_SIMILARITY,
): NicheCluster[] {
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
    throw new Error('Invalid similarity threshold');
  }
  const points = [...channels]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((channel) => ({ ...channel, unit: unitVector(channel.vector) }));
  if (new Set(points.map((point) => point.id)).size !== points.length) {
    throw new Error('Duplicate channel');
  }
  const dimension = points[0]?.unit.length;
  if (points.some((point) => point.unit.length !== dimension)) {
    throw new Error('Embedding dimension mismatch');
  }
  const groups: { members: typeof points; minimum: number | null }[] = [];
  for (const point of points) {
    let best: (typeof groups)[number] | undefined;
    let bestScore = -1;
    for (const group of groups) {
      let minimum = 1;
      for (const member of group.members) {
        minimum = Math.min(minimum, dot(member.unit, point.unit));
        if (minimum < threshold) break;
      }
      if (minimum >= threshold && minimum > bestScore) {
        best = group;
        bestScore = minimum;
      }
    }
    if (!best) {
      groups.push({ members: [point], minimum: null });
    } else {
      best.members.push(point);
      best.minimum = Math.min(best.minimum ?? 1, bestScore);
    }
  }
  return groups.map((group) => {
    const members = group.members.map((member) => member.id);
    const counts = new Map<string, number>();
    for (const member of group.members) {
      counts.set(member.language, (counts.get(member.language) ?? 0) + 1);
    }
    return {
      id: createHash('sha256').update(JSON.stringify(members)).digest('hex').slice(0, 16),
      members,
      languages: Object.fromEntries(counts),
      minimumSimilarity: group.minimum,
    };
  });
}
