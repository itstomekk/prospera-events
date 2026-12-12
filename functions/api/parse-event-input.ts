/**
 * /api/parse-event-input — port of the `parse-event-input` edge function (Submit page "Parse" button).
 *   POST {input} -> {success, events:[{title,date,end_date,location,description,organizer,source_url,images,missing}]}
 * URLs in the input (max 5) are fetched with plain fetch (Firecrawl is gone); text goes to Workers AI.
 * Public, 15 requests per hour per IP.
 */
import { type Ctx, json, rateLimited, readJson, stripLocationFromTitle } from '../../server/lib';
import { aiJson, fetchPage, htmlToText } from '../../server/ai';

const URL_RE = /https?:\/\/[^\s<>"')]+/gi;
const IMG_URL_RE = /https?:\/\/[^\s<>"')]+\.(?:jpe?g|png|webp|gif|avif)(?:[^\s<>"')]*)?/gi;

function extractImages(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.match(/!\[[^\]]*\]\(([^)]+)\)/g) || []) {
    const u = m.match(/\(([^)]+)\)/)?.[1];
    if (u && /^https?:\/\//.test(u)) out.add(u.split(/\s/)[0]);
  }
  const og =
    text.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    text.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (og?.[1] && /^https?:\/\//.test(og[1])) out.add(og[1].replace(/&amp;/g, '&'));
  for (const t of text.match(/<img[^>]+src=["']([^"']+)["']/gi) || []) {
    const u = t.match(/src=["']([^"']+)["']/i)?.[1];
    if (u && /^https?:\/\//.test(u)) out.add(u);
  }
  for (const u of text.match(IMG_URL_RE) || []) out.add(u.replace(/[)\].,;!?]+$/, ''));
  return Array.from(out).slice(0, 6);
}

const toHnIso = (s: unknown): string | null => {
  if (!s || typeof s !== 'string') return null;
  if (/[Zz]|[+-]\d{2}:?\d{2}$/.test(s)) return s;
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  return `${s.length === 10 ? `${s}T00:00:00` : s}-06:00`;
};

const SYSTEM = (today: string) =>
  `You extract event details from raw input that may include URLs, fetched page text and free-form descriptions. ` +
  `There may be ONE or MULTIPLE events. Today is ${today} (Honduras). All times are Honduras local time (UTC-6). ` +
  `Return ISO 8601 timestamps WITHOUT a timezone suffix (e.g. 2026-05-16T10:00:00). If no year is given, use the next ` +
  `upcoming date. If a field is unknown, use an empty string. Be generous with descriptions (up to 500 chars). ` +
  `Shape: {"events":[{"title":"","date":"","end_date":"","location":"","description":"","organizer":"","source_url":""}]}`;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const body = await readJson(request);
  const input = body?.input;
  if (!input || typeof input !== 'string' || !input.trim()) return json({ success: false, error: 'input is required' }, 400);
  if (input.length > 20_000) return json({ success: false, error: 'input too long (max 20000 characters)' }, 400);
  if (await rateLimited(env, request, 'parse', 15, 3600_000)) {
    return json({ success: false, error: 'Too many requests, try again later' }, 429);
  }
  try {
    const urls = Array.from(new Set((input.match(URL_RE) || []).map((u: string) => u.trim().replace(/[.,)]+$/, ''))));
    let augmented = input;
    const images: string[] = [];
    for (const url of urls.slice(0, 5)) {
      const html = await fetchPage(url);
      if (!html) continue;
      for (const img of extractImages(html)) if (!images.includes(img)) images.push(img);
      augmented += `\n\n=== Fetched from ${url} ===\n${htmlToText(html).substring(0, 4000)}`;
    }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date());
    const parsed = await aiJson(env, SYSTEM(today), `Extract all events from this input:\n\n${augmented.substring(0, 12000)}`);
    const raw: any[] = Array.isArray(parsed?.events) ? parsed.events : Array.isArray(parsed) ? parsed : [];
    const events = raw
      .map((e) => {
        const baseDesc = String(e?.description || '').trim();
        const desc = images.length ? `${baseDesc}${baseDesc ? '\n\n' : ''}${images.slice(0, 4).join('\n')}` : baseDesc;
        const rawTitle = String(e?.title || '').trim();
        const loc = e?.location ? String(e.location) : null;
        return {
          title: stripLocationFromTitle(rawTitle, loc) || rawTitle,
          date: toHnIso(e?.date),
          end_date: toHnIso(e?.end_date),
          location: loc,
          description: desc || null,
          organizer: e?.organizer ? String(e.organizer) : null,
          source_url: (e?.source_url && /^https?:\/\//.test(String(e.source_url)) ? String(e.source_url) : null) || urls[0] || null,
          images: images.slice(0, 6),
        };
      })
      .filter((e) => e.title)
      .map((e) => ({ ...e, missing: [!e.date && 'date', !e.location && 'location'].filter(Boolean) }));
    return json({ success: true, events });
  } catch (err) {
    console.error('parse-event-input error', err);
    return json({ success: false, error: err instanceof Error ? err.message : 'Unknown error' }, 500);
  }
};
