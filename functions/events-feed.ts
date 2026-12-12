// /events-feed — server-rendered HTML feed (?format=json | jsonld) of upcoming events, for bots and AI agents.
import type { Ctx } from '../server/lib';
import { feedResponse } from '../server/feeds';

export const onRequestGet = ({ request, env }: Ctx) => feedResponse(request, env);
