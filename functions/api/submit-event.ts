/**
 * /api/submit-event — port of the `submit-event` edge function (public form at /submit, and batch imports).
 *   POST {title, date, end_date?, location?, description?, organizer?, source_url?, tags?, emoji?, in_prospera?}
 *   POST [ ...up to 50 events (10 without admin key) ]
 * Admin-only fields (published, source_id) are ignored without x-admin-key / session. Anonymous submissions are
 * published immediately, as before. A same Honduras-day event with the same fingerprint or >=60% title overlap is
 * merged (empty fields filled) instead of duplicated. Anonymous callers: 20 requests per hour per IP.
 */
import {
  type Ctx, type Env, OPEN_CORS, adminAuth, cap, computeFingerprint, hnDateKey, insertEvent, json, nowIso,
  parseEventDate, preflight, rateLimited, readJson, stripLocationFromTitle, updateEvent,
} from '../../server/lib';

const j = (body: unknown, status = 200) => json(body, status, OPEN_CORS);
const PUBLIC_FIELDS = new Set(['title', 'date', 'end_date', 'location', 'description', 'organizer', 'source_url', 'tags', 'emoji', 'in_prospera']);
const ADMIN_ONLY_FIELDS = new Set(['published', 'source_id']);

async function processOne(env: Env, input: unknown, admin: boolean): Promise<{ _status: 'created' | 'updated'; data: any }> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('event must be an object');
  const obj = { ...(input as Record<string, unknown>) };
  const unknown = Object.keys(obj).filter((k) => !PUBLIC_FIELDS.has(k) && !ADMIN_ONLY_FIELDS.has(k));
  if (unknown.length) throw new Error(`unknown field(s): ${unknown.join(', ')}`);
  if (!admin) for (const k of Object.keys(obj)) if (ADMIN_ONLY_FIELDS.has(k)) delete obj[k];

  const rawTitle = obj.title;
  if (!rawTitle || typeof rawTitle !== 'string' || !rawTitle.trim()) throw new Error('title is required');
  if (rawTitle.length > 300) throw new Error('title must be at most 300 characters');
  for (const [k, max] of [['location', 300], ['organizer', 300], ['source_url', 2000], ['description', 10000], ['emoji', 16]] as const) {
    const v = obj[k];
    if (v !== undefined && v !== null && typeof v !== 'string') throw new Error(`${k} must be a string`);
    if (typeof v === 'string' && v.length > max) throw new Error(`${k} must be at most ${max} characters`);
  }
  if (typeof obj.source_url === 'string' && obj.source_url && !/^https?:\/\//i.test(obj.source_url)) {
    throw new Error('source_url must be an http(s) URL');
  }
  const title = stripLocationFromTitle(rawTitle, (obj.location as string) ?? null) || rawTitle;
  const date = obj.date;
  if (!date || typeof date !== 'string') throw new Error('date is required');
  const isoDate = parseEventDate(date);
  const isoEnd = obj.end_date && typeof obj.end_date === 'string' ? parseEventDate(obj.end_date) : null;
  const fingerprint = computeFingerprint(title, isoDate);

  const payload: Record<string, unknown> = {
    title,
    date: isoDate,
    end_date: isoEnd,
    location: obj.location ?? null,
    description: obj.description ?? null,
    organizer: obj.organizer ?? null,
    source_url: obj.source_url ?? null,
    fingerprint,
    published: admin && typeof obj.published === 'boolean' ? obj.published : true,
  };
  if (Array.isArray(obj.tags)) payload.tags = obj.tags.filter((t) => typeof t === 'string').slice(0, 20).map((t) => cap(t, 40));
  if (typeof obj.emoji === 'string') payload.emoji = obj.emoji;
  if (typeof obj.in_prospera === 'boolean') payload.in_prospera = obj.in_prospera;
  if (admin && typeof obj.source_id === 'string') payload.source_id = obj.source_id;

  // Same-day duplicate on the Honduras calendar day.
  const dayKey = hnDateKey(isoDate);
  const dayStart = new Date(`${dayKey}T00:00:00-06:00`).toISOString();
  const dayEnd = new Date(`${dayKey}T23:59:59-06:00`).toISOString();
  const tokens = (s: string) => new Set(String(s).toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2));
  const submittedTokens = tokens(title);
  const { results: sameDay } = await env.DB.prepare(
    'SELECT id, title, fingerprint, description, location, organizer, source_url, tags, emoji, in_prospera FROM events WHERE date >= ? AND date <= ?',
  )
    .bind(dayStart, dayEnd)
    .all<any>();
  let existing = sameDay.find((e) => e.fingerprint === fingerprint) ?? null;
  if (!existing) {
    for (const c of sameDay) {
      const cTokens = tokens(c.title);
      if (!submittedTokens.size || !cTokens.size) continue;
      const overlap = [...submittedTokens].filter((t) => cTokens.has(t)).length;
      if (overlap / Math.min(submittedTokens.size, cTokens.size) >= 0.6) {
        existing = c;
        break;
      }
    }
  }
  if (existing) {
    const exTags = existing.tags ? JSON.parse(existing.tags) : null;
    const merged: Record<string, unknown> = {
      title: existing.title || title,
      location: existing.location || payload.location,
      description: existing.description || payload.description,
      organizer: existing.organizer || payload.organizer,
      source_url: existing.source_url || payload.source_url,
      tags: (exTags && exTags.length ? exTags : payload.tags) ?? exTags,
      emoji: existing.emoji || payload.emoji || null,
      in_prospera: existing.in_prospera === 1 || payload.in_prospera === true,
      updated_at: nowIso(),
    };
    const data = await updateEvent(env, existing.id, merged);
    return { _status: 'updated', data };
  }
  const data = await insertEvent(env, payload);
  return { _status: 'created', data };
}

export const onRequestOptions = preflight;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const auth = await adminAuth(request, env);
  if (auth === 'invalid') return j({ success: false, error: 'invalid admin key' }, 401);
  const admin = auth === 'key' || auth === 'cookie';
  if (!admin && (await rateLimited(env, request, 'submit', 20, 3600_000))) {
    return j({ success: false, error: 'Too many submissions, try again later' }, 429);
  }
  const body = await readJson(request);
  if (body === undefined) return j({ success: false, error: 'invalid JSON body' }, 400);

  if (Array.isArray(body)) {
    if (body.length === 0) return j({ success: true, results: [] });
    const max = admin ? 50 : 10;
    if (body.length > max) return j({ success: false, error: `max ${max} events per batch` }, 400);
    const results = [];
    for (let i = 0; i < body.length; i++) {
      try {
        const ev = await processOne(env, body[i], admin);
        results.push({ index: i, action: ev._status === 'created' ? 'created' : 'duplicate', status: ev._status, event: ev.data });
      } catch (e) {
        results.push({ index: i, status: 'error', error: e instanceof Error ? e.message : String(e) });
      }
    }
    return j({ success: true, results });
  }
  try {
    const ev = await processOne(env, body, admin);
    return j({ success: true, action: ev._status === 'created' ? 'created' : 'duplicate', event: ev.data });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const status = /required|unknown|unparseable|must be/.test(msg) ? 400 : 500;
    return j({ success: false, error: msg }, status);
  }
};
