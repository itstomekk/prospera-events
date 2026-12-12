# Development

Vite + React + TypeScript + Tailwind/shadcn frontend, Cloudflare Pages Functions backend (`functions/`)
on a D1 (SQLite) database and the Workers AI binding. Moved off Lovable / Supabase in December 2026.

## Layout

- `src/` frontend. `src/lib/api.ts` is the only client for the backend. `src/lib/merge-events.ts` merges
  local events with Prospera.place listings (shared by the browser and `/api/upcoming`).
- `functions/` Pages Functions (one file per route), `server/` shared backend code.
- `schema.sql` D1 schema. Table and column names are the old Supabase ones.
- `wrangler.toml` Pages config: D1 binding `DB`, AI binding `AI`, plain vars.

## API

| Route | Who | What |
|---|---|---|
| `GET /api/events` | public (published only) / admin | `?id=` `?from=&to=` `?q=` `?tag=` `?in_prospera=` `?order=` `?limit<=1000` → `{success,count,events}` |
| `PATCH /api/events` | admin | `{id, fields}` |
| `DELETE /api/events?id=` / `{ids}` | admin | unpublish, or `&hard=true` delete |
| `GET/POST /api/events-admin` | admin | create / update / upsert / bulk_upsert / soft_delete / restore / hard_delete by UUID or external id triple, audited in `event_audit_log` |
| `POST /api/manage-event` | admin | update / bulk_update / delete (`?soft=true`) |
| `POST /api/submit-event` | public (20/h per IP) | one event or a batch; same-day duplicates merge |
| `POST /api/parse-event-input` | public (15/h per IP) | `{input}` text + URLs → parsed drafts (plain fetch + Workers AI) |
| `POST /api/event-view` | public | `{id}` view counter (port of `increment_event_view`) |
| `GET /api/place-events` | public | Prospera.place event listings (`?id=`, `?from=&to=`) |
| `GET /api/upcoming` | public, CORS allowlist | see README |
| `GET /api/event-og?id=` | public | social image: redirect to the event photo or an SVG card |
| `POST /api/scrape-events` | admin | admin actions, and scraping of `sources` (fetch + Workers AI) |
| `POST /api/ai-dedup` | admin | AI suggestions for duplicate groups |
| `GET /api/admin/data?what=sources\|logs\|events` | admin | admin page reads |
| `/api/auth/session\|login\|magic\|verify\|logout` | | admin sign-in |
| `/events-feed`, `/rss.xml`, `/rss`, `/calendar-ics/*`, `/calendar.ics`, `/sitemap.xml` | public | feeds, cached at the edge |

Admin means either the `x-admin-key` header (`EVENTS_ADMIN_KEY`; `events-admin` also accepts `EVENTS_API_KEY`)
or the admin session cookie. Cookie writes must come from the site's own origin. Sessions last 12 hours,
are stored in `admin_sessions` and end on sign-out.

## Settings

Plain vars (`wrangler.toml`): `SITE_URL`, `PLACE_LISTINGS_URL` (a `supabase.co` URL = old Prospera.place
backend; any other URL = new Place API, called as `<url>?category=events`).

Pages secrets (names only): `SESSION_SECRET`, `ADMIN_PASSWORD`, `EVENTS_ADMIN_KEY`, `PLACE_SUPABASE_KEY`,
optional `EVENTS_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_EMAILS` (comma-separated, for magic links).
Without the email secrets, sign-in links are not sent and the page offers password login only.

## Run and deploy

```sh
npm ci
npm run build
npx tsc -p functions/tsconfig.json         # type-check the backend
npx wrangler@4 pages dev dist              # local, needs a local D1 (wrangler d1 execute --local --file schema.sql)
```

Every push to `main` builds and deploys with `.github/workflows/deploy.yml` (repo secrets
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`). Manual deploy:
`npx wrangler@4 pages deploy dist --project-name prospera-events --branch main --commit-dirty=true`.

Schema changes: `npx wrangler@4 d1 execute prospera-events --remote --file schema.sql -y`.
