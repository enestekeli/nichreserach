import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export type TranscriptState = 'pending' | 'running' | 'ready' | 'unavailable' | 'error';
export interface TranscriptJob {
  videoId: string;
  language: string;
  state: TranscriptState;
}
export interface TranscriptRecord extends TranscriptJob {
  updatedAt: number;
  source: string | null;
  segmentsJson: string | null;
  error: string | null;
}

export interface TranscriptSegment {
  startMs: number;
  endMs: number;
  text: string;
}

/** Separate local store: no migration, writes or maintenance on the radar database. */
export function openTranscriptStore(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.exec(`
    create table if not exists transcript_jobs (
      video_id text not null,
      language text not null,
      state text not null default 'pending',
      queued_at integer not null,
      updated_at integer not null,
      segments_json text,
      source text,
      error text,
      primary key (video_id, language)
    );
  `);
  const enqueue = db.prepare(
    `insert or ignore into transcript_jobs
       (video_id, language, queued_at, updated_at) values (?, ?, ?, ?)`,
  );
  const byVideo = db.prepare(
    `select video_id as videoId, language, state, updated_at as updatedAt,
            source, segments_json as segmentsJson, error
       from transcript_jobs where video_id = ? order by language`,
  );
  return {
    records(videoId: string): TranscriptRecord[] {
      return byVideo.all(videoId) as TranscriptRecord[];
    },
    enqueue(videoId: string, language: string) {
      const now = Date.now();
      return enqueue.run(videoId, language, now, now).changes;
    },
    claim() {
      return db
        .transaction(() => {
          if (db.prepare("select 1 from transcript_jobs where state = 'running' limit 1").get()) {
            throw new Error('A transcript job is already running. Check status before retrying.');
          }
          const job = db
            .prepare(
              `select video_id as videoId, language, state from transcript_jobs
             where state = 'pending' order by queued_at, video_id limit 1`,
            )
            .get() as TranscriptJob | undefined;
          if (job) {
            db.prepare(
              "update transcript_jobs set state = 'running', updated_at = ? where video_id = ? and language = ?",
            ).run(Date.now(), job.videoId, job.language);
          }
          return job;
        })
        .immediate();
    },
    finish(
      job: TranscriptJob,
      state: 'ready' | 'unavailable' | 'error',
      segments: TranscriptSegment[] | null,
      source: string,
      error: string | null = null,
    ) {
      db.prepare(
        `update transcript_jobs set state = ?, updated_at = ?, segments_json = ?, source = ?, error = ?
         where video_id = ? and language = ? and state = 'running'`,
      ).run(
        state,
        Date.now(),
        segments ? JSON.stringify(segments) : null,
        source,
        error,
        job.videoId,
        job.language,
      );
    },
    retry(videoId: string, language: string) {
      return db
        .prepare(
          `update transcript_jobs set state = 'pending', updated_at = ?, error = null
           where video_id = ? and language = ? and state in ('error', 'unavailable', 'running')`,
        )
        .run(Date.now(), videoId, language).changes;
    },
    status() {
      return db
        .prepare(
          `select video_id as videoId, language, state, updated_at as updatedAt, error
           from transcript_jobs order by queued_at, video_id`,
        )
        .all();
    },
    close() {
      db.close();
    },
  };
}
