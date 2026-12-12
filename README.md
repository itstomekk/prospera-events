# Prospera.events

A calendar of upcoming events in Próspera and on Roatán, Honduras: networking, diving, yoga, music,
conferences and more, in one list with timeline, week and month views. All times are Honduras time (UTC-6).

- Live site: https://prospera.events (still served by Lovable until the domain is switched)
- New home (this repo, Cloudflare Pages): https://prospera-events.pages.dev
- Published by [Bitcoin District Prospera](https://thebitcoindistrict.com)

## Where the events come from

- Events stored on this site: added through the [submit page](https://prospera.events/submit) (paste a link
  or a description, an AI model fills in the details), by the admin, or by the admin's scraper of a few
  community calendars.
- Event listings from [Prospera.place](https://prospera.place), merged in and de-duplicated.

## Follow the calendar

- Calendar app (Google, Apple, Outlook): subscribe to `https://prospera.events/calendar-ics/Prospera.Events.ics`
- RSS: `https://prospera.events/rss.xml`
- Plain page for bots and AI agents: `https://prospera.events/events-feed` (`?format=json` or `?format=jsonld`)
- TV screens: `/tv` and `/tvroatan`

## For other sites: upcoming events as JSON

`GET https://prospera.events/api/upcoming` (now also at `https://prospera-events.pages.dev/api/upcoming`)

| Query parameter | Meaning | Default |
|---|---|---|
| `days` | look-ahead window from now, 1 to 366 | 90 |
| `limit` | maximum events, 1 to 500 | 100 |
| `include` | `local` = only events stored here; `all` = merged with Prospera.place listings, as on the site | `local` |
| `in_prospera` | `true` / `false`: venue inside Próspera or not | (both) |
| `tag` | only events with this tag | (all) |

Response:

```json
{
  "generated_at": "2026-12-11T18:00:00.000Z",
  "count": 1,
  "events": [{
    "id": "uuid, or prospera-<listing id> for Place listings",
    "title": "Sunset Yoga",
    "date": "2026-12-12T23:30:00.000Z",
    "end_date": null,
    "has_time": true,
    "is_recurring": false,
    "recurring_pattern": null,
    "location": "Duna Tower",
    "description": "…",
    "organizer": "…",
    "source_url": "https://…",
    "emoji": "🧘",
    "tags": ["wellness"],
    "in_prospera": true,
    "url": "https://prospera.events/event/sunset-yoga-2026-12-12"
  }]
}
```

Events already under way are included. Browsers may call it from `https://prospera.place`,
`https://www.prospera.place` and `https://prospera-place.pages.dev` (CORS). Server-side callers need
nothing. No key is required. Responses are cached for 2 minutes.

## Contributing

Ideas and fixes are welcome as issues or pull requests. How the code works, how to run it and how to
deploy it is in [DEVELOPMENT.md](DEVELOPMENT.md).

## License

MIT, see [LICENSE](LICENSE).
