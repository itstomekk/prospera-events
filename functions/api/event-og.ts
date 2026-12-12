/**
 * /api/event-og?id=<event id | prospera-<listing id>> — port of the `event-og` edge function.
 * Redirects (302) to the event's own image when it has one, otherwise returns a 1200x630 SVG card.
 */
import { type Ctx } from '../../server/lib';
import { placeEventRows } from '../../server/place';

const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const wrapText = (text: string, maxChars: number, maxLines: number): string[] => {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === maxLines) break;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[lines.length - 1] = lines[lines.length - 1].replace(/.{0,3}$/, '…');
  }
  return lines;
};

const hnFmt = (d: Date, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Tegucigalpa', ...opts }).format(d);

const IMG_URL_RE = /https?:\/\/[^\s<>"')]+\.(?:jpe?g|png|webp|gif|avif)(?:[^\s<>"')]*)?/i;
const firstImage = (text?: string | null) => text?.match(IMG_URL_RE)?.[0]?.replace(/[)\].,;!?]+$/, '') ?? null;

async function loadEvent(env: Ctx['env'], id: string) {
  if (id.startsWith('prospera-')) {
    const realId = id.replace(/^prospera-/, '');
    const rows = await placeEventRows(env).catch(() => []);
    const data = rows.find((r) => r.id === realId);
    if (!data) return null;
    let date: Date | null = null;
    if (data.event_date) {
      const t = (data.event_time || '').match(/(\d{1,2}):(\d{2})/);
      date = new Date(`${data.event_date}T${t ? t[1].padStart(2, '0') : '12'}:${t ? t[2] : '00'}:00-06:00`);
    }
    return {
      title: data.name || 'Event',
      date,
      location: data.location || 'Roatán, Honduras',
      image: firstImage(`${data.short_description || ''}\n${data.long_description || ''}`),
    };
  }
  const data = await env.DB.prepare('SELECT title, date, location, description, source_url FROM events WHERE id = ? AND published = 1')
    .bind(id)
    .first<any>();
  if (!data) return null;
  const srcImg = data.source_url && IMG_URL_RE.test(data.source_url) ? data.source_url : null;
  return {
    title: data.title as string,
    date: data.date ? new Date(data.date) : null,
    location: (data.location as string) || 'Roatán, Honduras',
    image: firstImage(data.description) || srcImg,
  };
}

export const onRequestGet = async ({ request, env }: Ctx) => {
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return new Response('Missing id', { status: 400 });
  const event = await loadEvent(env, id);
  if (event?.image) {
    return new Response(null, { status: 302, headers: { location: event.image, 'cache-control': 'public, max-age=300, s-maxage=3600' } });
  }
  const title = event?.title || 'Prospera.events';
  const dateLabel = event?.date ? hnFmt(event.date, { weekday: 'long', month: 'long', day: 'numeric' }) : 'Upcoming on Roatán';
  const timeLabel = event?.date ? hnFmt(event.date, { hour: 'numeric', minute: '2-digit', hour12: true }) : '';
  const location = event?.location || 'Roatán, Honduras';
  const titleLines = wrapText(title, 26, 3);
  const titleFontSize = titleLines.length >= 3 ? 64 : titleLines.length === 2 ? 78 : 92;
  const titleLineHeight = titleFontSize * 1.08;
  const titleStartY = 290 - ((titleLines.length - 1) * titleLineHeight) / 2;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0d3b66"/>
      <stop offset="55%" stop-color="#16678a"/>
      <stop offset="100%" stop-color="#f4a261"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.85" cy="0.15" r="0.45">
      <stop offset="0%" stop-color="#ffd166" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#ffd166" stop-opacity="0"/>
    </radialGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="2" stdDeviation="6" flood-color="#000" flood-opacity="0.25"/>
    </filter>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#sun)"/>
  <g opacity="0.10" fill="#ffffff">
    <circle cx="120" cy="540" r="220"/>
    <circle cx="980" cy="600" r="180"/>
  </g>
  <g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" fill="#ffffff" filter="url(#shadow)">
    <text x="72" y="100" font-size="28" font-weight="600" letter-spacing="2" opacity="0.95">📅🌴 PROSPERA.EVENTS</text>
    ${titleLines
      .map((line, i) => `<text x="72" y="${titleStartY + i * titleLineHeight}" font-size="${titleFontSize}" font-weight="800" letter-spacing="-1">${xmlEscape(line)}</text>`)
      .join('\n    ')}
    <g transform="translate(72, 480)">
      <rect x="0" y="0" width="640" height="64" rx="32" fill="rgba(255,255,255,0.18)"/>
      <text x="32" y="42" font-size="28" font-weight="600">📅 ${xmlEscape(dateLabel)}${timeLabel ? ` · ${xmlEscape(timeLabel)}` : ''}</text>
    </g>
    <text x="72" y="585" font-size="26" font-weight="500" opacity="0.95">📍 ${xmlEscape(location).slice(0, 70)}</text>
  </g>
</svg>`;
  return new Response(svg, {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=300, s-maxage=3600',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
};
