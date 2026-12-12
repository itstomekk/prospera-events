/**
 * /api/events — port of the `events` edge function (plus the public reads the frontend made through
 * the Supabase client).
 *
 *   GET ?id=<uuid>                    one event -> {success, count:1, events:[row]} | 404 (published only unless admin)
 *   GET ?from=&to=&q=&tag=&in_prospera=&published=&order=date.asc|date.desc|created_at.desc&limit=&offset=
 *                                     -> {success, count, events}. Public callers only see published rows;
 *                                     `published` is honoured for admins only. limit max 1000.
 *   PATCH {id, fields}                admin (x-admin-key or session): update, recomputes fingerprint, 409 on collision
 *   DELETE ?id= | {ids:[...]} [&hard=true]  admin: unpublish (default) or hard delete, max 50 ids
 */
import {
  type Ctx, OPEN_CORS, adminAuth, computeFingerprint, eventOut, json, nowIso, parseEventDate, preflight,
  readJson, updateEvent,
} from '../../server/lib';

const WRITABLE_FIELDS = [
  'title', 'date', 'end_date', 'location', 'description', 'organizer', 'source_url', 'source_id', 'tags', 'emoji',
  'in_prospera', 'published',
];
const j = (body: unknown, status = 200) => json(body, status, OPEN_CORS);

export const onRequestOptions = preflight;

export const onRequest = async (ctx: Ctx) => {
  const { request, env } = ctx;
  const auth = await adminAuth(request, env);
  if (auth === 'invalid') return j({ success: false, error: 'invalid admin key' }, 401);
  const admin = auth === 'key' || auth === 'cookie';
  try {
    if (request.method === 'GET') return await handleGet(ctx, admin);
    if (request.method === 'PATCH') return await handlePatch(ctx, admin);
    if (request.method === 'DELETE') return await handleDelete(ctx, admin);
    return j({ success: false, error: 'method not allowed' }, 405);
  } catch (e) {
    console.error('events endpoint error:', e);
    return j({ success: false, error: e instanceof Error ? e.message : 'unknown error' }, 500);
  }
};

const ORDER: Record<string, string> = {
  'date.asc': 'date ASC',
  'date.desc': 'date DESC',
  'created_at.desc': 'created_at DESC',
};

