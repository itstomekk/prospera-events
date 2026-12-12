// Browser client for this site's Pages Functions (/api/*). Replaces the Supabase client.
import type { Event } from "@/components/events/types";
import type { ProsperaEventRow } from "@/lib/merge-events";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init || {};
  const res = await fetch(path, {
    credentials: "same-origin",
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers || {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  return data as T;
}

export type AdminEvent = Event & { published: boolean; created_at: string };

export const api = {
  // Published events (same rows the Supabase `events` select returned).
  publishedEvents: async (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams({ limit: "1000", ...params });
    const data = await request<{ events: Event[] }>(`/api/events?${qs}`);
    return data.events;
  },
  eventById: async (id: string) => {
    try {
      const data = await request<{ events: Event[] }>(`/api/events?id=${encodeURIComponent(id)}`);
      return data.events[0] ?? null;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  // Approved Prospera.place event listings, read server side.
  placeEvents: async (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    const data = await request<{ listings: ProsperaEventRow[] }>(`/api/place-events${qs ? `?${qs}` : ""}`);
    return data.listings;
  },
  countView: (id: string) =>
    request<{ ok: boolean }>("/api/event-view", { method: "POST", json: { id } }).catch(() => null),
  parseInput: (input: string) =>
    request<{ success: boolean; events?: any[]; error?: string }>("/api/parse-event-input", {
      method: "POST",
      json: { input },
    }),
  submitEvent: (body: Record<string, unknown>) =>
    request<{ success: boolean; event?: any; error?: string }>("/api/submit-event", { method: "POST", json: body }),

  // Admin (session cookie).
  session: () => request<{ admin: boolean; magic_link: boolean }>("/api/auth/session"),
  login: (password: string) => request<{ ok: boolean }>("/api/auth/login", { method: "POST", json: { password } }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST", json: {} }),
  requestMagicLink: (email: string) =>
    request<{ ok: boolean }>("/api/auth/magic", { method: "POST", json: { email } }),
  verifyMagicLink: (token: string) =>
    request<{ ok: boolean }>("/api/auth/verify", { method: "POST", json: { token } }),
  adminData: <T,>(what: "sources" | "logs" | "events") => request<T>(`/api/admin/data?what=${what}`),
  scrape: (body: Record<string, unknown>) =>
    request<any>("/api/scrape-events", { method: "POST", json: body }),
  aiDedup: (body: Record<string, unknown>) => request<any>("/api/ai-dedup", { method: "POST", json: body }),
};
