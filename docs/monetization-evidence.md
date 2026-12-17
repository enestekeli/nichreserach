# Monetization evidence v1

This module complements, rather than replaces, performance-based discovery. It does not certify YPP membership, ad revenue, ownership, originality or future policy compliance.

## Official policy references

- Channel monetization (inauthentic and reused content): https://support.google.com/youtube/answer/1311392
- Ads outside YPP: https://support.google.com/youtube/answer/2475463
- Synthetic content disclosure: https://support.google.com/youtube/answer/14328491
- Advertiser-friendly content: https://support.google.com/youtube/answer/6162278

References reviewed on 2026-12-15. A static reference list is not an automated policy-change monitor.

## Curated observations

Optionally place an array in the configured exports directory at `monetization/evidence.json`. Each record must contain the exact channel ID, observation timestamp, HTTPS source URL and one of:

- official_active / official_suspended: curated claim based on direct official evidence.
- creator_report_active / creator_report_suspended: dated creator report.
- membership_button / ads_seen: indirect observation, insufficient to infer ad revenue or current YPP status.

Example (synthetic, not real evidence):

```json
[
  {
    "channelId": "EXAMPLE_ONLY",
    "kind": "creator_report_suspended",
    "observedAt": "2026-12-14T12:00:00Z",
    "sourceUrl": "https://example.com/report"
  }
]
```

Sources require manual authentication. Direct reports older than 30 days or conflicting at the same timestamp yield unknown. The expiry interval is a provisional review policy, not a YouTube rule. No evidence means unknown, not low risk.

## Research export

Each channel includes monetization status, recent observations, and title repetition evidence. Similar title pairs use token-set Jaccard similarity of at least 0.8 on the newest 15 distinct long-form uploads (8+ minutes). At least four sampled uploads, three matched uploads and a matched share of at least 50% trigger a review flag. These are uncalibrated screening thresholds, not violations or probabilities.

No automated channel deletion or discovery suppression occurs. Recommendations require manual review of actual content, originality, rights, claims, disclosure and dated monetization evidence. Transcript, image, scene, policy-update monitoring and case-dataset collection are future work.

## Optional Unslop channel audits

Reference: https://github.com/udify-hq/unslop-channel (Apache-2.0).
The adapter is independently implemented; no upstream source is vendored.
See its `ROADMAP.md`, `src/checks/production.ts`, and `src/types.ts` for the
external calibration limitations, upload timestamp checks and report format.
Its reported calibration did not establish that a composite risk score predicts
demonetization. Upload bursts were more discriminating than several other signals.

Run the external CLI locally (review and pin the desired release before executing):

```powershell
npx unslop-channel check @yourchannel --format json --out audit.json
```

Place an array of wrappers in the configured exports directory at
`monetization/unslop-reports.json`. Each wrapper holds the original channel-check
report and the actual observation time in ISO 8601 format, for example:

```powershell
$report = Get-Content -Raw audit.json | ConvertFrom-Json
$record = @{ observedAt = [DateTimeOffset]::UtcNow.ToString("o"); report = $report }
ConvertTo-Json -InputObject @($record) -Depth 100 |
  Set-Content -Encoding utf8NoBOM exports/monetization/unslop-reports.json
```

The example replaces the audit file; preserve previous wrappers when adding
multiple channels. Run the export from the existing project workflow.
Reports match only exact UC channel IDs, and the newest dated report is used.
After 14 days an audit is stale. Missing transcripts, skipped checks and partial
reads cannot become a clean result. Uncalibrated high-severity findings are
downgraded to review; external calibration labels are not independently verified.
Even a no-flags observation only describes measured rules. Every recommendation
still requires manual review. No automatic third-party process or network call
is made in the research export. This preserves the fast discovery path.

## Candidate audit queue

`pnpm monetization:audit` is a read-only dry run: it lists up to 20 due
strong or promising research candidates, excludes own channels, invalid IDs
and duplicates, and skips fresh complete external audits. Priority does not
imply verified monetization or policy compliance.

For a live audit, first pause the main scanner to avoid competing YouTube
requests. Install and review the intended Unslop release separately; set
`HYPE_UNSLOP_CLI` to its local `dist/cli.js`. Then run:

```powershell
pnpm monetization:audit --run
```

Each invocation processes at most one channel, with at most 30 videos
requested from the external CLI, a two-second request pacing setting and
a ten-minute process timeout. Browser automation is disabled. Actual network
request counts depend on Unslop. The command does not install dependencies or
run a scheduler, and does not write to the crawler database. It saves attempted
channels in `exports/monetization/audit-attempts.json` before invoking Unslop.
A failed or incomplete attempt is not retried within 24 hours. Reports are
validated against the exact selected channel ID before being appended to the
existing report file. Unslop result exit codes 1 and 2 can represent findings,
not execution errors.

An exclusive directory lock prevents concurrent workers. If a process is
forcibly terminated and leaves `exports/monetization/audit-worker.lock`,
verify that no worker is running before manually removing the directory.
The existing discovery loop is deliberately unchanged; do not schedule the
worker concurrently with active scans until shared request budgeting is built.

## Historical case registry

The bundled seed file is `apps/server/data/monetization-cases.seed.json`.
Additional curated observations can be placed in
`exports/monetization/cases.json` as an array with the same schema. Each
record describes an event, not a channel's current state. Required fields:
`caseId`, `channelName`, `channelId` (exact UC ID or null),
`niche`, `event`, `eventDate` (YYYY-MM-DD), `sourceType`,
`sourceUrl` (HTTPS), and `reason` (use unknown if not reported).

Reuse a case ID for events in the same documented episode. A new episode
requires a distinct case ID. Source reports are retained separately and
exact duplicate source events are counted once. Unresolved channel IDs
must remain null: a display name is not a verified channel identity.
Same-day contradictory decisions and conflicting channel IDs produce an
unknown outcome. Appeal submission alone proves no outcome.

The initial three public case episodes are secondary-source reports,
not independently verified current monetization labels. Niche counts
describe only these collected cases; they are not population risk rates,
training labels, or grounds to suppress a niche. No control cohort is
available yet. Live collection, direct-source verification and channel
identity resolution are follow-up work.

## Source discovery and review queue

