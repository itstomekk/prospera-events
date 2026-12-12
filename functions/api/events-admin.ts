/**
 * /api/events-admin — port of the `events-admin` edge function: provider-agnostic admin REST API.
 * Auth: x-admin-key (EVENTS_ADMIN_KEY or EVENTS_API_KEY), or an admin session cookie.
 *
 *   GET  ?id=&external_provider=&external_calendar_id=&external_event_id=&published=&from=&to=&q=
 *        &order=<date|created_at|updated_at|title|last_synced_at>.<asc|desc>&limit(<=500)&offset
 *        -> {success, count, limit, offset, events}
 *   POST {action: create|update|upsert|bulk_upsert|soft_delete|restore|hard_delete, ..., dry_run?}
 * Identity is the UUID or the (external_provider, external_calendar_id, external_event_id) triple; title/date
 * fingerprints never match or merge here. Every write is recorded in event_audit_log.
 */
import {
  type Ctx, type Env, OPEN_CORS, adminAuth, audit, computeFingerprint, eventOut, getEvent, insertEvent, json,
  nowIso, preflight, readJson, updateEvent, uuid,
} from '../../server/lib';

const j = (body: unknown, status = 200) => json(body, status, OPEN_CORS);

const WRITABLE = new Set([
  'title', 'date', 'end_date', 'location', 'description', 'organizer', 'source_url', 'tags', 'emoji', 'in_prospera',
  'published', 'external_provider', 'external_calendar_id', 'external_event_id', 'external_url', 'external_updated_at',
  'sync_hash', 'last_synced_at',
]);
const TIMESTAMP_FIELDS = ['date', 'end_date', 'external_updated_at', 'last_synced_at'];

class ValidationError extends Error {}

