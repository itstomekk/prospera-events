// Shared event loader for the public read-only feeds (HTML/JSON feed, ICS, RSS, sitemap).
// Port of supabase/functions/_shared/load-events.ts: local published events plus approved
// Prospera.place listings, minus noise, deduped by a fuzzy title key. Times are Honduras local.
import { type Env, eventOut } from './lib';
import { placeEventRows } from './place';

export type FeedEvent = {
  id: string;
  title: string;
  date: string;
  end_date: string | null;
  location: string | null;
  description: string | null;
  organizer: string | null;
  source_url: string | null;
  tags?: string[] | null;
  emoji?: string | null;
  has_time?: boolean | null;
  updated_at?: string | null;
};

const EXCLUDED = [
  'asian taco',
  'weekly wild game night',
  'pleblab startup week',
  'beta district tour',
  'beta district (tour',
  'candlelight night party',
  'decentralised day',
  'decentralized day',
];

const isExcluded = (e: FeedEvent) => {
  const t = (e.title || '').toLowerCase();
  if (t === 'coworking tuesday at the bitcoin center') return true;
  if (t === 'yoga at dharma holistic living') return true;
  if (t.includes('free cities conference') && (e.date || '').slice(0, 10) === '2026-09-03') return true;
  return EXCLUDED.some((x) => t.includes(x));
};

const isSanFrancisco = (e: FeedEvent) =>
  /\bsan\s*francisco\b|\bsf\b/.test(`${e.location ?? ''} ${e.title ?? ''}`.toLowerCase());

const STOPWORDS = new Set(['at', 'the', 'of', 'on', 'in', 'a', 'an', 'to', 'for', 'and', 'with']);
const fuzzyKey = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !STOPWORDS.has(w))
    .map((w) => w.replace(/s$/, ''))
    .slice(0, 3)
    .join('|');

export async function localPublished(env: Env, columns = 'id,title,date,end_date,location,description,organizer,source_url,tags,emoji,updated_at') {
  const { results } = await env.DB.prepare(`SELECT ${columns} FROM events WHERE published = 1 ORDER BY date ASC`).all();
  return results.map(eventOut) as unknown as FeedEvent[];
}

export async function loadFeedEvents(env: Env): Promise<FeedEvent[]> {
  const local = await localPublished(env);
  let prosperaRaw: any[] = [];
  try {
    prosperaRaw = await placeEventRows(env);
  } catch (e) {
    console.error('place listings failed:', e);
  }

  const prospera: FeedEvent[] = prosperaRaw
    .map((r) => {
      if (!r.event_date) return null;
      const hasTime = !!(r.event_time && /^\d{1,2}:\d{2}/.test(r.event_time));
      const time = hasTime ? r.event_time.substring(0, 5) : '00:00';
      const end =
        r.event_end_time && /^\d{1,2}:\d{2}/.test(r.event_end_time)
          ? `${r.event_date}T${r.event_end_time.substring(0, 5)}:00-06:00`
          : null;
      const desc = [r.short_description, r.long_description].filter(Boolean).join('\n\n').trim() || null;
      return {
        id: `prospera-${r.id}`,
        title: r.name,
        date: `${r.event_date}T${time}:00-06:00`,
        end_date: end,
        location: r.location,
        description: desc,
        organizer: r.event_host,
        source_url:
          r.cta_link ||
          r.website ||
          (r.instagram ? `https://instagram.com/${String(r.instagram).replace(/^@/, '')}` : null) ||
          `https://prospera.place/?listing=${r.id}`,
        has_time: hasTime,
        updated_at: r.updated_at,
      } as FeedEvent;
    })
    .filter((e): e is FeedEvent => !!e);

  const now = Date.now();
  const all = [...local, ...prospera].filter((e) => {
    if (isSanFrancisco(e) || isExcluded(e)) return false;
    const ref = new Date(e.end_date || e.date).getTime();
    return !isNaN(ref) && ref >= now - 86_400_000;
  });

  const seen = new Map<string, FeedEvent>();
  for (const e of all) {
    const k = fuzzyKey(e.title || '');
    if (!k) continue;
    if (!seen.has(k)) seen.set(k, e);
  }
  return Array.from(seen.values()).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

// Permalink slug used by the feeds (kept from the old functions): "<title-slug>-<YYYY-MM-DD>".
export const feedSlug = (title: string, isoDate: string) => {
  const s = (title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]+/gu, '')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  const dk = (isoDate || '').slice(0, 10);
  return dk ? `${s}-${dk}` : s;
};

export const siteUrl = (env: Env) => (env.SITE_URL || 'https://prospera.events').replace(/\/+$/, '');

/** Serve a GET from the edge cache for `ttl` seconds. */
export async function cached(request: Request, ttl: number, build: () => Promise<Response>): Promise<Response> {
  const cache = (caches as any).default as Cache;
  const key = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await build();
  if (res.ok) {
    const copy = new Response(res.clone().body, res);
    copy.headers.set('cache-control', `public, max-age=${ttl}`);
    await cache.put(key, copy);
  }
  return res;
}
