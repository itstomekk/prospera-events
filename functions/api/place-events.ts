/**
 * /api/place-events — approved Prospera.place listings in the "events" category, read server side from
 * PLACE_LISTINGS_URL (replaces the browser's direct Supabase client for that project).
 *   GET                      -> {listings:[ProsperaEventRow]}
 *   GET ?id=<uuid>           -> {listings:[row]} (empty when unknown)
 *   GET ?from=YYYY-MM-DD&to=YYYY-MM-DD   event_date window (EventDetail slug lookup)
 */
import { type Ctx, json } from '../../server/lib';
import { placeEventRows } from '../../server/place';

export const onRequestGet = async ({ request, env }: Ctx) => {
  const p = new URL(request.url).searchParams;
  try {
    let rows = await placeEventRows(env);
    const id = p.get('id');
    if (id) rows = rows.filter((r) => r.id === id);
    const from = p.get('from');
    const to = p.get('to');
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) rows = rows.filter((r) => r.event_date && r.event_date >= from);
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) rows = rows.filter((r) => r.event_date && r.event_date <= to);
    return json({ listings: rows }, 200, { 'cache-control': 'public, max-age=120' });
  } catch (e) {
    console.error('place-events', e);
    return json({ error: 'Prospera.place listings unavailable', listings: [] }, 502);
  }
};
