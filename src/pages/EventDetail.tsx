import { useEffect } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Calendar, Clock, MapPin, User, ExternalLink, Plus } from "lucide-react";
import { parseISO } from "date-fns";
import { api } from "@/lib/api";
import { Event } from "@/components/events/types";
import { hnFmt, hnTime, hnIso } from "@/lib/hn-time";
import { parseSlug, slugifyTitle, eventSlug } from "@/lib/event-slug";
import { Button } from "@/components/ui/button";
import { MONTH_COLORS } from "@/components/events/colors";
import { extractImageUrls, isImageUrl, stripLocationFromTitle } from "@/lib/event-derive";
import ShareMenu from "@/components/events/ShareMenu";
import logo from "@/assets/prospera-events-logo.png";
import { applyRouteHead, resetHomeHead } from "@/lib/seo-head";


const SITE = "https://prospera.events";

const KEYWORDS = [
  "events in Prospera",
  "events on Roatan",
  "Roatan events calendar",
  "Próspera ZEDE events",
  "things to do Roatan",
  "Roatan networking",
  "Roatan yoga",
  "Roatan scuba diving",
  "concerts Roatan",
  "Honduras Bay Islands events",
];

const extractHhmm = (time: string | null | undefined) => {
  if (!time) return null;
  const t = time.trim();
  const iso = t.match(/T(\d{2}):(\d{2})/);
  if (iso) return { h: Number(iso[1]), m: Number(iso[2]) };
  const twentyFour = t.match(/\b(\d{1,2}):(\d{2})/);
  if (twentyFour) return { h: Number(twentyFour[1]), m: Number(twentyFour[2]) };
  const twelve = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (twelve) {
    const mer = twelve[3].toLowerCase();
    const h = Number(twelve[1]) % 12;
    return { h: mer === "pm" ? h + 12 : h, m: Number(twelve[2] ?? 0) };
  }
  return null;
};

async function fetchProsperaById(id: string): Promise<Event | null> {
  const realId = id.replace(/^prospera-/, "");
  const rows = await api.placeEvents({ id: realId }).catch(() => []);
  const data = rows[0];
  if (!data || !data.event_date) return null;
  return prosperaRowToEvent({ ...data, event_date: data.event_date });
}

function prosperaRowToEvent(data: {
  id: string; name: string; short_description: string | null; long_description: string | null;
  location: string | null; event_date: string; event_time: string | null; event_end_time: string | null;
  event_host: string | null; is_recurring: boolean | null; recurring_pattern: string | null;
  website: string | null; cta_link: string | null; instagram: string | null;
}): Event {
  const hhmm = extractHhmm(data.event_time);
  const desc = [data.short_description, data.long_description].filter(Boolean).join("\n\n").trim() || null;
  return {
    id: `prospera-${data.id}`,
    title: stripLocationFromTitle(data.name, data.location) || data.name,
    date: hnIso(data.event_date, hhmm),
    end_date: data.event_end_time ? hnIso(data.event_date, extractHhmm(data.event_end_time)) : null,
    location: data.location,
    description: desc,
    organizer: data.event_host,
    source_url:
      data.cta_link ||
      data.website ||
      (data.instagram ? `https://instagram.com/${String(data.instagram).replace(/^@/, "")}` : null) ||
      `https://prospera.place/?listing=${data.id}`,
    is_recurring: !!data.is_recurring,
    recurring_pattern: data.recurring_pattern,
    has_time: !!hhmm,
  };
}

function rowToEvent(data: {
  id: string; title: string; date: string; end_date: string | null; location: string | null;
  description: string | null; organizer: string | null; source_url: string | null;
  raw_data: unknown;
}): Event {
  const has_time = (data.raw_data as { has_time?: boolean } | null)?.has_time ?? true;
  return {
    id: data.id,
    title: stripLocationFromTitle(data.title, data.location) || data.title,
    date: data.date,
    end_date: data.end_date,
    location: data.location,
    description: data.description,
    organizer: data.organizer,
    source_url: data.source_url,
    has_time,
  };
}

async function fetchEventByLegacyId(id: string): Promise<Event | null> {
  if (id.startsWith("prospera-")) return fetchProsperaById(id);
  const data = (await api.eventById(id)) as Parameters<typeof rowToEvent>[0] | null;
  if (!data) return null;
  return rowToEvent(data);
}

