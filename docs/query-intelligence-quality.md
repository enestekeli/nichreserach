# Query intelligence quality update

Observed Windows smoke test: 25 successful classifications, including
a comics analysis misclassified as science; a five-channel BRN cluster
with near-identical English titles; and unnatural or off-topic translations.
Version metadata-v2 gives explicit subject/category boundaries.
Version market-query-v2 emphasizes native search phrasing, recurring format
and comparable first queries across all five languages. Both versions
invalidate old fingerprints when rerun; old cached results are retained
until successfully replaced. The manual plan is not overwritten.

The draft gate rejects obvious encoding corruption, duplicate queries and
identical long primary queries across languages. These checks cannot prove
natural language, meaning or actual demand. User review remains mandatory.
PowerShell 5 may show mojibake for correct UTF-8; use
Get-Content -Encoding UTF8 to distinguish display from stored damage.

Cluster reports now include conservative suspected duplicate-content groups.
Two matching titles with matching non-generic name prefix, or three matching
titles without it, and at least 60% overlap of the larger title set are
required. Complete-link grouping avoids chaining. These signals are not
proof of ownership, spoken language, or independent competition.
Market preparation prioritizes clusters by distinct evidence groups, retains
all existing plan entries, and never removes channels. Existing clusters
need a rerun to obtain these signals; the embedding cache remains valid.
Market supply/score calculations are not yet network-deduplicated.
