import { useEffect, useState } from "react";
import { parseISO } from "date-fns";
import { Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Card, CardContent } from "@/components/ui/card";
import { MapPin, User, ExternalLink, Eye } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Event } from "./types";
import { hnTime } from "@/lib/hn-time";
import { eventPath } from "@/lib/event-slug";
import ShareMenu from "./ShareMenu";
import { extractImageUrls, isImageUrl } from "@/lib/event-derive";

interface EventCardProps {
  event: Event;
  isPast: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  compact?: boolean;
  /** Show only the emoji (no title text). Used on mobile month view. */
  emojiOnly?: boolean;
  /** Render the emoji on its own line above the title (calendar month view). */
  emojiAbove?: boolean;
  /** Hide the sidecar view counter (used in dense views like Week). */
  hideCounter?: boolean;
}

// Deterministic 0..7 seed from an event id, so the initial counter is stable.
const seedFromId = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h) % 8;
};

const useViewCount = (id: string, isExpanded: boolean) => {
  const key = `evcount:${id}`;
  const [count, setCount] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    const stored = localStorage.getItem(key);
    if (stored !== null) return Number(stored) || 0;
    const seed = seedFromId(id);
    try { localStorage.setItem(key, String(seed)); } catch { /* ignore */ }
    return seed;
  });
  const [wasExpanded, setWasExpanded] = useState(isExpanded);
  useEffect(() => {
    if (isExpanded && !wasExpanded) {
      setCount((c) => {
        const next = c + 1;
        try { localStorage.setItem(key, String(next)); } catch { /* ignore */ }
        return next;
      });
    }
    setWasExpanded(isExpanded);
  }, [isExpanded, wasExpanded, key]);
  return count;
};

const EventCard = ({ event, isPast, isExpanded, onToggle, compact, emojiOnly, emojiAbove, hideCounter }: EventCardProps) => {
  const d = parseISO(event.date);
  const timeStr = event.has_time ? hnTime(d) : null;
  const descImages = extractImageUrls(event.description);
  const sourceImage = isImageUrl(event.source_url) ? [event.source_url as string] : [];
  const images = Array.from(new Set([...descImages, ...sourceImage]));
  const cleanDescription = (event.description || "")
    .replace(/https?:\/\/[^\s<>"')]+\.(?:jpe?g|png|webp|gif|avif)(?:[^\s<>"')]*)?/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const [lightbox, setLightbox] = useState<string | null>(null);
  const viewCount = useViewCount(event.id, isExpanded);
  const emoji = event.emoji || "📅";

  const card = (
    <Collapsible open={isExpanded} onOpenChange={onToggle}>
      <Card className={`transition-shadow hover:shadow-md ${isPast ? "opacity-60" : ""}`}>
        <CollapsibleTrigger asChild>
          <CardContent className={`${compact ? "p-2.5" : "p-4"} cursor-pointer`}>
            {emojiOnly ? (
              <div className="flex items-center justify-center text-xl leading-none" aria-label={event.title} title={event.title}>
                <span aria-hidden="true">{emoji}</span>
              </div>
            ) : (
              /* emojiAbove: calendar month view — emoji sits on its own line so it
                 never eats horizontal space from the title/location. */
              <div className={`min-w-0 ${emojiAbove ? "" : "relative pr-7"}`}>
                <span
                  className={`${emojiAbove ? "block leading-none mb-0.5" : "absolute top-0 right-0 leading-none"} ${compact ? "text-base" : "text-lg"}`}
                  aria-hidden="true"
                >
                  {emoji}
                </span>
                <h3 className={`font-event-title text-card-foreground leading-snug ${compact ? "text-sm" : "text-base"}`}>
                  {event.title}
                </h3>


                <div className={`flex items-center gap-x-2 gap-y-0.5 mt-0.5 ${compact ? "text-[11px]" : "text-sm"} text-muted-foreground min-w-0`}>
                  {timeStr ? (
                    <span className="shrink-0">{timeStr}</span>
                  ) : (
                    <span className="shrink-0 opacity-70">All day</span>
                  )}
                  {!compact && event.organizer && (
                    <span className="flex items-center gap-1 truncate">
                      <User className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{event.organizer}</span>
                    </span>
                  )}
                  {event.location && (
                    <span className="flex items-center gap-1 ml-auto min-w-0 max-w-[55%] justify-end text-right">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{event.location}</span>
                    </span>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4 pt-0 border-t">
            {images.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {images.slice(0, 6).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setLightbox(src); }}
                    className="block rounded-md overflow-hidden border bg-muted hover:opacity-90 transition-opacity"
                    aria-label="View image"
                  >
                    <img
                      src={src}
                      alt={event.title}
                      loading="lazy"
                      className="h-20 w-20 object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
            {cleanDescription && (
              <div className="text-sm text-muted-foreground mt-3 prose prose-sm max-w-none prose-p:my-2 prose-a:text-primary prose-headings:text-card-foreground prose-strong:text-card-foreground">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{cleanDescription}</ReactMarkdown>
              </div>
            )}
            {event.tags && event.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {event.tags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="text-[11px] font-medium">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
            {/* Actions rendered as real buttons so Share / Open page read as controls */}
            <div className="flex flex-wrap items-center gap-2 mt-3">
              {event.source_url && (
                <a
                  href={event.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium px-3 h-8 rounded-md border border-primary/40 text-primary hover:bg-primary/10 transition-colors"
                  onClick={(e) => e.stopPropagation()}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  More info
                </a>
              )}
              <ShareMenu
                url={`${typeof window !== "undefined" ? window.location.origin : "https://prospera.events"}${eventPath(event.id, event.title, event.date)}`}
                title={event.title}
                text={`${emoji} ${event.title}`}
                label="Share"
              />
              <Link
                to={eventPath(event.id, event.title, event.date)}
                className="inline-flex items-center gap-1.5 text-sm font-medium px-3 h-8 rounded-md border hover:bg-accent transition-colors"
                onClick={(e) => e.stopPropagation()}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open page
              </Link>
            </div>

          </div>
        </CollapsibleContent>
      </Card>
      <Dialog open={!!lightbox} onOpenChange={(o) => !o && setLightbox(null)}>
        <DialogContent className="max-w-[95vw] sm:max-w-4xl p-0 bg-transparent border-0 shadow-none">
          {lightbox && (
            <img
              src={lightbox}
              alt={event.title}
              className="w-full h-auto max-h-[90vh] object-contain rounded-md"
            />
          )}
        </DialogContent>
      </Dialog>
    </Collapsible>
  );

  if (emojiOnly) return card;
  if (hideCounter) return card;

  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-0.5 sm:gap-1.5">
      <div className="flex-1 min-w-0">{card}</div>
      <div
        className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground/80 self-end sm:self-auto sm:mt-1"
        aria-label={`Opened ${viewCount} times`}
        title={`Opened ${viewCount} times`}
      >
        <Eye className="h-2.5 w-2.5" aria-hidden="true" />
        {viewCount}
      </div>
    </div>
  );
};

export default EventCard;
