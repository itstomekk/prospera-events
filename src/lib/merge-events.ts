// Shared merge logic (browser and Pages Functions): normalizes local events and Prospera.place
// listings to Honduras time, shifts recurring events to their next occurrence, drops noise and
// dedupes. Moved out of hooks/use-merged-events.ts unchanged so /api/upcoming matches the site.
import { parseISO } from "date-fns";
import type { Event } from "../components/events/types";
import { hnDateKey, hnIso, hnHourMinute, hnNowParts, addDaysToKey } from "./hn-time";
import { deriveEmoji, deriveTags, stripLocationFromTitle } from "./event-derive";

export type ProsperaEventRow = {
  id: string;
  name: string;
  short_description: string | null;
  long_description: string | null;
  location: string | null;
  event_date: string | null;
  event_time: string | null;
  event_end_time: string | null;
  event_host: string | null;
  is_recurring: boolean | null;
  recurring_pattern: string | null;
  website: string | null;
  cta_link: string | null;
  instagram: string | null;
  category: string;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
};

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const extractWeekday = (...values: Array<string | null | undefined>) => {
  const haystack = values.filter(Boolean).join(" ").toLowerCase();
  return Object.entries(WEEKDAY_INDEX).find(([day]) => haystack.includes(day))?.[1] ?? null;
};

const parseTimeParts = (...values: Array<string | null | undefined>) => {
  for (const value of values) {
    if (!value) continue;

    const normalized = value.trim().toLowerCase();
    const twentyFourHourMatch = normalized.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
    if (twentyFourHourMatch) {
      return {
        hours: Number(twentyFourHourMatch[1]),
        minutes: Number(twentyFourHourMatch[2]),
      };
    }

    const twelveHourMatch = normalized.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
    if (twelveHourMatch) {
      const meridiem = twelveHourMatch[3];
      const rawHours = Number(twelveHourMatch[1]) % 12;
      return {
        hours: meridiem === "pm" ? rawHours + 12 : rawHours,
        minutes: Number(twelveHourMatch[2] ?? 0),
      };
    }
  }

  return null;
};

const setTimeOnDate = (date: Date, hours = 0, minutes = 0) => {
  const value = new Date(date);
  value.setHours(hours, minutes, 0, 0);
  return value;
};

// Extract HH:MM from a free-form time string (handles "10:00", "10:00 AM", "2026-05-16T08:00:00Z")
export const extractHhmm = (time: string | null | undefined): { h: number; m: number } | null => {
  if (!time) return null;
  const t = time.trim();
  // ISO with T -> take the time portion
  const isoMatch = t.match(/T(\d{2}):(\d{2})/);
  if (isoMatch) return { h: Number(isoMatch[1]), m: Number(isoMatch[2]) };
  const parts = parseTimeParts(t);
  return parts ? { h: parts.hours, m: parts.minutes } : null;
};

// Compute the next occurrence of a recurring event, fully anchored to Honduras local time.
// Returns an ISO string with the -06:00 offset so all viewers see the same wall-clock time.
export const getUpcomingRecurringDate = ({
  date,
  timeHint,
  recurringPattern,
  title,
}: {
  date: string | null;
  timeHint?: string | null;
  recurringPattern?: string | null;
  title?: string | null;
}) => {
  const now = hnNowParts();
  const pattern = recurringPattern?.toLowerCase() ?? "";

  // Parse the intended start time. Prefer explicit time, then recurring text, then existing date's HN time.
  const explicitTime =
    extractHhmm(timeHint) ??
    (parseTimeParts(timeHint, recurringPattern)
      ? { h: parseTimeParts(timeHint, recurringPattern)!.hours, m: parseTimeParts(timeHint, recurringPattern)!.minutes }
      : null);
  const baseHn = date ? hnHourMinute(parseISO(date)) : null;
  const time = explicitTime ?? (baseHn ? { h: baseHn.hours, m: baseHn.minutes } : { h: 0, m: 0 });

  const baseWeekday = (() => {
    if (!date) return null;
    const parsed = parseISO(date);
    if (isNaN(parsed.getTime())) return null;
    // Weekday in HN tz, not browser tz
    const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Tegucigalpa", weekday: "short" }).format(parsed);
    const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return wdMap[wd] ?? null;
  })();

  const explicitWeekday = extractWeekday(recurringPattern, timeHint, title);

  // Determine target weekday for weekly events
  if (explicitWeekday !== null || pattern.includes("week")) {
    const targetWeekday = explicitWeekday ?? baseWeekday ?? now.weekday;
    let daysUntil = (targetWeekday - now.weekday + 7) % 7;
    // If today is the target day but the event time has already passed, push to next week
    if (daysUntil === 0 && (time.h < now.hour || (time.h === now.hour && time.m <= now.minute))) {
      daysUntil = 7;
    }
    const dateKey = addDaysToKey(now.dateKey, daysUntil);
    return hnIso(dateKey, time);
  }

  if (pattern.includes("daily") || pattern.includes("every day")) {
    const past = time.h < now.hour || (time.h === now.hour && time.m <= now.minute);
    const dateKey = addDaysToKey(now.dateKey, past ? 1 : 0);
    return hnIso(dateKey, time);
  }

  if (pattern.includes("month") && date) {
    const baseDay = Number(date.substring(8, 10));
    if (!isNaN(baseDay)) {
      // Build this month's candidate in HN
      const mm = String(now.month).padStart(2, "0");
      const dd = String(baseDay).padStart(2, "0");
      let candidateKey = `${now.year}-${mm}-${dd}`;
      const past =
        baseDay < now.day ||
        (baseDay === now.day && (time.h < now.hour || (time.h === now.hour && time.m <= now.minute)));
      if (past) {
        const nextMonth = now.month === 12 ? 1 : now.month + 1;
        const nextYear = now.month === 12 ? now.year + 1 : now.year;
        candidateKey = `${nextYear}-${String(nextMonth).padStart(2, "0")}-${dd}`;
      }
      return hnIso(candidateKey, time);
    }
  }

  // Fallback: if we have a base date in the future, keep it; otherwise compute next occurrence of its weekday
  if (date) {
    const baseDateKey = date.substring(0, 10);
    if (baseDateKey >= now.dateKey) return hnIso(baseDateKey, time);
    if (baseWeekday !== null) {
      let daysUntil = (baseWeekday - now.weekday + 7) % 7;
      if (daysUntil === 0 && (time.h < now.hour || (time.h === now.hour && time.m <= now.minute))) {
        daysUntil = 7;
      }
      return hnIso(addDaysToKey(now.dateKey, daysUntil), time);
    }
  }

  return null;
};

