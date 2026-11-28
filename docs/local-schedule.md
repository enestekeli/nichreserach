# Local analysis scheduler

Enable automatic local analysis explicitly in the dashboard. It is off on
each server start and checks for due work every 30 seconds. It runs the
existing five-stage bounded local pipeline through the same job manager,
never overlapping manual jobs. After scheduled work finishes (including
failure or cancellation), it waits 30 minutes before another attempt.
Disabling prevents new scheduled work without cancelling active work;
the existing cancel button can cancel it separately. No YouTube requests
are scheduled. The manual market sample button requires an idle radar;
the new review-and-score job checks up to 40 new titles and then produces
a provisional research-priority report. Weekly/yearly samples with
different recorded regions cannot be scored together. Old samples without
region metadata still use the legacy scoring behavior. Automated market
collection remains disabled pending live testing.
