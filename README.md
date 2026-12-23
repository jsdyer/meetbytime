# Meet by Time

[Compare two starting stops by Halifax bus or ferry](https://coolcode.ca/meetbytime/)

<!-- coolcode:guide -->
Choose two stops and a Halifax departure time. Compare the longest journey for each meeting place, then open both itineraries to see the scheduled trips, walking estimates and how long the first person waits. Choose Fairer journeys and a maximum delay to minimize waiting at the meeting place. The earliest meeting stays pinned, with the extra travel time shown for each person. Follow a boarding stop to Halifax Next to check departures.
<!-- /coolcode:guide -->

## What you can compare

All starting stops come from the passenger stop list in the current [Halifax Transit GTFS download](https://gtfs.halifax.ca/static/google_transit.zip). Enter a number, or type a street and choose a stop. The search runs locally. The initial comparison uses Mumford and Alderney at noon on the Halifax calendar date shown. The ferry example chooses a weekday. The day may still have a holiday timetable.

Select any result to inspect both journeys. The bars show the time each person spends waiting, travelling and walking from their common ready time until reaching that place. The longer journey fills the track. “Copy this plan” includes the exact date, time, stops, optional meeting stop, transfer setting, sort order, delay allowance and destination in the URL fragment. “Print” prints the chosen option.

For [a stop from another tool](https://coolcode.ca/meetbytime/?stop=8330), pass `?stop=8330` or `?a=8330`. Optional parameters include `b`, `date` (YYYY-MM-DD), `time` (HH:MM Halifax local time), `changes=false`, `extra` (custom meeting stop) and `place` (a place ID from the configuration). A nonempty fragment takes priority. Each itinerary links its boarding stop, route ID and service date directly to [Halifax Next](https://coolcode.ca/halifaxnext/). Arrival estimates here do not change with real-time observations there.

## An example from the saved timetable

On [14 December 2026 at noon](https://coolcode.ca/meetbytime/?stop=8640&b=1074&date=2026-12-14&time=12:00), the November 30 to February 21 edition yields Scotia Square first. These figures belong to that edition. A newer timetable may no longer include that date.

- From Mumford Terminal Bay 2, allow four minutes to Bay 1. Trip 4692023 departs stop 7285 at 12:05 and reaches 6107 at 12:22. With three minutes for the final walk, A arrives at 12:25.
- From the Alderney ferry stop, trip 4824915 departs 1074 at 12:00 and reaches 1073 at 12:12. With nine minutes for the final walk, B arrives at 12:21 and waits four minutes.
- On Saturday, December 19 at noon, trips 4702946 and 4696408 instead give the earliest match at Bridge Terminal. At 00:05 on Monday, December 14, trip 4716645 boards at 24:20 on the Sunday service day. December 25 has special calendar exceptions.

At [11:50 on December 14](https://coolcode.ca/meetbytime/?stop=8640&b=1074&date=2026-12-14&time=11:50&sort=fair&delay=10), Bridge Terminal at 12:19 is earliest. With up to ten extra minutes, Scotia Square at 12:21 cuts the wait from 15 minutes to zero. A travels two minutes longer and B travels 17 minutes longer. Fairer journeys sorts by the absolute difference in elapsed times within the allowed minutes after the earliest meeting. The usual sort breaks ties. The earliest result is always pinned.

The worked examples use the archive with SHA-256 `410466dc3b002cc46e173ed5d365543564c8575605dc39b586ec80e71a244c09`. Tests assert the actual trip IDs and times when that edition is present. Each subsequent edition has its own source hashes and dates in [status.json](https://coolcode.ca/meetbytime/status.json). Previous captures remain in Git history.

## Method and sources

The compiler reads stops, routes, trips, stop times, calendar and calendar exceptions in the official ZIP. It keeps both arrival and departure times. Trips with identical ordered stop IDs, relative times and restrictions share a pattern. The trip ID in the itinerary traces to trips.txt and the stop IDs and stop_sequence in stop_times.txt. An approximate timepoint is marked ≈. Meeting places include terminals identified by GTFS and selected [Halifax Public Libraries](https://halifax.bibliocommons.com/v2/locations).

The browser selects active trips by calendar date, applying calendar_dates.txt additions and removals first. It also considers the previous and following service days in the source range. Time is measured from local noon minus 12 hours for each service day, per the [GTFS specification](https://gtfs.org/documentation/schedule/reference/). For user input, a repeated hour uses its first occurrence. A missing spring hour produces an error.

The first routing round checks direct trips. An optional second round checks a single transfer after a five-minute buffer plus the estimated walk. Each round preserves the earliest reachable time per stop and respects ordinary pickup and drop-off restrictions. Scheduled gate or vehicle departures count when they equal the ready time. Allow enough time to board. The two-hour window includes initial waits and final walks. Individual minimum arrivals are combined for every shared destination. Places sort by later arrival, then by sum of both elapsed times, then by name. A person already at a meeting stop may stay there.

Walks are editorial planning allowances, measured in minutes. We use four minutes between bays at one parent station, specific links for short transfers, and a separate final allowance for each venue. [Configuration](web/config.json) lists them. For an added meeting stop the arrival must be at that exact ID. We do not calculate paths, confirm accessibility or opening times, predict delays or include travel to the starting stops. Check with [Halifax Transit](https://www.halifax.ca/transportation/halifax-transit) before travel. Results reflect only the permitted connections and dates. Missing dates can affect results around midnight at either edge of the timetable.

Contains Halifax Transit data under the [Halifax Open Data Licence](https://data-hrm.hub.arcgis.com/pages/open-data-licence). This independent project has no agency endorsement.

## Expand or customize

Edit `web/config.json` to add an example using valid stop IDs or a meeting place with a unique ID, name, area and a `walk` object mapping alighting stops to minutes. For a terminal provide its GTFS parent `station` ID and `minutes` for the walk from each boarding bay. Set `walkGroups` for reviewed short connections, `horizonMinutes` for maximum trip time or `changeMinutes` for transfer slack. Check every new place against the official timetable and venue information. Edit `delayOptions` and `defaultDelay` for the fairness menu, in whole minutes up to the search horizon. An extra meeting stop can also be entered on the page without editing any file.

Refresh and test from the repository root with Python 3.12 and Node 24. The schedule compiler and browser tool use only built-in libraries. The build and tests use saved files. Browser tests use Playwright as a test-only dependency. Set CHROMIUM_PATH to a local Chromium executable or install Playwright Chromium.

```sh
python3 scripts/refresh.py
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -v
python3 scripts/build.py
python3 -m pip install -r tests/browser-requirements.txt
python3 -m playwright install chromium
python3 tests/browser_smoke.py
python3 -m http.server --directory dist
```

Check `web/status.json`, review the updated schedule, and commit the configuration, refreshed files and relevant tests to main. GitHub Pages uses the Actions build at the repository subpath. Do not commit dist. The daily workflow runs at 08:47 UTC or via manual dispatch. It validates the source before writing, then tests and builds before committing the schedule and publishing. Failed checks leave the previous publication in place. The schedule guard checks the two allowlisted workflows weekly. The independent watchdog checks `status.json.retrieved` against a 36-hour limit. Review `start` and `through` separately for actual coverage. Retrieval time cannot extend service dates.

## Privacy

All comparisons run in memory with a single shared regional timetable. No account, storage, GPS, private address or external routing API is required. The tool never appends entered fields to analytics. Following an external link or sending a copied URL intentionally shares its named public stops and dates. Use a URL fragment for inputs that should stay outside the initial HTTP request.
