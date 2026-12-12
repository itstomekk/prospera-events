# Prospera.events migration handoff (2026-12-11)

Status: DONE. The new site is built, seeded and verified. Two things still need Tomek: email secrets (only needed for sign-in links) and approval to switch the domain. https://prospera.events still runs on Lovable. No DNS or Lovable setting was changed.

- Repo: https://github.com/itstomekk/prospera-events (public, MIT). Each push to main deploys through GitHub Actions. First run was green: https://github.com/itstomekk/prospera-events/actions/runs/48933670451
- Site: https://prospera-events.pages.dev
- D1: prospera-events, id 76403075-88f9-4c18-924e-0b3c7b900d3f
- Row counts, old Lovable dump vs new D1 (all match): events 280/280, event_audit_log 52/52, scrape_logs 34/34, sources 8/8. There were no auth users or storage buckets.
- Public API for Prospera.place: https://prospera-events.pages.dev/api/upcoming. After cutover it moves to https://prospera.events/api/upcoming. CORS allows prospera.place, www.prospera.place and prospera-place.pages.dev. It is documented in README.md and ../lovable-migration/briefs/prospera-events-api.md.

## What was replaced and how
- Database: Supabase Postgres is now D1 with the same table and column names. Lovable's own functions became Pages Functions in functions/ and server/.
- Auth: the old /admin and its functions had no login. Anyone could edit, publish or delete events. Admin now needs a password and gets a 12-hour session cookie that ends on sign-out. Scripts can use the x-admin-key header instead. Once email is set, a one-time link can also be emailed.
- AI: the Lovable AI gateway was replaced by Workers AI (llama-3.3-70b). Submit-page parsing, the scraper and duplicate finding were all tested working.
- Scraping: Firecrawl was replaced by a plain fetch plus Workers AI, run from /admin. A test scrape added 25 events, which were then removed. 7 of 8 sources load. Perplexity returns 403 to bots.
- Email: Resend. Nothing is sent until the secrets below are set.
- Feeds: ICS, RSS, events-feed (HTML/JSON/JSON-LD) and sitemap now come from the site itself, not Supabase. The view counter is /api/event-view, rate-limited per IP.

## Verification
- ops/check_api.py: 68/68 checks passed against the Actions deploy. Covers pages, /tv, /tvroatan, feeds, API, CORS, admin auth and the submit rules.
- Firefox screenshots, desktop and mobile, old vs new. /, /submit, /tv, /tvroatan and the event page are pixel-identical. Only /admin differs, on purpose: it has a sign-in screen and now shows unpublished events and scrape logs, which the old one could not read.
- Removed: Lovable badge and dev tools. Added a new og-image.png.

## Not done yet
- Sign-in links by email need email secrets. Password sign-in works.
- No scheduled scraping. That needs a separate Cron Worker; for now use Scrape All in /admin.
- Place listings are still read from the old Prospera.place Supabase (PLACE_LISTINGS_URL in wrangler.toml, key in secret PLACE_SUPABASE_KEY). Point it at the new Place API once that site moves.
- Brand: the og-image wordmark says "Prospera.events" but the headline says "Próspera". Tomek should pick one.

## Secrets
- Already set on Pages: SESSION_SECRET, ADMIN_PASSWORD, EVENTS_ADMIN_KEY, PLACE_SUPABASE_KEY. Values are in C:\Users\Lenovo\.secrets\prospera-events-*.txt.
- Tomek must set: RESEND_API_KEY, EMAIL_FROM (a verified sender, e.g. Prospera.events <noreply@prospera.events>) and ADMIN_EMAILS.
- GitHub Actions: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (already set).

## Cutover steps (only after approval)
1. Re-dump events from Lovable and add any events created since 2026-12-11. Rerun ops/seed.py (it only inserts) and ops/counts.py.
2. Check the registrar, DNS and mail records (MX/SPF/DKIM) for prospera.events so mail keeps working.
3. In Cloudflare Pages, open prospera-events, go to Custom domains, add prospera.events (and www) and make the DNS changes it shows. Remove the domain from Lovable only as far as the switch needs.
4. Check the live domain: /, /submit, /tv, /tvroatan, /admin sign-in, /api/upcoming, the feeds and the noindex header (it should be gone on the real domain).
5. Tell the Prospera.place worker the final URL https://prospera.events/api/upcoming.
6. Keep the Lovable project and its Supabase for two weeks as a rollback. Old ICS subscribers keep using the old Supabase URL until it goes away.
