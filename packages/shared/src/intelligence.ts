import { z } from 'zod';

const Count = z.number().int().nonnegative();
const DateTime = z.iso.datetime();
const Measure = z.number().finite().nonnegative().nullable();
const Ratio = z.number().min(0).max(1).nullable();

export const NetworkEvidenceSchema = z.object({
  evidenceGroups: Count,
  suspectedGroups: z.array(
    z.object({
      members: z.array(z.string()).min(2),
      sharedTitleCount: Count,
      namePrefix: z.string().nullable(),
    }),
  ),
});
export const ClusterReportSchema = z.object({
  model: z.string(),
  createdAt: DateTime,
  threshold: z.number().gt(0).max(1),
  sampledChannels: Count,
  eligibleChannels: Count,
  clusters: z.array(
    z.object({
      id: z.string(),
      members: z.array(z.string()).min(1),
      languages: z.record(z.string(), Count),
      minimumSimilarity: z.number().min(-1).max(1).nullable(),
      networkEvidence: NetworkEvidenceSchema.optional(),
      channels: z.array(
        z.object({
          id: z.string(),
          name: z.string().nullable().optional(),
          language: z.string().optional(),
          sampleTitles: z.array(z.string()).optional(),
        }),
      ),
    }),
  ),
});
export const ClassificationSummarySchema = z.object({
  cachedChannels: Count,
  categories: z.array(z.object({ name: z.string(), count: Count })),
  lastAnalyzedAt: DateTime.nullable(),
});

const WindowSchema = z.object({
  observedAt: DateTime.nullable(),
  sampledChannels: Count.nullable(),
  reviewCoverage: Ratio,
  medianChannelViewsPerDay: Measure,
});
export const ResearchRowSchema = z.object({
  niche: z.string(),
  name: z.string(),
  language: z.enum(['en', 'es', 'pt', 'de', 'tr']),
  score: z.number().min(0).max(100).nullable(),
  blockers: z.array(z.string()),
  weekly: WindowSchema.nullable(),
  yearly: WindowSchema.nullable(),
});
export const ResearchReportSchema = z.object({
  createdAt: DateTime,
  version: z.literal('research-priority-v1'),
  provisional: z.literal(true),
  evidenceMode: z.enum(['manual', 'manual plus uncalibrated title decisions']),
  rows: z.array(ResearchRowSchema),
});
export type ResearchRow = z.infer<typeof ResearchRowSchema>;

function slot<T extends z.ZodType>(schema: T) {
  return z.discriminatedUnion('status', [
    z.object({ status: z.literal('ready'), data: schema }),
    z.object({ status: z.enum(['missing', 'invalid', 'too_large']) }),
  ]);
}

export const IntelligenceDashboardSchema = z.object({
  classifications: slot(ClassificationSummarySchema),
  clusters: slot(ClusterReportSchema),
  manual: slot(ResearchReportSchema),
  local: slot(ResearchReportSchema),
});
export type IntelligenceDashboardData = z.infer<typeof IntelligenceDashboardSchema>;

export const LocalJobKindSchema = z.enum([
  'pipeline',
  'classify',
  'cluster',
  'draft',
  'score',
  'probe',
  'review',
]);
export type LocalJobKind = z.infer<typeof LocalJobKindSchema>;
export const LocalJobRequestSchema = z.strictObject({ kind: LocalJobKindSchema });
export const LocalJobStepSchema = z.enum([
  'inputs',
  'classify',
  'cluster',
  'prepare',
  'draft',
  'score',
  'probe',
  'review',
]);
export type LocalJobStep = z.infer<typeof LocalJobStepSchema>;
export const LocalJobSchema = z.object({
  id: z.string(),
  kind: LocalJobKindSchema,
  state: z.enum(['running', 'cancelling', 'succeeded', 'failed', 'cancelled']),
  steps: z.array(LocalJobStepSchema),
  completedSteps: Count,
  currentStep: LocalJobStepSchema.nullable(),
  startedAt: DateTime,
  endedAt: DateTime.nullable(),
  log: z.array(z.string()),
  error: z.string().nullable(),
});
export type LocalJob = z.infer<typeof LocalJobSchema>;
export const ScheduleRequestSchema = z.strictObject({ enabled: z.boolean() });
export const ScheduleStatusSchema = z.object({
  enabled: z.boolean(),
  intervalMinutes: z.number().int().positive(),
  nextRunAt: DateTime.nullable(),
  lastScheduledJobId: z.string().nullable(),
});
export type ScheduleStatus = z.infer<typeof ScheduleStatusSchema>;
export const LocalJobStatusSchema = z.object({
  enabled: z.boolean(),
  job: LocalJobSchema.nullable(),
  schedule: ScheduleStatusSchema.nullable().optional(),
});

const EditQueriesSchema = z.object({
  en: z.array(z.string().trim().min(1).max(100)).max(2),
  es: z.array(z.string().trim().min(1).max(100)).max(2),
  pt: z.array(z.string().trim().min(1).max(100)).max(2),
  de: z.array(z.string().trim().min(1).max(100)).max(2),
  tr: z.array(z.string().trim().min(1).max(100)).max(2),
});
export type EditQueries = z.infer<typeof EditQueriesSchema>;
export const MarketPlanEditSchema = z.strictObject({
  revision: z.string().regex(/^[0-9a-f]{64}$/),
  niche: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(120),
  queries: EditQueriesSchema,
});
export type MarketPlanEdit = z.infer<typeof MarketPlanEditSchema>;
export const MarketPlanViewSchema = z.object({
  revision: z.string(),
  entries: z.array(
    z.object({
      niche: z.string(),
      name: z.string(),
      queries: z.record(z.string(), z.array(z.string())),
      suggestion: z
        .object({
          name: z.string(),
          queries: EditQueriesSchema,
          promptVersion: z.string(),
        })
        .nullable(),
    }),
  ),
});
export type MarketPlanView = z.infer<typeof MarketPlanViewSchema>;
