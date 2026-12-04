# Fleet Alerts – operator dashboard

A small dashboard for a tracking operator: live bus positions from Helsinki Region Transport (HSL), with stale reports flagged and notes that stay on the report the operator picked.

Submitted by **Olebogeng Raphesu** for the Pace software development internship.

| Folder | Version | What it adds |
|---|---|---|
| `v1-live/` | 1. Live view | Live positions and report times, updates by itself, marks reports older than 60 seconds as stale, keeps the last positions and shows a banner when the connection drops |
| `v2-notes/` | 2. Operator notes | Pick a report and save a note (blank notes rejected), see who wrote it and when, and find it again after new positions or a reload |
| `v3-tested/` | 3. Test and improve | Late and repeated messages can't replace a newer position, broken messages are skipped, replay testing, Feed checks, and the operator improvement |

Screenshots for each version are in `screenshots/`, and the test report is `Fleet-Alerts-Test-Report.docx`. Times are shown in Helsinki time (EET in winter, EEST in summer), where the buses run.

---

## How to run

**Needs:** Node.js 18 or newer, an internet connection (for the live feed, the map tiles and two libraries from unpkg), and Chrome or Edge.

1. Unzip the folder.
2. Open a terminal in the `fleet-alerts` folder and run `node serve.js`. It is a small local web server with no installs.
3. Open `http://localhost:8080/v3-tested/` (or `/v2-notes/`, `/v1-live/`). The dashboard connects to the live feed by itself.
4. Press Ctrl+C in the terminal to stop the server.

Why a server: OpenStreetMap's tile servers require a Referer header, which browsers do not send for pages opened straight from a file. Opened by double-clicking `index.html`, everything still works except the map pictures, and a note on the map says how to fix it.

**Choosing buses:** leave *Route ID* blank to follow the first 15 buses seen (change *Max buses*, 1 to 200), or enter an HSL route ID such as `1055` and press **Apply**. Invalid values are rejected with a message under the settings.

**Tests:** from the `fleet-alerts` folder run `node test/run-all.js`. No installs needed. 32 tests cover reading messages, skipping bad ones, ordering, staleness, input validation, notes (including notes saved by the first build), replay files and the operator improvement.

---

## Layout

On a laptop or desktop the dashboard fills the window, so the panels sit side by side and nothing important is below the fold. It never gets shorter than 860 pixels, so on a short laptop screen the page scrolls a little rather than squeezing the map and lists:

