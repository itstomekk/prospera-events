/**
 * /api/scrape-events — port of the `scrape-events` edge function used by /admin. Admin only (session cookie or
 * x-admin-key); the old function had no auth at all.
 *   POST {action:'delete_event'|'publish_event'|'unpublish_event', event_id}
 *   POST {action:'publish_all'}
 *   POST {action:'update_event', event_id, updates:{title,date,end_date,location,description,organizer,source_url}}
 *   POST {action:'add_source', name, url, source_type} / {action:'delete_source', source_id}
 *   POST {} or {source_id}  -> scrape every source (or one): plain fetch of the page, Workers AI extraction,
 *                              insert or update by fingerprint (new rows unpublished), scrape_logs row per source.
 * Firecrawl is gone, so pages that need JavaScript to render their events yield fewer or no events.
 */
import {
  type Ctx, type Env, adminAuth, computeFingerprint, insertEvent, json, nowIso, readJson, updateEvent, uuid,
} from '../../server/lib';
import { aiJson, fetchPage, htmlToText } from '../../server/ai';

const MAX_SOURCES_PER_RUN = 8;

async function scrapeSource(env: Env, source: any) {
  const logId = uuid();
  await env.DB.prepare('INSERT INTO scrape_logs (id, source_id, status, started_at) VALUES (?, ?, ?, ?)')
    .bind(logId, source.id, 'running', nowIso())
    .run();
  try {
    const html = await fetchPage(source.url);
    if (!html) throw new Error('Could not fetch page');
    const text = htmlToText(html);
    if (!text) throw new Error('No content scraped');
    const year = new Date().getUTCFullYear();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date());
    const parsed = await aiJson(
      env,
      `You are an event data extractor. Today is ${today}. Extract ALL events from the provided content. ` +
        `Fields per event: title (required), date (ISO 8601 with offset -06:00, required; use ${year} if no year is ` +
        `given; if only a month is mentioned use the 1st of that month; all times are Honduras local, UTC-6), ` +
        `end_date (ISO 8601 or null), location, description (up to 500 chars: what it is about and what to expect), ` +
        `organizer, source_url (a link to more info if available). Shape: {"events":[...]}. If none, {"events":[]}.`,
      `Extract events from this content scraped from ${source.url}:\n\n${text.slice(0, 15000)}`,
      4096,
    );
    const events: any[] = Array.isArray(parsed?.events) ? parsed.events : [];
    let added = 0;
    let updated = 0;
    for (const ev of events.slice(0, 100)) {
      if (!ev?.title || !ev?.date) continue;
      const d = new Date(String(ev.date));
      if (isNaN(d.getTime())) continue;
      if (d.getUTCFullYear() < year) d.setUTCFullYear(year); // old safety net: a stale year from the model
      let end: Date | null = ev.end_date ? new Date(String(ev.end_date)) : null;
      if (end && isNaN(end.getTime())) end = null;
      if (end && end.getUTCFullYear() < year) end.setUTCFullYear(year);
      const fingerprint = computeFingerprint(String(ev.title), d);
      const data = {
        title: String(ev.title).slice(0, 300),
        date: d.toISOString(),
        end_date: end ? end.toISOString() : null,
        location: ev.location ? String(ev.location).slice(0, 300) : null,
        description: ev.description ? String(ev.description).slice(0, 5000) : null,
        organizer: ev.organizer ? String(ev.organizer).slice(0, 300) : null,
        source_url: (ev.source_url && /^https?:\/\//.test(String(ev.source_url)) ? String(ev.source_url) : null) || source.url,
        source_id: source.id,
        fingerprint,
      };
      const existing = await env.DB.prepare('SELECT id FROM events WHERE fingerprint = ? LIMIT 1').bind(fingerprint).first<{ id: string }>();
      if (existing) {
        await updateEvent(env, existing.id, data);
        updated++;
      } else {
        await insertEvent(env, data);
        added++;
      }
    }
    await env.DB.prepare(
      'UPDATE scrape_logs SET status = ?, events_found = ?, events_added = ?, events_updated = ?, completed_at = ? WHERE id = ?',
    )
      .bind('completed', events.length, added, updated, nowIso(), logId)
      .run();
    await env.DB.prepare('UPDATE sources SET last_scraped_at = ? WHERE id = ?').bind(nowIso(), source.id).run();
    return { source: source.name, status: 'completed', events_found: events.length, events_added: added, events_updated: updated };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await env.DB.prepare('UPDATE scrape_logs SET status = ?, error_message = ?, completed_at = ? WHERE id = ?')
      .bind('failed', msg.slice(0, 1000), nowIso(), logId)
      .run();
    return { source: source.name, status: 'failed', error: msg };
  }
}

