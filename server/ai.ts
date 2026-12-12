// Workers AI helper (replaces the Lovable AI gateway). Asks for JSON and parses it defensively.
import type { Env } from './lib';

export const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

function firstJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    /* fall through */
  }
  const start = text.search(/[[{]/);
  if (start < 0) return null;
  for (let end = text.length; end > start; end--) {
    const ch = text[end - 1];
    if (ch !== '}' && ch !== ']') continue;
    try {
      return JSON.parse(text.slice(start, end));
    } catch {
      /* keep shrinking */
    }
  }
  return null;
}

/** Run a chat prompt that must answer with one JSON object. Returns null when the model gives none. */
export async function aiJson(env: Env, system: string, user: string, maxTokens = 2048): Promise<any> {
  const res: any = await env.AI.run(AI_MODEL as any, {
    messages: [
      { role: 'system', content: `${system}\nAnswer with ONE JSON object only. No markdown fences, no commentary.` },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature: 0.1,
  } as any);
  const out = res?.response;
  if (out && typeof out === 'object') return out;
  return typeof out === 'string' ? firstJson(out.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '')) : null;
}

/** HTML -> plain text for prompts. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/** Fetch a public page (http/https only) with a timeout; null on failure. */
export async function fetchPage(url: string, maxBytes = 400_000): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  try {
    const res = await fetch(u.toString(), {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; ProsperaEventsBot/1.0; +https://prospera.events)', accept: 'text/html,*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    const all = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) {
      all.set(c.subarray(0, Math.min(c.length, size - off)), off);
      off += c.length;
      if (off >= size) break;
    }
    return new TextDecoder().decode(all);
  } catch {
    return null;
  }
}
