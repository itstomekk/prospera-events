/**
 * /api/event-view — port of the increment_event_view(event_id) database function.
 *   POST {id} -> {ok:true} (counts only published events; 60 views per hour per IP)
 */
import { type Ctx, UUID_RE, json, rateLimited, readJson } from '../../server/lib';

export const onRequestPost = async ({ request, env }: Ctx) => {
  const body = await readJson(request);
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!UUID_RE.test(id)) return json({ ok: false, error: 'id must be an event uuid' }, 422);
  if (await rateLimited(env, request, 'view', 60, 3600_000)) return json({ ok: true, counted: false });
  const res = await env.DB.prepare('UPDATE events SET view_count = view_count + 1 WHERE id = ? AND published = 1').bind(id).run();
  return json({ ok: true, counted: res.meta.changes > 0 });
};
