/**
 * /api/admin/data — reads for the /admin page (replaces its direct Supabase table selects). Admin only.
 *   GET ?what=sources  -> sources ordered by name
 *   GET ?what=logs     -> 50 newest scrape_logs, each with sources:{name}
 *   GET ?what=events   -> every event (published or not) ordered by date
 */
import { type Ctx, adminAuth, eventOut, json } from '../../../server/lib';

export const onRequestGet = async ({ request, env }: Ctx) => {
  const auth = await adminAuth(request, env);
  if (auth !== 'key' && auth !== 'cookie') return json({ error: 'Admin login required' }, 401);
  const what = new URL(request.url).searchParams.get('what');
  if (what === 'sources') {
    const { results } = await env.DB.prepare('SELECT * FROM sources ORDER BY name COLLATE NOCASE').all();
    return json(results);
  }
  if (what === 'logs') {
    const { results } = await env.DB.prepare(
      'SELECT l.*, s.name AS source_name FROM scrape_logs l LEFT JOIN sources s ON s.id = l.source_id ORDER BY l.started_at DESC LIMIT 50',
    ).all<any>();
    return json(results.map(({ source_name, ...l }) => ({ ...l, sources: source_name ? { name: source_name } : null })));
  }
  if (what === 'events') {
    const { results } = await env.DB.prepare('SELECT * FROM events ORDER BY date ASC').all();
    return json(results.map(eventOut));
  }
  return json({ error: 'what must be sources, logs or events' }, 400);
};
