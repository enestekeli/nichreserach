import { resolve } from 'node:path';
import { openResearchGate, type ResearchBudget } from '@hype/db';
import { monetizationDirectory } from './research-io.js';

export const researchGatePath = () => resolve(monetizationDirectory(), 'research-gate.db');

let releaseActive: (() => void) | null = null;
let claimToken: string | undefined;

export function bindResearchClaim(token: string) {
  if (releaseActive || claimToken) throw new Error('Research claim already bound');
  claimToken = token;
}

export function releaseActiveResearchStage() {
  releaseActive?.();
}

/** Hold the gate for the lifetime of a CLI stage, including external child processes. */
export function acquireResearchStage(stage: string) {
  const gate = openResearchGate(researchGatePath());
  const token = gate.acquire(stage, claimToken);
  if (!token) {
    const active = gate.owner();
    gate.close();
    throw new Error(
      `Research worker busy: ${active?.stage ?? 'unknown'} (pid ${active?.pid ?? '?'})`,
    );
  }
  const release = () => {
    process.off('exit', release);
    releaseActive = null;
    try {
      gate.release(token);
    } finally {
      gate.close();
    }
  };
  releaseActive = release;
  process.once('exit', release);
  return {
    reserve(kind: ResearchBudget) {
      if (!gate.reserve(token, kind))
        throw new Error(`Research admission budget exhausted: ${kind}`);
    },
  };
}
