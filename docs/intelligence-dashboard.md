# Niche intelligence dashboard

Open the **Niş analizi** tab of the existing web panel. The Radar tab
and its live websocket remain mounted; switching views does not start,
pause or stop a crawl.

The first release is read-only. Refresh reads four fixed JSON reports
from the repository exports directory. It does not launch Ollama or
YouTube requests, and never edits a report. Run the existing CLI
analysis commands to produce the files. Missing, invalid and oversized
reports are distinct states; an empty valid report is not missing.

The classification number is the local cache total, not a count of
current channels. Cluster counts include singletons, and the first
100 clusters can be expanded to inspect sample titles. The research
table shows the manual report by default; the AI-assisted report is
explicitly selectable. Old scores disappear when either observation
is more than 72 hours old (or timestamps are invalid or asynchronous).
The underlying historical views/day values remain visible. The score
is an uncalibrated research-priority signal, not evidence of a market
gap, growth, competition or revenue. The UI does not recompute a report
after the plan changes; regenerate the CLI report before refreshing.

The API is GET /api/intelligence. It accepts no file paths and returns
validated report fields only. Individual files are limited to 16 MiB.
The endpoint is local-only through the existing server binding.
Automatic jobs, additional network probes and shared request-budget
scheduling remain separate future changes.
