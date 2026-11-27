CREATE TABLE channel_snapshots (
  channel_id TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  subs_approx INTEGER,
  sampled_videos INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX uq_channel_snapshot ON channel_snapshots(channel_id, observed_at);
--> statement-breakpoint
CREATE TABLE video_snapshots (
  video_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  views INTEGER NOT NULL,
  CONSTRAINT snapshot_views_sane CHECK (views >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX uq_video_snapshot ON video_snapshots(video_id, observed_at);
--> statement-breakpoint
CREATE INDEX idx_video_snapshot_channel ON video_snapshots(channel_id, observed_at);
