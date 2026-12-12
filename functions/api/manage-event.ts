/**
 * /api/manage-event — port of the `manage-event` edge function. Admin only (x-admin-key or session).
 *   POST {action:'update', id, fields}
 *   POST {action:'bulk_update', ids[<=50], fields}
 *   POST {action:'delete', id}            (?soft=true unpublishes instead of deleting)
 * Fingerprint is recomputed when title/date change; 409 on collision.
 */
import {
  type Ctx, type Env, OPEN_CORS, adminAuth, computeFingerprint, getEvent, json, parseEventDate, preflight,
  readJson, updateEvent,
} from '../../server/lib';

const j = (body: unknown, status = 200) => json(body, status, OPEN_CORS);
const WRITABLE_FIELDS = new Set([
  'title', 'date', 'end_date', 'location', 'description', 'organizer', 'source_url', 'tags', 'emoji', 'in_prospera', 'published',
]);
const IGNORED_FIELDS = new Set(['id', 'created_at', 'fingerprint', 'updated_at']);

function sanitizeFields(raw: unknown): { fields?: Record<string, unknown>; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'fields must be an object' };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (IGNORED_FIELDS.has(k)) continue;
    if (!WRITABLE_FIELDS.has(k)) return { error: `unknown field: ${k}` };
    out[k] = v;
  }
  if (!Object.keys(out).length) return { error: 'no writable fields provided' };
  try {
    if (typeof out.date === 'string') out.date = parseEventDate(out.date);
    if (typeof out.end_date === 'string' && out.end_date) out.end_date = parseEventDate(out.end_date);
  } catch (e) {
    return { error: (e as Error).message };
  }
  return { fields: out };
}

async function updateRows(env: Env, ids: string[], fields: Record<string, unknown>, bulk: boolean) {
  const marks = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT * FROM events WHERE id IN (${marks})`).bind(...ids).all<any>();
  const found = new Map<string, any>(results.map((r) => [r.id, r]));
  const notFound = ids.filter((i) => !found.has(i));
  if (!bulk && notFound.length) return j({ success: false, error: 'not found' }, 404);
  if (!found.size) return j({ success: false, error: 'no matching events', not_found: notFound }, 404);
  const updated: any[] = [];
  const errors: { id: string; error: string }[] = [];
  for (const [id, existing] of found) {
    const patch: Record<string, unknown> = { ...fields };
    if ('title' in fields || 'date' in fields) {
      const fp = computeFingerprint(String(fields.title ?? existing.title), String(fields.date ?? existing.date));
      if (fp !== existing.fingerprint) {
        const collide = await env.DB.prepare('SELECT id FROM events WHERE fingerprint = ? AND id != ?').bind(fp, id).first<{ id: string }>();
        if (collide) {
          if (!bulk) return j({ success: false, error: 'fingerprint collision', conflict_id: collide.id }, 409);
          errors.push({ id, error: `fingerprint collision with ${collide.id}` });
          continue;
        }
        patch.fingerprint = fp;
      }
    }
    const data = await updateEvent(env, id, patch);
    if (!data) {
      if (!bulk) return j({ success: false, error: 'update affected no rows' }, 500);
      errors.push({ id, error: 'update affected no rows' });
      continue;
    }
    updated.push(data);
  }
  if (!bulk) return j({ success: true, action: 'updated', event: updated[0] });
  return j(
    { success: errors.length === 0, action: 'bulk_updated', updated_count: updated.length, events: updated, not_found: notFound, errors },
    errors.length && !updated.length ? 400 : 200,
  );
}

export const onRequestOptions = preflight;

export const onRequest = async ({ request, env }: Ctx) => {
  if (request.method !== 'POST') return j({ success: false, error: 'method not allowed' }, 405);
  const auth = await adminAuth(request, env);
  if (auth !== 'key' && auth !== 'cookie') return j({ success: false, error: 'unauthorized' }, 401);
  const body = await readJson(request);
  if (body === undefined) return j({ success: false, error: 'invalid JSON body' }, 400);
  const soft = new URL(request.url).searchParams.get('soft') === 'true';
  try {
    if (body?.action === 'update') {
      if (typeof body.id !== 'string' || !body.id) return j({ success: false, error: 'id required' }, 400);
      const { fields, error } = sanitizeFields(body.fields);
      if (error) return j({ success: false, error }, 400);
      return await updateRows(env, [body.id], fields!, false);
    }
    if (body?.action === 'bulk_update') {
      if (!Array.isArray(body.ids) || !body.ids.length) return j({ success: false, error: 'ids[] required' }, 400);
      if (body.ids.length > 50) return j({ success: false, error: 'max 50 ids per request' }, 400);
      const { fields, error } = sanitizeFields(body.fields);
      if (error) return j({ success: false, error }, 400);
      return await updateRows(env, body.ids.map(String), fields!, true);
    }
    if (body?.action === 'delete') {
      if (typeof body.id !== 'string' || !body.id) return j({ success: false, error: 'id required' }, 400);
      const existing = await getEvent(env, body.id);
      if (!existing) return j({ success: false, error: 'not found' }, 404);
      if (soft) {
        const data = await updateEvent(env, body.id, { published: false });
        return j({ success: true, action: 'unpublished', event: data });
      }
      await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(body.id).run();
      return j({ success: true, action: 'deleted', event: existing });
    }
    return j({ success: false, error: 'action must be one of: update, bulk_update, delete' }, 400);
  } catch (e) {
    console.error('manage-event error:', e);
    return j({ success: false, error: e instanceof Error ? e.message : 'unknown error' }, 500);
  }
};

