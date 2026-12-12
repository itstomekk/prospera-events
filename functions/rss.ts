// /rss — RSS 2.0 feed of upcoming events (same as /rss.xml).
import type { Ctx } from '../server/lib';
import { rssResponse } from '../server/feeds';

export const onRequestGet = ({ request, env }: Ctx) => rssResponse(request, env);