async function handleGet({ request, env }: Ctx, admin: boolean) {
  const p = new URL(request.url).searchParams;
  const id = p.get('id');
  if (id) {
    const row = await env.DB.prepare(`SELECT * FROM events WHERE id = ?${admin ? '' : ' AND published = 1'}`).bind(id).first();
    if (!row) return j({ success: false, error: 'not found' }, 404);
    return j({ success: true, count: 1, events: [eventOut(row)] });
  }
  const order = p.get('order') ?? 'date.asc';
  if (!ORDER[order]) return j({ success: false, error: `invalid order: ${order}` }, 400);
  const limit = Math.min(Number(p.get('limit') ?? 100) || 100, 1000);
  const offset = Math.max(Number(p.get('offset') ?? 0) || 0, 0);

  const where: string[] = [];
  const binds: unknown[] = [];
  const published = p.get('published');
  if (!admin) where.push('published = 1');
  else if (published === 'true' || published === 'false') {
    where.push('published = ?');
    binds.push(published === 'true' ? 1 : 0);
  }
  const range = (name: string, op: string) => {
    const v = p.get(name);
    if (!v) return;
    where.push(`date ${op} ?`);
    binds.push(parseEventDate(v));
  };
  try {
    range('from', '>=');
    range('to', '<=');
  } catch (e) {
    return j({ success: false, error: (e as Error).message }, 400);
  }
  const inProspera = p.get('in_prospera');
  if (inProspera === 'true' || inProspera === 'false') {
    where.push('in_prospera = ?');
    binds.push(inProspera === 'true' ? 1 : 0);
  }
  const tag = p.get('tag');
  if (tag) {
    where.push('EXISTS (SELECT 1 FROM json_each(events.tags) WHERE json_each.value = ?)');
    binds.push(tag);
  }
  const q = p.get('q');
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\' OR organizer LIKE ? ESCAPE '\\')");
    binds.push(like, like, like);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM events ${w}`).bind(...binds).first<{ n: number }>();
  const { results } = await env.DB.prepare(`SELECT * FROM events ${w} ORDER BY ${ORDER[order]} LIMIT ? OFFSET ?`)
    .bind(...binds, limit, offset)
    .all();
  return j({ success: true, count: total?.n ?? results.length, events: results.map(eventOut) });
}

async function handlePatch({ request, env }: Ctx, admin: boolean) {
  if (!admin) return j({ success: false, error: 'admin required' }, 401);
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return j({ success: false, error: 'invalid body' }, 400);
  const { id, fields } = body as { id?: string; fields?: Record<string, unknown> };
  if (!id) return j({ success: false, error: 'id required' }, 400);
  if (!fields || typeof fields !== 'object') return j({ success: false, error: 'fields required' }, 400);
  const unknown = Object.keys(fields).filter((k) => !WRITABLE_FIELDS.includes(k));
  if (unknown.length) return j({ success: false, error: `unknown field(s): ${unknown.join(', ')}` }, 400);

  const existing = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first<any>();
  if (!existing) return j({ success: false, error: 'not found' }, 404);
  const update: Record<string, unknown> = { ...fields };
  try {
    if (typeof update.date === 'string') update.date = parseEventDate(update.date);
    if (typeof update.end_date === 'string' && update.end_date) update.end_date = parseEventDate(update.end_date);
  } catch (e) {
    return j({ success: false, error: (e as Error).message }, 400);
  }
  if ('title' in update || 'date' in update) {
    const fp = computeFingerprint(String(update.title ?? existing.title), String(update.date ?? existing.date));
    if (fp !== existing.fingerprint) {
      const collide = await env.DB.prepare('SELECT id FROM events WHERE fingerprint = ? AND id != ?').bind(fp, id).first<{ id: string }>();
      if (collide) return j({ success: false, error: 'fingerprint collision', conflict_id: collide.id }, 409);
      update.fingerprint = fp;
    }
  }
  const event = await updateEvent(env, id, update);
  return j({ success: true, event });
}

async function handleDelete({ request, env }: Ctx, admin: boolean) {
  if (!admin) return j({ success: false, error: 'admin required' }, 401);
  const url = new URL(request.url);
  const hard = url.searchParams.get('hard') === 'true';
  const single = url.searchParams.get('id');
  let ids: string[] = [];
  if (single) ids = [single];
  else {
    const body = await readJson(request);
    if (body && Array.isArray(body.ids)) ids = body.ids.filter((x: unknown) => typeof x === 'string');
  }
  if (!ids.length) return j({ success: false, error: 'id or ids[] required' }, 400);
  if (ids.length > 50) return j({ success: false, error: 'max 50 ids per request' }, 400);
  const marks = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT id FROM events WHERE id IN (${marks})`).bind(...ids).all<{ id: string }>();
  const foundIds = new Set(results.map((r) => r.id));
  const found = ids.filter((i) => foundIds.has(i));
  const notFound = ids.filter((i) => !foundIds.has(i));
  if (!found.length) return j({ success: true, [hard ? 'deleted' : 'unpublished']: [], not_found: notFound });
  const fm = found.map(() => '?').join(',');
  if (hard) {
    await env.DB.prepare(`DELETE FROM events WHERE id IN (${fm})`).bind(...found).run();
    return j({ success: true, deleted: found, not_found: notFound });
  }
  await env.DB.prepare(`UPDATE events SET published = 0, updated_at = ? WHERE id IN (${fm})`).bind(nowIso(), ...found).run();
  return j({ success: true, unpublished: found, not_found: notFound });
}