`pnpm monetization:leads` lists pending source links without network requests.
`pnpm monetization:leads --collect` requests at most 100 news results over
the previous 30 days from the GDELT DOC API, once per invocation.
Reference: https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/

The collector preserves a deduplicated local source inbox at
`exports/monetization/case-leads.json`. The six curated seed links are
date-stamped at day precision (midnight UTC), not exact discovery times.
GDELT index dates are not event dates. A source is not a case, nor does a
headline establish monetization status. No case is created automatically.
After fully reviewing a source, record supported events in `cases.json`
and add its URL to the JSON array `reviewed-lead-urls.json`.
Reviewers must also explicitly close irrelevant or unsubstantiated sources.
A partially reviewed article remains open, since it can contain many cases.

The collector is independent from the YouTube scanner, uses no API key,
has a 30-second request timeout, and does not retry an unsuccessful request.
It requires live validation; news coverage is incomplete and misses many
creator-only social posts. No scheduler or automatic article classifier
is included yet.

## Public monetization signals

The separate manual command accepts an exact UC channel ID and zero to three
explicit video IDs, not arbitrary URLs:

```powershell
pnpm monetization:signals UC_CHANNEL_ID VIDEO_ID_1 VIDEO_ID_2
```

Pause discovery and other YouTube collectors before running. The command
requests only the public channel page and up to three watch pages, with
a three-second pause between requests, no login cookies, no redirect following,
a 20-second request timeout and an 8 MiB page limit. It stops on the first
failed or unrecognized page and does not retry. Partial observations preserve
requested versus inspected video counts. Identity mismatches and unplayable
videos are never counted as observations. The command does not save raw HTML
or execute page scripts.

Output: `exports/monetization/public-signals.json`. Each dated observation
records recognized membership and Super Thanks renderers and nonempty player
ad metadata. These renderer names are provisional and may change or be
missing due to region, consent or UI differences. A false observation means
only that the specified structure was not detected; it never proves a feature
is disabled. Ad metadata is not evidence that an ad played or that the creator
was paid. Public-signal observations are stale after seven days. Current
monetization and ad revenue remain unknown in this module. Live validation
against real pages and owner-authorized ground truth is still required.

Reference for the historical extension approach:
https://github.com/fromhgbwithluv/is-youtube-channel-monetized-extension
The implementation is independent and does not copy the extension's binary
monetization heuristic. Official policy: https://support.google.com/youtube/answer/2475463

## Case-linked script and hook research

`pnpm monetization:scripts` builds a local report from the existing caption
store (`data/transcripts.db`) and curated case/video links. Add an array at
`exports/monetization/case-script-videos.json` with fields `caseId`,
`channelId`, `videoId`, `language`, `publishedDate` (YYYY-MM-DD),
`durationSec` (480–3600), `sourceUrl` (HTTPS), and `authorized` (boolean).
The case must already exist with the exact channel ID in the case registry.
A curator must verify the video's ownership and publication date at the
source; the importer validates matching IDs, not the external source itself.
Unresolved historical seed cases cannot be scheduled until identity resolution.

For authorized sources only, run:

```powershell
pnpm monetization:scripts --enqueue --authorized
pnpm script:transcripts run 3
pnpm monetization:scripts
```

The first command enqueues at most 30 new jobs; existing video/language
records are reused. The existing caption worker has a bounded batch, timeout
and delay. No change to the main discovery scanner. The output
`exports/monetization/case-script-research.json` contains provenance,
coverage, event-relative phase and timed hook metrics for 15/30/60/120 s.
Same-day and ambiguous episodes are not used for pre/post scheduling.
Cues that cross the window boundary are excluded from token counts.
The five-language literal phrase dictionary (en/es/pt/de/tr) is exploratory
and does not assess actual deception, policy compliance or retention.
No raw captions are exported by this report. Missing captions and unsupported
languages remain explicit gaps. Cross-language embeddings, matched control
cohorts, genuine hook performance tests and semantic classification are future
work; a historical comparison alone cannot establish causation.

## Local semantic comparison (V7.4)

With a locally installed Ollama service and BGE-M3 model:

```powershell
pnpm monetization:semantic 20
```

The command reads the same authorized case-video manifest and transcript
cache, excludes unresolved and boundary-day samples, and sends caption
windows only to the fixed loopback Ollama endpoint. It does not download
captions or invoke a remote LLM. The model must already be installed.
Default 20 video/language samples, hard cap 50; a run uses at most ten
windows per sample. The first 30 and 60 seconds are compared independently.
Eight relative body positions beginning at 120 seconds each sample at most
60 seconds. Only complete cues and windows with at least 20 lexical tokens
are embedded. The body mean requires at least three aligned usable windows.
The report includes exact comparison ranges, caption language tags,
within-channel/cross-language indicators, missing-caption coverage, and
provider errors. Same-video language tracks are never counted as distinct
video pairs.

The output is `exports/monetization/case-semantic.json`. No raw caption
text or embedding vectors are exported. Embeddings are not persisted yet;
repeated invocations recompute the selected sample. Caption language tags
do not prove audio language. Aligned positions sample rather than exhaust
the narrative and can miss shifted passages. A cosine value is descriptive,
not a probability of copying, originality, demonetization, or policy
compliance. Real-language benchmark and comparison cohorts are still
needed. Synthetic vector tests do not establish model accuracy.

## Matched hook comparisons (V7.5–V7.6)

The existing monetization:scripts command now produces a second report,
`exports/monetization/case-hook-comparison.json`. It compares pre-suspension
videos to post-restoration videos from the same case, and to separate
curated control channels. Controls are supplied in
`exports/monetization/control-script-videos.json` as an array. Fields:
channelId, videoId, language, niche, publishedDate, durationSec, authorized,
sourceUrl, and activeEvidence (kind: owner_studio or platform_statement,
observedDate, sourceUrl). Dates use YYYY-MM-DD. Evidence must be observed
on or within 30 days after the control upload, and within 30 days of the
case suspension. Curators must authenticate the source; these labels are
not automated verification. Advertising and membership signals do not qualify.

Matching uses exact caption language and niche, publication gap at most
30 days, and duration ratio 0.8–1.25. The deterministic greedy matcher
prefers closer dates and durations, never reuses a control video, and
excludes known case channels from controls. Unmatched samples remain visible.
The existing authorized caption queue can include matched controls.
The same-case comparison also requires similar dates and durations, and
excludes boundary-day and ambiguous episodes.

