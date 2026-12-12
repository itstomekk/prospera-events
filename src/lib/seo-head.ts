// Reusable per-route head helper. Every route sets its own <title>, description,
// self-referencing canonical (https://prospera.events + path, no query string),
// og:* tags and optional robots noindex. index.html only holds fallbacks.
import { useEffect } from "react";

const SITE = "https://prospera.events";
export const HOME_TITLE = "Prospera.events — Roatán Event Calendar";
export const HOME_DESC =
  "Aggregated calendar of upcoming events in Próspera and Roatán, Honduras — networking, scuba, yoga, conferences, markets, and more.";

const setMeta = (selector: string, attr: "content" | "href", value: string) => {
  let el = document.head.querySelector<HTMLMetaElement | HTMLLinkElement>(selector);
  if (!el) {
    if (selector.startsWith("meta")) {
      el = document.createElement("meta");
      const m = selector.match(/\[(name|property)="([^"]+)"\]/);
      if (m) el.setAttribute(m[1], m[2]);
    } else if (selector.startsWith("link")) {
      el = document.createElement("link");
      const m = selector.match(/\[rel="([^"]+)"\]/);
      if (m) el.setAttribute("rel", m[1]);
    } else return;
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
};

const removeEl = (selector: string) => document.head.querySelector(selector)?.remove();

export type RouteHead = {
  path: string;
  title: string;
  description: string;
  image?: string | null;
  noindex?: boolean;
};

export function applyRouteHead({ path, title, description, image, noindex }: RouteHead) {
  if (typeof document === "undefined") return;
  const url = `${SITE}${path.split("?")[0].split("#")[0]}`;
  document.title = title;
  setMeta('meta[name="description"]', "content", description);
  setMeta('link[rel="canonical"]', "href", url);
  setMeta('meta[property="og:title"]', "content", title);
  setMeta('meta[property="og:description"]', "content", description);
  setMeta('meta[property="og:url"]', "content", url);
  setMeta('meta[property="og:type"]', "content", "website");
  if (image) {
    setMeta('meta[property="og:image"]', "content", image);
    setMeta('meta[name="twitter:image"]', "content", image);
  }
  if (noindex) setMeta('meta[name="robots"]', "content", "noindex");
  else removeEl('meta[name="robots"]');
}

export function resetHomeHead() {
  applyRouteHead({ path: "/", title: HOME_TITLE, description: HOME_DESC });
}

/** Hook form: applies head on mount/change. Pass null to skip (e.g. while loading). */
export function useRouteHead(head: RouteHead | null) {
  const key = head ? JSON.stringify(head) : "";
  useEffect(() => {
    if (head) applyRouteHead(head);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
