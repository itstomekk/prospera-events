// Monthly tints derived from the Prospera.events brand palette:
// red #FF1E0A · amber #FFC400 · gold #F5A800 · emerald #00A878
// jungle #0B6B4F · teal #00B8A9 · blue #008CFF · ink #111820
// Backgrounds are soft, low-saturation tints that sit comfortably over the
// warm-white app background (#F7F4EF) while still tagging each month.

export const MONTH_COLORS: Record<number, string> = {
  0: "bg-gradient-to-br from-[hsl(4,90%,96%)] to-[hsl(4,85%,93%)]",     // Jan — red
  1: "bg-gradient-to-br from-[hsl(209,90%,96%)] to-[hsl(209,85%,93%)]", // Feb — blue
  2: "bg-gradient-to-br from-[hsl(175,70%,94%)] to-[hsl(175,65%,90%)]", // Mar — teal
  3: "bg-gradient-to-br from-[hsl(162,70%,94%)] to-[hsl(162,60%,90%)]", // Apr — emerald
  4: "bg-gradient-to-br from-[hsl(46,95%,93%)] to-[hsl(46,90%,88%)]",   // May — amber
  5: "bg-gradient-to-br from-[hsl(41,95%,93%)] to-[hsl(41,90%,87%)]",   // Jun — gold
  6: "bg-gradient-to-br from-[hsl(209,85%,95%)] to-[hsl(209,80%,90%)]", // Jul — blue
  7: "bg-gradient-to-br from-[hsl(164,55%,92%)] to-[hsl(164,50%,86%)]", // Aug — jungle
  8: "bg-gradient-to-br from-[hsl(46,90%,93%)] to-[hsl(41,90%,88%)]",   // Sep — amber/gold
  9: "bg-gradient-to-br from-[hsl(4,90%,95%)] to-[hsl(41,90%,90%)]",    // Oct — red→gold
  10: "bg-gradient-to-br from-[hsl(175,60%,93%)] to-[hsl(162,60%,90%)]",// Nov — teal/emerald
  11: "bg-gradient-to-br from-[hsl(213,25%,94%)] to-[hsl(213,20%,89%)]",// Dec — ink mist
};

export const MONTH_ACCENT: Record<number, string> = {
  0: "bg-[hsl(4,100%,52%)]",
  1: "bg-[hsl(209,100%,50%)]",
  2: "bg-[hsl(175,100%,36%)]",
  3: "bg-[hsl(162,100%,33%)]",
  4: "bg-[hsl(46,100%,50%)]",
  5: "bg-[hsl(41,100%,48%)]",
  6: "bg-[hsl(209,100%,50%)]",
  7: "bg-[hsl(164,81%,23%)]",
  8: "bg-[hsl(46,100%,50%)]",
  9: "bg-[hsl(4,100%,52%)]",
  10: "bg-[hsl(175,100%,36%)]",
  11: "bg-[hsl(213,30%,10%)]",
};

export const DATE_BADGE: Record<number, string> = {
  0: "bg-[hsl(4,100%,52%)] text-white",
  1: "bg-[hsl(209,100%,50%)] text-white",
  2: "bg-[hsl(175,100%,36%)] text-white",
  3: "bg-[hsl(162,100%,33%)] text-white",
  4: "bg-[hsl(46,100%,50%)] text-[hsl(213,30%,10%)]",
  5: "bg-[hsl(41,100%,48%)] text-[hsl(213,30%,10%)]",
  6: "bg-[hsl(209,100%,50%)] text-white",
  7: "bg-[hsl(164,81%,23%)] text-white",
  8: "bg-[hsl(46,100%,50%)] text-[hsl(213,30%,10%)]",
  9: "bg-[hsl(4,100%,52%)] text-white",
  10: "bg-[hsl(175,100%,36%)] text-white",
  11: "bg-[hsl(213,30%,10%)] text-white",
};

export const MONTH_ACCENT_TEXT: Record<number, string> = {
  0: "text-[hsl(4,100%,52%)]",
  1: "text-[hsl(209,100%,50%)]",
  2: "text-[hsl(175,100%,36%)]",
  3: "text-[hsl(162,100%,33%)]",
  4: "text-[hsl(46,100%,42%)]",
  5: "text-[hsl(41,100%,42%)]",
  6: "text-[hsl(209,100%,50%)]",
  7: "text-[hsl(164,81%,23%)]",
  8: "text-[hsl(46,100%,42%)]",
  9: "text-[hsl(4,100%,52%)]",
  10: "text-[hsl(175,100%,36%)]",
  11: "text-[hsl(213,30%,10%)]",
};