Deltas are right minus left. Both captions must have early opening cues,
at least two complete cues, and reach the relevant time window. Incomplete
observations produce null rather than zero differences. This is a coarse
coverage gate, not a complete transcript quality check. The report is
descriptive, not a calibrated policy or retention score. Channel size,
production quality and topic details remain potential confounders.
No real control cohort is bundled; live data and independent verification
are still required.

## Exploratory hook pattern discovery (V7.7)

The monetization:scripts command now additionally exports
`exports/monetization/hook-patterns.json`. The library groups matched pairs
by comparison type, exact niche, caption language and hook window.
Five descriptive features are considered: token count, question marks,
curiosity phrases, explanation promises and sensational phrases.
Every feature records measured and missing pairs separately. Missing
phrase classifications are not treated as zero.

Differences are right minus left (control or restored minus pre-suspension).
Each case-side channel contributes its median observed difference to the
group summary, rather than giving every upload equal weight across channels.
The initial exploratory gate requires five distinct channel IDs on each
side, ten measured pairs, at least 60% pair coverage, and 80% of case-side
channel medians in the same nonzero direction. These are provisional
review gates, not significance thresholds or model calibration.
Channel IDs do not establish independent ownership. Control-side channels
can still be unequally represented. Comparisons across nested hook windows
are correlated and may yield false discoveries. Unknown niches are excluded.
Counterexamples are retained with video IDs and observed deltas. No raw
caption text is included and no policy verdict or production recommendation
is inferred. A representative dataset and held-out validation are required
before using findings as screening criteria.

## Prepublication draft review (V7.8)

Run the offline draft checker with an author-provided JSON file:

```powershell
pnpm monetization:preflight draft.json own-archive.json
```

The draft object requires id, title, language (en/es/pt/de/tr), script,
and sources (array of claim and HTTPS url objects, possibly empty).
The optional archive is an array of up to 50 authorized prior scripts,
each containing id, language and script. Each script is capped at 120,000
characters. Use a different ID for each work and do not supply unauthorized
third-party scripts.

Output: exports/monetization/draft-reviews/<id>.json. The report measures
exact normalized long-paragraph repetition, repeated five-token sequences,
same-language archive overlap, and lexical title overlap with the first
100 tokens. The first 100 tokens are not a timed hook. The opening phrase
dictionary is descriptive. The initial 30% draft containment trigger
requires review, not a policy finding. Source ledger entries are not
fact-checked, and semantic title payoff is not evaluated by this module.
No script text or claim text is included in the report. The command performs
no network or model requests. Every report requires manual review;
exploratory historical hook differences are not converted to prohibitions.
Semantic draft-to-archive comparison and human-reviewed policy evaluation
remain follow-up work.

## Thumbnail fingerprint research (V8.1–V8.2)

Run `pnpm monetization:visual local-manifest.json` with an array of at
most 200 local image records. Each record has channelId (UC ID), videoId,
file (path relative to the manifest or absolute local path), authorized
(boolean), capturedAt (ISO timestamp), and language (tag or null).
Only use authorized media. The manifest is curator-supplied; channel
ownership and capture times are not independently authenticated. No
network requests or media downloads are performed.

Static JPEG, PNG and WebP images up to 8 MiB and 16 million pixels are
processed with the existing Sharp dependency. EXIF orientation is applied
before grayscale 9x8 resampling. SHA-256 detects byte identity; a 64-bit
difference hash measures local horizontal luminance order. Hamming
distance at most six is an exploratory review threshold, not an
empirically calibrated duplicate classifier. Flat images and common
layouts can collide; cropping, text changes and transformations can
hide matches. The report retains exact IDs and capture dates, separates
within-channel and cross-channel pairs, and reports missing or rejected
inputs. At most 500 candidate pairs are exported, with truncation noted.

Output: exports/monetization/visual-fingerprints.json. No image bytes or
local file paths are exported. Hashes are recomputed per invocation;
persistent caching and large-scale candidate indexing remain follow-up
work. Video frames, scene sequencing, color-sensitive features and
visual embeddings are not yet implemented. Similarity alone does not
establish copying, ownership, or monetization compliance.

## Video-frame research (V8.3–V8.4)

Install trusted FFmpeg and ffprobe executables on PATH, then run
`pnpm monetization:frames local-video-manifest.json`. The manifest uses
the same fields as the thumbnail manifest but points to authorized local
MP4/MOV/MKV/WebM files (up to 8 GiB each). Maximum 12 videos per run.
No downloader, network protocol, shell command interpolation or external
model is used. Duration is probed and restricted to 8–60 minutes.
Sixteen interior midpoint seeks are attempted per video; output frames
are resized to 320x180 PNG, hashed, and discarded. Reported timestamps are
requested seek positions, not independently verified presentation times.
Probe timeout is 10 seconds and each extraction is limited to 15 seconds,
with three failed slots stopping extraction for that video.

Output: exports/monetization/video-frame-research.json. It records
missing/failed/unattempted slots, within-video nonadjacent similar frame
pairs and cross-video longest ordered one-to-one sample matches.
Very low/high bit-count dHashes are excluded as a coarse ambiguity filter.
The initial review gate is eight usable frames on each side and at least
three ordered matches. Sample shares are not percentages of video runtime.
This is sparse visual research, not scene boundary detection or continuous
footage alignment. Static shots, stock imagery and recurring layouts may
cause false matches, and shifts/crops may hide matches. No ownership,
policy or monetization verdict. Actual FFmpeg compatibility, real-media
accuracy, caching and visual embedding remain to be validated.

## Combined visual and script review (V8.5–V8.6)

Run `pnpm monetization:media-review` after generating local thumbnail,
video-frame and semantic reports. Missing reports are explicit nulls;
malformed inputs are rejected. No network requests or model calls.
The command recomputes visual comparisons from the supplied fingerprints,
joins script tracks by exact video IDs (including reversed pairs), and
excludes video IDs with conflicting channel ownership across reports.
Report timestamps are preserved, not treated as media publication dates.
Cross-language evidence refers only to caption track tags. The output
`exports/monetization/media-review.json` reports visual candidates with
available aligned caption similarities and within-channel matched-thumbnail
shares. Truncated thumbnail pairs make these shares lower bounds.
No candidate is labeled a copied video, and no upload direction, policy
verdict or monetization status is inferred. Script-only pairs are not
included in this visual-led review. The upstream semantic dataset is
still limited to curated case videos. Real-data validation remains needed.