function parseTimestamp(field: string, value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${field} must be an ISO 8601 timestamp string`);
  const d = new Date(value);
  if (isNaN(d.getTime())) throw new ValidationError(`${field} is not a valid ISO 8601 timestamp: ${value}`);
  return d.toISOString();
}

function sanitize(raw: unknown, opts: { requireCore: boolean; existing?: Record<string, any> }) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ValidationError('event/fields must be an object');
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!WRITABLE.has(k)) throw new ValidationError(`unknown field: ${k}`);
    if (v === null) {
      out[k] = null;
      continue;
    }
    if (TIMESTAMP_FIELDS.includes(k)) {
      out[k] = parseTimestamp(k, v);
      continue;
    }
    if (k === 'tags') {
      if (!Array.isArray(v) || v.some((t) => typeof t !== 'string')) throw new ValidationError('tags must be an array of strings');
      out[k] = v;
      continue;
    }
    if (k === 'in_prospera' || k === 'published') {
      if (typeof v !== 'boolean') throw new ValidationError(`${k} must be a boolean`);
      out[k] = v;
      continue;
    }
    if (typeof v !== 'string') throw new ValidationError(`${k} must be a string`);
    out[k] = v;
  }
  if (opts.requireCore) {
    if (!out.title) throw new ValidationError('title is required');
    if (!out.date) throw new ValidationError('date is required');
  }
  const effDate = (out.date ?? opts.existing?.date) as string | undefined;
  const effEnd = ('end_date' in out ? out.end_date : opts.existing?.end_date) as string | null | undefined;
  if (effDate && effEnd && new Date(effEnd).getTime() < new Date(effDate).getTime()) {
    throw new ValidationError('end_date cannot be earlier than date');
  }
  const idParts = ['external_provider', 'external_calendar_id', 'external_event_id'];
  if (idParts.some((f) => f in out)) {
    const merged = idParts.map((f) => (f in out ? out[f] : opts.existing?.[f]));
    const present = merged.filter((v) => v !== null && v !== undefined && v !== '').length;
    if (present !== 0 && present !== 3) {
      throw new ValidationError('external_provider, external_calendar_id and external_event_id must all be provided or all be absent');
    }
  }
  return out;
}

const hasExternalIdentity = (f: Record<string, unknown>) => !!(f.external_provider && f.external_calendar_id && f.external_event_id);

async function findByExternalIdentity(env: Env, f: Record<string, unknown>) {
  const row = await env.DB.prepare(
    'SELECT * FROM events WHERE external_provider = ? AND external_calendar_id = ? AND external_event_id = ?',
  )
    .bind(f.external_provider, f.external_calendar_id, f.external_event_id)
    .first();
  return row ? eventOut(row) : null;
}

function isUnchanged(row: Record<string, any>, patch: Record<string, unknown>) {
  return Object.entries(patch).every(([k, v]) => {
    const cur = row[k];
    if (Array.isArray(v) || Array.isArray(cur)) return JSON.stringify(cur ?? null) === JSON.stringify(v ?? null);
    if (TIMESTAMP_FIELDS.includes(k)) {
      if (cur == null || v == null) return (cur ?? null) === (v ?? null);
      return new Date(cur).getTime() === new Date(v as string).getTime();
    }
    return (cur ?? null) === (v ?? null);
  });
}

type Result = { status: number; body: any };

async function doCreate(env: Env, rawEvent: unknown, dryRun: boolean): Promise<Result> {
  const fields = sanitize(rawEvent, { requireCore: true });
  if (hasExternalIdentity(fields)) {
    const existing = await findByExternalIdentity(env, fields);
    if (existing) {
      return { status: 409, body: { success: false, error: 'external event already exists', existing_id: existing.id, action: 'conflict' } };
    }
  }
  const payload = {
    ...fields,
    fingerprint: hasExternalIdentity(fields)
      ? `ext:${fields.external_provider}:${fields.external_calendar_id}:${fields.external_event_id}`
      : `${computeFingerprint(fields.title as string, fields.date as string)}_${uuid().slice(0, 8)}`,
    published: fields.published ?? true,
    last_synced_at: fields.last_synced_at ?? nowIso(),
  };
  if (dryRun) return { status: 200, body: { success: true, action: 'created', dry_run: true, event: payload } };
  const data = await insertEvent(env, payload);
  await audit(env, { event_id: data.id as string, action: 'create', after_json: data });
  return { status: 200, body: { success: true, action: 'created', event: data } };
}

async function doUpdate(env: Env, id: unknown, rawFields: unknown, dryRun: boolean): Promise<Result> {
  if (typeof id !== 'string' || !id) throw new ValidationError('id is required');
  const existing = await getEvent(env, id);
  if (!existing) return { status: 404, body: { success: false, error: 'event not found', id } };
  const fields = sanitize(rawFields, { requireCore: false, existing });
  if (!Object.keys(fields).length) throw new ValidationError('no writable fields provided');
  if (isUnchanged(existing, fields)) return { status: 200, body: { success: true, action: 'unchanged', event: existing, dry_run: dryRun || undefined } };
  if (dryRun) return { status: 200, body: { success: true, action: 'updated', dry_run: true, event: { ...existing, ...fields } } };
  const data = await updateEvent(env, id, fields);
  await audit(env, { event_id: id, action: 'update', before_json: existing, after_json: data });
  return { status: 200, body: { success: true, action: 'updated', event: data } };
}

async function doUpsert(env: Env, rawEvent: unknown, dryRun: boolean): Promise<Result> {
  const fields = sanitize(rawEvent, { requireCore: false });
  if (!hasExternalIdentity(fields)) {
    throw new ValidationError('upsert requires external_provider, external_calendar_id and external_event_id');
  }
  const existing = await findByExternalIdentity(env, fields);
  if (!existing) return doCreate(env, rawEvent, dryRun);
  const patchFields = sanitize(rawEvent, { requireCore: false, existing });
  if (isUnchanged(existing, patchFields)) return { status: 200, body: { success: true, action: 'unchanged', event: existing, dry_run: dryRun || undefined } };
  if (dryRun) {
    return { status: 200, body: { success: true, action: 'updated', dry_run: true, existing_id: existing.id, event: { ...existing, ...patchFields } } };
  }
  const data = await updateEvent(env, existing.id as string, { ...patchFields, last_synced_at: nowIso() });
  await audit(env, { event_id: existing.id as string, action: 'upsert', before_json: existing, after_json: data });
  return { status: 200, body: { success: true, action: 'updated', event: data } };
}

async function doBulkUpsert(env: Env, events: unknown, dryRun: boolean): Promise<Result> {
  if (!Array.isArray(events)) throw new ValidationError('events must be an array');
  if (!events.length) return { status: 200, body: { success: true, summary: { created: 0, updated: 0, unchanged: 0, errors: 0 }, results: [] } };
  if (events.length > 500) throw new ValidationError('max 500 events per bulk_upsert');
  const results: any[] = [];
  const summary = { created: 0, updated: 0, unchanged: 0, errors: 0 };
  for (let index = 0; index < events.length; index++) {
    try {
      const r = await doUpsert(env, events[index], dryRun);
      if (r.body.success) {
        const action = r.body.action as 'created' | 'updated' | 'unchanged';
        summary[action] += 1;
        results.push({ index, action, event_id: r.body.event?.id ?? null });
      } else {
        summary.errors += 1;
        results.push({ index, action: r.body.action ?? 'error', error: r.body.error, event_id: r.body.existing_id ?? null });
      }
    } catch (e) {
      summary.errors += 1;
      results.push({ index, action: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { status: 200, body: { success: results.length === events.length && summary.errors === 0, dry_run: dryRun || undefined, summary, results } };
}

async function doStateChange(env: Env, id: unknown, action: 'soft_delete' | 'restore' | 'hard_delete', dryRun: boolean): Promise<Result> {
  if (typeof id !== 'string' || !id) throw new ValidationError('id is required');
  const existing = await getEvent(env, id);
  if (!existing) return { status: 404, body: { success: false, error: 'event not found', id } };
  if (action === 'hard_delete') {
    if (dryRun) return { status: 200, body: { success: true, action: 'hard_deleted', dry_run: true, event: existing } };
    await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(id).run();
    await audit(env, { event_id: id, action: 'hard_delete', before_json: existing });
    return { status: 200, body: { success: true, action: 'hard_deleted', event: existing } };
  }
  const patch = action === 'soft_delete' ? { published: false, deleted_at: nowIso() } : { published: true, deleted_at: null };
  if (dryRun) return { status: 200, body: { success: true, action, dry_run: true, event: { ...existing, ...patch } } };
  const data = await updateEvent(env, id, patch);
  await audit(env, { event_id: id, action, before_json: existing, after_json: data });
  return { status: 200, body: { success: true, action, event: data } };
}

async function doRead(env: Env, url: URL): Promise<Result> {
  const p = url.searchParams;
  const where: string[] = [];
  const binds: unknown[] = [];
  const id = p.get('id');
  if (id) {
    where.push('id = ?');
    binds.push(id);
  }
  for (const f of ['external_provider', 'external_calendar_id', 'external_event_id']) {
    const v = p.get(f);
    if (v) {
      where.push(`${f} = ?`);
      binds.push(v);
    }
  }
  const published = p.get('published');
  if (published === 'true' || published === 'false') {
    where.push('published = ?');
    binds.push(published === 'true' ? 1 : 0);
  }
  const from = p.get('from');
  if (from) {
    where.push('date >= ?');
    binds.push(parseTimestamp('from', from));
  }
  const to = p.get('to');
  if (to) {
    where.push('date <= ?');
    binds.push(parseTimestamp('to', to));
  }
  const search = p.get('q');
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\' OR organizer LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')");
    binds.push(like, like, like, like);
  }
  const [col, dir] = (p.get('order') ?? 'date.asc').split('.');
  if (!['date', 'created_at', 'updated_at', 'title', 'last_synced_at'].includes(col)) throw new ValidationError(`unsupported order column: ${col}`);
  const limit = Math.min(Math.max(parseInt(p.get('limit') ?? '100', 10) || 100, 1), 500);
  const offset = Math.max(parseInt(p.get('offset') ?? '0', 10) || 0, 0);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM events ${w}`).bind(...binds).first<{ n: number }>();
  const { results } = await env.DB.prepare(`SELECT * FROM events ${w} ORDER BY ${col} ${dir === 'desc' ? 'DESC' : 'ASC'} LIMIT ? OFFSET ?`)
    .bind(...binds, limit, offset)
    .all();
  return { status: 200, body: { success: true, count: total?.n ?? results.length, limit, offset, events: results.map(eventOut) } };
}

