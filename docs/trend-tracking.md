# Trend tracking — foundation

The existing channel cache keeps only the latest first-page upload snapshot.
The observation log is a scan funnel, not a complete longitudinal series.
Migration 0007 adds append-only channel/video history. Existing cache writes
record history in the same transaction, without extra YouTube requests.
Only normalized standard videos with known views are recorded; sampledVideos
is not the channel's lifetime upload count. Subscriber counts and views are
approximate. No historical values are fabricated or backfilled.

The pure growth helper measures actual deltas and elapsed time, rejects stale
or insufficient windows and counter decreases. It can be called for 24h, 72h
or 168h with explicit tolerances. It does not yet power the API or UI.

Next: persistent refresh queue, shared-governor scheduling, history read
repository, API endpoints and UI. Discovery deduplication means passive cache
writes alone will not guarantee periodic observations. Do not assume active
tracking is implemented. Before merging, run pnpm verify and test migration on
a copy of an existing database. This change does not introduce extra requests.

## Phase 1B

Set HYPE_TRACKING_ENABLED=1 to enable the worker (off by default).
HYPE_TRACKING_AUTO_ENROLL=1 enrolls non-discarded channel-mode matches at 24h
intervals; otherwise enroll via PUT /api/tracking/:channelId with intervalHours.
GET /api/tracking lists jobs; DELETE disables them without deleting history.
GET /api/tracking/channels/:channelId and /api/tracking/videos/:videoId expose
30 days of observations and video growth. The worker runs one job per minute
only while discovery is idle and shares the existing request governor. Continuous
discovery can starve tracking; reserved scheduling windows are not implemented.
No channel cache verdict is changed by tracking. Missing/rounded observations
can limit growth accuracy. Tests and migration smoke checks must run before merge.