## Persistent local research cache (V8.7, first part)

Thumbnail and BGE-M3 jobs reuse local content-addressed cache entries under
exports/monetization/thumbnail-cache.json and embedding-cache.json.
Thumbnail identity includes file bytes, fingerprint algorithm version,
and Sharp/libvips versions. Embedding identity includes exact input text,
model digest from local Ollama tags, Ollama version, and embedding
configuration. Model identity is checked during inference; a changed or
unavailable model identity aborts further analysis rather than silently
mixing model outputs. The local model must already exist. No transcript
text or image bytes are written to caches; cached vectors are derived
local data and should not be shared. Both caches can be deleted and rebuilt.
They are bounded to 1000 image entries and 500 embedding entries, with a
16 MiB file cap each. Atomic replacement and validation prevent partial
or malformed cache entries from being accepted as ordinary results.
Concurrent workers can lose cache entries (last writer wins); run one
research worker at a time. Hit/miss, eviction and I/O diagnostics are
included in reports. No live performance benchmark yet. Video-frame
extraction caching and visual embedding inference remain separate work.

## Initial real-case seed expansion (2026-12-15)

Bible Chronicles Animation (UCwctsAkgR1Z74Dd-Y0aszZg) has a creator-reported
suspension on Nov 20 and restoration on Nov 26. The creator posts are
indexed through public mirrors; the exact channel identity is corroborated
by the indexed YouTube channel page and public channel statistics.
Nexus Short Films is a secondary report with an unresolved channel ID;
it cannot enter script comparisons until resolved. EWU remains unresolved
because reporting mixes the network and individual channel names.
Direct support-post links that were inaccessible during review remain
leads, not confirmed decisions.

Two pre-suspension video metadata candidates from Bible Chronicles
Animation are shipped in apps/server/data/case-script-videos.seed.json.
YouTube video pages establish title, creator and dates; durations come from
https://digitalcreators.jp/en/channel/en/UCwctsAkgR1Z74Dd-Y0aszZg/videos/
(the indexed metadata is not a historical snapshot of the video itself).
No permission to collect captions has been established. Both rows have
authorized=false. Script and semantic commands use this seed only if no
local case-script-videos.json exists; a local manifest replaces the seed
entirely. Copy only reviewed records into the local manifest and confirm
rights before enabling collection. No actual captions or post-restoration
videos are included. The seed is not a representative sample or a benchmark.

The December 14 BuildTuber update reports about 483 public creator cases,
but does not supply a complete row-level dataset in the article. Do not
import that aggregate as individual cases or calculate a platform risk rate.

## Additional public case research (2026-12-15)

The Nexus Short Films channel identity was corroborated from its public
YouTube profile and the creator's November 16 suspension account. This
is a public-profile match, not independent authentication of the YPP
decision or proof of ownership. The new identity evidence seed records
the source and channel URLs. Four more named cases were added from
indexed YouTube Help community posts; the original forum bodies were
not accessible during review, so these remain creator-reported records
with unresolved channel IDs. Onca and MONUMENTAL remain leads because
exact suspension dates were not established. The possible Science
Documents Mysteries profile is not automatically assigned to its case.
No creator claims are interpreted as verified platform decisions.

## Local data workflow and dashboard

For owned or licensed transcripts, place explicitly authorized timed caption
records in exports/monetization/authorized-captions.json. Each row has
videoId, language, authorized=true, observedAt (ISO timestamp), sourceUrl
(HTTPS), and segments with startMs, endMs, text. It is never served through
the dashboard. The matching case/control manifest must independently have
authorized=true. Existing import tracks take precedence over the local
caption queue. No caption records are bundled.

Run pnpm monetization:scripts, then pnpm monetization:semantic for matching
authorized case and control tracks. Run the visual and frame commands on
authorized local media and pnpm monetization:media-review. The new
Monetizasyon tab displays case counts, matching coverage and timestamped
report availability, and allows downloading eight allowlisted report
types. Reports are local snapshots, not live YPP status. No collection
jobs run automatically from the tab.

For visual benchmarks, add a human-reviewed pair manifest
exports/monetization/media-benchmark-labels.json. Each entry has
leftVideoId, rightVideoId, modality (thumbnail or frames), label
(similar, different or uncertain), reviewedAt and evidenceUrl.
pnpm monetization:benchmark computes confusion counts, precision, recall,
false-positive/negative rates, missing labels and four thumbnail
thresholds. It also measures ten warm report-aggregation iterations
after one warm-up and file reading time on the actual local machine.
This is not FFmpeg, network collection or GPU inference throughput.
Do not treat synthetic tests as real-world accuracy. Hold out independent
channels and manually reviewed pairs when choosing thresholds. No real
benchmark labels or owner-confirmed active controls are bundled.

## Infrastructure verification before data collection

Run pnpm monetization:smoke to verify the offline pipeline in a disposable
temporary workspace. It executes actual CLI entrypoints with empty manifests,
synthetic image fixtures, a repeated cache run, two manually constructed
synthetic benchmark labels, and an isolated Fastify API/database instance.
It checks report downloads and denies access to raw caption imports.
The smoke test does not access real media, call Ollama, run FFmpeg or
perform network collection. Synthetic benchmark success is not evidence
of accuracy on real videos. The temporary workspace is removed afterward.

Seven analysis commands and the dashboard now share bounded JSON I/O and
a common exports directory. HYPE_RESEARCH_EXPORTS_DIR overrides the exports
root, and HYPE_RESEARCH_TRANSCRIPTS_DB overrides the case script/semantic
transcript database. These overrides are intended for isolated testing;
the transcript collector and public lead/audit tools still use their
existing default paths. Missing files may use explicit fallbacks; malformed
files fail instead of silently becoming empty inputs. Individual report
writes are atomic, limited to 16 MiB, and clean up temporary files. Multi-file
runs are not transactional yet. CI runs the smoke suite and web build in
addition to lint, TypeScript and unit tests.

## Persistent offline analysis queue

