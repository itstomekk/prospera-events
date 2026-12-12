// Prospera.place event listings, read server side from one configurable source (PLACE_LISTINGS_URL).
import type { Env } from './lib';
import type { ProsperaEventRow } from '../src/lib/merge-events';

const FIELDS =
  'id,name,short_description,long_description,location,event_date,event_time,event_end_time,event_host,is_recurring,recurring_pattern,website,cta_link,instagram,category,status,created_at,updated_at';
const TTL = 300; // seconds

function normalize(r: any): ProsperaEventRow {
  const out: any = {};
  for (const f of FIELDS.split(',')) out[f] = r?.[f] ?? null;
  out.is_recurring = out.is_recurring === null ? null : !!out.is_recurring;
  return out as ProsperaEventRow;
}

/** Approved listings in the "events" category. Cached for 5 minutes. Throws when the source fails. */
export async function placeEventRows(env: Env): Promise<ProsperaEventRow[]> {
  const base = (env.PLACE_LISTINGS_URL || '').replace(/\/+$/, '');
  if (!base) return [];
  const supabase = base.includes('supabase.co');
  const url = supabase
    ? `${base}/rest/v1/listings?category=eq.events&status=eq.approved&select=${FIELDS}`
    : `${base}${base.includes('?') ? '&' : '?'}category=events`;
  const cache = (caches as any).default as Cache;
  const cacheKey = new Request(`https://cache.prospera-events.internal/place?u=${encodeURIComponent(url)}`);
  const hit = await cache.match(cacheKey);
  if (hit) return (await hit.json()) as ProsperaEventRow[];

  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'prospera-events' };
  if (supabase) {
    if (!env.PLACE_SUPABASE_KEY) throw new Error('PLACE_SUPABASE_KEY not set');
    headers.apikey = env.PLACE_SUPABASE_KEY;
    headers.authorization = `Bearer ${env.PLACE_SUPABASE_KEY}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Place listings HTTP ${res.status}`);
  const raw = (await res.json()) as any[];
  const rows = (Array.isArray(raw) ? raw : [])
    .filter((r) => (r.category ?? 'events') === 'events' && (r.status ?? 'approved') === 'approved')
    .map(normalize);
  await cache.put(
    cacheKey,
    new Response(JSON.stringify(rows), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${TTL}` } }),
  );
  return rows;
}