export const onRequestOptions = preflight;

export const onRequest = async ({ request, env }: Ctx) => {
  const auth = await adminAuth(request, env, { allowApiKey: true });
  if (auth !== 'key' && auth !== 'cookie') return j({ success: false, error: 'unauthorized' }, 401);
  try {
    if (request.method === 'GET') {
      const r = await doRead(env, new URL(request.url));
      return j(r.body, r.status);
    }
    if (request.method !== 'POST') return j({ success: false, error: 'method not allowed' }, 405);
    const body = await readJson(request);
    if (body === undefined) return j({ success: false, error: 'invalid JSON body' }, 400);
    const dryRun = body?.dry_run === true;
    let r: Result;
    switch (body?.action) {
      case 'create': r = await doCreate(env, body.event, dryRun); break;
      case 'update': r = await doUpdate(env, body.id, body.fields, dryRun); break;
      case 'upsert': r = await doUpsert(env, body.event, dryRun); break;
      case 'bulk_upsert': r = await doBulkUpsert(env, body.events, dryRun); break;
      case 'soft_delete': r = await doStateChange(env, body.id, 'soft_delete', dryRun); break;
      case 'restore': r = await doStateChange(env, body.id, 'restore', dryRun); break;
      case 'hard_delete': r = await doStateChange(env, body.id, 'hard_delete', dryRun); break;
      default:
        return j({ success: false, error: 'action must be one of: create, update, upsert, bulk_upsert, soft_delete, restore, hard_delete' }, 400);
    }
    return j(r.body, r.status);
  } catch (e) {
    if (e instanceof ValidationError) return j({ success: false, error: e.message }, 400);
    console.error('events-admin error:', e);
    return j({ success: false, error: e instanceof Error ? e.message : 'unknown error' }, 500);
  }
};