The separate research-jobs.db under the monetization directory stores
queued stages, attempts, dependencies and claim tokens. Run
pnpm monetization:queue pipeline to enqueue scripts, media-review and
benchmark in that order, then pnpm monetization:queue run or watch.
The default pipeline makes no caption downloads or Ollama requests.
Explicitly enqueue semantic to run the local model stage separately.
The queue serializes its own workers through SQLite transactions and
a unique running-job constraint. Failed stages retry after 60 and 120
seconds; failed or cancelled prerequisites block dependent stages.
A completed stage is not repeated after a normal worker restart.
A crash during a stage leaves it running; after confirming the previous
worker and child process have stopped, use status to obtain its id and
token, then recover <id> <token> --worker-stopped. Recovery reruns the
stage, not the middle of a stage. Never recover a live worker.
Direct CLI invocations bypass the queue; do not run them concurrently.
The watch command is opt-in and does not install an OS service.
Queue success means the command exited successfully, not that sufficient
data exists or research results are verified. Network scheduling and
automatic crash fencing are separate follow-up work.

## Shared research gate and integrity

The local research-gate.db serializes the analysis CLI stages, public
signals, GDELT collection, external audit and transcript mutations
within one exports workspace, even when called outside the job queue.
It reserves up to 40 direct public requests per rolling hour with
three-second spacing, and six external audit/caption jobs per rolling
hour with ten-second spacing. These are conservative application budgets,
not provider quotas. External jobs can perform multiple internal HTTP
requests, so job admission is not a count of their requests. The main
radar crawler retains its own governor; pause it before network research.
The gate is not shared across separate exports workspaces. Do not use
different workspace paths to bypass a limit. Collection is opt-in.

Use pnpm monetization:gate status to inspect the active owner.
A normal CLI exit releases its token; a killed process can leave a
persistent owner record. Confirm the process and any child have stopped
before pnpm monetization:gate recover <token> --worker-stopped.
If a crashed older collector leaves its own legacy lock directory,
inspect that separately. The queue's interrupted state also requires
its own recovery command. There is no unsafe automatic time-based lock
stealing or guarantee of exactly-once execution.

Manifest validation now excludes videos with conflicting publication
dates, duration or ownership across case records or caption languages,
and conflicting authorization for the same video/language track.
Control metadata is likewise consistent across tracks. Exact duplicate
case events can enrich a missing channel identity, but incompatible
duplicate records invalidate that case. No new external data was collected.

## Local execution and frame caching

The local Ollama client validates model identity and bounds responses to
4 MiB, batches to ten texts, and text length to 12000 characters. It
requests four CPU threads and a two-minute model keep-alive (Ollama
may handle hardware placement itself). No external endpoint, implicit
model download or automatic retry is used. Transport tests use synthetic
responses, not a running GPU model.

Complete 16-frame extractions are cached by full streaming SHA-256 of
the input file, FFmpeg and ffprobe version output, Sharp/libvips versions
and extraction algorithm version. Partial results are not cached. File
hashing uses 1 MiB chunks and checks file metadata for changes, and a
cache miss rehashes after extraction. Inputs must remain immutable during
analysis; this is not a filesystem snapshot. Cache hits still read the
whole file once, so speedup depends on storage and decoding cost.
FFmpeg limits decoder threads to two, filter threads to one and PNG
encoder threads to one. The existing sequential stage gate remains.

Run pnpm monetization:ffmpeg-smoke with FFmpeg/ffprobe on PATH. It creates
a tiny synthetic eight-minute video, extracts all sixteen frames, then
reopens the cache and checks the second extraction is a hit. It logs
cold and warm elapsed time, without asserting a hardware-dependent
speedup. CI installs FFmpeg if missing and runs this check. This does
not measure production video throughput or Ollama GPU performance.

## Queue dashboard, backups and Windows verification

The Monetizasyon panel can enqueue the offline pipeline or an allowlisted
stage, cancel pending jobs and retry failed jobs. It polls status every
five seconds. Start the worker explicitly with pnpm monetization:queue watch.
The local API does not expose claim tokens or recovery commands.

Use pnpm monetization:backup create to create a checksum-verified backup
under exports/monetization-backups. It covers allowlisted JSON manifests,
reports and the transcript database using SQLite's online backup API.
Raw video files, image files, caches, live gate/queue state and the main
radar database are excluded. Stop other writers before a backup for
cross-file consistency. Backups can contain authorized private captions;
keep them local and protect them. No automatic deletion.
Use pnpm monetization:backup verify <backup> to check the manifest,
checksums and database integrity. Restore with
pnpm monetization:backup restore <backup> <new-dir>; the destination
must not exist. The command returns isolated exports and transcript
paths suitable for HYPE_RESEARCH_EXPORTS_DIR and
HYPE_RESEARCH_TRANSCRIPTS_DB. It never overwrites production data.
The current backup is bounded to 512 MiB per file, not intended for
large media archives. Windows CI runs install, lint, types, unit tests,
offline integration and web build on the monetization branch; no
Windows GPU or FFmpeg verification is claimed.

### Main database snapshot and bounded verification

The optional command pnpm monetization:backup create --include-radar also
includes the main radar SQLite database (HYPE_DB or data/hype.db) using
SQLite online backup. The returned restore paths include radarDb when
present. Database snapshots are individually consistent; stop the main
radar and other writers if a coordinated snapshot is required.
The per-file backup limit is now 8 GiB; checksums use a 1 MiB buffer
instead of loading whole databases into RAM. JSON files remain limited
by the research JSON reader. Existing backups remain readable.

### Queue recovery and cancellation

Cancelling a pending or terminally failed prerequisite now atomically
cancels its pending descendants, releasing their active-kind slots.
Completed and running jobs are never cancelled by this operation.
The queue runner also checks for an existing stage owner before claiming
work, so a known busy or interrupted gate does not consume attempts.
This is an advisory precheck; the stage's transactional gate acquisition
remains authoritative if another process starts in the meantime.
Crash recovery still requires confirmation that the original process
and its children have stopped. Automatic lock takeover is deliberately
not enabled.

### Local model diagnostic and repeated queue lifecycle

