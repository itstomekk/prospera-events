# Prospera.events migration plan

Status: blocked at data extraction; no cutover.

1. Retry the read-only Lovable table dump when its free-plan database action limit resets. Verify current source counts and all four dumps.
2. Create a separate GitHub/Cloudflare Pages/D1 implementation, keeping private rows out of git. Replace every required backend route, auth, AI, email and scraping; retain the TV views, GoatCounter and route SEO.
3. Expose and verify the public upcoming-events JSON endpoint, including both Prospera.Place CORS origins. Only then write its final URL to the shared API brief.
4. Verify table counts, routes, desktop/mobile visual comparisons and GitHub Actions. Keep the domain on Lovable until an explicit cutover approval.

## Captured

- [ ] Migrate prospera-events from Lovable to Cloudflare Pages + D1: Repo, pages.dev, D1 seeded and verified, Actions green, HANDOFF report. Next: Dump tables one at a time (captured 2026-12-11).   @agent   IN PROGRESS   <!-- cap:cap-20261211-84bc -->
