import { isBefore, startOfDay } from "date-fns";
import { MONTH_COLORS, DATE_BADGE } from "./colors";
import { Event } from "./types";
import EventCard from "./EventCard";
import { hnFmt, parseHnDateKey } from "@/lib/hn-time";

interface MonthGroup {
  key: string;
  month: number;
  label: string;
  dates: Record<string, Event[]>;
}

interface TimelineViewProps {
  groupedByMonth: MonthGroup[];
  expandedId: string | null;
  onToggle: (id: string) => void;
}

// Week index anchored to a known Monday (week starts Monday) so alternating
// shading is stable across months and years.
const MONDAY_EPOCH = new Date("2024-01-01T12:00:00-06:00").getTime();
const weekIndex = (dateKey: string) => {
  const t = parseHnDateKey(dateKey).getTime();
  const days = Math.floor((t - MONDAY_EPOCH) / 86_400_000);
  return Math.floor(days / 7);
};

const TimelineView = ({ groupedByMonth, expandedId, onToggle }: TimelineViewProps) => {
  if (groupedByMonth.length === 0) return null;

  return (
    <div>
      {groupedByMonth.map((monthGroup) => {
        const bgColor = MONTH_COLORS[monthGroup.month] || "bg-muted/30";
        const dateBadge = DATE_BADGE[monthGroup.month] || "bg-primary text-primary-foreground";
        const dateKeys = Object.keys(monthGroup.dates).sort();

        // Group day rows by ISO-week so we can shade entire weeks full-width.
        const weekBuckets: { weekIdx: number; dateKeys: string[] }[] = [];
        for (const dk of dateKeys) {
          const wi = weekIndex(dk);
          const last = weekBuckets[weekBuckets.length - 1];
          if (last && last.weekIdx === wi) last.dateKeys.push(dk);
          else weekBuckets.push({ weekIdx: wi, dateKeys: [dk] });
        }

        return (
          <section key={monthGroup.key} data-month-index={monthGroup.month} className={`month-section ${bgColor}`}>
            {weekBuckets.map((bucket) => {
              const weekShade = bucket.weekIdx % 2 === 0 ? "bg-foreground/[0.04]" : "bg-transparent";
              return (
                <div key={bucket.weekIdx} className={`w-full ${weekShade}`}>
                  <div className="max-w-3xl mx-auto px-3 sm:px-4 py-2 space-y-1.5">
                    {bucket.dateKeys.map((dateKey) => {
                      const dayEvents = monthGroup.dates[dateKey];
                      const dateObj = parseHnDateKey(dateKey);
                      const isPast = isBefore(dateObj, startOfDay(new Date()));

                      return (
                        <div
                          key={dateKey}
                          data-date-key={dateKey}
                          className="grid grid-cols-[40px_minmax(0,1fr)] sm:grid-cols-[64px_minmax(0,1fr)] gap-2 sm:gap-3 items-start py-1"
                        >
                          <div className="sticky top-[64px] sm:top-[68px] z-[1] flex flex-col items-center text-center">
                            <div className={`flex flex-col items-center justify-center w-10 h-10 sm:w-14 sm:h-14 rounded-lg shadow-sm ${isPast ? "bg-muted" : dateBadge}`}>
                              <span className="text-[9px] sm:text-[11px] font-medium uppercase leading-none">
                                {hnFmt(dateObj, { month: "short" })}
                              </span>
                              <span className="text-sm sm:text-lg font-bold leading-none mt-0.5">
                                {hnFmt(dateObj, { day: "numeric" })}
                              </span>
                            </div>
                            <p className={`mt-1 text-[10px] sm:text-[11px] font-medium ${isPast ? "text-muted-foreground" : "text-foreground"}`}>
                              {hnFmt(dateObj, { weekday: "short" })}
                            </p>
                          </div>

                          <div className="space-y-1.5 min-w-0">
                            {dayEvents.map((event) => (
                              <EventCard
                                key={event.id}
                                event={event}
                                isPast={isPast}
                                isExpanded={expandedId === event.id}
                                onToggle={() => onToggle(event.id)}
                                compact
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
};

export default TimelineView;