- **Left:** the map and the vehicle list share the column; the list scrolls on its own.
- **Right:** a tabbed panel — **Selected report** (the bus's reports, its notes and the note form), **All notes**, and **Feed checks** (v3). Each tab scrolls on its own.
- Table headings stay visible while a list scrolls, a newly selected bus or report is scrolled into view once, and lists keep their scroll position while the screen updates every second.

On a phone or a narrow window (under 980 pixels wide) it becomes a normal scrolling page with one column.

---

## Open a report, save a note, find it again after a reload

1. Run `node serve.js`, open `http://localhost:8080/v3-tested/` and wait for buses to appear (the status shows **Live**).
2. Click a bus on the map or in the **Vehicles** list. The **Selected report** tab shows its recent reports, with the latest one picked.
3. Type a note, e.g. *"Checked with dispatch. Waiting for a fresh position."*, and press **Save note**. A blank note is rejected. The note shows the operator name (top right; fictional: *Thandi M.*), when it was written, and the report time it belongs to.
4. Wait for the bus to report again. A notice says a newer position is available, but the note stays on the report you picked.
5. Reload the page. In the **All notes** tab, click the note: the dashboard reopens that exact report, even if the bus has moved on or is not in the feed right now. Buses with notes are always followed after a reload.

---

## Testing late, repeated and broken messages (v3)

Set **Mode** to *Replay*, then press **Apply**:

- With no file chosen, it plays `sample-replay.js`: a small hand-made capture in the feed's format with a repeated report, a late report, a report with no coordinates, a malformed message, a bus that stops reporting, and a 5-second feed outage.
- To use the replay data from the Pace pack, choose it under *Replay file* (up to 20 MB). Accepted: a JSON array or one JSON object per line of `{topic, payload}` items (arrival times optional as `t` in milliseconds or `receivedAt`), or bare `{VP: …}` messages. The order in the file is the arrival order.

The **Feed checks** tab counts what was applied, ignored or skipped, and lists each event. The replay runs on its own clock, so the bus that stops reporting turns **Stale** about 60 replay-seconds after its last report.

**Feed outage:** in live mode, when the connection drops, the status turns red, a banner says the feed is down and when data last arrived, the last positions stay on screen, and the client reconnects every 3 seconds. If the connection stays open but nothing arrives for 30 seconds, the status shows *Connected, no data*.

---

## The operator improvement (v3)

**Before (v2):** the vehicle list was in fixed order. An operator who wrote "waiting for a fresh position" had to keep checking that bus, and stale buses could be anywhere in the list.

**After (v3):** the list puts what needs attention first:
1. **Back since note:** a bus that was stale when the operator wrote a note, and has since sent a fresh report, gets a green badge and moves to the top.
2. **Stale** buses next, the longest-silent first.
3. Then fresh buses.

See `screenshots/` for v2 and v3 side by side, and the test `"back since note" only after a stale vehicle reports fresh again`.

---

## How the code is organised

All three versions share one set of modules, so each rule and each screen part is written once.

| File | Responsibility |
|---|---|
| `shared/fleet-core.js` | Data rules with no screen code: reading feed messages, ordering reports, staleness, input validation and the note store. Tested in Node. |
| `shared/feed-connection.js` | Connecting to the HSL feed and tracking the connection state shown to the operator. |
| `shared/ui.js` | Reusable screen components (cards, tables, badges, note cards), Helsinki time formatting, tabs, and the screen-update scheduler. |
| `shared/views.js` | Dashboard sections used by every version: the vehicle table, Feed checks, the map drawing and the page title. |
| `shared/selection-panel.js` | Selecting a report, its notes, the note form and the All notes list (v2 and v3). |
| `shared/map.js` | The map: one dot per bus, the picked report in orange and a dashed line to the latest position. |
| `shared/theme.css` | Every colour and size as a named variable, plus the layout and component styles. |
| `v3-tested/replay.js` | Reading replay files and playing them back. Tested in Node. |
| `v*/app.js` | Each version's own wiring: which modules it uses and what it adds. |

v1 and v2 keep their known gap on purpose: they keep reports in arrival order (`createVehicleStore({ order: 'arrival' })`), so a late message can move a bus backwards. v3 uses report-time order, which is what fixed it.

**Code standards applied:** descriptive names with no abbreviations (`vehicleId`, `reportTime`, `latitude` rather than `veh`, `tst`, `lat`); one naming pattern per kind of thing (`render…` returns HTML, `show…` updates the page, `validate…` returns `{ isValid, value, message }`); small functions with one job; every user input validated (route ID, max buses, note text up to 1,000 characters, operator name up to 60, replay speed and file size); errors handled where they happen (broken messages, blocked or damaged browser storage, a library that fails to load, an unreadable replay file, and a screen update that fails); comments only where they explain *why*; two-space indentation and the same formatting in every file.

---

## Performance: measured, not optimised

Each screen update is timed. In the browser console run `dashboardRenderTimings.summary()`.

Measured on 4 Dec 2026 in headless Chrome with a simulated feed (one report per bus per second, map drawing stubbed out):

| Buses watched | Average update | Slowest update |
|---|---|---|
| 15 (the default) | 3.7 ms | 6.9 ms |
| 200 (the maximum) | 13.7 ms | 53.8 ms |

A smooth screen has about 16 ms per update, so even 200 buses fit on average and the default is far inside it. No optimisation was done. If a real fleet needed more, the first places to look are the note lookups inside the attention sort and rebuilding whole tables every second.

---

## Questions about my choices

**1. What stack did I choose, what else did I consider, and why did this fit better?**

Plain JavaScript in the browser with no build step, MQTT.js to connect straight to HSL's WebSocket feed, Leaflet for the map, and the browser's localStorage for notes. I considered React with Vite, and a Node backend that subscribes to the feed and pushes updates to the page.

I chose the simpler stack because this is a small, one-screen tool that runs locally. A backend would add a second process to start and a second place for things to fail, and React would add a build step without solving a problem I actually had. The reviewer runs one command, `node serve.js`, and it works. The trade-offs: notes live in one browser only, and if the tool grew to many screens, plain DOM code would become harder to manage than React. I reduced that risk by putting shared pieces into small modules in `shared/`.

**2. Where did I take a less obvious approach, and what did I gain and give up?**

I decide which report is newest by the time the bus says it made the report, not by when the message arrived. And each note stores the report's ID (`vehicleId@reportTime`) together with a copy of the report.

What I gained: a late or repeated message can never move a bus backwards on the map, and a note always shows on the exact report it was written on, even after a reload when that report is no longer in memory. I also kept all of these rules in `shared/fleet-core.js`, with no screen code, so they can be tested in Node and checked with replayed messages.

What I gave up: I trust each bus's own clock, so a bus with a wrong clock would be ordered wrongly. And storing a copy of the report repeats a little data.

**3. What did AI suggest that I changed or dropped, and why?**

- **Map tiles.** The AI's first version loaded map tiles from OpenStreetMap in a page opened straight from a file. When I tested it, every tile showed "403 Access blocked". Its next suggestion, switching to CARTO tiles, showed "API key required". I rejected that, because I did not want an API key inside a submission, and instead serve the pages from a small local server (`serve.js`) so the browser sends the Referer header OpenStreetMap requires. I checked it by reloading the page through the server and seeing the tiles load.
- **The replay test data.** The AI-generated sample used a copy of an earlier report as its "late message". The automated test failed because it counted two repeats instead of one: a message we have already received is a repeat, not a late report. So the sample was not testing the late case at all. It was changed to a report that had never been seen, and the test then confirmed one repeat and one late report were each ignored.
- **Live testing found more.** Running it against the live feed showed that a noted bus could disappear after a reload (only the first 15 buses are followed) and that the skipped count included buses I was not watching. Both were changed: noted buses are always followed, and counts only include watched buses.

---

## Data credit

Vehicle positions © Helsinki Region Transport (HSL), provided through [Digitransit](https://digitransit.fi/en/developers/apis/5-realtime-api/vehicle-positions/high-frequency-positioning/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the [HSL open-data terms](https://www.hsl.fi/en/opendata). The dashboard shows this credit in its footer and shows when data last arrived. Map © OpenStreetMap contributors.

## Where I stopped

- **Live feed test (4 Dec 2026, about 15:13 EET):** connected within a few seconds and followed 15 buses. In the first 10 seconds, 164 reports were applied and 52 were skipped for missing coordinates, so missing positions are common in the real feed. Selecting a bus, rejecting a blank note, saving a note, keeping it on its report as new positions arrived, and reopening it after a reload all worked. Replay showed 1 repeat and 1 late report ignored, 2 broken messages skipped, the outage banner, and the silent bus turning Stale. No console errors.
- **Fixed after that test:** noted buses are now always followed after a reload; skip counts only include watched buses; the "Selected" and "Latest" map labels no longer overlap; replay shows replay time in the outage banner.
- **Second live test, after the refactor (4 Dec 2026, about 16:00 EET):** 16 buses (15 plus one with a note, which is always followed); all 16 sent new reports within 5 seconds; blank, over-long and nameless notes were rejected; HTML typed into a note showed as plain text; a note stayed on its report as new positions arrived and was reopened after a reload; invalid route IDs and bus counts were rejected while the feed kept running; replay gave 1 repeat and 1 late report ignored and 2 messages skipped; average screen update 2.4 ms on live data; no console errors in any version.
- **Full test run against the requirements document (4 Dec 2026, 17:00 EET):** see `Fleet-Alerts-Test-Report.docx`. Two defects were found and fixed: the route ID was not shown anywhere, so the Route ID filter was hard to use (it is now shown in the vehicle header and report summary), and the screen stopped redrawing while the page was in a background tab (it now falls back to a timer). With 200 buses on the live feed, screen updates averaged 5.4 ms (slowest 23.5 ms).
- **Pace replay data:** PENDING. Load the pack's replay file in v3 (Mode: Replay, choose the file, Apply) and record the Feed checks counts here.
- **Layout fix:** on a 1366 × 768 laptop the map and vehicle list were squeezed. The dashboard now has a minimum height of 860 pixels, giving the map about 190 pixels and the list about 190 pixels there; larger screens do not scroll at all.
- **Refactor:** the code was then reorganised into the shared modules above, with clearer names, smaller functions, input validation and error handling, and a one-screen layout with scrolling panels. All 32 tests pass and all three versions were re-checked in the browser.
- **Map tiles:** OpenStreetMap blocks tiles for pages opened as files, and CARTO now needs an API key, so the pages are served by `serve.js`.
- Notes are stored in one browser only. A shared backend would be the next step so all operators see the same notes.
- Not done: route search by line number (it uses HSL route IDs), and automated end-to-end browser tests (the data rules and replay files are covered by 32 tests, which run with `node test/run-all.js` or, without a terminal, at http://localhost:8080/test/browser.html).
