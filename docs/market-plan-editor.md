# Market plan editor

The Niş analizi panel reads the existing market plan and AI drafts.
Copying an AI suggestion into the editor is not approval. Save writes only
the selected niche, retaining other entries and other languages. Empty
language fields deliberately disable that language. The first query is
the primary market probe. The second is optional. The editor does not run
YouTube, change review.json, or regenerate scores. Regenerate market
samples and reports after changing the plan. Stale plan revisions and
in-server jobs block edits. Do not edit the same files through separate
CLI processes concurrently: the revision check is not a cross-process lock.
UTF-8 output is written atomically. Old v1 suggestions may still appear
and are labelled by prompt version. Review their meaning before approval.
