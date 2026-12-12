# Prospera.events migration plan

Status: migration DONE 2026-12-11 (see HANDOFF.md). Domain stays on Lovable until Tomek approves the cutover.

1. [x] Dump the four tables read-only from Lovable, one at a time.
2. [x] Build GitHub + Cloudflare Pages + D1 version; replace auth, AI, email, scraping, feeds, counters.
3. [x] Public upcoming-events API with Prospera.place CORS; URL written to the shared API brief.
4. [x] Verify counts, routes, desktop/mobile screenshots and GitHub Actions.
5. [ ] Tomek: set RESEND_API_KEY, EMAIL_FROM, ADMIN_EMAILS on Pages.
6. [ ] Tomek: approve the domain cutover (steps in HANDOFF.md).
7. [ ] Optional: Cron Worker for scheduled scraping.
8. [ ] When Prospera.place moves: point PLACE_LISTINGS_URL at its new API.

## Captured

- [x] Migrate prospera-events from Lovable to Cloudflare Pages + D1: Repo, pages.dev, D1 seeded and verified, Actions green, HANDOFF report (captured 2026-12-11).   @agent   done 2026-12-11   <!-- cap:cap-20261211-84bc -->
