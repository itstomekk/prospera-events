import { useMemo, useState } from "react";
import {
  format,
  parseISO,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  subMonths,
  isSameMonth,
  isSameDay,
  isBefore,
  startOfDay,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MONTH_COLORS, DATE_BADGE } from "./colors";
import { Event } from "./types";
import EventCard from "./EventCard";
import { useIsMobile } from "@/hooks/use-mobile";

interface MonthViewProps {
  events: Event[];
  expandedId: string | null;
  onToggle: (id: string) => void;
}

const MonthView = ({ events, expandedId, onToggle }: MonthViewProps) => {
  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()));
  const isMobile = useIsMobile();

  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    const calStart = startOfWeek(monthStart);
    const calEnd = endOfWeek(monthEnd);

    const days: Date[] = [];
    let day = calStart;
    while (day <= calEnd) {
      days.push(day);
      day = addDays(day, 1);
    }
    return days;
  }, [currentMonth]);

  const eventsByDay = useMemo(() => {
    const map: Record<string, Event[]> = {};
    for (const event of events) {
      const key = format(parseISO(event.date), "yyyy-MM-dd");
      if (!map[key]) map[key] = [];
      map[key].push(event);
    }
    return map;
  }, [events]);

  const month = currentMonth.getMonth();
  const bgColor = MONTH_COLORS[month] || "bg-muted/30";
  const badge = DATE_BADGE[month] || "bg-primary text-primary-foreground";
  const today = startOfDay(new Date());

  return (
    <div className="max-w-7xl mx-auto px-4">
      {/* Month navigation */}
      <div className="flex items-center justify-between mb-4">
        <Button variant="outline" size="sm" onClick={() => setCurrentMonth((m) => subMonths(m, 1))}>
          <ChevronLeft className="h-4 w-4 mr-1" /> Previous
        </Button>
        <h2 className="text-lg font-bold">{format(currentMonth, "MMMM yyyy")}</h2>
        <Button variant="outline" size="sm" onClick={() => setCurrentMonth((m) => addMonths(m, 1))}>
          Next <ChevronRight className="h-4 w-4 ml-1" />
        </Button>
      </div>

      {/* Day headers */}
      <div className="grid grid-cols-7 gap-1 mb-1">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="text-center text-xs font-medium text-muted-foreground py-1">
            {d}
          </div>
        ))}
      </div>

      {/* Calendar grid */}
      <div className="grid grid-cols-7 gap-1">
        {calendarDays.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const dayEvents = eventsByDay[key] || [];
          const inMonth = isSameMonth(day, currentMonth);
          const isToday = isSameDay(day, today);
          const isPast = isBefore(day, today);

          return (
            <div
              key={key}
              className={`rounded-lg p-1.5 min-h-[100px] flex flex-col ${
                inMonth ? bgColor : "bg-muted/10"
              } ${!inMonth ? "opacity-40" : ""}`}
            >
              <div
                className={`text-center text-sm font-semibold mb-1 rounded-md py-0.5 ${
                  isToday ? badge : ""
                }`}
              >
                {format(day, "d")}
              </div>
              <div className={`flex-1 overflow-hidden ${isMobile ? "flex flex-wrap gap-1 content-start justify-center" : "space-y-1"}`}>
                {dayEvents.slice(0, isMobile ? 6 : 3).map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    isPast={isPast}
                    isExpanded={expandedId === event.id}
                    onToggle={() => onToggle(event.id)}
                    compact
                    emojiOnly={isMobile}
                    emojiAbove={!isMobile}
                  />
                ))}
                {dayEvents.length > (isMobile ? 6 : 3) && (
                  <p className="text-xs text-muted-foreground text-center w-full">
                    +{dayEvents.length - (isMobile ? 6 : 3)} more
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default MonthView;
