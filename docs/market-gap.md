# Market Gap Analyzer (phase 1)

No paid API or new dependency. This phase links local clusters with the
existing market probe, and reports evidence instead of making unsupported
market-gap claims.

1. Run export.cmd and pnpm cluster:local 1000.
2. Run pnpm market:prepare. It writes exports/market/nisler.json and
   nis-kanitlari.json for up to ten multi-channel clusters. Existing edited
   plans are preserved. Remove obsolete cluster IDs manually.
3. Inspect evidence titles and fill the query arrays in nisler.json, in
   EN/ES/PT/DE/TR. Empty arrays mean unplanned, not zero competition.
   The existing niche-market tool uses only the first query for supply.
4. Pause the radar and its watchdog before running the existing probe.
   It uses a separate governor; do not run simultaneously. For a small pilot,
   keep only one or two niches in the plan. Run:
   pnpm exec tsx packages/innertube/tools/niche-market.ts exports/market/nisler.json exports/market
5. Run pnpm market:report. Review titles in exports/market/review-girdi.json.
   Copy reviewed entries into review.json with relevant true or false.
   Check both topical relevance and target language; omit uncertain entries.
6. Run pnpm market:report again. Read exports/market/pazar-raporu.json.

Weekly and yearly windows are separate. Results are deduplicated by video ID.
Only reviewed relevant long videos (20+ min), known channel, known views
and age >=2 days within the requested window enter the rate metric.
The median of per-channel median views/day prevents prolific channels from
dominating. At least 80% review coverage and three eligible channels are
required. These thresholds are provisional. Views/day is lifetime average,
not current velocity or search volume. Search samples are not a census,
and language is the query language until reviewed. Missing, failed and empty
searches remain distinguishable. See the provisional research-priority score below.

Optional local AI query suggestions: after market:prepare, run
pnpm market:draft 3 (up to 10 drafts per run). This uses Qwen3 locally and
writes exports/market/nis-onerileri.json, with evidence fingerprints, model
digest and draft time. Existing matching drafts are reused. It never edits
nisler.json or sends YouTube requests. Review suggestions, check equivalent
topic scope and target language, and copy approved queries into nisler.json.
The suggestions are not proof of audience demand or market gaps.

Optional local AI relevance pilot: run pnpm market:review 40 after the
probe (up to 500 new title decisions per run). It reads only the latest
matching search samples, groups up to eight titles per local inference,
and caches decisions by niche, language, query, title and model digest.
Conflicting or blank title evidence is not classified. Uncertain and
non-high-confidence outputs never count as resolved reviews. Confidence
is model-reported, not a calibrated probability. Titles cannot establish
actual spoken language or video format.

The CLI writes review-yerel.json (cache), review-onerileri.json (current
suggestions) and pazar-raporu-yerel.json (provisional report combining
high-confidence AI suggestions with manual reviews, which take priority).
The ordinary market:report remains human-review-only. Compare the two
reports and audit errors before relying on automated evidence. No YouTube
requests, no overwrite of review.json, no paid API.

Large-player evidence: run pnpm market:leaders after the probe.
This reads the English-only buyukler.json sample and creates
buyukler-inceleme.json (review template) and buyukler-raporu.json.
Copy manually verified decisions into buyukler-review.json, including
the exact fingerprint, and rerun. Changing the niche, queries, channel
titles or channel name invalidates the review. No decisions are inferred
from subscriber count, and no extra network requests are made.

Only manually verified relevant English competitors contribute to the
metrics. The provisional thresholds are 80% review coverage and three
channels with known subscriber counts. Established means known age of
at least 365 days; large means at least 100,000 known subscribers.
Unknown ages and subscriber counts remain unknown. The counts describe
a selected sample, not the market population. Recent upload statistics
are based on the first page only; the legacy tool uses an 8-minute
threshold, unlike the 20-minute search sample. The legacy output does
not prove freshness or query provenance; rerun the probe when queries
change. The report is not a market-share or concentration estimate.

Research-priority score (v1): run pnpm market:score after collecting
fresh search samples and reviewing them. Add --local to include the
current local model's cached high-confidence title decisions; no new
inferences or YouTube requests are made by the scoring command.
It recomputes the sample statistics rather than trusting old reports.
It writes firsat-raporu.json (manual) or firsat-raporu-yerel.json
(provisional AI-assisted) with all rows, evidence, blockers and rankings.

The score measures observed performance only, not overall opportunity:
60% weekly and 40% yearly sample median channel lifetime views/day.
Each component is scaled logarithmically from 100 views/day (0) to
100,000 views/day (100), clipped at the endpoints. These weights and
anchors are provisional and not learned from historical outcomes.
Both windows must meet the existing review and channel-count gates,
have a known collection timestamp within 72 hours, and be collected
within 24 hours of each other. Legacy results without timestamps require
a fresh probe. The review-coverage and sample sizes are displayed
separately; they are not calibrated confidence. Missing data is not zero.
A weekly/yearly difference is not a growth measurement: the windows
overlap and the samples may differ. Low search-result counts do not
establish low competition. English leader statistics are optional
context only and never influence rank. Competition, actual demand,
true growth, production cost, sustainability, localization feasibility,
and revenue are not yet scored. Use the ranking to select research
candidates, not to promise earnings or market gaps.

Budget-sharing with the live radar and a dashboard remain future work.
