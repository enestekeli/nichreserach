# Phase 6 — Transcript Engine

Manual, independent transcript queue. No local AI or audio/video download. Only
queue videos for which you have permission to retrieve and analyze the captions.
Public visibility alone does not establish permission. No authentication,
cookies, access-control bypass or retry loop is configured.

Install yt-dlp separately if needed and ensure it is available on PATH (or set
HYPE_YTDLP to its executable). Use the exact accessible caption language tag.
The first version stores manual-or-auto without claiming which type was returned.

```powershell
pnpm.cmd script:transcripts enqueue en VIDEO_ID --authorized
pnpm.cmd script:transcripts status
pnpm.cmd script:transcripts run 3
```

Replace VIDEO_ID with an actual 11-character video ID. Run only when the radar
is stopped or not making requests; this manual worker is not connected to its
rate governor. Each invocation processes at most five jobs sequentially, with
a ten-second gap, and stops on an extraction error. No automatic retries.
An empty caption result is unavailable for that requested language/format, not
proof the video has no captions. Retry only after addressing the issue and
checking that no transcript worker is running:

```powershell
pnpm.cmd script:transcripts retry VIDEO_ID en
```

SQLite: data/transcripts.db. Radar data/hype.db is untouched. Each video/language
pair is unique. Timestamped text stays local. Exact overlapping identical cues
are merged; automatic captions can still contain partial repetitions. Later
phases will select comparable video samples, build an analysis pack and derive
original structural patterns, not republish transcripts or infer retention.

## Phase 7 — Script Sampling

Run `pnpm.cmd script:sample` for all retained external channels, or pass channel
IDs to limit the scope. Output: `exports/senaryo-orneklem.json`. No YouTube
requests are made and no transcript jobs are automatically enqueued. Existing
permission-based enqueue commands can use the selected IDs and verified caption
language tags. Age comparison uses the largest group within a 2x age ratio,
minimum 2 days old, preferring 20–40 minute videos if four are comparable.
Ranking is lifetime average views/day, not observed growth. High/low roles are
relative to that sample only. Stale snapshots and insufficient groups are
explicitly marked. Fewer than four comparable videos yields only the latest
eligible long video. No claim of causality, originality or retention.

## Phase 8 — Script Research Export

Keep the generated sampling plan unchanged while collecting captions. Run
`pnpm.cmd script:export` to combine that frozen plan with local transcript status
and approximate cue timing/token metrics. The output is
`exports/llm-senaryo-arastirma.json`. To include full timestamped text in the
local export, use `pnpm.cmd script:export --include-text` only for captions you
are authorized to share with your chosen analysis provider. Optional channel IDs
restrict the export. By default text is excluded, so semantic hook analysis is
not possible. No network calls or automated uploads are made. Missing caption
records remain explicit, and high/low comparisons require the same caption tag.
Word-like counts use whitespace and may be inflated by rolling auto captions;
minute bins use cue starts, not actual speech timing. No retention inference.

## Phase 9 — Script DNA library

Ask the analysis model for the JSON shape specified by task.dnaOutput in the
research pack. Save its result as a JSON file. Import against the exact same
text-enabled research pack (optionally pass its saved path):

```powershell
pnpm.cmd script:dna import analysis.json
pnpm.cmd script:dna status
pnpm.cmd script:dna export
```

Each evidence item must refer to a ready caption language and overlap an actual
cue within the selected video duration. Source references are validated; the
model's interpretation is not independently verified. Every pattern remains a
hypothesis. High/low roles, snapshot dates and comparison coverage are preserved.
Batches are content-addressed under data/script-dna and identical imports are
not duplicated. The library export is exports/script-dna-kutuphanesi.json.
Raw caption cues are not copied into the library; use original paraphrases,
not source quotes. No model call or network request is performed.

## Phase 10 — Title & Thumbnail Intelligence

The same script export now includes title signals, exact title/hook token overlap
for 15/30/60 seconds, and high/low packaging comparison pairs. It also writes
`exports/senaryo-kapak-karsilastirma.html`: a local gallery grouping the selected
videos by channel. Open it to inspect the remote thumbnail images; the exporter
itself does not download images. URLs can change and do not guarantee historical
thumbnail appearance. Visual findings require actual inspection. Lexical overlap
is not semantic alignment, and CTR/retention cannot be inferred.
