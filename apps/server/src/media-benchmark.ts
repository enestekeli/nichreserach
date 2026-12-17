import { z } from 'zod';
import { frames, thumbnails } from './media-review.js';
import { compareVideoFrames } from './video-frame-research.js';
import { hammingDistance } from './visual-fingerprint.js';

const labelSchema = z.object({
  leftVideoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  rightVideoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  modality: z.enum(['thumbnail', 'frames']),
  label: z.enum(['similar', 'different', 'uncertain']),
  reviewedAt: z.iso.datetime(),
  evidenceUrl: z.url().refine((value) => new URL(value).protocol === 'https:'),
});
type Label = z.infer<typeof labelSchema>;

function pairKey(left: string, right: string) {
  return JSON.stringify([left, right].sort());
}

function metrics(labels: readonly Label[], predict: (label: Label) => boolean | null) {
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  let missing = 0;
  let uncertain = 0;
  for (const label of labels) {
    if (label.label === 'uncertain') {
      uncertain += 1;
      continue;
    }
    const prediction = predict(label);
    if (prediction === null) {
      missing += 1;
      continue;
    }
    const positive = label.label === 'similar';
    if (prediction && positive) tp += 1;
    else if (prediction) fp += 1;
    else if (positive) fn += 1;
    else tn += 1;
  }
  const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
  return {
    tp,
    tn,
    fp,
    fn,
    missing,
    uncertain,
    evaluated: tp + tn + fp + fn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    falsePositiveRate: ratio(fp, fp + tn),
    falseNegativeRate: ratio(fn, fn + tp),
  };
}

/** Evaluate visual similarity, not copyright infringement or monetization eligibility. */
export function benchmarkMedia(
  input: { labels: unknown; thumbnails: unknown; frames: unknown },
  now: number,
) {
  const labels = z.array(labelSchema).max(20_000).parse(input.labels);
  const thumb = input.thumbnails === null ? null : thumbnails.parse(input.thumbnails);
  const frame = input.frames === null ? null : frames.parse(input.frames);
  const seen = new Set<string>();
  for (const label of labels) {
    if (label.leftVideoId === label.rightVideoId || Date.parse(label.reviewedAt) > now) {
      throw new Error('Invalid benchmark label');
    }
    const key = JSON.stringify([label.modality, pairKey(label.leftVideoId, label.rightVideoId)]);
    if (seen.has(key)) throw new Error('Duplicate benchmark pair');
    seen.add(key);
  }
  const imageRows = thumb?.fingerprints ?? [];
  if (new Set(imageRows.map((row) => row.videoId)).size !== imageRows.length) {
    throw new Error('Duplicate thumbnail video identity');
  }
  const images = new Map(imageRows.map((row) => [row.videoId, row]));
  const pairs = compareVideoFrames(frame?.videos ?? []).betweenVideos;
  const videoPairs = new Map(
    pairs.map((pair) => [pairKey(pair.leftVideoId, pair.rightVideoId), pair]),
  );
  const thumbLabels = labels.filter((label) => label.modality === 'thumbnail');
  const frameLabels = labels.filter((label) => label.modality === 'frames');
  const thresholds = [0, 3, 6, 10].map((threshold) => ({
    threshold,
    ...metrics(thumbLabels, (label) => {
      const a = images.get(label.leftVideoId);
      const b = images.get(label.rightVideoId);
      if (!a || !b) return null;
      return (
        a.sha256 === b.sha256 || hammingDistance(a.differenceHash, b.differenceHash) <= threshold
      );
    }),
  }));
  const frameMetrics = metrics(frameLabels, (label) => {
    const pair = videoPairs.get(pairKey(label.leftVideoId, label.rightVideoId));
    return pair?.enoughCoverage ? pair.reviewCandidate : null;
  });
  return {
    schema: 'hype-radar.media-benchmark.v1',
    labels: labels.length,
    thumbnailThresholds: thresholds,
    frames: frameMetrics,
    calibrated: false as const,
    caveats: [
      'Human-supplied visual similarity labels, not policy outcomes.',
      'Missing and uncertain pairs are not treated as negatives.',
      'Thresholds are exploratory; select on development data and evaluate on separate held-out data.',
      'Repeated channels and shared assets may make label pairs dependent.',
    ],
  };
}
