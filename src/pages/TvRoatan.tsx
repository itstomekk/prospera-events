// /tvroatan — fullscreen 16:9 signage board for Roatán (outside Próspera).
// Mirrors /tv but only features events NOT detected as Próspera venues,
// and hides conference (FCC / Free Cities) listings.
import { useEffect, useMemo, useState } from "react";
import { useRouteHead } from "@/lib/seo-head";
import { parseISO } from "date-fns";
import logo from "@/assets/prospera-events-logo.png";
import { Event, detectInProspera } from "@/components/events/types";
import { hnFmt, hnTime, hnDateKey } from "@/lib/hn-time";
import { useMergedEvents } from "@/hooks/use-merged-events";
import { MONTH_COLORS } from "@/components/events/colors";
import { extractImageUrls } from "@/lib/event-derive";

const ROTATE_MS = 10_000;

// An event counts as "now" while it runs; without an end we assume 2 hours.
const endOf = (e: Event) =>
  parseISO(e.end_date || e.date).getTime() + (e.end_date ? 0 : 2 * 60 * 60 * 1000);

// Conference series are excluded from the Roatán board.
const isConference = (e: Event) => {
  const t = e.title.toLowerCase();
  return t.startsWith("fcc") || t.includes("free cities");
};

// Sep 2 keep-list: on that day the board only features Jensen Grant,
// Beats by Francisco and Eclipse — everything else is hidden.
const SEP2_KEEP = /jensen grant|beats by francisco|eclipse/i;
const isAllowedOnSep2 = (e: Event) => {
  if (hnDateKey(parseISO(e.date)) !== "2026-09-02") return true;
  return SEP2_KEEP.test(e.title);
};

const TvRoatan = () => {
  const { events } = useMergedEvents();
  const [now, setNow] = useState(() => Date.now());
  const [rotation, setRotation] = useState(0);
  useRouteHead({ path: "/tvroatan", title: "TV Roatán · Prospera.events", description: "Prospera.events Roatán signage display.", noindex: true });

  // Refresh the clock every 30s so the board stays current unattended.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setRotation((r) => r + 1), ROTATE_MS);
    return () => clearInterval(t);
  }, []);

  const { current, upcoming, currentCount } = useMemo(() => {
    // This board only features events on Roatán outside Próspera.
    const sorted = [...(events || [])]
      .filter((e) => !detectInProspera(e) && !isConference(e) && isAllowedOnSep2(e))
      .sort((a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime());
    const live = sorted.filter(
      (e) => parseISO(e.date).getTime() <= now && endOf(e) > now
    );
    const future = sorted.filter((e) => parseISO(e.date).getTime() > now);
    // Nothing live → the next event takes the hero slot.
    const pool = live.length ? live : future.slice(0, 1);
    const hero = pool.length ? pool[rotation % pool.length] : null;
    const rest = future.filter((e) => e.id !== hero?.id).slice(0, 3);
    return { current: hero, upcoming: rest, currentCount: pool.length };
  }, [events, now, rotation]);

  const monthIdx = current ? parseISO(current.date).getMonth() : new Date().getMonth();
  const bg = MONTH_COLORS[monthIdx] || "bg-background";
  const isLive = !!current && parseISO(current.date).getTime() <= now;
  const heroImage = current ? extractImageUrls(current.description)[0] : undefined;

  return (
    <div className={`w-screen h-screen overflow-hidden ${bg}`}>
      <div className="w-full h-full mx-auto flex flex-col p-[3vh] pb-[calc(3vh+100px)]">
        {/* Header */}
        <header className="flex items-center justify-between shrink-0">
          <img src={logo} alt="Prospera.events" className="h-[8vh] w-auto object-contain" />
          <div className="text-right">
            <p className="font-display text-[3.4vh] font-bold text-primary leading-tight">
              Explore Roatan!
            </p>
            <p className="text-[2vh] text-muted-foreground">
              {hnFmt(new Date(now), { weekday: "long", month: "long", day: "numeric" })}
            </p>
          </div>
        </header>

        {/* Hero: current (or next) event */}
        <main className="flex-1 flex items-center min-h-0 gap-[2vw]">
          {current ? (
            <>
              <div className="flex-1 min-w-0 space-y-[2vh]">
                <div className="flex items-center gap-[1.5vw]">
                  <span className="text-[2.2vh] uppercase tracking-[0.3em] font-semibold text-primary">
                    {isLive ? "Happening now" : "Up next"}
                  </span>
                  {currentCount > 1 && (
                    <span className="text-[1.8vh] text-muted-foreground">
                      {(rotation % currentCount) + 1} / {currentCount}
                    </span>
                  )}
                </div>
                <h1 className="font-display text-[9vh] leading-[1.05] font-bold line-clamp-2">
                  {current.emoji ? `${current.emoji} ` : ""}
                  {current.title}
                </h1>
                <p className="text-[3.6vh] text-muted-foreground">
                  {current.has_time ? hnTime(parseISO(current.date)) : "All day"}
                  {current.location ? ` · ${current.location}` : ""}
                </p>
                {current.description && (
                  <p className="text-[2.4vh] leading-snug line-clamp-3 max-w-[90%] text-foreground/80">
                    {current.description.replace(/https?:\/\/\S+/g, "").trim()}
                  </p>
                )}
              </div>
              {heroImage && (
                <img
                  src={heroImage}
                  alt=""
                  className="h-[40vh] w-auto max-w-[30vw] object-cover rounded-2xl shadow-lg shrink-0"
                />
              )}
            </>
          ) : (
            <p className="text-[4vh] text-muted-foreground">No events scheduled</p>
          )}
        </main>

        {/* Next 3 */}
        <footer className="shrink-0 grid grid-cols-3 gap-[1.5vw] border-t border-foreground/10 pt-[2vh]">
          {upcoming.map((e) => (
            <div key={e.id} className="min-w-0">
              <p className="text-[1.8vh] uppercase tracking-wider text-muted-foreground">
                {hnFmt(parseISO(e.date), { weekday: "short", month: "short", day: "numeric" })}
                {e.has_time ? ` · ${hnTime(parseISO(e.date))}` : ""}
              </p>
              <p className="text-[2.6vh] font-semibold truncate">
                {e.emoji ? `${e.emoji} ` : ""}
                {e.title}
              </p>
              {e.location && (
                <p className="text-[1.8vh] text-muted-foreground truncate">{e.location}</p>
              )}
            </div>
          ))}
        </footer>
      </div>
    </div>
  );
};

export default TvRoatan;
