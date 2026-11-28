# Shared market request budget (first stage)

The dashboard's explicit market probe runs within the server through the
existing adapter, session, and RequestGovernor. It never spawns the legacy
niche-market CLI, creates a second governor, or changes the region.
Discovery must be idle (not merely paused); the probe holds a server-side
lock against start/resume and quiesces tracking. The two-minute timeout,
20-request headroom, and existing hourly caps bound the probe.
Each click samples at most ten approved primary-query windows, skips
successful matching-region windows younger than 24 hours, and checkpoints
each nonempty page. Errors or empty responses stop the batch; no retries.
Raw sample provenance includes the current adapter region. This is a
query-language sample in that region, not a measurement of the local
audience. The legacy score does not yet enforce region consistency.
Do not run independent legacy scripts concurrently, and do not edit
market files through another process while sampling. Budget state is
in memory and resets on restart. The normal AI pipeline does not launch
this job automatically. Leader probes and scheduling remain separate work.
