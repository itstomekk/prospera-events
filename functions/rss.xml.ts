// /rss.xml — RSS 2.0 feed of upcoming events.
import type { Ctx } from '../server/lib';
import { rssResponse } from '../server/feeds';

export const onRequestGet = ({ request, env }: Ctx) => rssResponse(request, env);
