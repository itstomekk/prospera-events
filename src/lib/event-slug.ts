// Slug helpers for /event/:slug URLs.
// New format: <kebab-title>-<YYYY-MM-DD>
// Legacy format (still supported): <kebab-title>--<id>

export const slugifyTitle = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

const DATE_RE = /-(\d{4}-\d{2}-\d{2})$/;

// Extract YYYY-MM-DD from an ISO/local date string without timezone shifts.
const dateKeyFromIso = (iso: string) => {
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : iso.slice(0, 10);
};

export const eventSlug = (_id: string, title: string, date?: string) => {
  const base = slugifyTitle(title) || "event";
  if (date) return `${base}-${dateKeyFromIso(date)}`;
  return base;
};

export const eventPath = (id: string, title: string, date?: string) =>
  `/event/${eventSlug(id, title, date)}`;

// Parse a slug. Returns either a legacy id or a {titleSlug, dateKey} pair.
export interface ParsedSlug {
  legacyId?: string;
  titleSlug?: string;
  dateKey?: string;
}

export const parseSlug = (slug: string): ParsedSlug => {
  // Legacy: contains "--", id after it
  const legacyIdx = slug.lastIndexOf("--");
  if (legacyIdx !== -1) {
    return { legacyId: slug.slice(legacyIdx + 2) };
  }
  const m = slug.match(DATE_RE);
  if (m) {
    return { titleSlug: slug.slice(0, m.index), dateKey: m[1] };
  }
  // Fallback: treat full slug as title only
  return { titleSlug: slug };
};

// Back-compat for any remaining importers.
export const idFromSlug = (slug: string) => {
  const p = parseSlug(slug);
  return p.legacyId ?? slug;
};
