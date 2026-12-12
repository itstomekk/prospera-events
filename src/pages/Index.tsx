import { useState, useMemo, useCallback, useEffect } from "react";
import { useRouteHead, HOME_TITLE, HOME_DESC } from "@/lib/seo-head";
import { MONTH_COLORS } from "@/components/events/colors";
import logo from "@/assets/prospera-events-logo.png";

import { isBefore, parseISO, startOfDay } from "date-fns";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Search, List, CalendarDays, Grid3X3, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Event, ViewMode, detectInProspera } from "@/components/events/types";
import { hnFmt, hnDateKey, hnMonthKey } from "@/lib/hn-time";
import TimelineView from "@/components/events/TimelineView";
import WeekView from "@/components/events/WeekView";
import MonthView from "@/components/events/MonthView";
import SubscribeButton from "@/components/SubscribeButton";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMergedEvents } from "@/hooks/use-merged-events";



const Index = () => {
  const [search, setSearch] = useState("");
  const [showPast, setShowPast] = useState(false);
  const [showRecurring, setShowRecurring] = useState(true);
  const [showProspera, setShowProspera] = useState(true);
  const [showRoatan, setShowRoatan] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const rawView = (searchParams.get("view") as ViewMode) || "timeline";
  const validView: ViewMode = (["timeline", "week", "month"] as ViewMode[]).includes(rawView) ? rawView : "timeline";
  // Month view is desktop-only — fall back to timeline on phones.
  const viewMode: ViewMode = isMobile && validView === "month" ? "timeline" : validView;
  const setViewMode = useCallback((mode: ViewMode) => {
    setSearchParams({ view: mode }, { replace: true });
  }, [setSearchParams]);

  const navigate = useNavigate();
  const { events, isLoading } = useMergedEvents();
  useRouteHead({ path: "/", title: HOME_TITLE, description: HOME_DESC });

  // Cache the merged event list so a returning visitor sees content instantly
  // on the next load (quota errors / private mode are non-fatal).
  useEffect(() => {
    if (events && events.length) {
      try {
        localStorage.setItem("events-merged-cache", JSON.stringify({ ts: Date.now(), data: events }));
      } catch {
        /* storage unavailable — caching is best-effort */
      }
    }
  }, [events]);


  const filteredEvents = useMemo(() => {
    if (!events) return [];
    const now = new Date();
    const today = startOfDay(now);
    const matchesSearch = (e: Event) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        e.title.toLowerCase().includes(q) ||
        e.location?.toLowerCase().includes(q) ||
        e.organizer?.toLowerCase().includes(q) ||
        e.description?.toLowerCase().includes(q)
      );
    };
    const matchesProspera = (e: Event) => {
      if (showProspera && showRoatan) return true;
      if (!showProspera && !showRoatan) return false;
      const inProspera = detectInProspera(e);
      return showProspera ? inProspera : !inProspera;
    };
    const matchesRecurring = (e: Event) => showRecurring || !e.is_recurring;
    const passesFilters = (e: Event) => matchesSearch(e) && matchesProspera(e) && matchesRecurring(e);
    // "Past" = ended before now (moment, not start-of-day) so earlier-today events show correctly.
    const isPastEvent = (e: Event) => isBefore(parseISO(e.end_date || e.date), now);
    // "Show past" reveals everything from January 1 of the current year onward.
    const yearStart = new Date(now.getFullYear(), 0, 1);

    const upcoming = events.filter((e) => !isPastEvent(e) && passesFilters(e));
    if (!showPast) return upcoming;
    const recentPast = events
      .filter((e) => isPastEvent(e) && passesFilters(e))
      .filter((e) => !isBefore(parseISO(e.end_date || e.date), yearStart))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    return [...recentPast, ...upcoming];
  }, [events, search, showPast, showRecurring, showProspera, showRoatan]);


  const groupedByMonth = useMemo(() => {
    const months: { key: string; month: number; label: string; dates: Record<string, Event[]> }[] = [];
    // Sort events: within same day, no-time events go LAST
    const sortedForGrouping = [...filteredEvents].sort((a, b) => {
      const aKey = hnDateKey(parseISO(a.date));
      const bKey = hnDateKey(parseISO(b.date));
      if (aKey !== bKey) return aKey.localeCompare(bKey);
      const aHas = a.has_time ? 0 : 1;
      const bHas = b.has_time ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      return new Date(a.date).getTime() - new Date(b.date).getTime();
    });

    for (const event of sortedForGrouping) {
      const d = parseISO(event.date);
      const monthKey = hnMonthKey(d);
      const dateKey = hnDateKey(d);
      let group = months.find((m) => m.key === monthKey);
      if (!group) {
        const monthNum = Number(monthKey.split("-")[1]) - 1;
        group = { key: monthKey, month: monthNum, label: hnFmt(d, { month: "long", year: "numeric" }), dates: {} };
        months.push(group);
      }
      if (!group.dates[dateKey]) group.dates[dateKey] = [];
      group.dates[dateKey].push(event);
    }
    return months.sort((a, b) => a.key.localeCompare(b.key));
  }, [filteredEvents]);

  const handleToggle = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const [currentMonth, setCurrentMonth] = useState<number | null>(null);

  // Inject ItemList JSON-LD for upcoming events (top 20) — rich search results.
  useEffect(() => {
    if (!filteredEvents.length) return;
    const items = filteredEvents.slice(0, 20).map((e, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: `https://prospera.events/event/${e.id}`,
      name: e.title,
    }));
    const jsonld = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Upcoming events in Próspera and Roatán",
      itemListElement: items,
    };
    let script = document.head.querySelector<HTMLScriptElement>('script[type="application/ld+json"][data-itemlist="1"]');
    if (!script) {
      script = document.createElement("script");
      script.type = "application/ld+json";
      script.setAttribute("data-itemlist", "1");
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(jsonld);
    return () => {
      script?.remove();
    };
  }, [filteredEvents]);

  useEffect(() => {
    if (viewMode !== "timeline") {
      setCurrentMonth(null);
      return;
    }
    const updateCurrent = () => {
      const sections = document.querySelectorAll<HTMLElement>("[data-month-index]");
      const headerHeight = 68;
      let active: number | null = null;
      let firstVisible: number | null = null;
      sections.forEach((s) => {
        const rect = s.getBoundingClientRect();
        if (rect.top <= headerHeight + 1 && rect.bottom > headerHeight) {
          active = Number(s.dataset.monthIndex);
        }
        // Fallback for the very top of the page (nothing crosses the header yet).
        if (firstVisible === null && rect.bottom > headerHeight) {
          firstVisible = Number(s.dataset.monthIndex);
        }
      });
      setCurrentMonth(active ?? firstVisible);
    };
    // Sections may not be painted on the first tick — re-check next frame.
    updateCurrent();
    const raf = requestAnimationFrame(updateCurrent);

    window.addEventListener("scroll", updateCurrent, { passive: true });
    window.addEventListener("resize", updateCurrent);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", updateCurrent);
      window.removeEventListener("resize", updateCurrent);
    };

  }, [viewMode, groupedByMonth]);

  const headerBgClass = currentMonth !== null ? MONTH_COLORS[currentMonth] : "bg-card/80";

  const escapeCSV = (value: string | null | undefined) => {
    if (!value) return "";
    if (value.includes(",") || value.includes('"') || value.includes("\n")) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  };

  const downloadCSV = () => {
    const headers = ["Title", "Date", "End Date", "Location", "Organizer", "Description", "Source URL"];
    const rows = filteredEvents.map((e) => [
      escapeCSV(e.title),
      escapeCSV(hnDateKey(parseISO(e.date))),
      escapeCSV(e.end_date ? hnDateKey(parseISO(e.end_date)) : ""),
      escapeCSV(e.location),
      escapeCSV(e.organizer),
      escapeCSV(e.description),
      escapeCSV(e.source_url),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "events.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  // Tri-state location filter: Próspera only → Roatán only → both → …
  const cycleLocationFilter = () => {
    if (showProspera && !showRoatan) {
      setShowProspera(false);
      setShowRoatan(true);
    } else if (!showProspera && showRoatan) {
      setShowProspera(true);
      setShowRoatan(true);
    } else {
      setShowProspera(true);
      setShowRoatan(false);
    }
  };

  // Turning "Past" on prepends older events above — keep the viewport anchored
  // on today so the user doesn't get pushed down the page.
  const handlePastToggle = (next: boolean) => {
    setShowPast(next);
    if (!next) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const todayKey = hnDateKey(new Date());
        const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-date-key]"));
        const target = rows.find((r) => (r.dataset.dateKey || "") >= todayKey) || rows[rows.length - 1];
        if (!target) return;
        const top = target.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top, behavior: "auto" });
      });
    });
  };

  // Mobile: collapse non-essential header controls when scrolling down
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);


  return (
    <div className={`min-h-screen ${headerBgClass} transition-colors duration-300`}>
      {/* Combined header + filters bar */}
      <header className={`border-b ${headerBgClass} backdrop-blur-sm sticky top-0 z-10 transition-colors duration-300`}>
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2.5 sm:py-3 flex flex-wrap sm:flex-row gap-2 sm:gap-3 items-center">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex items-center gap-2 whitespace-nowrap cursor-pointer hover:opacity-80 transition-opacity"
            aria-label="Prospera.events — scroll to top"
          >
            <img
              src={logo}
              alt="Prospera.events"
              className={`h-7 sm:h-8 w-auto transition-all ${scrolled ? "h-6 sm:h-7" : ""}`}
            />
            <h1 className="sr-only">Prospera.events — Roatán Event Calendar</h1>
          </button>
          {/* Location filter — one tri-state control: Próspera only → Roatán only → both.
              Clicking anywhere on it advances to the next state. */}
          <button
            type="button"
            onClick={cycleLocationFilter}
            aria-label={`Location filter: ${showProspera && showRoatan ? "Próspera and Roatán" : showProspera ? "Próspera only" : "Roatán only"}`}
            className="flex items-center border rounded-lg overflow-hidden shrink-0 ml-auto sm:ml-0 order-1 sm:order-none text-sm font-medium"
          >
            <span className={`h-8 px-3 flex items-center transition-colors ${showProspera ? "bg-primary text-primary-foreground" : "bg-transparent text-foreground"}`}>
              Próspera
            </span>
            <span className={`h-8 px-3 flex items-center transition-colors ${showRoatan ? "bg-primary text-primary-foreground" : "bg-transparent text-foreground"}`}>
              Roatán
            </span>
          </button>


          {/* Search */}
          <div className="relative flex-1 min-w-[140px] order-last sm:order-none w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <label htmlFor="event-search" className="sr-only">Search events</label>
            <Input
              id="event-search"
              type="search"
              aria-label="Search events"
              placeholder="Search events..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9 bg-transparent"
            />
          </div>

          {/* Controls — hidden on mobile when scrolled */}
          <div className={`items-center gap-3 shrink-0 flex-wrap order-2 sm:order-none ${scrolled ? "hidden sm:flex" : "flex w-full sm:w-auto justify-between sm:justify-start"}`}>
            <div className="flex items-center gap-2">
              <Switch checked={showRecurring} onCheckedChange={setShowRecurring} id="recurring-toggle" />
              <label htmlFor="recurring-toggle" className="text-sm text-muted-foreground cursor-pointer">
                Recurring
              </label>
            </div>

            <div className="flex items-center gap-2">
              <Switch checked={showPast} onCheckedChange={handlePastToggle} id="past-toggle" />
              <label htmlFor="past-toggle" className="text-sm text-muted-foreground cursor-pointer">
                Past
              </label>
            </div>

            {/* View switcher — Month view is desktop-only (too cramped on phones) */}
            <div className="flex items-center border rounded-lg overflow-hidden">
              {([
                { mode: "timeline" as ViewMode, icon: List, title: "Timeline", mobile: true },
                { mode: "week" as ViewMode, icon: CalendarDays, title: "Week", mobile: true },
                { mode: "month" as ViewMode, icon: Grid3X3, title: "Month", mobile: false },
              ]).map(({ mode, icon: Icon, title, mobile }) => (
                <Button
                  key={mode}
                  variant={viewMode === mode ? "default" : "ghost"}
                  size="sm"
                  className={`rounded-none h-8 px-3 ${mobile ? "" : "hidden sm:inline-flex"}`}
                  onClick={() => setViewMode(mode)}
                  title={title}
                  aria-label={`${title} view`}
                  aria-pressed={viewMode === mode}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </Button>
              ))}
            </div>

          </div>

        </div>
      </header>

      {/* Content */}
      <main>
        {isLoading ? (
          <div className="flex justify-center py-20">
            <div className="animate-pulse text-muted-foreground">Loading events...</div>
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="text-center py-20">
            <p className="text-muted-foreground text-lg">No events found</p>
            <p className="text-sm text-muted-foreground mt-1">
              {search ? "Try a different search term" : "Events will appear once sources are scraped"}
            </p>
          </div>
        ) : viewMode === "timeline" ? (
          <TimelineView
            groupedByMonth={groupedByMonth}
            expandedId={expandedId}
            onToggle={handleToggle}
          />
        ) : viewMode === "week" ? (
          <WeekView
            events={filteredEvents}
            expandedId={expandedId}
            onToggle={handleToggle}
          />
        ) : viewMode === "month" ? (
          <MonthView
            events={filteredEvents}
            expandedId={expandedId}
            onToggle={handleToggle}
          />
        ) : null}

      </main>

      {/* Floating Submit — always visible */}
      <Button
        size="icon"
        onClick={() => navigate("/submit")}
        aria-label="Submit an event"
        className="fixed bottom-5 right-5 z-30 h-14 w-14 rounded-full shadow-xl"
      >
        <Plus className="h-6 w-6" />
      </Button>

      {/* Footer blends into the last month section — no border, no gray band */}
      <footer className={`${headerBgClass} transition-colors duration-300`}>
        <div className="max-w-7xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
          <p>
            Made by{" "}
            <a
              href="https://thebitcoindistrict.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline font-medium"
            >
              Bitcoin District Prospera
            </a>
          </p>

          {/* Prospera family links */}
          <nav aria-label="Prospera family" className="flex items-center gap-1">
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

          <div className="flex items-center gap-2">
            <SubscribeButton onDownloadCSV={downloadCSV} />
          </div>
        </div>
        {/* Beta disclaimer — we aggregate from many sources; source is authoritative */}
        <div className="max-w-3xl mx-auto px-4 pb-8 text-center text-xs text-muted-foreground/90">
          <p>
            Prospera.events is in beta. We aggregate event information from many sources and are happy to
            promote them — but details can change. Please verify every event at its original source; the
            ultimate information is always with the organizer.
          </p>
        </div>

      </footer>
    </div>
  );
};

export default Index;
