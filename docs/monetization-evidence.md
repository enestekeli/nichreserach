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