With an already-running local Ollama service and installed bge-m3 model,
run pnpm monetization:ollama-smoke. It embeds three synthetic texts,
checks finite unit vectors and model identity, and verifies that reopening
the local cache avoids a second provider request. It measures cold/warm
elapsed time and the Node process RSS, not Ollama's own memory or GPU
placement. No model is installed or downloaded, and no user data is used.
The shared research gate prevents overlap with another research stage.
This diagnostic is opt-in and does not run in hosted CI.

Run pnpm monetization:queue-soak 500 (or up to 20000 cycles) to exercise
repeated database reopen, two competing queue and gate connections,
ordered dependencies, interrupted-claim token invalidation and cascading
cancellation in a temporary directory. CI executes 100 cycles on Linux
and Windows. The result includes timing, database size and observed Node
RSS, but is not a long-duration production soak, an OS-level forced-crash
test, or proof that there are no memory leaks. The recovery simulation
uses a stopped claim in the same process; live child termination remains
outside its scope. No real research data or network collection is used.

### In-process queue claims and resource admission

Queue jobs now claim their own record from a dedicated Node process and
load the four allowlisted, subprocess-free analysis entrypoints inside
that same process. The claim records its PID and hostname. On the next
worker pass, a claim with a matching local hostname and a definitively
absent PID (ESRCH from signal zero) can be recovered. A matching stage
gate is released by its exact token. Unknown, live, foreign-host and
legacy claims are left untouched. This is for local, non-shared
workspaces only; do not move active databases between computers. Direct
collectors and FFmpeg commands still require manual lock recovery.
A reused live PID blocks recovery conservatively. An interrupted
Ollama request may still finish on the Ollama server, but cannot write
the dead worker's local report.

Before claiming work, the worker checks host free memory. The minimum
reserve is the larger of 1 GiB and 8% of physical RAM; semantic work
requires another 2 GiB. Deferred jobs do not consume attempts.
This is a point-in-time OS estimate, not a reservation or VRAM check;
it does not stop an already running job. The stage gate remains
authoritative on concurrent starts. No GPU placement is forced.

The new queue worker binds its gate owner token to the claim token, so
recovery never releases an unrelated gate even if the OS reuses a PID.
The dispatcher does not start an idle process when no eligible work exists.
CI also executes pnpm monetization:crash-smoke: a separate fixture
process persists its claim and gate, exits without cleanup, and the
supervisor verifies the actual PID is gone before recovering the job.
This is not a power-loss durability test or a test of orphaned FFmpeg
children; the recovery path is limited to the four subprocess-free stages.

### Independent audit follow-up (2026-12-15)

Freeze new monetization features until the core collection pipeline is
reliable. First corrective batch: classify the real youtubei.js HTTP
error format and reject ambiguous count text rather than guessing.
Regression tests use the actual library error classes. The count parser
accepts explicit supported units and English integer grouping; unknown
formats return null. This does not revalidate already stored counts.
Other audit findings (frontier/seed retry, persisted cooldown, local API
origin checks, maintenance isolation, dependency audit and lease
recovery) remain open. Do not increase request budgets or start live
collection before the critical fixes are verified.

Audit follow-up R2/R3: keep a frontier node until its watch-next fetch
succeeds (except definitive not-found), mark a search query consumed
only after a successful fetch, count those attempts before fetching,
and stop explicitly after five consecutive non-throttle failures with
bounded backoff. A shared persisted cooldown reader is used by crawler
and tracking; malformed records fail closed. The fetch adapter imposes
a 30-second deadline after governor admission and preserves cancellation.
These changes do not yet provide per-card checkpoints, atomic event
persistence, complete request accounting or tracking-specific throttle
handling. No live requests or rate increases are part of this batch.

### Audit R4/R5: local access and maintenance isolation

All HTTP requests and WebSocket upgrades now pass a loopback Host and
local-origin allowlist. The panel and forever runner send
X-Hype-Local-Command: 1 for mutations. Foreign origins are denied even
with that header. This is a local-browser boundary, not authentication
against other programs on the machine. The Vite port is fixed at 5179.
WebSocket incoming payloads are capped at 64 KiB.
Maintenance CLIs explicitly open existing data without startup recovery,
migrations, or background maintenance. Dry-run paths use read-only
SQLite. Compact refuses known active runs; the server must still be
stopped before VACUUM. Startup migrations use a separate SQLite lock database beside the
canonical main database path, preserving Drizzle's own transaction.
WAL size limit is advisory, not a hard bound.
Dependency advisories and independent concurrent process tests remain
open. No live collection or database deletion was performed.

### Audit R6/R7: single server and coordinated requests

The local server holds an independent SQLite write lock in
<database>.server-lock.db for its lifetime. A second cooperating server
using the same canonical database path is rejected before startup
recovery. The sidecar is not a stale PID file; do not remove it while
a server is alive. This is a local filesystem lock, not distributed
coordination, and does not constrain older versions or maintenance CLIs.
Tracking, discovery and export enrichment refuse overlapping gateway
calls. Enrichment falls back to cached export during a cooldown or
another active operation, carrying its existing warning. Restriction
signals from tracking and enrichment persist a shared cooldown; failed
persistence blocks further automatic network work until restart and
diagnosis. Session readiness reflects lazy session initialization only.
No external requests are used in these regression tests.

### Audit R2: pending recommendation page

Successful watch-next responses are checkpointed with their source node,
normalized cards, cursor and exploration candidates. Completed cards advance
the cursor and save a checkpoint. Pauses and interruptions retain the pending
page; resume processes it before choosing another frontier node. This reduces
refetching and lost unprocessed cards. It does not make event persistence and
checkpointing a single atomic transaction, does not checkpoint individual
search-result cards, and does not provide exactly-once processing across a
hard crash between writes. Per-card snapshot overhead requires measurement.

### Audit R2/R3: durable search pages

The crawler checkpoints fetched seed pages, retains their filtered ordering
and saves the cursor after each evaluated search card. A pending page has
priority over new search queries and can resume without refetching.
Channel and about request estimates are charged before the gateway call,
including failed attempts. These counters are conservative estimates, not
a complete accounting of every underlying HTTP request; the adapter's
governor remains the actual transport limiter. Hard-crash atomicity
between events and checkpoints is still open.

### Audit R3: transport-level run accounting

