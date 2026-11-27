# Local Intelligence — Windows / AMD

Run `yerel-ai-kur.cmd` from the repository, or install Ollama from
https://ollama.com/download/windows and run `ollama pull qwen3:8b`.
The setup downloads a model and does not require an API key. Start Ollama from
the Start menu if its local service is not ready. Run `ollama ps` during
inference to check actual GPU usage. For slower machines use
`ollama pull qwen3:4b` and set HYPE_LOCAL_MODEL=qwen3:4b.

1. Install project dependencies with pnpm install.
2. Run export.cmd to generate exports/siniflama-girdi.json.
3. Run pnpm analyze:local 25 (maximum 25 new attempts; resume safely).
4. Run export.cmd again. Four proposed metadata fields appear in CSV.
   Existing reviewed siniflama.json is never modified by this command.
5. Increase the batch limit after checking the first 25 results.

Only the loopback Ollama service is called by the analyzer. It is sequential,
uses a 4096-token context, structured output, and SHA-256 cache keys over model
digest, prompt version and title input. A successful result is persisted after
each channel. Invalid output fails visibly; three errors stop the batch.

Titles are evidence only for topics and title formulas. The proposal is not
used for automatic rejection, visual/production scoring or verified market
demand. Model confidence is self-reported, not calibrated. Market search and GUI controls are not included yet. Run only one analyzer
process at a time. Real model quality and AMD acceleration need local testing.

## Local niche clustering

`ollama pull bge-m3` downloads a multilingual 1.2 GB model. Run export.cmd
again to generate nis-girdi.json (candidate and watch channels, including
previously reviewed channels). Then run `pnpm cluster:local 100` for a trial
or `pnpm cluster:local 1000 0.78` for the larger set. Run `ollama stop qwen3:8b`
if you want to free GPU memory first. Clustering does not require the Qwen
classification step. Only original titles are embedded in batches of eight.
The model digest and title content invalidate stale vector cache entries.
Outputs: exports/nis-vektorleri.json (resumable cache) and
exports/nis-kumeleri.json (cluster members, languages and evidence titles).
The greedy complete-link threshold 0.78 is provisional, not a calibrated
probability; singleton clusters are valid. Membership can change when the
input changes. The cap of 2500 bounds quadratic comparisons. Language counts
represent only this discovered sample, not market supply or viewer demand.
No external API, vector DB or new npm dependencies are needed. Actual model
quality, performance and GPU acceleration still require local verification.
