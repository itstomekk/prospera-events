// /sitemap.xml — XML sitemap of the home, submit and every upcoming event page.
import type { Ctx } from '../server/lib';
import { sitemapResponse } from '../server/feeds';

export const onRequestGet = ({ request, env }: Ctx) => sitemapResponse(request, env);