export const onRequestPost = async ({ request, env }: Ctx) => {
  const auth = await adminAuth(request, env);
  if (auth !== 'key' && auth !== 'cookie') return json({ error: 'Admin login required' }, 401);
  const body = (await readJson(request)) ?? {};
  const action = body.action;
  try {
    const ok = () => json({ success: true });
    if (action === 'delete_event' && body.event_id) {
      await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(String(body.event_id)).run();
      return ok();
    }
    if ((action === 'publish_event' || action === 'unpublish_event') && body.event_id) {
      await updateEvent(env, String(body.event_id), { published: action === 'publish_event' });
      return ok();
    }
    if (action === 'publish_all') {
      await env.DB.prepare('UPDATE events SET published = 1, updated_at = ? WHERE published = 0').bind(nowIso()).run();
      return ok();
    }
    if (action === 'update_event' && body.event_id && body.updates && typeof body.updates === 'object') {
      const allowed = ['title', 'date', 'end_date', 'location', 'description', 'organizer', 'source_url'];
      const updates: Record<string, unknown> = {};
      for (const k of allowed) if (body.updates[k] !== undefined) updates[k] = body.updates[k];
      if (typeof updates.title === 'string' && !updates.title.trim()) return json({ error: 'title cannot be empty' }, 422);
      for (const k of ['date', 'end_date']) {
        if (typeof updates[k] === 'string' && updates[k] && isNaN(new Date(updates[k] as string).getTime())) {
          return json({ error: `${k} is not a valid date` }, 422);
        }
        if (typeof updates[k] === 'string' && updates[k]) updates[k] = new Date(updates[k] as string).toISOString();
      }
      await updateEvent(env, String(body.event_id), updates);
      return ok();
    }
    if (action === 'add_source' && body.name && body.url) {
      if (!/^https?:\/\//i.test(String(body.url))) return json({ error: 'url must start with http(s)://' }, 422);
      const type = body.source_type === 'one_time' ? 'one_time' : 'recurring';
      await env.DB.prepare('INSERT INTO sources (id, url, name, source_type, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(uuid(), String(body.url).slice(0, 2000), String(body.name).slice(0, 200), type, nowIso())
        .run();
      return ok();
    }
    if (action === 'delete_source' && body.source_id) {
      await env.DB.prepare('DELETE FROM sources WHERE id = ?').bind(String(body.source_id)).run();
      return ok();
    }
    if (action) return json({ error: `unknown or incomplete action: ${action}` }, 400);

    const { results: sources } = body.source_id
      ? await env.DB.prepare('SELECT * FROM sources WHERE id = ?').bind(String(body.source_id)).all<any>()
      : await env.DB.prepare('SELECT * FROM sources ORDER BY last_scraped_at IS NOT NULL, last_scraped_at LIMIT ?')
          .bind(MAX_SOURCES_PER_RUN)
          .all<any>();
    const results = [];
    for (const source of sources) results.push(await scrapeSource(env, source));
    return json({ success: true, results });
  } catch (err) {
    console.error('scrape-events error:', err);
    return json({ error: err instanceof Error ? err.message : 'Unknown error' }, 500);
  }
};
