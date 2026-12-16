import { CrawlConfigSchema, RawVideoCardSchema } from '@hype/shared';
import { z } from 'zod';

const count = z.number().int().nonnegative();
const id = z.string().min(1);
const nullableId = id.nullable();

const frontierEntry = z.object({
  videoId: id,
  depth: count,
  vpd: z.number().finite().nonnegative().nullable(),
  parentVideoId: nullableId,
  addedSeq: count,
  seedKey: id.optional(),
  seedVideoId: nullableId.optional(),
  seedQuery: z.string().nullable().optional(),
  topicMisses: count.optional(),
});

const expansion = z
  .object({
    node: frontierEntry.required({
      seedKey: true,
      seedVideoId: true,
      seedQuery: true,
      topicMisses: true,
    }),
    cards: z.array(RawVideoCardSchema),
    nextIndex: count,
    explorable: z.array(z.object({ card: RawVideoCardSchema, topicMisses: count })),
  })
  .refine((value) => value.nextIndex <= value.cards.length);

const seed = z
  .object({
    cards: z.array(RawVideoCardSchema),
    query: z.string().nullable(),
    ordered: z.array(RawVideoCardSchema).nullable(),
    nextIndex: count,
  })
  .refine((value) => value.nextIndex <= (value.ordered?.length ?? 0));

/** Validate every field consumed by restore, including legacy optional fields. */
export const CheckpointSchema = z.object({
  runId: id,
  config: CrawlConfigSchema,
  frontier: z.array(frontierEntry),
  budgets: z
    .object({
      videosScanned: count,
      channelFetches: count,
      requestsTotal: count,
      requestsClassA: count,
      requestsClassB: count,
    })
    .refine((value) => value.requestsTotal === value.requestsClassA + value.requestsClassB),
  sessionSeen: z.array(id),
  currentSeedId: nullableId,
  currentDepth: count,
  evaluatedChannels: z.array(id).optional(),
  seedScans: z.record(z.string(), count).optional(),
  queryWork: z
    .array(z.tuple([z.string(), z.object({ searches: count, budgetRequests: count })]))
    .optional(),
  seededQueries: z.array(z.string()).optional(),
  nextSeedIndex: count.optional(),
  expansionsSinceSeed: count.optional(),
  pendingExpansion: expansion.nullable().optional(),
  pendingSeed: seed.nullable().optional(),
});