// Significant tokens of a slug/title, used for a tolerant fallback match when
// the slug in the URL was generated from a slightly different title spelling
// (emoji stripped, prefixes added, singular/plural, "Eve" vs "Evening", …).
const slugTokens = (s: string) =>
  new Set(
    slugifyTitle(s)
      .split("-")
      .filter((t) => t.length > 2)
      .map((t) => t.replace(/s$/, "")),
  );

const looseMatch = (candidate: string, titleSlug: string) => {
  const a = slugTokens(candidate);
  const b = slugTokens(titleSlug);
  if (!a.size || !b.size) return false;
  const overlap = [...a].filter((t) => b.has(t)).length;
  return overlap / Math.min(a.size, b.size) >= 0.6;
};

async function fetchEventBySlugAndDate(titleSlug: string, dateKey: string): Promise<Event | null> {
  // Widen the window by a day on both sides: timezone rounding and recurring
  // shifts can move an event across the calendar-day boundary.
  const dayBefore = new Date(`${dateKey}T12:00:00Z`);
  dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
  const dayAfter = new Date(`${dateKey}T12:00:00Z`);
  dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
  const prevKey = dayBefore.toISOString().slice(0, 10);
  const nextKey = dayAfter.toISOString().slice(0, 10);

  const rows = (await api.publishedEvents({
    from: `${prevKey}T00:00:00-06:00`,
    to: `${nextKey}T23:59:59-06:00`,
  })) as unknown as Parameters<typeof rowToEvent>[0][];

  const candidates = rows || [];
  const sameDay = candidates.filter((r) => r.date.slice(0, 10) === dateKey);
  const exact = (list: typeof candidates) =>
    list.find(
      (r) =>
        slugifyTitle(r.title) === titleSlug ||
        slugifyTitle(stripLocationFromTitle(r.title, r.location)) === titleSlug,
    );
  const fuzzy = (list: typeof candidates) => list.find((r) => looseMatch(r.title, titleSlug));

  const match = exact(sameDay) || fuzzy(sameDay) || exact(candidates) || fuzzy(candidates);
  if (match) return rowToEvent(match);

  // Then Prospera listings in the same window (recurring rows keep their original date).
  const listings = await api.placeEvents({ from: prevKey, to: nextKey }).catch(() => []);
  const rowsP = listings.filter((r): r is typeof r & { event_date: string } => !!r.event_date);
  const lm =
    rowsP.find(
      (r) =>
        slugifyTitle(r.name) === titleSlug ||
        slugifyTitle(stripLocationFromTitle(r.name, r.location)) === titleSlug,
    ) || rowsP.find((r) => looseMatch(r.name, titleSlug));
  if (lm) return prosperaRowToEvent(lm);
  return null;
}


async function fetchEvent(slug: string): Promise<Event | null> {
  const parsed = parseSlug(slug);
  if (parsed.legacyId) return fetchEventByLegacyId(parsed.legacyId);
  if (parsed.titleSlug && parsed.dateKey) return fetchEventBySlugAndDate(parsed.titleSlug, parsed.dateKey);
  return null;
}


