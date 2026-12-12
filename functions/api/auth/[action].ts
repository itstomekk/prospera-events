/**
 * /api/auth/* — admin sign-in (the old site had no login; /admin and its API were open).
 *   GET  /api/auth/session            -> {admin, magic_link}
 *   POST /api/auth/login  {password}  -> 200 + HttpOnly session cookie | 401   (ADMIN_PASSWORD secret)
 *   POST /api/auth/magic  {email}     -> always {ok:true}; mails a one-time link only to ADMIN_EMAILS addresses
 *   POST /api/auth/verify {token}     -> 200 + session cookie | 401           (token single use, 15 minutes)
 *   POST /api/auth/logout             -> deletes the server-side session
 * Sessions live 12 hours in admin_sessions and are revoked by logout (or by deleting the row).
 */
import {
  type Ctx, clearCookie, createSession, json, nowIso, rateLimited, readJson, safeEqual, sameOrigin, sessionId, sha256,
} from '../../../server/lib';
import { sendEmail } from '../../../server/email';

const TOKEN_MS = 15 * 60_000;

export const onRequest = async ({ request, env, params }: Ctx) => {
  const action = Array.isArray(params.action) ? params.action[0] : params.action;
  if (action === 'session' && request.method === 'GET') {
    const id = await sessionId(request, env);
    return json({ admin: !!id, magic_link: !!(env.RESEND_API_KEY && env.EMAIL_FROM && env.ADMIN_EMAILS) });
  }
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!sameOrigin(request)) return json({ error: 'cross-origin request refused' }, 403);
  if (!env.SESSION_SECRET) return json({ error: 'Server configuration error' }, 500);

  if (action === 'login') {
    if (!env.ADMIN_PASSWORD) return json({ error: 'Server configuration error' }, 500);
    if (await rateLimited(env, request, 'login', 10, 15 * 60_000)) return json({ error: 'Too many attempts' }, 429);
    const body = await readJson(request);
    const ok = typeof body?.password === 'string' && safeEqual(body.password, env.ADMIN_PASSWORD);
    if (!ok) {
      await new Promise((r) => setTimeout(r, 600));
      return json({ ok: false, error: 'Wrong password' }, 401);
    }
    return json({ ok: true }, 200, { 'set-cookie': await createSession(env, 'password') });
  }

  if (action === 'magic') {
    if (await rateLimited(env, request, 'magic', 5, 15 * 60_000)) return json({ error: 'Too many requests' }, 429);
    const body = await readJson(request);
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: 'Enter a valid email' }, 422);
    const allowed = (env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (allowed.includes(email)) {
      const raw = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
      await env.DB.prepare('DELETE FROM login_tokens WHERE expires_at < ?').bind(nowIso()).run();
      await env.DB.prepare('INSERT INTO login_tokens (token_hash, email, expires_at) VALUES (?, ?, ?)')
        .bind(await sha256(raw), email, new Date(Date.now() + TOKEN_MS).toISOString())
        .run();
      const link = `${new URL(request.url).origin}/admin?token=${raw}`;
      await sendEmail(
        env,
        email,
        'Your Prospera.events admin sign-in link',
        `<p>Open this link within 15 minutes to sign in to the Prospera.events admin:</p><p><a href="${link}">${link}</a></p><p>If you did not ask for it, ignore this email.</p>`,
        `Open this link within 15 minutes to sign in to the Prospera.events admin:\n${link}\n\nIf you did not ask for it, ignore this email.`,
      );
    }
    return json({ ok: true }); // same answer for every address
  }

  if (action === 'verify') {
    if (await rateLimited(env, request, 'verify', 10, 15 * 60_000)) return json({ error: 'Too many attempts' }, 429);
    const body = await readJson(request);
    const token = typeof body?.token === 'string' ? body.token : '';
    if (!/^[0-9a-f]{48}$/.test(token)) return json({ ok: false, error: 'Invalid or expired link' }, 401);
    const res = await env.DB.prepare(
      'UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
    )
      .bind(nowIso(), await sha256(token), nowIso())
      .run();
    if (!res.meta.changes) return json({ ok: false, error: 'Invalid or expired link' }, 401);
    return json({ ok: true }, 200, { 'set-cookie': await createSession(env, 'magic-link') });
  }

  if (action === 'logout') {
    const id = await sessionId(request, env);
    if (id) await env.DB.prepare('DELETE FROM admin_sessions WHERE id = ?').bind(id).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  }
  return json({ error: 'not found' }, 404);
};
