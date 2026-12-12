// Derives an emoji and tags for an event from its title/description.
// Used as fallback for events without explicit DB values (e.g. Prospera-sourced).

const EMOJI_RULES: Array<[RegExp, string]> = [
  [/poker|card game/i, "🃏"],
  [/chess/i, "♟️"],
  [/paintball/i, "🎯"],
  [/golf/i, "⛳"],
  [/tennis/i, "🎾"],
  [/pickleball/i, "🏓"],
  [/football|soccer/i, "⚽"],
  [/swim/i, "🏊"],
  [/scuba|diving|snorkel|lionfish/i, "🤿"],
  [/yoga|pilates|acroyoga/i, "🧘"],
  [/belly dance|dance/i, "💃"],
  [/karaoke/i, "🎤"],
  [/music|concert|open mic|festival|\bdj\b/i, "🎶"],
  [/trivia|quiz/i, "🧠"],
  [/debate/i, "💬"],
  [/treasure hunt|scavenger/i, "🗺️"],
  [/feast|food|dinner|brunch|taco|greek/i, "🍽️"],
  [/town hall/i, "🏛️"],
  [/workshop|teacher training|training/i, "🛠️"],
  [/conference|forum|summit/i, "🎟️"],
  [/bitcoin|satoshi|crypto|\bbtc\b|\bsats\b|₿/i, "₿"],
  [/longevity|biotech|biomarker|biohack/i, "🧬"],
  [/meditation|mindful|journal/i, "🌅"],
  [/tournament|championship|competition|challenge|battle|games/i, "🏆"],
  [/party|night out|nightlife|social/i, "🎉"],
  [/creators|art|paint/i, "🎨"],
  [/charity|fundraiser|benefit/i, "❤️"],
  [/networking|meetup|coworking/i, "🤝"],
  [/spa|wellness|retreat/i, "🌴"],
  [/prospera|infinita|network state|governance/i, "🏝️"],
];

const TAG_RULES: Array<[RegExp, string]> = [
  [/bitcoin|satoshi|crypto|\bbtc\b|\bsats\b|₿/i, "Bitcoin"],
  [/poker|card game|chess|tournament|championship|competition|challenge|games|paintball|debate|battle|treasure hunt/i, "Games & Competitions"],
  [/football|soccer|tennis|pickleball|swim|golf|paintball|scuba|diving|snorkel|sports|athletic/i, "Sports"],
  [/yoga|pilates|wellness|spa|meditation|mindful|journal|acroyoga|longevity|biohack|retreat/i, "Wellness"],
  [/music|concert|festival|karaoke|dance|\bdj\b|open mic/i, "Music & Arts"],
  [/feast|food|dinner|brunch|taco|greek|cook/i, "Food & Drink"],
  [/networking|meetup|coworking|community|town hall|social/i, "Community"],
  [/workshop|training|class|teacher training|learn|education|stem|school/i, "Education"],
  [/conference|forum|summit/i, "Conference"],
  [/governance|network state|prospera|infinita|free cities|zede/i, "Network States"],
  [/biotech|biomarker|longevity|science|stem/i, "Science & Tech"],
  [/charity|fundraiser|benefit/i, "Charity"],
  [/poker/i, "Poker"],
  [/chess/i, "Chess"],
  [/yoga/i, "Yoga"],
  [/pilates/i, "Pilates"],
  [/scuba|diving/i, "Scuba Diving"],
  [/paintball/i, "Paintball"],
  [/football|soccer/i, "Football"],
  [/tennis/i, "Tennis"],
  [/golf/i, "Golf"],
  [/pickleball/i, "Pickleball"],
  [/karaoke/i, "Karaoke"],
  [/belly dance/i, "Belly Dance"],
  [/trivia/i, "Trivia"],
  [/roatan|roatán|bay islands|utila|honduras/i, "Roatán"],
  [/prospera|próspera|infinita/i, "Próspera"],
];

export function deriveEmoji(title: string, description?: string | null): string {
  const hay = `${title} ${description || ""}`;
  for (const [re, emoji] of EMOJI_RULES) if (re.test(hay)) return emoji;
  return "📅";
}

export function deriveTags(title: string, description?: string | null): string[] {
  const hay = `${title} ${description || ""}`;
  const out: string[] = [];
  for (const [re, tag] of TAG_RULES) {
    if (re.test(hay) && !out.includes(tag)) out.push(tag);
    if (out.length >= 5) break;
  }
  return out;
}

// Extract image URLs from a description text. Matches when an image extension
// (jpg/jpeg/png/webp/gif/avif) appears anywhere in the URL path — covers
// direct image URLs as well as common CDN paths like Facebook scontent or
// imgur where the extension may be followed by extra path segments / query.
export function extractImageUrls(text?: string | null): string[] {
  if (!text) return [];
  const re = /https?:\/\/[^\s<>"')]+\.(?:jpe?g|png|webp|gif|avif)(?:[^\s<>"')]*)?/gi;
  const matches = text.match(re) || [];
  return Array.from(new Set(matches.map((u) => u.replace(/[)\].,;!?]+$/, ""))));
}

// True if a URL points directly at an image.
export function isImageUrl(url?: string | null): boolean {
  if (!url) return false;
  return /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(url);
}

// Remove a trailing venue mention from a title when the same venue is already
// stored in `location` — e.g. "Trivia Night at Thirsty Turtle" + location
// "Thirsty Turtle" → "Trivia Night".
const locTokens = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w && w.length > 1 && w !== "the");

export function stripLocationFromTitle(title?: string | null, location?: string | null): string {
  const t = (title || "").trim();
  if (!t || !location) return t;

  const locSet = new Set(locTokens(location));
  if (!locSet.size) return t;

  // Split on the last venue-ish separator: " at ", " @ ", " in ", ", ", " - ".
  const sepRe = /\s*(?:[@]|\bat\b|\bin\b|\binside\b|,|[-–—|])\s*/gi;
  let best: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = sepRe.exec(t)) !== null) {
    const head = t.slice(0, match.index).trim().replace(/[\s,\-–—|@:]+$/, "");
    const tail = t.slice(match.index + match[0].length).trim();
    if (head.length < 3 || !tail) continue;
    const tailTokens = locTokens(tail);
    if (!tailTokens.length) continue;
    const overlap = tailTokens.filter((w) => locSet.has(w)).length;
    // Every meaningful word of the tail must also appear in the location.
    if (overlap === tailTokens.length) best = head;
  }
  return best ?? t;
}
