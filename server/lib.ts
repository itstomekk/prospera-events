// Shared helpers for the Pages Functions.
export interface Env {
  DB: D1Database;
  AI: Ai;
  SITE_URL?: string;
  PLACE_LISTINGS_URL?: string;
  PLACE_SUPABASE_KEY?: string; // publishable key of the old Prospera.place Supabase project
  ADMIN_PASSWORD?: string; // /admin password login
  SESSION_SECRET?: string; // signs session cookies, salts rate-limit keys
  EVENTS_ADMIN_KEY?: string; // x-admin-key for the machine APIs (events, events-admin, manage-event, submit-event)
  EVENTS_API_KEY?: string; // optional second key accepted by events-admin (old behaviour)
  ADMIN_EMAILS?: string; // comma-separated addresses allowed to get a magic link
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}

export type Ctx = EventContext<Env, string, Record<string, unknown>>;

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

// Machine APIs keep the old open CORS (callers authenticate with x-admin-key, not cookies).
export const OPEN_CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-admin-key',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
};
export const preflight = () => new Response(null, { status: 204, headers: OPEN_CORS });

export const nowIso = () => new Date().toISOString();
export const uuid = () => crypto.randomUUID();
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readJson(request: Request): Promise<any> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- crypto ---
const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}

export async function sha256(msg: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(msg)));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ------------------------------------------------------------ admin auth ---
const COOKIE = 'pe_admin';
const SESSION_MS = 12 * 3600_000;

