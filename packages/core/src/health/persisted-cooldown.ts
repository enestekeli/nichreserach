import { type ThrottleCause, ThrottleCauseSchema } from '@hype/shared';
import { KV_COOLDOWN_UNTIL, type KvRepo } from '../ports/repos.js';

export interface PersistedCooldown {
  until: number;
  level: number;
  cause: ThrottleCause;
}

/** Both the crawler and tracking worker must interpret the same durable format. */
export async function readPersistedCooldown(kv: KvRepo): Promise<PersistedCooldown | null> {
  const raw = await kv.get(KV_COOLDOWN_UNTIL);
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  const record =
    typeof parsed === 'number' ? { until: parsed, level: 1, cause: 'login_required' } : parsed;
  if (!record || typeof record !== 'object' || !('until' in record)) {
    throw new Error('Invalid persisted cooldown');
  }
  if (typeof record.until !== 'number' || !Number.isSafeInteger(record.until) || record.until < 0) {
    throw new Error('Invalid persisted cooldown deadline');
  }
  const level = 'level' in record ? record.level : 1;
  const cause = ThrottleCauseSchema.safeParse('cause' in record ? record.cause : undefined);
  return {
    until: record.until,
    level: typeof level === 'number' && Number.isSafeInteger(level) && level >= 1 ? level : 1,
    cause: cause.success ? cause.data : 'login_required',
  };
}
