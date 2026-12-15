import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export const RESEARCH_JOB_KINDS = ['scripts', 'semantic', 'media-review', 'benchmark'] as const;
export type ResearchJobKind = (typeof RESEARCH_JOB_KINDS)[number];
export type ResearchJobState = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface ResearchJob {
  id: string;
  kind: ResearchJobKind;
  state: ResearchJobState;
  dependsOn: string | null;
  attempts: number;
  dueAt: number;
  createdAt: number;
  updatedAt: number;
  token: string | null;
  error: string | null;
}

const columns = `id, kind, state, depends_on as dependsOn, attempts, due_at as dueAt,
  created_at as createdAt, updated_at as updatedAt, token, error`;
const MAX_ATTEMPTS = 3;

export interface ResearchClaimWorker {
  pid: number;
  host: string;
}

export function openResearchQueue(path: string, now = Date.now) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  db.exec(`
    create table if not exists research_jobs (
      id text primary key,
      kind text not null check(kind in ('scripts','semantic','media-review','benchmark')),
      state text not null check(state in ('pending','running','succeeded','failed','cancelled')),
      depends_on text references research_jobs(id),
      attempts integer not null default 0,
      due_at integer not null,
      created_at integer not null,
      updated_at integer not null,
      token text,
      error text
    );
    create table if not exists research_claim_workers (
      job_id text primary key references research_jobs(id),
      token text not null,
      pid integer not null,
      host text not null
    );
    create unique index if not exists research_single_running
      on research_jobs(state) where state = 'running';
    create unique index if not exists research_active_kind
      on research_jobs(kind) where state in ('pending','running');
    create index if not exists research_due on research_jobs(state, due_at);
  `);
  const get = (id: string) =>
    db.prepare(`select ${columns} from research_jobs where id = ?`).get(id) as
      | ResearchJob
      | undefined;
  function enqueue(kinds: readonly ResearchJobKind[]) {
    if (!kinds.length || new Set(kinds).size !== kinds.length) {
      throw new Error('Invalid job sequence');
    }
    return db
      .transaction(() => {
        const ids: string[] = [];
        const at = now();
        const insert = db.prepare(
          `insert into research_jobs(id,kind,state,depends_on,due_at,created_at,updated_at)
           values (?,?,'pending',?,?,?,?)`,
        );
        for (const kind of kinds) {
          if (!RESEARCH_JOB_KINDS.includes(kind)) throw new Error('Unknown research job');
          const id = randomUUID();
          insert.run(id, kind, ids.at(-1) ?? null, at, at, at);
          ids.push(id);
        }
        return ids;
      })
      .immediate();
  }

  return {
    enqueue,
    get,
    hasRunnable(kinds: readonly ResearchJobKind[] = RESEARCH_JOB_KINDS) {
      return Boolean(
        db
          .prepare(
            `select 1 from research_jobs
           where state='pending' and due_at<=?
             and kind in (select value from json_each(?))
             and (depends_on is null or depends_on in
               (select id from research_jobs where state='succeeded'))
           limit 1`,
          )
          .get(now(), JSON.stringify(kinds)),
      );
    },
    runningClaim() {
      const job = db.prepare(`select ${columns} from research_jobs where state='running'`).get() as
        | ResearchJob
        | undefined;
      if (!job?.token) return null;
      const worker = db
        .prepare('select pid, host from research_claim_workers where job_id=? and token=?')
        .get(job.id, job.token) as ResearchClaimWorker | undefined;
      return { job, worker: worker ?? null };
    },
    claim(
      worker?: ResearchClaimWorker,
      kinds: readonly ResearchJobKind[] = RESEARCH_JOB_KINDS,
    ): ResearchJob | null {
      if (worker && (!Number.isSafeInteger(worker.pid) || worker.pid <= 0 || !worker.host.trim())) {
        throw new Error('Invalid worker identity');
      }
      return db
        .transaction(() => {
          if (db.prepare("select 1 from research_jobs where state = 'running'").get()) return null;
          const at = now();
          const job = db
            .prepare(
              `select ${columns} from research_jobs
               where state = 'pending' and due_at <= ?
                 and kind in (select value from json_each(?))
                 and (depends_on is null or depends_on in
                   (select id from research_jobs where state = 'succeeded'))
               order by due_at, rowid limit 1`,
            )
            .get(at, JSON.stringify(kinds)) as ResearchJob | undefined;
          if (!job) return null;
          db.prepare(
            `update research_jobs set state='running', attempts=attempts+1,
             token=?, updated_at=?, error=null where id=?`,
          ).run(randomUUID(), at, job.id);
          const claimed = get(job.id);
          if (worker && claimed?.token) {
            db.prepare(
              'insert or replace into research_claim_workers(job_id,token,pid,host) values(?,?,?,?)',
            ).run(job.id, claimed.token, worker.pid, worker.host);
          }
          return claimed ?? null;
        })
        .immediate();
    },
    finish(id: string, token: string, success: boolean, error = '') {
      return db
        .transaction(() => {
          const job = get(id);
          if (job?.state !== 'running' || job.token !== token) return false;
          const at = now();
          const retry = !success && job.attempts < MAX_ATTEMPTS;
          db.prepare(
            `update research_jobs set state=?, due_at=?, updated_at=?, token=null, error=?
             where id=?`,
          ).run(
            success ? 'succeeded' : retry ? 'pending' : 'failed',
            retry ? at + 60_000 * 2 ** (job.attempts - 1) : at,
            at,
            success ? null : error.slice(0, 500),
            id,
          );
          db.prepare('delete from research_claim_workers where job_id=?').run(id);
          return true;
        })
        .immediate();
    },
    // Only call after confirming that the original worker AND its child have stopped.
    recoverStopped(id: string, token: string) {
      return db
        .transaction(() => {
          const job = get(id);
          if (job?.state !== 'running' || job.token !== token) return false;
          const at = now();
          db.prepare(
            `update research_jobs set state=?, token=null, due_at=?, updated_at=?,
             error='interrupted worker; confirmed stopped' where id=?`,
          ).run(job.attempts < MAX_ATTEMPTS ? 'pending' : 'failed', at, at, id);
          db.prepare('delete from research_claim_workers where job_id=?').run(id);
          return true;
        })
        .immediate();
    },
    cancel(id: string) {
      return db
        .transaction(() => {
          const job = get(id);
          if (job?.state !== 'pending' && job?.state !== 'failed') return false;
          const at = now();
          db.prepare(
            "update research_jobs set state='cancelled', updated_at=?, error=null where id=?",
          ).run(at, id);
          db.prepare(
            `with recursive descendants(id) as (
               select id from research_jobs where depends_on=?
               union
               select j.id from research_jobs j join descendants d on j.depends_on=d.id
             )
             update research_jobs set state='cancelled', updated_at=?,
               error='prerequisite cancelled'
             where id in (select id from descendants) and state='pending'`,
          ).run(id, at);
          return true;
        })
        .immediate();
    },
    retry(id: string) {
      return (
        db
          .prepare(
            `update research_jobs set state='pending', attempts=0, due_at=?, updated_at=?, error=null
           where id=? and state='failed' and not exists
             (select 1 from research_jobs active where active.kind=research_jobs.kind
              and active.state in ('pending','running'))`,
          )
          .run(now(), now(), id).changes === 1
      );
    },
    list() {
      return db
        .prepare(`select ${columns} from research_jobs order by rowid desc limit 200`)
        .all() as ResearchJob[];
    },
    close: () => db.close(),
  };
}
