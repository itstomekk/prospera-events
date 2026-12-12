// Renderers for the public feeds (ports of the events-feed, calendar-ics, rss and sitemap edge functions).
import { type Env } from './lib';
import { type FeedEvent, cached, feedSlug, loadFeedEvents, localPublished, siteUrl } from './feed';
import { placeEventRows } from './place';

const HN_TZ = 'America/Tegucigalpa';
const CORS = { 'access-control-allow-origin': '*' };
const hnFmt = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: HN_TZ, ...opts }).format(d);
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const escapeXml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

// ------------------------------------------------------------ HTML feed ---
function renderJsonLd(events: FeedEvent[]) {
  return JSON.stringify(
    events.map((e) => ({
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: e.title,
      startDate: e.date,
      endDate: e.end_date || undefined,
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: e.location || 'Roatán, Honduras', address: e.location || 'Roatán, Bay Islands, Honduras' },
      description: e.description || undefined,
      organizer: e.organizer ? { '@type': 'Organization', name: e.organizer } : undefined,
      url: e.source_url || undefined,
    })),
    null,
    2,
  );
}

function renderHtml(events: FeedEvent[], site: string) {
  const items = events
    .map((e) => {
      const start = new Date(e.date);
      const dateLabel = hnFmt(start, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
      const timeLabel = hnFmt(start, { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' });
      return `
    <article itemscope itemtype="https://schema.org/Event">
      <h2 itemprop="name">${escapeHtml(e.title)}</h2>
      <p>
        <strong>When:</strong>
        <time itemprop="startDate" datetime="${escapeHtml(e.date)}">${escapeHtml(dateLabel)} · ${escapeHtml(timeLabel)}</time>
        ${e.end_date ? `– <time itemprop="endDate" datetime="${escapeHtml(e.end_date)}">${escapeHtml(hnFmt(new Date(e.end_date), { weekday: 'long', month: 'long', day: 'numeric' }))}</time>` : ''}
      </p>
      ${e.location ? `<p><strong>Where:</strong> <span itemprop="location" itemscope itemtype="https://schema.org/Place"><span itemprop="name">${escapeHtml(e.location)}</span></span></p>` : ''}
      ${e.organizer ? `<p><strong>Host:</strong> <span itemprop="organizer">${escapeHtml(e.organizer)}</span></p>` : ''}
      ${e.description ? `<p itemprop="description">${escapeHtml(e.description)}</p>` : ''}
      ${e.source_url && /^https?:\/\//i.test(e.source_url) ? `<p><a href="${escapeHtml(e.source_url)}" itemprop="url" rel="noopener">More info</a></p>` : ''}
    </article>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Prospera.events — Upcoming Events in Roatán, Honduras</title>
  <meta name="description" content="Aggregated calendar of upcoming events in Próspera and Roatán, Honduras — networking, scuba, yoga, conferences, and more. ${events.length} upcoming events." />
  <meta name="robots" content="index,follow" />
  <link rel="canonical" href="${site}/events-feed" />
  <meta property="og:title" content="Prospera.events — Roatán Event Calendar" />
  <meta property="og:description" content="${events.length} upcoming events in Próspera and Roatán, Honduras." />
  <meta property="og:url" content="${site}/" />
  <meta property="og:type" content="website" />
  <script type="application/ld+json">
${renderJsonLd(events).replace(/</g, '\\u003c')}
  </script>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; color: #1a1a1a; }
    h1 { margin-bottom: 0.25rem; }
    .meta { color: #666; font-size: 0.9rem; margin-bottom: 2rem; }
    article { padding: 1rem 0; border-bottom: 1px solid #e5e5e5; }
    article h2 { margin: 0 0 0.5rem; font-size: 1.15rem; }
    article p { margin: 0.25rem 0; }
    a { color: #0066cc; }
  </style>
</head>
<body>
  <header>
    <h1>Prospera.events — Upcoming Events in Roatán</h1>
    <p class="meta">All times Honduras local (UTC-6). ${events.length} upcoming events. Last updated ${escapeHtml(new Date().toISOString())}. Visit <a href="${site}/">the interactive calendar</a>.</p>
  </header>
  <main>
${items}
  </main>
  <footer>
    <p class="meta">Made by <a href="https://thebitcoindistrict.com" rel="noopener">Bitcoin District Prospera</a>. More info at <a href="https://prospera.place" rel="noopener">Prospera.Place</a>.</p>
  </footer>
</body>
</html>`;
}

export function feedResponse(request: Request, env: Env) {
  return cached(request, 300, async () => {
    const events = await loadFeedEvents(env);
    const format = new URL(request.url).searchParams.get('format');
    if (format === 'json') {
      return new Response(JSON.stringify({ events, count: events.length }, null, 2), {
        headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' },
      });
    }
    if (format === 'jsonld') {
      return new Response(renderJsonLd(events), {
        headers: { ...CORS, 'content-type': 'application/ld+json; charset=utf-8', 'cache-control': 'public, max-age=300' },
      });
    }
    return new Response(renderHtml(events, siteUrl(env)), {
      headers: { ...CORS, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
    });
  });
}

// ------------------------------------------------------------------ ICS ---
const escapeIcs = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// Fold at 75 octets (RFC 5545) without splitting a UTF-8 character.
const fold = (line: string) => {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    let end = Math.min(i + (i === 0 ? 75 : 74), bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
    out.push((i === 0 ? '' : ' ') + new TextDecoder().decode(bytes.slice(i, end)));
    i = end;
  }
  return out.join('\r\n');
};

const stampFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: HN_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const hnLocalStamp = (iso: string) => {
  const o = Object.fromEntries(stampFmt.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${o.year}${o.month}${o.day}T${o.hour === '24' ? '00' : o.hour}${o.minute}${o.second}`;
};
const hnDateStamp = (iso: string) => hnLocalStamp(iso).substring(0, 8);
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function buildIcs(events: FeedEvent[], site: string): string {
  const now = utcStamp(new Date());
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Prospera Events//Roatan Aggregator//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Prospera.Events', 'NAME:Prospera.Events', 'X-WR-CALDESC:Upcoming events in Próspera and Roatán\\, Honduras.',
    'DESCRIPTION:Upcoming events in Próspera and Roatán\\, Honduras.', 'X-WR-TIMEZONE:America/Tegucigalpa',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
    'BEGIN:VTIMEZONE', 'TZID:America/Tegucigalpa', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:-0600',
    'TZOFFSETTO:-0600', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE',
  ];
  for (const e of events) {
    const hasTime = e.has_time !== false;
    const url = `${site}/event/${feedSlug(e.title || 'event', e.date || '')}`;
    const desc: string[] = [];
    if (e.description) desc.push(e.description);
    if (e.organizer) desc.push(`Organizer: ${e.organizer}`);
    if (e.source_url) desc.push(`More info: ${e.source_url}`);
    desc.push(`View: ${url}`);
    lines.push('BEGIN:VEVENT', `UID:${e.id}@prospera.events`, `DTSTAMP:${now}`);
    if (e.updated_at) {
      const u = new Date(e.updated_at);
      if (!isNaN(u.getTime())) lines.push(`LAST-MODIFIED:${utcStamp(u)}`);
    }
    if (hasTime) {
      lines.push(`DTSTART;TZID=America/Tegucigalpa:${hnLocalStamp(e.date)}`);
      const end = e.end_date || new Date(new Date(e.date).getTime() + 3600_000).toISOString();
      lines.push(`DTEND;TZID=America/Tegucigalpa:${hnLocalStamp(end)}`);
    } else {
      const startKey = hnDateStamp(e.date);
      let endKey = hnDateStamp(e.end_date || new Date(new Date(e.date).getTime() + 86_400_000).toISOString());
      if (endKey === startKey) endKey = hnDateStamp(new Date(new Date(e.date).getTime() + 86_400_000).toISOString());
      lines.push(`DTSTART;VALUE=DATE:${startKey}`, `DTEND;VALUE=DATE:${endKey}`);
    }
    lines.push(fold(`SUMMARY:${escapeIcs(`${e.emoji ? e.emoji + ' ' : ''}${e.title || 'Untitled'}`)}`));
    if (e.location) lines.push(fold(`LOCATION:${escapeIcs(e.location)}`));
    lines.push(fold(`DESCRIPTION:${escapeIcs(desc.join('\n\n'))}`), fold(`URL:${url}`));
    if (e.tags && e.tags.length) lines.push(fold(`CATEGORIES:${e.tags.map(escapeIcs).join(',')}`));
    if (e.organizer) lines.push(fold(`ORGANIZER;CN=${escapeIcs(e.organizer)}:mailto:noreply@prospera.events`));
    lines.push('STATUS:CONFIRMED', 'TRANSP:OPAQUE', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function icsResponse(request: Request, env: Env) {
  return cached(request, 900, async () =>
    new Response(buildIcs(await loadFeedEvents(env), siteUrl(env)), {
      headers: {
        ...CORS,
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': 'inline; filename="Prospera.Events.ics"',
        'cache-control': 'public, max-age=900',
      },
    }),
  );
}

// ------------------------------------------------------------------ RSS ---
export function rssResponse(request: Request, env: Env) {
  return cached(request, 900, async () => {
    const site = siteUrl(env);
    const events = await loadFeedEvents(env);
    const item = (e: FeedEvent) => {
      const link = `${site}/event/${feedSlug(e.title || 'event', e.date || '')}`;
      const when = hnFmt(new Date(e.date), {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
        ...(e.has_time !== false ? { hour: 'numeric', minute: '2-digit', hour12: true } : {}),
      });
      const parts = [
        `<strong>When:</strong> ${escapeXml(when)} (Honduras, UTC-6)`,
        e.location ? `<strong>Where:</strong> ${escapeXml(e.location)}` : '',
        e.organizer ? `<strong>Host:</strong> ${escapeXml(e.organizer)}` : '',
        e.description ? escapeXml(e.description) : '',
      ].filter(Boolean);
      return `    <item>
      <title>${escapeXml(`${e.emoji ? e.emoji + ' ' : ''}${e.title || 'Untitled'}`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${new Date(e.updated_at || e.date).toUTCString()}</pubDate>
      ${(e.tags ?? []).map((t) => `<category>${escapeXml(t)}</category>`).join('\n      ')}
      <description><![CDATA[${parts.join('<br/>').replace(/]]>/g, ']]&gt;')}]]></description>
    </item>`;
    };
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Prospera.events — Events in Próspera &amp; Roatán</title>
    <link>${site}/</link>
    <atom:link href="${site}/rss.xml" rel="self" type="application/rss+xml" />
    <description>Upcoming events in Próspera and Roatán, Honduras — networking, scuba, yoga, music and conferences. All times Honduras local (UTC-6).</description>
    <language>en-us</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <ttl>60</ttl>
${events.map(item).join('\n')}
  </channel>
</rss>`;
    return new Response(xml, {
      headers: { ...CORS, 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=900' },
    });
  });
}

// -------------------------------------------------------------- sitemap ---
const slugifyTitle = (title: string) =>
  title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

export function sitemapResponse(request: Request, env: Env) {
  return cached(request, 600, async () => {
    const site = siteUrl(env);
    const local = (await localPublished(env, 'id,title,date,updated_at')) as any[];
    const prospera = await placeEventRows(env).catch(() => []);
    const cutoff = Date.now() - 2 * 86_400_000;
    const today = new Date().toISOString().split('T')[0];
    const urls = [
      { loc: `${site}/`, lastmod: today, priority: '1.0', changefreq: 'daily' },
      { loc: `${site}/submit`, lastmod: today, priority: '0.5', changefreq: 'monthly' },
      ...local
        .filter((e) => new Date(e.date).getTime() >= cutoff)
        .map((e) => ({
          loc: `${site}/event/${slugifyTitle(e.title) || 'event'}-${(e.date || '').slice(0, 10)}`,
          lastmod: String(e.updated_at || e.date).split('T')[0],
          priority: '0.8',
          changefreq: 'weekly',
        })),
      ...prospera
        .filter((e) => e.event_date && new Date(e.event_date).getTime() >= cutoff)
        .map((e) => ({
          loc: `${site}/event/${slugifyTitle(e.name) || 'event'}-${(e.event_date || '').slice(0, 10)}`,
          lastmod: String(e.updated_at || e.event_date || '').split('T')[0],
          priority: '0.8',
          changefreq: 'weekly',
        })),
    ];
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map((u) => `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`)
  .join('\n')}
</urlset>`;
    return new Response(body, {
      headers: { ...CORS, 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' },
    });
  });
}
