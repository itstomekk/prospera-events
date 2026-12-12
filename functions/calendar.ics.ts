// /calendar.ics — iCalendar subscription feed (same as /calendar-ics/Prospera.Events.ics).
import type { Ctx } from '../server/lib';
import { icsResponse } from '../server/feeds';

export const onRequestGet = ({ request, env }: Ctx) => icsResponse(request, env);
