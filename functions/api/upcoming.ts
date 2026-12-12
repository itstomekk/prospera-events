/**
 * /api/upcoming — public read-only JSON of upcoming events for Prospera.place and other sites.
 *
 *   GET /api/upcoming?days=90&limit=100&include=local|all&in_prospera=true|false&tag=<tag>
 *     days         look-ahead window from now, 1..366 (default 90)
 *     limit        max events, 1..500 (default 100)
 *     include      local (default): events stored on Prospera.events only
 *                  all: merged with Prospera.place listings, exactly like the calendar shows them
 *     in_prospera  filter on the venue being inside Próspera (same rule as the site's badge)
 *     tag          keep events carrying this tag
 *   -> {generated_at, count, events:[{id, title, date, end_date, has_time, is_recurring, recurring_pattern,
 *        location, description, organizer, source_url, emoji, tags, in_prospera, url}]}
 * Events already running (end_date in the future) are included. Recurring Prospera.place listings are moved to
 * their next occurrence. Times are ISO 8601; wall-clock times are Honduras local (UTC-6).
 * CORS: https://prospera.place, https://www.prospera.place, https://prospera-place.pages.dev, this site, localhost.
 */
import { type Ctx, type Env, eventOut } from '../../server/lib';
import { placeEventRows } from '../../server/place';
import { siteUrl } from '../../server/feed';
import { mergeEvents } from '../../src/lib/merge-events';
import { detectInProspera, type Event } from '../../src/components/events/types';
import { eventPath } from '../../src/lib/event-slug';

const ALLOWED = new Set([
  'https://prospera.place',
  'https://www.prospera.place',
  'https://prospera-place.pages.dev',
  'https://prospera.events',
  'https://www.prospera.events',
  'https://prospera-events.pages.dev',
]);

function cors(request: Request): Record<string, string> {
  const origin = request.headers.get('origin') || '';
  const ok = ALLOWED.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return ok
    ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400', vary: 'Origin' }
    : { vary: 'Origin' };
}

const clamp = (v: string | null, def: number, min: number, max: number) => {
  const n = Math.floor(Number(v ?? def));
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def;
};

async function build(env: Env, p: URLSearchParams) {
  const { results } = await env.DB.prepare(
    'SELECT id, title, date, end_date, location, description, organizer, source_url, tags, emoji, in_prospera FROM events WHERE published = 1 ORDER BY date ASC',
  ).all();
  const local = results.map(eventOut) as unknown as Event[];
  const include = p.get('include') === 'all' ? 'all' : 'local';
  const place = include === 'all' ? await placeEventRows(env).catch(() => []) : [];
  const now = Date.now();
  const until = now + clamp(p.get('days'), 90, 1, 366) * 86_400_000;
  const tag = p.get('tag');
  const inP = p.get('in_prospera');
  const site = siteUrl(env);
  const events = mergeEvents(local, place)
    .filter((e) => {
      const start = new Date(e.date).getTime();
      const end = e.end_date ? new Date(e.end_date).getTime() : start;
      return end >= now && start <= until;
    })
    .filter((e) => !tag || (e.tags || []).includes(tag))
    .filter((e) => (inP === 'true' ? detectInProspera(e) : inP === 'false' ? !detectInProspera(e) : true))
    .slice(0, clamp(p.get('limit'), 100, 1, 500))
    .map((e) => ({
      id: e.id,
      title: e.title,
      date: e.date,
      end_date: e.end_date,
      has_time: e.has_time ?? true,
      is_recurring: !!e.is_recurring,
      recurring_pattern: e.recurring_pattern ?? null,
      location: e.location,
      description: e.description,
      organizer: e.organizer,
      source_url: e.source_url,
      emoji: e.emoji ?? null,
      tags: e.tags ?? [],
      in_prospera: detectInProspera(e),
      url: `${site}${eventPath(e.id, e.title, e.date)}`,
    }));
  return { generated_at: new Date().toISOString(), count: events.length, events };
}

export const onRequestOptions = async ({ request }: Ctx) => new Response(null, { status: 204, headers: cors(request) });

export const onRequestGet = async ({ request, env }: Ctx) => {
  const url = new URL(request.url);
  const cache = (caches as any).default as Cache;
  const key = new Request(`${url.origin}${url.pathname}?${[...url.searchParams].sort().map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`);
  let body: string;
  const hit = await cache.match(key);
  if (hit) body = await hit.text();
  else {
    body = JSON.stringify(await build(env, url.searchParams));
    await cache.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=120' } }));
  }
  return new Response(body, {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120', ...cors(request) },
  });
};
