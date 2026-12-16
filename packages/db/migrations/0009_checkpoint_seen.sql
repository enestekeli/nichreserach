CREATE TABLE `checkpoint_seen` (
  `run_id` text NOT NULL REFERENCES `runs`(`run_id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `video_id` text NOT NULL,
  PRIMARY KEY (`run_id`, `position`)
);
