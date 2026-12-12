/**
 * /api/ai-dedup — port of the `ai-dedup` edge function (Admin "Ask AI" in the duplicate review). Admin only.
 *   POST {groups:[{id, events:[{id,title,date,location,description,organizer,source_url,published}]}]}
 *   -> {decisions:[{group_id, keep_id, reason, actions:[{id, action: merge|delete|skip}]}]}
 */
import { type Ctx, adminAuth, json, readJson } from '../../server/lib';
import { aiJson } from '../../server/ai';

const SYSTEM =
  'You deduplicate event listings for a Roatán/Próspera event calendar. For each group decide whether the events ' +
  'are truly the same event. If they are, pick the single best record to keep (most complete title, real start time, ' +
  "richest description, published preferred) and mark the others as 'merge' (fold their info in and remove) or " +
  "'delete' (pure junk). If they are actually different events, mark all non-keepers 'skip'. " +
  'Shape: {"decisions":[{"group_id":"","keep_id":"","reason":"","actions":[{"id":"","action":"merge|delete|skip"}]}]}. ' +
  'Use only ids that appear in the input.';

export const onRequestPost = async ({ request, env }: Ctx) => {
  const auth = await adminAuth(request, env);
  if (auth !== 'key' && auth !== 'cookie') return json({ error: 'Admin login required' }, 401);
  const body = await readJson(request);
  const groups = body?.groups;
  if (!Array.isArray(groups) || groups.length === 0) return json({ decisions: [] });
  const compact = groups.slice(0, 25).map((g: any) => ({
    group_id: String(g?.id ?? ''),
    events: (Array.isArray(g?.events) ? g.events : []).slice(0, 6).map((e: any) => ({
      id: String(e?.id ?? ''),
      title: e?.title ?? '',
      date: e?.date ?? '',
      location: e?.location ?? null,
      organizer: e?.organizer ?? null,
      published: !!e?.published,
      description: String(e?.description ?? '').slice(0, 600),
      source_url: e?.source_url ?? null,
    })),
  }));
  try {
    const parsed = await aiJson(env, SYSTEM, JSON.stringify({ groups: compact }), 4096);
    const decisions = Array.isArray(parsed?.decisions) ? parsed.decisions : [];
    return json({ decisions });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
};
