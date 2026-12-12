// All event times are anchored to Honduras local time (UTC-6, no DST).
export const HN_TZ = "America/Tegucigalpa";

const partsCache = (d: Date) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: HN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  return Object.fromEntries(parts.map((p) => [p.type, p.value])) as Record<string, string>;
};

export const hnFmt = (d: Date, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: HN_TZ, ...opts }).format(d);

export const hnTime = (d: Date) =>
  hnFmt(d, { hour: "numeric", minute: "2-digit", hour12: true });

export const hnDateKey = (d: Date) => {
  const p = partsCache(d);
  return `${p.year}-${p.month}-${p.day}`;
};

export const hnMonthKey = (d: Date) => {
  const p = partsCache(d);
  return `${p.year}-${p.month}`;
};

export const hnHourMinute = (d: Date) => {
  const p = partsCache(d);
  return { hours: Number(p.hour), minutes: Number(p.minute) };
};

// Build an ISO string anchored to Honduras local time.
export const hnIso = (date: string, hhmm?: { h: number; m: number } | null) => {
  const hh = String(hhmm?.h ?? 0).padStart(2, "0");
  const mm = String(hhmm?.m ?? 0).padStart(2, "0");
  return `${date}T${hh}:${mm}:00-06:00`;
};

// Parse a YYYY-MM-DD key as a Date at noon HN (safe for formatting).
export const parseHnDateKey = (key: string) => new Date(`${key}T12:00:00-06:00`);

// "Now" expressed in Honduras local time, with the weekday.
export const hnNowParts = () => {
  const d = new Date();
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: HN_TZ,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false,
  }).formatToParts(d);
  const o = Object.fromEntries(fmt.map((p) => [p.type, p.value])) as Record<string, string>;
  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(o.year),
    month: Number(o.month),
    day: Number(o.day),
    hour: Number(o.hour === "24" ? "0" : o.hour),
    minute: Number(o.minute),
    weekday: wdMap[o.weekday] ?? 0,
    dateKey: `${o.year}-${o.month}-${o.day}`,
  };
};

// Add N days to a YYYY-MM-DD key, staying in HN-local calendar terms.
export const addDaysToKey = (key: string, days: number) => {
  // parse at noon HN to avoid DST/edge issues, then add days, format back
  const base = new Date(`${key}T12:00:00-06:00`);
  base.setUTCDate(base.getUTCDate() + days);
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, "0");
  const d = String(base.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};
