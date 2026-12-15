import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export interface ResearchOwner {
  token: string;
  stage: string;
  pid: number;
  acquiredAt: number;
}

const limits = {
  public_request: { perHour: 40, spacingMs: 3000 },
  external_job: { perHour: 6, spacingMs: 10_000 },
} as const;
export type ResearchBudget = keyof typeof limits;

/** Local persistent admission gate. No time-based takeover of a potentially live process. */
export function openResearchGate(path: string, now = Date.now) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.exec(`
    create table if not exists research_owner (
      singleton integer primary key check(singleton=1),
      token text not null,
      stage text not null,
      pid integer not null,
      acquired_at integer not null
    );
    create table if not exists research_admissions (
      id integer primary key,
      kind text not null,
      admitted_at integer not null
    );
    create index if not exists research_admission_time
      on research_admissions(kind, admitted_at);
  `);
  const owner = () =>
    (db.prepare('select token, stage, pid, acquired_at as acquiredAt from research_owner').get() as
      | ResearchOwner
      | undefined) ?? null;
  return {
    owner,
    acquire(stage: string, token: string = randomUUID()) {
      if (!/^[a-z-]{1,50}$/.test(stage)) throw new Error('Invalid research stage');
      if (!/^[a-f0-9-]{36}$/.test(token)) throw new Error('Invalid owner token');
      const result = db
        .prepare(
          'insert or ignore into research_owner(singleton,token,stage,pid,acquired_at) values(1,?,?,?,?)',
        )
        .run(token, stage, process.pid, now());
      return result.changes === 1 ? token : null;
    },
    release(token: string) {
      return db.prepare('delete from research_owner where token=?').run(token).changes === 1;
    },
    reserve(token: string, kind: ResearchBudget) {
      return db
        .transaction(() => {
          if (owner()?.token !== token) throw new Error('Research ownership lost');
          const rule = limits[kind];
          const at = now();
          const cutoff = at - 3_600_000;
          const row = db
            .prepare(
              `select count(*) as count, max(admitted_at) as last
               from research_admissions where kind=? and admitted_at>?`,
            )
            .get(kind, cutoff) as { count: number; last: number | null };
          if (row.count >= rule.perHour || (row.last !== null && at - row.last < rule.spacingMs)) {
            return false;
          }
          db.prepare('delete from research_admissions where admitted_at<=?').run(cutoff);
          db.prepare('insert into research_admissions(kind,admitted_at) values(?,?)').run(kind, at);
          return true;
        })
        .immediate();
    },
    close: () => db.close(),
  };
}
