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

## Phase 1C — automatic tracking

Windows launcher enables tracking and auto-enrollment. The watcher reserves a 15 minute idle window before discovery, and automatic discovery runs use a 1000 request budget. Manual scan configuration is unchanged. Tracking attempts one job per 10 seconds, never overlaps discovery intentionally, and respects cooldown and the shared governor. New jobs are assigned 6/12/24/72 hour intervals by bounded initial rank (young/small channels first, then captured peak views); existing schedules are preserved. Intervals are targets, not guarantees; actual coverage depends on request budgets and successful refreshes. Successful tracking refreshes the latest channel cache without changing country, joined date or verdict, and retains append-only observations. Research export includes observed 24h/7d growth when available and calculates age-based metrics at the actual snapshot time. GET /api/tracking exposes coverage counts.

## P11 — tracking pressure and bounded idle windows

The scheduler prefers due 6/12/24-hour jobs over slower jobs, but jobs at least
24 hours overdue are served oldest first. This is scheduling preference, not
a refresh guarantee. New automatic enrollment avoids redundant inserts;
existing manual intervals and disabled rows are preserved. Health exposes
eligible queue pressure (blocked channels excluded). The watcher adds at
most five minutes to its configured idle window when at least 20 priority
jobs or 20 jobs overdue by a day are waiting, without increasing request
caps or bypassing cooldown. A busy tracking job after the window causes
normal polling rather than a second full idle window. No schema migration.

Daily momentum compares two adjacent, non-overlapping 18–30 hour observed
windows, with a latest observation no older than six hours. Conflicting
timestamps and intermediate counter decreases invalidate the signal.
Breakout candidates require a prior rate of at least 100 views/day, a
twofold rate increase and at least 1000 additional views/day. These
initial thresholds are heuristic, not calibrated predictions; very low
baselines are separate. No additional network requests.
