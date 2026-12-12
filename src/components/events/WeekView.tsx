import { useMemo, useState } from "react";
import { format, parseISO, addDays, isSameDay, startOfDay, isBefore, subDays } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DATE_BADGE, MONTH_COLORS } from "./colors";
import { Event } from "./types";
import EventCard from "./EventCard";
import { useIsMobile } from "@/hooks/use-mobile";

interface WeekViewProps {
  events: Event[];
  expandedId: string | null;
  onToggle: (id: string) => void;
}

const useVisibleDays = () => {
  const isMobile = useIsMobile();
  const [isTablet, setIsTablet] = useState(false);

  // Listen for tablet breakpoint
  useState(() => {
    const check = () => {
      const w = window.innerWidth;
      setIsTablet(w >= 768 && w < 1024);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  });

  if (isMobile) return 3;
  if (isTablet) return 5;
  return 7;
};

const isMidnight = (dateStr: string) => {
  const d = parseISO(dateStr);
  return d.getHours() === 0 && d.getMinutes() === 0;
};

const sortEventsForDay = (events: Event[]) => {
  return [...events].sort((a, b) => {
    const aMidnight = isMidnight(a.date);
    const bMidnight = isMidnight(b.date);
    if (aMidnight && !bMidnight) return 1;
    if (!aMidnight && bMidnight) return -1;
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });
};

const WeekView = ({ events, expandedId, onToggle }: WeekViewProps) => {
  // Start weeks on Monday: back up to the most recent Monday.
  const [weekStart, setWeekStart] = useState(() => {
    const today = startOfDay(new Date());
    const dow = today.getDay(); // 0=Sun ... 6=Sat
    const daysSinceMonday = (dow + 6) % 7;
    return subDays(today, daysSinceMonday);
  });
  const visibleDays = useVisibleDays();

  const days = useMemo(() => {
    return Array.from({ length: visibleDays }, (_, i) => addDays(weekStart, i));
  }, [weekStart, visibleDays]);

  const eventsByDay = useMemo(() => {
    const map: Record<string, Event[]> = {};
    for (const day of days) {
      const key = format(day, "yyyy-MM-dd");
      const dayEvents = events.filter((e) => isSameDay(parseISO(e.date), day));
      map[key] = sortEventsForDay(dayEvents);
    }
    return map;
  }, [events, days]);

  const lastDay = days[days.length - 1];

  return (
    <div className="max-w-7xl mx-auto px-4">
      <h2 className="sr-only">Event Calendar — Week View</h2>
      {/* Week navigation */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => setWeekStart((d) => subDays(d, visibleDays))}>
            <ChevronLeft className="h-4 w-4 mr-1" /> Previous
          </Button>
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setWeekStart((d) => subDays(d, 1))}>
            ‹
          </Button>
        </div>
        <span className="text-sm font-medium text-muted-foreground">
          {format(days[0], "MMM d")} – {format(lastDay, "MMM d, yyyy")}
        </span>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setWeekStart((d) => addDays(d, 1))}>
            ›
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWeekStart((d) => addDays(d, visibleDays))}>
            Next <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      </div>

      {/* Day columns */}
      <div className={`grid gap-2`} style={{ gridTemplateColumns: `repeat(${visibleDays}, minmax(0, 1fr))` }}>
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const dayEvents = eventsByDay[key] || [];
          const month = day.getMonth();
          const isPast = isBefore(day, startOfDay(new Date()));
          const isToday = isSameDay(day, new Date());
          const badge = DATE_BADGE[month] || "bg-primary text-primary-foreground";
          const bgColor = MONTH_COLORS[month] || "bg-muted/30";

          return (
            <div key={key} className={`rounded-xl ${bgColor} p-2 min-h-[200px] flex flex-col`}>
              {/* Day header */}
              <div className={`flex flex-col items-center mb-2 rounded-lg p-2 ${isToday ? badge : isPast ? "bg-muted" : ""}`}>
                <span className="text-xs font-medium uppercase">
                  {format(day, "EEE")}
                </span>
                <span className="text-lg font-bold leading-none">
                  {format(day, "d")}
                </span>
              </div>

              {/* Events */}
              <div className="space-y-1.5 flex-1">
                {dayEvents.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center mt-4">No events</p>
                ) : (
                  dayEvents.map((event) => (
                    <EventCard
                      key={event.id}
                      event={event}
                      isPast={isPast}
                      isExpanded={expandedId === event.id}
                      onToggle={() => onToggle(event.id)}
                      compact
                      hideCounter
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default WeekView;
