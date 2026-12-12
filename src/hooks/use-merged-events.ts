// Shared data layer: loads events from the local database and the Prospera.place
// listings feed (both through this site's /api), then merges them (see lib/merge-events.ts).
import { useQuery } from "@tanstack/react-query";
import { Event } from "@/components/events/types";
import { mergeEvents } from "@/lib/merge-events";
import { api } from "@/lib/api";

export const useMergedEvents = () => {
  const { data: events, isLoading } = useQuery({
    queryKey: ["events-merged"],
    staleTime: 60_000,
    initialData: () => {
      try {
        const raw = localStorage.getItem("events-merged-cache");
        if (!raw) return undefined;
        const { ts, data } = JSON.parse(raw);
        if (Date.now() - ts > 24 * 60 * 60 * 1000) return undefined;
        return data as Event[];
      } catch { return undefined; }
    },
    queryFn: async () => {
      const [local, prospera] = await Promise.all([
        api.publishedEvents(),
        api.placeEvents().catch((err) => {
          console.error("Prospera fetch error:", err);
          return [];
        }),
      ]);
      return mergeEvents(local, prospera);
    },
  });
  return { events, isLoading };
};
