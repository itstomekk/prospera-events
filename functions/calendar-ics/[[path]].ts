// /calendar-ics and /calendar-ics/<anything>.ics — iCalendar (RFC 5545) subscription feed of upcoming events.
import type { Ctx } from '../../server/lib';
import { icsResponse } from '../../server/feeds';

export const onRequestGet = ({ request, env }: Ctx) => icsResponse(request, env);