Production discovery now uses the adapter's before-dispatch callback
instead of estimated gateway costs for request totals. The checkpoint is
written before fetch, including failed network attempts, and no new
dispatch is admitted beyond the run budget. Channel operation attempts
remain a separate budget. Simulated gateways may retain estimated mode.
The governor still enforces its independent hourly limits. A crash or
cancellation after reservation but before fetch may conservatively charge
an unsent attempt; redirects and internal network retries inside fetch
are not separately observed. Old resumed checkpoints retain previously
estimated totals. The rolling hourly governor state is not yet durable
across server restarts. No request caps were raised.

### Audit R3/R5: durable hourly reservations and critical persistence

The shared transport governor stores its rolling reservation history in
SQLite before admission; a reopened governor restores both hourly caps.
Corrupt history or a failed write blocks admission rather than resetting
the budget. Reservations may include a request canceled before dispatch.
History is bounded to 100,000 entries; old entries expire after one hour.
No rate caps were increased. This is a single-owner local ledger, not a
distributed limiter, and does not reconstruct usage before this upgrade.
Critical database event listeners now execute before best-effort UI
listeners and propagate failures; the server stops discovery and refuses
later checkpoints after a critical persistence fault. Seen-cache updates
follow match persistence. Observation buffers survive failed flushes and
are flushed before checkpoint advancement. Match, observation and
checkpoint writes are still separate transactions: full atomic replay
and hard-power-loss guarantees remain open.

### Audit R2/R5: atomic terminal card decisions

The production crawler defers terminal match/skip decisions until the
card cursor is advanced. Match row, observation row and snapshot are
written in a single immediate SQLite transaction, then cache and UI
notifications are updated. Failed commits roll back and block subsequent
checkpoints until restart. Transport reservations and reusable channel
cache writes remain independent, and no SQLite transaction spans network
awaits. Older non-production callers retain the original event path.
Power-loss durability depends on SQLite settings and filesystem behavior.

### Audit R4/R8: advisory report and measured checkpoint baseline

CI runs a report-only pnpm dependency audit at high severity (including
development dependencies). Findings or registry failures are visible in
the step output; a green workflow is not evidence of a clean audit.
Dependency upgrades will require reviewing the actual report.
The offline research:checkpoint-bench command creates disposable SQLite
databases and measures 100 atomic skip/observation/checkpoint commits
after 10 warmups, with a 500-node frontier and 100, 1000 or 10000
initial seen IDs. Output includes median/p95/max latency, serialized
snapshot size, sampled RSS, database and WAL sizes, and synchronous mode.
Both Linux and Windows CI run it. It validates persisted scan and
observation counts; it does not measure remote fetch, match inserts,
power loss, or the user's physical disk. No real radar data is touched.

### R8 baseline and targeted dependency candidate

CI 49513504724 (ae17853) passed 646 tests on both OSes. Synthetic
checkpoint P95 (100/1000/10000 seen IDs) was Linux 0.467/0.338/0.809 ms
and Windows 0.853/1.271/6.845 ms; final JSON bytes 45884/55786/163788.
Windows maximum latency reached 184.741 ms in the middle scenario.
The audit reported 45 advisories across production and development.
The candidate CI job resolves and tests fixed versions from that actual
report without committing generated lockfiles or writing to the branch:
Fastify 5.12.2, Sharp 0.35.5, Zod 4.6.6, Vite 8.2.4, plus scoped
fast-uri, nanoid, source-map-js and ws overrides. Candidate results and
the registry-generated diff must be reviewed before adoption.
The current production change reuses prepared SQLite statements for
card observations and checkpoint writes and selects only metadata for
run lists/details. Dedupe maintenance uses bounded transactional batches
and linear duplicate-channel accounting. No automatic pruning, schema
change, snapshot compression or weaker durability setting was added.

### Candidate and checkpoint follow-up

CI 49701459636 passed all 646 tests and both checkpoint benchmarks,
but lint and TypeScript failed on the new prepared update placeholder.
The placeholder is now wrapped in a SQL expression as required by
Drizzle's update typing, and the reported format issue is corrected.
The isolated candidate installed successfully and reduced the audit
from 46 findings to 19 (5 low, 14 moderate, no high or critical).
Its typecheck failed on the same source error; candidate unit tests
were not executed by the previous chained command. The candidate now
runs on Linux and Windows, with separate test, build, benchmark and
production audit steps. The committed lockfile is still unchanged.

Prepared-statement benchmark medians (100/1000/10000 seen IDs):
Windows 0.283/0.314/0.773 ms, Linux 0.191/0.173/0.508 ms.
Windows large-fixture P95 increased to 7.743 ms from 6.845 ms.
These are independent CI runners, not proof of causal speedup.
A new independent codec experiment measures level-1 raw deflate with
base64 storage overhead and exact roundtrip validation. It does not
change production encoding, SQLite settings or checkpoint frequency.
Synthetic sequential identifiers may compress better than real IDs.

### Adopt verified security candidate

CI 49707912776 verified the candidate on Linux and Windows: all 646
tests, typecheck, offline integration, web build and benchmark passed.
The full audit fell from 46 findings (22 high, 19 moderate, 5 low) to 19
(14 moderate, 5 low); production-only reported 14 (9 moderate, 5 low).
No high or critical findings remained in the candidate audit at that time.
The exact registry-resolved manifest and lockfile diff from the Linux
candidate job 153121010207 is applied to the development branch, with
every context line and hunk count checked against the previous files.
The temporary candidate job is removed; the normal CI now fails on
high or critical audit findings (including audit service failures).
Remaining low/moderate findings require separate review. New branch CI
must still confirm the frozen install, native Sharp/FFmpeg integration
and queue recovery with the committed dependency set.

Codec experiment: 45884/55786/163788 JSON bytes became
7732/11416/41052 base64-compressed bytes (83.1/79.5/74.9% reduction).
Windows encode medians were 0.207/0.213/0.624 ms and decode medians
0.060/0.062/0.230 ms. These were synthetic sequential IDs and isolated
codec measurements, not actual compressed SQLite transaction timings.
Compression is deliberately not enabled. The next benchmark must
compare complete transactions and WAL behavior on the same runner
with realistic ID entropy, without weakening the atomic boundary.

### R8: bounded exact seen caches and paired codec experiment

