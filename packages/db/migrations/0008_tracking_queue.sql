CREATE TABLE tracking_queue (
  channel_id TEXT PRIMARY KEY NOT NULL,
  interval_hours INTEGER NOT NULL CHECK (interval_hours BETWEEN 6 AND 720),
  next_due_at INTEGER NOT NULL,
  last_success_at INTEGER,
  failures INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  enabled INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX idx_tracking_due ON tracking_queue(enabled, next_due_at);
