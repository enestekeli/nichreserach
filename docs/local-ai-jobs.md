# Local AI job control

The Niş analizi tab now starts a bounded local job, with current step,
completed step count, recent logs and cancellation. The default pipeline
prepares AI inputs from SQLite, classifies up to 25 new channels, clusters
up to 1000 eligible channels, prepares the existing market plan and drafts
up to 3 query suggestions. It does NOT run the YouTube market probe or
approve queries. The separate score action needs existing market data and
a local Ollama model. Cached results are reused by the existing scripts.

Each step runs in a direct Node process with the tsx loader, an allowlisted
script and fixed arguments, no shell. Input-only export skips HTML, CSV
and thumbnail fetching. Each step is limited to one hour. One job per
server instance; cancellation terminates the child process, waits for exit
and stops later steps. Already written results remain. Ollama may take
additional time to release an interrupted inference. Status is in memory,
not a durable scheduler; server restart loses job history. Do not run the
same CLI scripts or export simultaneously, since they share files. This
does not lock other processes or guarantee a GPU memory limit.

The endpoint accepts only the five named jobs and requires the custom
local-job request header for mutations. Keep the existing loopback-only
server configuration. The user still approves queries and runs market
probes separately while discovery is paused. Durable queues, shared
YouTube budgets, automatic scheduling and Windows runtime verification
remain future work.