CI 49714044116 passed the committed security upgrade, 646 tests on
both OSes and the high-severity audit gate (19 remaining low/moderate
findings). The video and channel seen caches now use exact LRU maps,
each limited to 20,000 entries across positive and negative answers.
Eviction falls back to a prepared SQL lookup; it cannot delete stored
data. The limit is an entry count, not a RAM byte measurement.
The paired benchmark uses deterministic SHA-256-derived 11-character
IDs, the same observation-plus-checkpoint transaction with JSON or
level-1 deflate/base64, fresh temporary SQLite files and reversed
execution order across two rounds. It measures end-to-end write
latency, WAL growth and explicit checkpoint drain time, verifies full
roundtrip and observation counts. Automatic WAL checkpointing is
disabled only in this experiment to measure accumulated WAL bytes.
Production checkpoint format, transaction frequency, SQLite durability
settings and network limits are unchanged.

### R2/R8: validation and incremental checkpoint pilot

CI 49723132186 verified 648 tests, both paired benchmarks and the
security gate; only formatting in checkpoint-paired.mts failed.
Realistic synthetic IDs showed deflate increased the Windows
10,000-ID transaction time from about 101 to 360 ms per 100 writes
and reduced WAL bytes only about 20%. Keep plain JSON in production.
The paired benchmark now includes an incremental candidate storing
sessionSeen in a separate ordered append-only table, atomically
with the remaining checkpoint JSON and observation. Initial IDs
are seeded before warmup. Both rounds verify exact reconstruction.
The reported encodedBytes is the residual JSON size, not the total
incremental database footprint; WAL and database bytes include the
pilot table. No production schema or durability change is made.

Interrupted checkpoint loading validates counters, frontier entries,
card payloads, optional legacy fields and pending page cursors before
offering resume. Invalid cache uploads JSON is treated as an absent
snapshot without erasing metadata or user block verdicts. These changes
do not repair corrupted data or make power-loss durability guarantees.

### R8: opt-in incremental storage and data-first roadmap

CI 49728716055 passed 658 tests on both OSes, with two lint-only errors
corrected in this change. At 10,000 realistic synthetic IDs, the paired
Windows JSON/deflate/incremental transaction totals averaged
132.8/432.2/29.7 ms per 100 writes. WAL fell from 22.12 to 2.90 MB
for incremental storage with automatic checkpointing disabled in the
experiment. Linux JSON/incremental averaged 57.3/11.4 ms.
The actual store adds an append-only, ordered checkpoint_seen table,
a versioned envelope and SHA-256 prefix/restore verification. It is
opt-in via HYPE_INCREMENTAL_CHECKPOINTS=1; the default writer remains
JSON until the real implementation is benchmarked and validated.
Both current writer modes read legacy and incremental snapshots.
Older binaries cannot resume incremental envelopes; revert to JSON
with the current binary before downgrading. Migration is additive.
The real writer incurs hash and transaction overhead not measured by
the simplified pilot. No automatic data collection or data deletion.

Roadmap: data-first, not local-model-first. Finish reliable acquisition,
SQLite and deterministic statistical/lexical analysis (TF-IDF/BM25,
MinHash, time series, clustering and fingerprints) before optional AI.
Existing Ollama/Qwen/BGE integrations remain optional and development
of those models is deferred. Measure bottlenecks before considering Rust.

### R8: measure real checkpoint persistence

CI 49729852676 passed 661 tests (74 files), typecheck, security gate,
offline integration and existing benchmarks on both OSes. Only a
formatting error in the incremental store remained; this revision
uses a named transaction variable to resolve it.
A separate production-writer benchmark now invokes the actual
createCardCheckpointPersister and SqliteRunRepo paths for both modes,
including digest validation, nested transaction handling, restoration
and actual schema/index overhead. It compares 100/1000/10000 IDs, two
reversed-order rounds per mode and 100 timed writes per round. Initial
write and restore latency, P95, total latency, WAL and DB size and WAL
drain time are reported. As before WAL autocheckpoint is disabled only
inside temporary benchmark databases. Default production writes remain
JSON until measured. No live collection or model development.

## Case comparison readiness (P15)

The dashboard now distinguishes case identity, timeline, reported-source
provenance, authorized pre/post videos and matched controls. Counts use
distinct video IDs (not caption tracks) and distinct control channels.
A case with at least one eligible control match is comparable only if
identity and timeline are consistent, the niche is known, and pre-event
authorized evidence exists. This is a planning gate, not verification of
the report, policy enforcement, current YPP membership or causality.
A single control channel is flagged as a limitation. No risk rates.

### Recorded source reviews

Optional exports/monetization/case-source-reviews.json is an array of
records containing caseId, event, eventDate, sourceUrl, reviewedAt (ISO
timestamp), state (supported, contradicted, unavailable, inconclusive),
and note (nonempty reviewer explanation). Each record must match an
existing event exactly after URL tracking-parameter normalization.
Future dates and orphan reviews are rejected. Conflicting reviews stay
visible rather than silently adopting the last entry. No source review
is generated automatically; supported means a recorded assessment of
the source, not proof of enforcement or current YPP status.

### Matching coverage and initial source review

Control and post-restoration matching now use deterministic augmenting paths
for maximum one-to-one video coverage, with the existing date, duration,
language and eligibility filters unchanged. This maximizes the number of
matched videos, not global proximity cost or control-channel diversity.
Source-review seed entries record source-content checks on 17 December
2026 (day precision, UTC midnight marker). They do not verify channel
ownership, enforcement independently, or current status. Local reviews
are combined with the seed and conflicting assessments remain visible.

On 17 December the remaining eight event sources were assessed: three
full mirrored creator posts supported their reported event; five Google
Community event records remained inconclusive because only indexed
excerpts were accessible. No new channel IDs were assigned from names or
handles. Source assessments are not independent enforcement evidence.

### 17 December case expansion

Added dated creator-reported events for Mandeep Thakur Official (VFX,
misleading family content), Derape Post (related-channel), and Cloud
Gaming (scripted fiction). These include separate enforcement categories
and Shorts exposure, not a homogeneous long-form sample. Mandeep's ID
is linked through two public handle/ID indexes; no ownership or current
YPP verification is claimed. The other new case IDs remain unresolved.
Lumz Cinema and Aether Elf remain leads because the exact event dates
cannot be established from accessible reports. No additional control
channels are asserted. Seed reviews describe source support only.
