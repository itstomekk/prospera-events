# Prospera.events migration handoff

Status: PARTIAL, blocked by Lovable's free-plan MCP database action limit. No migration, repo, Pages project, D1 database, or new API has been created. The old site remains live at https://prospera.events; no DNS or Lovable settings were changed.

## Inventory and verified work

- Fresh source export: `../lovable-migration/export/prospera-events/code/`, 135 of 138 files originally exported. All three missing binary files were recovered from the old site and are listed in `../lovable-migration/export/prospera-events/binaries-report.json`.
- Source table inventory at export: events 280, event_audit_log 52, scrape_logs 34, sources 8. These are inventory counts, not verified dumps. D1 counts: unavailable, no database exists.
- `dump_rows.py prospera-events` returned the Lovable free-plan database action limit; the server said retry in 46 minutes. No table dumps were created. Source policies limit public events to published rows and do not permit public access to audit or scrape logs; the public API cannot replace a full dump.
- Old site returned HTTP 200. Its existing temporary feed `https://pjqduacdajzghetetegf.supabase.co/functions/v1/events-feed?format=json` returned HTTP 200 with an events array, count 19, and `Access-Control-Allow-Origin: *` for the Prospera.Place origin. This is the old Supabase feed, not the requested new migration endpoint. It may be useful as an interim read-only integration but remains dependent on Lovable.
- Exported npm lockfile is inconsistent with package.json: `npm ci` failed. An alternative `npm install --no-package-lock --no-audit --no-fund` timed out after five minutes, and Vite was not installed; no build was verified.
- Cloudflare inventory showed no `prospera-events` D1 or Pages project. GitHub repo lookup found no `itstomekk/prospera-events` repo. GitHub Actions, D1 seeding, route tests and screenshot comparisons have not run.

## Remaining implementation

Resume from `PLAN.md` and the full instructions in `../lovable-migration/briefs/COMMON.md` and `prospera-events.md`. No auth, email, AI, storage, scraping, counter or frontend backend replacements have been implemented. The exported app also reads the Prospera.Place listings feed; coordinate that dependency with its migration worker. Protect admin operations, unpublished records, audit logs and scrape logs server-side. Ensure the upcoming-events feed exposes only approved public fields and supports recurring events correctly.

No new secrets have been set. As applicable the planned implementation requires Pages secrets `SESSION_SECRET`, `ADMIN_PASSWORD`, `RESEND_API_KEY`, `EMAIL_FROM`. Email and magic links cannot work until email is configured. The scraping replacement needs Workers AI and a protected endpoint; scheduling would need a separate Cron Worker.

## Domain cutover, only after approval

1. Finish and verify the migration; re-dump and reconcile all changed source data and confirm event ownership/security.
2. Check domain registrar, expiry, DNS and email records, choose the DNS/zone plan, then attach the verified Pages project to the domain and update the required DNS records without disturbing mail. Remove the domain from Lovable only as needed for the approved switch.
3. Verify the live domain, API, submissions, feeds, TV routes, SEO and email; keep the old Lovable project available for rollback for two weeks. No cutover has been attempted.