const EventDetail = () => {
  const { slug = "" } = useParams<{ slug: string }>();

  const { data: event, isLoading, isError } = useQuery({
    queryKey: ["event-detail", slug],
    queryFn: () => fetchEvent(slug),
    enabled: !!slug,
  });

  // SEO: per-route title, description, self canonical, og:*, Event JSON-LD.
  useEffect(() => {
    if (!event) return;
    const start = parseISO(event.date);
    const dateLabel = hnFmt(start, { month: "short", day: "numeric", year: "numeric" });
    const locLabel = event.location ?? "Roatán, Honduras";
    const title = `${event.title} · ${dateLabel} | Prospera.events`;

    // Plain-text description: date, venue, then the start of the event text (~155 chars).
    const plain = (event.description || "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[*_`#>\[\]()!~|-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    let description = `${dateLabel} at ${locLabel}.${plain ? " " + plain : ""}`;
    if (description.length > 155) description = description.slice(0, 154).trimEnd() + "…";

    const path = `/event/${slug}`;
    const canonical = `${SITE}${path}`;
    const firstImage = [...extractImageUrls(event.description), ...(isImageUrl(event.source_url) ? [event.source_url as string] : [])][0];
    const image =
      firstImage ||
      `${window.location.origin}/api/event-og?id=${encodeURIComponent(event.id)}`;

    applyRouteHead({ path, title, description, image });

    const jsonld = {
      "@context": "https://schema.org",
      "@type": "Event",
      name: event.title,
      startDate: event.date,
      ...(event.end_date ? { endDate: event.end_date } : {}),
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: {
        "@type": "Place",
        name: locLabel,
        address: { "@type": "PostalAddress", streetAddress: locLabel, addressLocality: "Roatán", addressRegion: "Bay Islands", addressCountry: "HN" },
      },
      image: [image],
      description: plain || description,
      ...(event.organizer ? { organizer: { "@type": "Organization", name: event.organizer } } : {}),
      url: canonical,
    };
    let script = document.head.querySelector<HTMLScriptElement>('script[type="application/ld+json"][data-event="1"]');
    if (!script) {
      script = document.createElement("script");
      script.type = "application/ld+json";
      script.setAttribute("data-event", "1");
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(jsonld);

    return () => {
      script?.remove();
      resetHomeHead();
    };
  }, [event, slug]);

  // View counter (port of increment_event_view): once per event per browser session.
  useEffect(() => {
    if (!event || event.id.startsWith("prospera-")) return;
    const key = `viewed:${event.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* private mode: count anyway */
    }
    api.countView(event.id);
  }, [event]);

  // Unknown slug: keep it out of the index.
  useEffect(() => {
    if (isLoading || event) return;
    applyRouteHead({
      path: `/event/${slug}`,
      title: "Event not found | Prospera.events",
      description: "This event may have been removed or unpublished.",
      noindex: true,
    });
    return () => resetHomeHead();
  }, [isLoading, event, slug]);

  if (isLoading) {
    return (
      <main className="container max-w-2xl mx-auto px-4 py-10">
        <p className="text-muted-foreground">Loading event…</p>
      </main>
    );
  }

  if (isError || !event) {
    return (
      <main className="container max-w-2xl mx-auto px-4 py-10">
        <h1 className="text-2xl font-display font-semibold mb-2">Event not found</h1>
        <p className="text-muted-foreground mb-6">This event may have been removed or unpublished.</p>
        <Button asChild variant="outline">
          <Link to="/"><ArrowLeft className="h-4 w-4 mr-2" />Back to calendar</Link>
        </Button>
      </main>
    );
  }

  const start = parseISO(event.date);
  const end = event.end_date ? parseISO(event.end_date) : null;
  const dateLabel = hnFmt(start, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const timeLabel = event.has_time ? hnTime(start) : null;
  const endLabel = end ? hnFmt(end, { weekday: "long", month: "long", day: "numeric" }) : null;
  const monthIdx = start.getMonth();
  const headerBg = MONTH_COLORS[monthIdx] || "bg-card/80";
  const sectionBg = MONTH_COLORS[monthIdx] || "";

  const descImages = extractImageUrls(event.description);
  const sourceImg = isImageUrl(event.source_url) ? [event.source_url as string] : [];
  const images = Array.from(new Set([...descImages, ...sourceImg]));
  const cleanDescription = (event.description || "")
    .replace(/https?:\/\/[^\s<>"')]+\.(?:jpe?g|png|webp|gif|avif)(?:[^\s<>"')]*)?/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const shareUrl = typeof window !== "undefined"
    ? window.location.href
    : `${SITE}/event/${eventSlug(event.id, event.title, event.date)}`;

  return (
    <div className={`min-h-screen ${sectionBg}`}>
      <header className={`border-b ${headerBg} backdrop-blur-sm sticky top-0 z-10`}>
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2.5 sm:py-3 flex flex-wrap gap-2 sm:gap-3 items-center">
          <Link to="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity" aria-label="Prospera.events — home">
            <img src={logo} alt="Prospera.events" className="h-7 sm:h-8 w-auto" />
            <span className="sr-only">Prospera.events</span>
          </Link>

          <Button asChild size="sm" variant="ghost">
            <Link to="/"><ArrowLeft className="h-4 w-4 mr-1" />All events</Link>
          </Button>
          <div className="ml-auto flex items-center gap-2">
            <Button asChild size="sm">
              <Link to="/submit"><Plus className="h-4 w-4 mr-1" />Submit</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="container max-w-2xl mx-auto px-4 py-8">
        <article>
          <header className="mb-6">
            <h1 className="text-3xl md:text-4xl font-display font-semibold leading-tight">
              <span aria-hidden="true" className="mr-2">{event.emoji || "📅"}</span>
              {event.title}
            </h1>
          </header>

          {images.length > 0 ? (
            <div className="mb-6 grid grid-cols-2 sm:grid-cols-3 gap-2">
              {images.slice(0, 6).map((src) => (
                <img
                  key={src}
                  src={src}
                  alt={event.title}
                  loading="lazy"
                  className="w-full h-40 object-cover rounded-md border bg-muted"
                />
              ))}
            </div>
          ) : (
            /* No source image — show the generated social preview card as the hero,
               so every event page has a visual and a valid og:image. */
            <div className="mb-6">
              <img
                src={`/api/event-og?id=${encodeURIComponent(event.id)}`}
                alt={`${event.title} — event preview`}
                loading="lazy"
                className="w-full aspect-[1200/630] object-cover rounded-lg border bg-muted"
              />
            </div>
          )}


          <dl className="space-y-2 text-base">
            <div className="flex items-start gap-2">
              <Calendar className="h-5 w-5 mt-0.5 shrink-0 text-muted-foreground" />
              <div>
                <span>{dateLabel}</span>
                {endLabel && endLabel !== dateLabel && <span> – {endLabel}</span>}
              </div>
            </div>
            {timeLabel && (
              <div className="flex items-start gap-2">
                <Clock className="h-5 w-5 mt-0.5 shrink-0 text-muted-foreground" />
                <span>{timeLabel} <span className="text-muted-foreground text-sm">(Honduras time)</span></span>
              </div>
            )}
            {event.location && (
              <div className="flex items-start gap-2">
                <MapPin className="h-5 w-5 mt-0.5 shrink-0 text-muted-foreground" />
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {event.location}
                </a>
              </div>
            )}
            {event.organizer && (
              <div className="flex items-start gap-2">
                <User className="h-5 w-5 mt-0.5 shrink-0 text-muted-foreground" />
                <span>{event.organizer}</span>
              </div>
            )}
          </dl>

          {cleanDescription && (
            <section className="mt-8">
              <h2 className="sr-only">Description</h2>
              <div className="prose max-w-none leading-relaxed text-card-foreground prose-a:text-primary prose-headings:text-card-foreground prose-strong:text-card-foreground">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{cleanDescription}</ReactMarkdown>
              </div>
            </section>
          )}

          <section className="mt-8 flex flex-wrap items-center gap-4">
            {event.source_url && (
              <a
                href={event.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-primary hover:underline font-medium"
              >
                <ExternalLink className="h-4 w-4" />
                More info / Register
              </a>
            )}
            <ShareMenu url={shareUrl} title={event.title} text={`${event.emoji || "📅"} ${event.title}`} label="Share" />
          </section>

          <footer className="mt-12 pt-6 border-t text-sm text-muted-foreground space-y-4">
            <p>
              Part of the <Link to="/" className="underline">Prospera.events</Link> calendar — events in Próspera, Roatán, and the
              Bay Islands of Honduras.
            </p>
            <nav aria-label="Prospera family" className="flex flex-wrap items-center gap-1">
              <a
                href="https://prospera.place"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-md hover:bg-primary/10 text-foreground hover:text-primary transition-colors font-medium"
              >
                Prospera.place
              </a>
              <span aria-hidden="true" className="text-muted-foreground/60">·</span>
              <a
                href="https://prospera.center"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-md hover:bg-primary/10 text-foreground hover:text-primary transition-colors font-medium"
              >
                Prospera.center
              </a>
              <span aria-hidden="true" className="text-muted-foreground/60">·</span>
              <a
                href="https://prospera.events"
                className="px-3 py-1.5 rounded-md bg-primary/10 text-primary font-medium"
                aria-current="page"
              >
                Prospera.events
              </a>
            </nav>
          </footer>
        </article>
      </main>
    </div>
  );
};

export default EventDetail;