export const shiftRecurringEventToUpcoming = (event: Event) => {
  if (!event.is_recurring) return event;

  const originalStart = parseISO(event.date);
  if (isNaN(originalStart.getTime())) return event;

  const nextStart = getUpcomingRecurringDate({
    date: event.date,
    recurringPattern: event.recurring_pattern,
    title: event.title,
  });

  if (!nextStart) return event;

  const nextStartDate = parseISO(nextStart);
  const durationMs = event.end_date
    ? parseISO(event.end_date).getTime() - originalStart.getTime()
    : null;

  return {
    ...event,
    date: nextStart,
    end_date:
      durationMs !== null && !Number.isNaN(durationMs)
        ? new Date(nextStartDate.getTime() + durationMs).toISOString()
        : event.end_date,
  };
};

export function mergeEvents(localRows: Event[], prosperaRows: ProsperaEventRow[]): Event[] {
  const localEvents = localRows.map(shiftRecurringEventToUpcoming);


  // Build ISO anchored to Honduras local time.
  const combineDateTime = (date: string, time: string | null): { iso: string; hasTime: boolean } => {
    const hhmm = extractHhmm(time);
    return { iso: hnIso(date, hhmm), hasTime: !!hhmm };
  };

  const prosperaEvents: Event[] = prosperaRows
    .map((r): Event | null => {
      // Local DB carries these weekly events with corrected HN times (4:30/5:00 PM);
      // the feed lists them at wrong hours, so always prefer our rows.
      if (/jensen grant|beats by francisco/i.test(r.name)) return null;
      const base = r.event_date ? combineDateTime(r.event_date, r.event_time) : null;
      const baseDate = base?.iso ?? null;
      const nextRecurringDate = r.is_recurring
        ? getUpcomingRecurringDate({
            date: baseDate,
            timeHint: r.event_time,
            recurringPattern: r.recurring_pattern,
            title: r.name,
          })
        : null;
      const eventDate = nextRecurringDate || baseDate;

      if (!eventDate) return null;

      const descParts = [r.short_description, r.long_description]
        .filter(Boolean)
        .join("\n\n");
      const recurringNote = r.is_recurring && r.recurring_pattern
        ? `\n\n🔁 Recurring: ${r.recurring_pattern}`
        : "";
      const originalEnd = r.event_date && r.event_end_time
        ? combineDateTime(r.event_date, r.event_end_time)
        : null;
      const durationMs = baseDate && originalEnd
        ? parseISO(originalEnd.iso).getTime() - parseISO(baseDate).getTime()
        : null;

      const hasTime = !!base?.hasTime || !!extractHhmm(r.event_time) || !!extractHhmm(r.recurring_pattern);

      return {
        id: `prospera-${r.id}`,
        title: r.name,
        date: eventDate,
        end_date:
          durationMs !== null && !Number.isNaN(durationMs)
            ? new Date(parseISO(eventDate).getTime() + durationMs).toISOString()
            : originalEnd?.iso ?? null,
        location: r.location,
        description: (descParts + recurringNote).trim() || null,
        organizer: r.event_host,
        source_url:
          r.cta_link ||
          r.website ||
          (r.instagram ? `https://instagram.com/${r.instagram.replace(/^@/, "")}` : null) ||
          `https://prospera.place/?listing=${r.id}`,
        is_recurring: !!r.is_recurring,
        recurring_pattern: r.recurring_pattern,
        has_time: hasTime,
        emoji: deriveEmoji(r.name, descParts),
        tags: deriveTags(r.name, descParts),
      };
    })
    .filter((event): event is Event => event !== null);

  const localWithTime: Event[] = localEvents.map((e) => {
    const d = parseISO(e.date);
    const hm = hnHourMinute(d);
    const hasTime = !(hm.hours === 0 && hm.minutes === 0);
    return {
      ...e,
      has_time: e.has_time ?? hasTime,
      emoji: e.emoji || deriveEmoji(e.title, e.description),
      tags: e.tags && e.tags.length ? e.tags : deriveTags(e.title, e.description),
    };
  });

  const cleanTitle = (t: string) =>
    t
      .replace(/^[\s\p{Extended_Pictographic}\p{Emoji_Presentation}\p{S}\p{P}]+/u, "")
      .replace(/\s+/g, " ")
      .trim();

  const STOPWORDS = new Set(["at", "the", "of", "on", "in", "a", "an", "to", "for", "and", "with"]);
  const fuzzyKey = (t: string) => {
    const tokens = cleanTitle(t)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .split(/\s+/)
      .filter(Boolean)
      .filter((w) => !STOPWORDS.has(w))
      .map((w) => w.replace(/s$/, ""));
    return tokens.slice(0, 3).join("|");
  };

  const isSanFrancisco = (e: Event) => {
    const hay = `${e.location ?? ""} ${e.title ?? ""}`.toLowerCase();
    return /\bsan\s*francisco\b|\bsf\b/.test(hay);
  };

  const isExcluded = (e: Event) => {
    const t = e.title.toLowerCase();
    const dayKey = hnDateKey(parseISO(e.date));
    if (t.includes("asian taco")) return true;
    if (t.includes("yoga at dharma") && dayKey === "2026-05-16") return true;
    if (t.includes("weekly wild game night")) return true;
    if (t === "yoga at dharma holistic living") return true;
    if (t.includes("satoshi") && t.includes("saturday")) return true;
    if (t.includes("pleblab") && t.includes("startup week")) return true;
    // World Cup tournament has ended — hide lingering recurring watch parties.
    if (t.includes("world cup")) return true;
    // Retired conference-week listings (removed by the maintainers).
    if (t.includes("beta district tour") || t.includes("beta district (tour")) return true;
    if (t.includes("candlelight night party")) return true;
    if (t.includes("decentralised day") || t.includes("decentralized day")) return true;
    if (t.includes("free cities conference") && dayKey === "2026-09-03") return true;
    // Stop the recurring "Mondays at Duna Tower" listing from July 27, 2026 onward.
    if (t.includes("duna tower") && dayKey >= "2026-07-27") return true;
    return false;

  };

  // Canonicalize recurring Tuesday coworking variants so they merge into one card.
  const canonicalize = (title: string, date: string): string => {
    const t = title.toLowerCase();
    const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Tegucigalpa", weekday: "short" }).format(parseISO(date));
    if (t.includes("coworking") && (t.includes("tuesday") || wd === "Tue") && (t.includes("bitcoin") || t.includes("mastermind"))) {
      return "Coworking Tuesday @ Bitcoin Center";
    }
    return title;
  };

  const all = [...localWithTime, ...prosperaEvents]
    .map((e) => {
      const cleaned = cleanTitle(e.title) || e.title;
      const deduped = stripLocationFromTitle(cleaned, e.location) || cleaned;
      return { ...e, title: canonicalize(deduped, e.date) };
    })
    .filter((e) => !isSanFrancisco(e) && !isExcluded(e));

  const isProspera = (e: Event) => e.id.startsWith("prospera-");
  const byKey = new Map<string, Event>();
  for (const e of all) {
    const fkey = fuzzyKey(e.title);
    if (!fkey) continue;
    // Dedupe by title+day so two sources of the same event on the same day collapse,
    // while preserving distinct occurrences across different days.
    const dayKey = hnDateKey(parseISO(e.date));
    const key = `${fkey}|${dayKey}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, e);
      continue;
    }
    const eIsP = isProspera(e);
    const xIsP = isProspera(existing);
    // Prefer Prospera (curated) over scraped; otherwise keep the richer record.
    if (eIsP && !xIsP) {
      byKey.set(key, e);
    } else if (eIsP === xIsP) {
      const eScore = (e.description?.length || 0) + (e.location ? 50 : 0);
      const xScore = (existing.description?.length || 0) + (existing.location ? 50 : 0);
      if (eScore > xScore) byKey.set(key, e);
    }
  }

  return Array.from(byKey.values()).sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
}