export async function createSession(env: Env, via: string): Promise<string> {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET missing');
  const id = uuid();
  const exp = Date.now() + SESSION_MS;
  await env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(nowIso()).run();
  await env.DB.prepare('INSERT INTO admin_sessions (id, via, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(id, via, nowIso(), new Date(exp).toISOString())
    .run();
  const payload = `${id}.${exp}`;
  const value = `${payload}.${await hmac(env.SESSION_SECRET, payload)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MS / 1000}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export async function sessionId(request: Request, env: Env): Promise<string | null> {
  const value = readCookie(request, COOKIE);
  if (!value || !env.SESSION_SECRET) return null;
  const [id, exp, sig] = value.split('.');
  if (!id || !exp || !sig || Number(exp) < Date.now()) return null;
  if (!safeEqual(sig, await hmac(env.SESSION_SECRET, `${id}.${exp}`))) return null;
  const row = await env.DB.prepare('SELECT id FROM admin_sessions WHERE id = ? AND expires_at > ?').bind(id, nowIso()).first();
  return row ? id : null;
}

// A cookie-authenticated write must come from this site: reject a foreign Origin.
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true; // non-browser client; the cookie is SameSite=Lax anyway
  return origin === new URL(request.url).origin;
}

/**
 * Admin check used by every protected route.
 *  'key'     x-admin-key matched EVENTS_ADMIN_KEY (or EVENTS_API_KEY when allowApiKey)
 *  'cookie'  valid admin session cookie (and same-origin for writes)
 *  'invalid' an x-admin-key was sent but is wrong (old APIs answered 401)
 *  null      no credentials
 */
export async function adminAuth(
  request: Request,
  env: Env,
  opts: { allowApiKey?: boolean } = {},
): Promise<'key' | 'cookie' | 'invalid' | null> {
  const provided = request.headers.get('x-admin-key');
  if (provided) {
    const candidates = [env.EVENTS_ADMIN_KEY, opts.allowApiKey ? env.EVENTS_API_KEY : undefined].filter(
      (v): v is string => !!v,
    );
    let ok = false;
    for (const c of candidates) ok = safeEqual(provided, c) || ok;
    return ok ? 'key' : 'invalid';
  }
  if (await sessionId(request, env)) {
    if (request.method !== 'GET' && !sameOrigin(request)) return null;
    return 'cookie';
  }
  return null;
}

// ------------------------------------------------------------ rate limit ---
export function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';
}

/** Fixed-window limiter keyed by a salted hash of the client IP. Returns true when over the limit. */
export async function rateLimited(env: Env, request: Request, bucket: string, max: number, windowMs: number) {
  const key = `${bucket}:${(await sha256(`${env.SESSION_SECRET || 'pe'}|${clientIp(request)}`)).slice(0, 32)}`;
  const now = Date.now();
  const row = await env.DB.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').bind(key).first<{
    count: number;
    window_start: number;
  }>();
  if (!row || now - row.window_start > windowMs) {
    await env.DB.prepare(
      'INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start',
    )
      .bind(key, now)
      .run();
    return false;
  }
  if (row.count >= max) return true;
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
  return false;
}

// ------------------------------------------------------------ event rows ---
export const EVENT_COLUMNS = [
  'id', 'title', 'date', 'end_date', 'location', 'description', 'organizer', 'source_url', 'source_id',
  'fingerprint', 'raw_data', 'created_at', 'updated_at', 'published', 'tags', 'emoji', 'in_prospera',
  'view_count', 'external_provider', 'external_calendar_id', 'external_event_id', 'external_url',
  'external_updated_at', 'last_synced_at', 'sync_hash', 'deleted_at',
];
const BOOL = new Set(['published', 'in_prospera']);
const JSONCOLS = new Set(['tags', 'raw_data']);

/** D1 row -> the JSON shape PostgREST returned (booleans, arrays, objects). */
export function eventOut(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (BOOL.has(k)) out[k] = v === 1 || v === true;
    else if (JSONCOLS.has(k)) {
      if (v === null || v === undefined) out[k] = null;
      else {
        try {
          out[k] = JSON.parse(String(v));
        } catch {
          out[k] = null;
        }
      }
    } else out[k] = v;
  }
  return out;
}

/** JS values -> D1 bind values for the events table. */
export function eventIn(k: string, v: unknown): unknown {
  if (v === undefined) return null;
  if (BOOL.has(k)) return v ? 1 : 0;
  if (JSONCOLS.has(k)) return v === null ? null : JSON.stringify(v);
  return v;
}

export async function getEvent(env: Env, id: string) {
  const row = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first();
  return row ? eventOut(row) : null;
}

export async function insertEvent(env: Env, fields: Record<string, unknown>) {
  const now = nowIso();
  const row: Record<string, unknown> = {
    id: uuid(),
    created_at: now,
    updated_at: now,
    published: false,
    in_prospera: false,
    view_count: 0,
    tags: [],
    ...fields,
  };
  const cols = Object.keys(row).filter((k) => EVENT_COLUMNS.includes(k));
  await env.DB.prepare(`INSERT INTO events (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .bind(...cols.map((k) => eventIn(k, row[k])))
    .run();
  return (await getEvent(env, row.id as string))!;
}

export async function updateEvent(env: Env, id: string, patch: Record<string, unknown>) {
  const cols = Object.keys(patch).filter((k) => EVENT_COLUMNS.includes(k) && k !== 'id');
  if (!cols.includes('updated_at')) {
    cols.push('updated_at');
    patch = { ...patch, updated_at: nowIso() };
  }
  const res = await env.DB.prepare(`UPDATE events SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
    .bind(...cols.map((k) => eventIn(k, patch[k])), id)
    .run();
  if (!res.meta.changes) return null;
  return getEvent(env, id);
}

export async function audit(
  env: Env,
  entry: { event_id: string | null; action: string; before_json?: unknown; after_json?: unknown; actor?: string },
) {
  try {
    await env.DB.prepare(
      'INSERT INTO event_audit_log (id, event_id, action, actor, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(
        uuid(),
        entry.event_id,
        entry.action,
        entry.actor ?? 'admin-key',
        entry.before_json === undefined || entry.before_json === null ? null : JSON.stringify(entry.before_json),
        entry.after_json === undefined || entry.after_json === null ? null : JSON.stringify(entry.after_json),
        nowIso(),
      )
      .run();
  } catch (e) {
    console.error('audit log write failed:', e);
  }
}

// ------------------------------------------------ Honduras time / titles ---
const HN_TZ = 'America/Tegucigalpa';
const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: HN_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export function hnDateKey(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (isNaN(d.getTime())) throw new Error('invalid date');
  const o = Object.fromEntries(keyFmt.formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>;
  return `${o.year}-${o.month}-${o.day}`;
}

export function normalizeTitle(title: string): string {
  return String(title).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 50);
}

export function computeFingerprint(title: string, date: string | Date): string {
  return `${normalizeTitle(title)}_${hnDateKey(date)}`;
}

// Parse a date input. If no timezone offset is present, assume Honduras (-06:00).
export function parseEventDate(input: string): string {
  if (typeof input !== 'string') throw new Error('date must be a string');
  const trimmed = input.trim();
  const hasTz = /(Z|[+\-]\d{2}:?\d{2})$/.test(trimmed);
  const withTz = hasTz ? trimmed : `${trimmed}${trimmed.includes('T') ? '' : 'T00:00:00'}-06:00`;
  const d = new Date(withTz);
  if (isNaN(d.getTime())) throw new Error(`unparseable date: ${input}`);
  return d.toISOString();
}

const locTokens = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w && w.length > 1 && w !== 'the');

// "Trivia Night at Thirsty Turtle" + location "Thirsty Turtle" -> "Trivia Night".
export function stripLocationFromTitle(title?: string | null, location?: string | null): string {
  const t = (title || '').trim();
  if (!t || !location) return t;
  const locSet = new Set(locTokens(location));
  if (!locSet.size) return t;
  const sepRe = /\s*(?:[@]|\bat\b|\bin\b|\binside\b|,|[-–—|])\s*/gi;
  let best: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = sepRe.exec(t)) !== null) {
    const head = t.slice(0, match.index).trim().replace(/[\s,\-–—|@:]+$/, '');
    const tail = t.slice(match.index + match[0].length).trim();
    if (head.length < 3 || !tail) continue;
    const tailTokens = locTokens(tail);
    if (!tailTokens.length) continue;
    const overlap = tailTokens.filter((w) => locSet.has(w)).length;
    if (overlap === tailTokens.length) best = head;
  }
  return best ?? t;
}

export const cap = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : v);
