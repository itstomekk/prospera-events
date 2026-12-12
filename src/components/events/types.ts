export type Event = {
  id: string;
  title: string;
  date: string;
  end_date: string | null;
  location: string | null;
  description: string | null;
  organizer: string | null;
  source_url: string | null;
  is_recurring?: boolean;
  recurring_pattern?: string | null;
  has_time?: boolean;
  tags?: string[] | null;
  emoji?: string | null;
  in_prospera?: boolean;
  view_count?: number;
};

export type ViewMode = "timeline" | "week" | "month";

// Próspera venue detection — based on the LOCATION only (with a light title
// fallback), never on the source of the listing: Próspera.place also lists
// events happening elsewhere on Roatán.
const PROSPERA_VENUE_REGEX =
  /(makerspace|maker\s*space|duna|the\s*dome|\bdome\b|green\s*cilantro|las\s*verandas|pergolas?|palapas?|beach\s*club|bitcoin\s*center|bitcoin\s*district|pristine\s*bay|st\.?\s*john|próspera|prospera)/i;

export const detectInProspera = (e: Pick<Event, "location" | "title" | "in_prospera">) => {
  if (e.in_prospera) return true;
  const loc = e.location ?? "";
  if (loc.trim()) return PROSPERA_VENUE_REGEX.test(loc);
  // No location recorded — fall back to the title only.
  return PROSPERA_VENUE_REGEX.test(e.title ?? "");
};

