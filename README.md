# Weather-Aware Truck Routing

A Django + React app that compares three routes between two places and recommends the safest one for a truck. It forecasts wind, rain and snow at each checkpoint **for the hour the truck will actually be there**, applies the load-weight rules, and ranks the routes by Severe miles, then High miles, then average risk, then travel time.

**Live:** https://fullstacktask.up.railway.app/

![Chicago to Denver with Destination up: floating trip panel, three routes, risk-coloured checkpoints, the corridor heatmap and the mini truck at the origin](docs/screenshot.png)

### Demo

[![17-second demo: Chicago to Denver, three routes compared, the recommended route and the truck playing through the 48-hour forecast. Click for the full video with sound.](docs/demo-preview.webp)](docs/demo.mp4)

The preview above is silent and loops. Click it for the [full MP4 with sound](docs/demo.mp4) (17 s, 1080p).

### Screenshots

| Light mode, checkpoint selected | North up |
| --- | --- |
| ![Light theme on the Positron basemap: mile 300 on Route A selected, with its card, blue selection halo and the truck 6 hours in](docs/screenshot-light.png) | ![The same trip with North up: Chicago on the right, Denver on the left, truck heading west](docs/screenshot-north-up.png) |

| Phone: form first | Phone: results |
| --- | --- |
| <img src="docs/mobile-form.png" alt="iPhone 13 first screen: the trip form above the map" width="300"> | <img src="docs/mobile-results.png" alt="iPhone 13 after analysis: map with Destination up and the truck, timeline with speed control below" width="300"> |

## What it does

1. The driver enters an origin and destination (with autocomplete), a departure time, a load weight, and how often to check the weather (every 10, 25 or 50 miles).
2. The backend geocodes both places and builds **three distinct routes**.
3. Along each route it places a checkpoint every N miles, plus the start and end, and works out the truck's **ETA** at each one.
4. It fetches the hourly forecast for every checkpoint and reads it **at that checkpoint's ETA**.
5. Each checkpoint is classified with the risk table, then the load rules are applied on top.
6. The routes are ranked and one is recommended, with a one-sentence reason.
7. The map shows all three routes, colour-coded checkpoints, and a corridor weather heatmap. The map rotates so the destination points up. A 0 to 48 hour slider (with play/pause and a 1 to 12 h/s speed control) scrubs the heatmap and drives a mini truck along the focused route, turned to face the road.

## Architecture

```
frontend/  React 19 + TypeScript + Vite, shadcn/ui + Tailwind CSS 4, MapLibre GL JS 6
  src/
    App.tsx                 layout, trip state, one-request-at-a-time submit
    layout.ts               floating panel geometry shared by framing, cards and timeline
    components/             TripForm, PlaceInput, RouteCards, CheckpointList, CheckpointCard,
                            ForecastTimeline, RouteMap (map lifecycle and data flow only)
    map/layers.ts           GeoJSON builders, heatmap expressions, truck position and heading
    map/style.ts            our sources/layers and theme-aware colours
    map/camera.ts           Mercator bearing and rotated-route framing
    map/truck.ts            mini truck SVG
    hooks/                  usePlayback (animation loop), useTheme (light/dark)
backend/   Django 6 + Django REST Framework, httpx (async)
  api/services/
    routing.py      OSRM routes, distinct-corridor detours, truck speed cap, checkpoint sampling
    weather.py      Open-Meteo hourly forecasts, batched, cached, read at an exact moment
    risk.py         wind / rain / snow thresholds, load overrides, heatmap intensity
    recommender.py  per-tier miles, average risk, tie-breaker ranking, reason text
    heatmap.py      corridor grid and 49-hour intensity matrix
    geocoding.py    Photon place search
    analysis.py     orchestration for one request
  tests/            pytest: 105 tests, all providers mocked
```

The business rules (`risk.py`, `recommender.py`) are pure functions with no I/O, so the tests can pin every threshold exactly. Provider calls live in `routing.py`, `weather.py` and `geocoding.py`. `analysis.py` is the only module that knows the order of the steps.

### Providers

The defaults are all free and keyless, so the app runs as soon as it's cloned:

| Need | Provider | Notes |
| --- | --- | --- |
| Routing | [OSRM](https://project-osrm.org/) public server | Car profile; see the truck speed cap below |
| Geocoding | [Photon](https://photon.komoot.io/) (OpenStreetMap) | Also powers autocomplete |
| Weather | [Open-Meteo](https://open-meteo.com/) | Hourly wind, gusts, rain, showers, snowfall |
| Basemap | CARTO Dark Matter / Positron vector tiles | Swapped with the light/dark theme |

You can point every provider at your own instance or a paid endpoint through `backend/.env`.

## How the logic works

### Three distinct routes

OSRM is asked for two alternatives. On long trips it often returns fewer, or returns near-copies. Any route that shares more than 85% of its grid cells (0.05°) with an already chosen route is dropped. Missing slots are filled by routing through via-points pushed sideways off the fastest route, at 12% to 22% of the straight-line distance on alternating sides. Detours that take more than 1.6× the fastest route's time are rejected. The final routes are labelled A, B, C from fastest to slowest.

### ETA at each checkpoint

OSRM returns a duration for every polyline segment. Because the public server routes cars, each segment's time is raised to at least `distance / TRUCK_MAX_SPEED_MPH` (65 mph by default). A checkpoint's ETA is the departure time plus the cumulative segment time up to that point, interpolated inside the segment.

### Weather at the ETA

- **Wind** is an instantaneous reading, so it's interpolated linearly between the two forecast hours either side of the ETA. Sustained wind at 10 m drives the rules; gusts are shown for context.
- **Rain** (`rain` + `showers`) and **snow** are totals for the hour *ending* at each timestamp, so the ETA uses the hourly bucket that contains it.
- Locations are rounded to about 1 km and fetched 50 per request, at most two requests at a time. Open-Meteo rejects parallel bursts. Results are cached for 10 minutes.

### Risk classification

| Condition | Low | Moderate | High | Severe | No Travel |
| --- | --- | --- | --- | --- | --- |
| Wind (mph) | < 25 | 25 to < 35 | 35 to < 45 | 45 to < 55 | ≥ 55 |
| Rain (in/hr) | < 0.10 | 0.10 to < 0.25 | 0.25 to < 0.50 | 0.50 to 1.00 | > 1.00 |
| Snow (in/hr) | < 0.5 | 0.5 to < 1.0 | 1.0 to < 2.0 | 2.0 to 3.0 | > 3.0 |

```mermaid
flowchart TD
  W["Wind at ETA"] --> CW["Classify wind<br/>under 25 Low, 25 Moderate,<br/>35 High, 45 Severe, 55+ No Travel"]
  R["Rain at ETA"] --> CR["Classify rain<br/>0.10 Moderate, 0.25 High,<br/>0.50 Severe, over 1.00 No Travel"]
  S["Snow at ETA"] --> CS["Classify snow<br/>0.5 Moderate, 1.0 High,<br/>2.0 Severe, over 3.0 No Travel"]
  CW --> BASE{{"Base risk = worst of the three"}}
  CR --> BASE
  CS --> BASE
  BASE --> Q1{"Wind 45-54 mph<br/>and load over 30,000 lb?"}
  Q1 -- yes --> NT["No Travel<br/>load_override = true"]
  Q1 -- no --> Q2{"Wind 35-44 mph<br/>and load over 40,000 lb?"}
  Q2 -- yes --> SV["at least Severe<br/>load_override if it rose"]
  Q2 -- no --> KEEP["Final = base"]
```

The spec's ranges share their edges (rain "0.10 to 0.25" and "0.25 to 0.50" both contain 0.25). Shared edges go to the **higher** tier, except where the spec says strictly greater than for No Travel. So 1.00 in/hr of rain and 3.0 in/hr of snow stay Severe. The base risk is the worst of the three conditions.

**Load rules** apply on top of the base risk and only ever raise it:

| Wind | Load | Result |
| --- | --- | --- |
| ≥ 55 mph | any | No Travel (already No Travel in the table, so not a load override) |
| 45 to 54 mph | > 30,000 lb | No Travel |
| 35 to 44 mph | > 40,000 lb | Severe |

When a load rule raises a checkpoint, the response sets `load_override: true` with a plain-language `override_reason`. The map draws that checkpoint with a thick contrasting border (white on the dark map, charcoal on the light one), and its card explains the change, for example "raised from Severe to No Travel". A selected checkpoint gets a separate Electric Blue halo, so the two never look alike.

### Recommendation

Each stretch between two checkpoints takes the **worse** of its two endpoints, because the truck drives through both. That gives the miles in each tier and a mileage-weighted average (Low = 1 through No Travel = 5). Routes are then sorted by:

1. Any No Travel miles at all: a route with No Travel is never ranked above a passable one. Next, fewest No Travel miles.
2. Fewest **Severe** miles
3. Fewest **High** miles
4. Lowest **average risk**
5. Shortest **travel time**

```mermaid
flowchart LR
  A["Each route:<br/>miles per tier, average risk,<br/>duration"] --> K1{"Any No Travel miles?"}
  K1 --> K2["Fewest No Travel miles"]
  K2 --> K3["Fewest Severe miles"]
  K3 --> K4["Fewest High miles"]
  K4 --> K5["Lowest average risk"]
  K5 --> K6["Shortest travel time"]
  K6 --> OUT["Recommended route + reason<br/>vs the fastest route if it lost"]
```

Miles are rounded to 0.1 and averages to 0.01 before comparing, so float noise can't decide a tier. The reason compares the pick against the **fastest** route when the fastest didn't win, because "why not the quickest one?" is the driver's first question. Otherwise it compares against the runner-up. If every route crosses No Travel conditions, the response sets `unsafe: true`, the reason tells the driver to delay departure, and the card badge reads "Least exposure" instead of "Recommended".

### Heatmap and the 48-hour slider

The heatmap data comes back in the same response, so the slider never makes a request.

- **Grid:** the backend lays a grid along a corridor one cell wide on each side of every route. Rows are spaced at `cell × cos(latitude)` so cells are square on a Web Mercator map. The grid is capped at 140 points to fit the weather budget.
- **Values:** for every point and every hour from 0 to 48 after departure, it computes a continuous 0 to 1 intensity. Each condition is mapped piecewise-linearly across its own tier edges, so 0.25 is the Moderate edge, 0.5 High, 0.75 Severe and 1 No Travel.
- **Rendering:** each grid point carries all 49 values as properties `h0` to `h48`. Moving the slider only swaps the `heatmap-weight` paint expression, blending the two nearest hours so motion is continuous between forecast steps. No GeoJSON is re-sent and nothing goes back to the server.
- **Calibration:** `heatmap-intensity` is set so that rendered density matches the backend intensity. I checked it by rendering uniform weights of 0.25, 0.5 and 0.75 and confirming they come out in the Moderate, High and Severe colours. Calm air stays transparent.
- **Truck marker:** a top-down mini truck (DOM marker) moved with `setLngLat`. Its position comes from interpolating the mile marker between checkpoint ETAs, then following the road geometry. Its heading is the direction of the road across a 1 mile window around it, so it turns smoothly through bends. The marker rotates relative to the map, so it stays on the road when the map is rotated.
- **Speed:** playback runs at 1 to 12 forecast hours per second (default 4). Speed is read through a ref, so changing it mid-play does not restart the loop.

```mermaid
flowchart LR
  Slider["Slider drag, keys,<br/>or play loop"] --> Hour["hour, a float 0-48"]
  Hour --> W["heatmap-weight expression<br/>blend of h(floor) and h(ceil)"]
  Hour --> T["truck: mile at that time,<br/>point + heading on the road"]
  W --> GPU["MapLibre repaint"]
  T --> M["Marker.setLngLat + setRotation"]
  Data[("49 hourly values per grid point,<br/>loaded once with the analysis")] -.-> W
```

Measured with Playwright in Chromium on a hardware GPU: playback averages about 60 fps (p95 frame time 16.8 ms) in both themes, on desktop and iPhone 13 emulation, and makes zero network requests. One `setPaintProperty` call costs about 0.05 ms.

### Map orientation

- **Destination up** is the default for every trip: the map rotates so the line from origin to destination points straight up. The bearing is measured on the Web Mercator map, not as a great-circle bearing, so the destination lands exactly above the origin on screen (a great-circle bearing left Denver about 6° off).
- **Framing:** MapLibre's `fitBounds` with a bearing only fits two corners of a north-aligned box, which can clip a rotated route. `map/camera.ts` rotates every route point into screen orientation, fits that box inside the padding left free by the floating panel and timeline, and offsets the centre to match.
- **North up:** the pill under the zoom buttons switches between Destination up and North up and re-frames the trip.
- **No free rotation or tilt:** drag-rotate, two-finger twist, Shift+arrow rotation and pitch are all off, so bearing only changes through that toggle. There is a single world copy that the camera can't leave, with a minimum zoom based on the viewport diagonal, so the edge of the world never shows as empty space. While rotated, the view is also kept near the trip (one zoom level of slack, wide pan margin), because MapLibre's bounds check assumes an unrotated viewport.

```mermaid
stateDiagram-v2
  [*] --> NorthUp: page load, framed on the US
  NorthUp --> DestinationUp: trip analysed
  DestinationUp --> NorthUp: toggle
  NorthUp --> DestinationUp: toggle
  DestinationUp: Destination up
  DestinationUp: bearing = Mercator origin-to-destination
  DestinationUp: view kept near the trip
  NorthUp: North up
  NorthUp: bearing 0, whole world in bounds
  note right of NorthUp: Drag-rotate, twist, Shift+arrows and pitch are disabled
```

### Interface

- **Layout:** a full-bleed map with a floating trip panel and a floating timeline on desktop. On phones the form comes first; once a trip is analysed the map moves to the top and the page scrolls to it.
- **Light and dark themes:** a toggle in the panel, saved in `localStorage` and applied before first paint. Colours that must contrast with the basemap (idle routes, marker borders, heatmap alpha, the truck) follow the theme.
- **One request at a time:** while an analysis is running, further submits are ignored (a ref guard, so a double click or Enter before the re-render can't send a second request) and the button shows progress. Errors offer a Try again button.
- **Accessibility:** labelled inputs and a combobox with keyboard navigation, focusable checkpoint rows with descriptive names, a visible focus ring on every control, 44 px touch targets, and AA contrast in both themes. Risk is always written as text, never shown by colour alone.

## System design

### Components

```mermaid
flowchart LR
  subgraph Browser["Browser: React 19 + TypeScript SPA"]
    UI["Trip form, route cards,<br/>checkpoint table"]
    MAP["MapLibre GL map<br/>routes, checkpoints, heatmap, truck"]
    TL["Forecast timeline<br/>0-48 h, play, speed"]
  end

  subgraph Railway["Railway: one Docker service"]
    GU["gunicorn<br/>1 worker x 8 threads"]
    WN["WhiteNoise<br/>serves the built SPA"]
    API["Django REST Framework<br/>/api/routes/analyze/<br/>/api/geocode/<br/>/api/health/"]
    SVC["Service layer<br/>analysis, routing, weather,<br/>risk, recommender, heatmap"]
    CACHE[("In-process cache<br/>forecasts + OSRM, 10 min")]
  end

  OSRM["OSRM<br/>routing"]
  PHOTON["Photon<br/>geocoding"]
  OM["Open-Meteo<br/>hourly forecast"]
  CARTO["CARTO<br/>vector basemap"]

  UI -- "POST trip / GET suggestions" --> GU
  GU --> WN
  GU --> API --> SVC
  SVC <--> CACHE
  SVC -- "alternatives + detours" --> OSRM
  SVC -- "place search" --> PHOTON
  SVC -- "batches of 50, max 2 in flight" --> OM
  MAP -- "tiles, Dark Matter / Positron" --> CARTO
  TL -. "no requests while scrubbing" .-> MAP
```

### One analysis request

```mermaid
sequenceDiagram
  autonumber
  actor Driver
  participant App as React app
  participant View as AnalyzeRouteView
  participant A as analysis.py
  participant G as Photon
  participant R as OSRM
  participant W as Open-Meteo

  Driver->>App: Compare routes
  App->>App: ignore if a request is already in flight
  App->>View: POST /api/routes/analyze/
  View->>View: validate (serializer)
  View->>A: analyze(request)
  par origin and destination
    A->>G: geocode labels without coordinates
  end
  A->>R: route with alternatives
  opt fewer than 3 distinct routes
    A->>R: detours through side via-points
  end
  A->>A: check forecast window, sample checkpoints, build corridor grid
  A->>W: hourly forecasts for checkpoints + grid (cached, batched)
  A->>A: conditions at each ETA, risk + load rules
  A->>A: per-tier miles, rank, reason, 49-hour heatmap
  A-->>View: routes, checkpoints, recommendation, heatmap
  View-->>App: 200 JSON (or detail + 400 / 422 / 502 / 504)
  App->>App: draw map, cards and table, timeline ready
```

### Backend modules

Green modules are pure functions with no I/O.

```mermaid
flowchart TD
  views["api/views.py<br/>AnalyzeRouteView, GeocodeView"] --> ser["api/serializers.py"]
  views --> analysis["services/analysis.py<br/>orchestrates one request"]
  analysis --> geocoding["geocoding.py<br/>Photon"]
  analysis --> routing["routing.py<br/>OSRM, distinct corridors,<br/>speed cap, checkpoints"]
  analysis --> weather["weather.py<br/>batched forecasts,<br/>value at an exact moment"]
  analysis --> heatmap["heatmap.py<br/>corridor grid, 0-48 h"]
  analysis --> risk["risk.py<br/>thresholds, load rules,<br/>intensity"]
  analysis --> rec["recommender.py<br/>tier miles, ranking, reason"]
  heatmap --> risk
  heatmap --> weather
  routing --> geo["geo.py<br/>haversine, simplify"]
  geocoding --> http["http.py<br/>timeouts, 429/5xx to errors"]
  routing --> http
  weather --> http
  http --> errors["errors.py<br/>status codes for the UI"]

  classDef pure fill:#e8f5e9,stroke:#3fb950,color:#0b0b0d
  class risk,rec,geo pure
```

### Frontend components

```mermaid
flowchart TD
  App["App.tsx<br/>analysis, focused route, selection,<br/>forecast hour, theme"]
  App --> Panel["Floating panel"]
  App --> RouteMap["RouteMap.tsx<br/>map lifecycle and data flow"]
  App --> Timeline["ForecastTimeline.tsx"]
  Panel --> TripForm["TripForm.tsx"] --> PlaceInput["PlaceInput.tsx<br/>combobox + /api/geocode"]
  Panel --> RouteCards["RouteCards.tsx"]
  Panel --> CheckpointList["CheckpointList.tsx"]
  RouteMap --> CheckpointCard["CheckpointCard.tsx"]
  RouteMap --> mapStyle["map/style.ts<br/>sources, layers, themed colours"]
  RouteMap --> layers["map/layers.ts<br/>GeoJSON, heatmap expressions,<br/>truck position + heading"]
  RouteMap --> camera["map/camera.ts<br/>Mercator bearing,<br/>rotated framing"]
  RouteMap --> truck["map/truck.ts"]
  Timeline --> usePlayback["hooks/usePlayback.ts"]
  App --> useTheme["hooks/useTheme.ts"]
  App --> api["api.ts<br/>fetch + error messages"]
```

### Request lifecycle in the UI

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Loading: Compare routes
  Loading --> Loading: extra clicks / Enter ignored
  Loading --> Results: 200
  Loading --> Error: 4xx / 5xx / network
  Error --> Loading: Try again
  Results --> Loading: Compare routes
  Results --> Results: focus route, select checkpoint, scrub, play
```

## API

### `POST /api/routes/analyze/`

```json
{
  "origin": { "label": "Chicago, Illinois, US", "lat": 41.88, "lng": -87.63 },
  "destination": { "label": "Denver, CO" },
  "departure": "2026-12-22T14:00:00Z",
  "load_lb": 45000,
  "interval_miles": 25
}
```

`lat`/`lng` are optional. When they're missing, the backend geocodes `label`. `interval_miles` must be 10, 25 or 50 (default 25). Departure must be no more than an hour in the past and within the forecast horizon, which is about two weeks.

Response, abridged:

```json
{
  "recommendation": { "route_id": "B", "order": ["B", "C", "A"], "unsafe": false,
                      "reason": "Route B avoids the 38 mi of No Travel conditions on Route A." },
  "routes": [{
    "id": "A",
    "geometry": { "type": "LineString", "coordinates": [[-87.63, 41.88], "..."] },
    "distance_miles": 1002.3, "duration_s": 63720, "arrival": "2026-12-23T07:42:00+00:00",
    "summary": { "miles_by_risk": { "low": 940.1, "moderate": 24.0, "high": 0, "severe": 0, "no_travel": 38.2 },
                 "average_risk": 1.17, "load_override_count": 2 },
    "checkpoints": [{ "index": 0, "lat": 41.88, "lng": -87.63, "mile": 0.0, "eta": "...",
                      "wind_mph": 12.4, "gust_mph": 21.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0,
                      "base_risk": "low", "final_risk": "low", "load_override": false,
                      "override_reason": null, "drivers": [] }]
  }],
  "heatmap": { "start": "...", "hours": 48, "cell_deg": 0.7, "points": [[-87.6, 41.9]], "intensity": [[0.0, 0.05, "..."]] }
}
```

Errors return `{"detail": "..."}` with a message you can show the driver directly:

| Status | When |
| --- | --- |
| 400 | Invalid input, departure in the past or past the forecast horizon, or origin and destination less than a mile apart |
| 422 | A place can't be found, or no drivable route connects the two places |
| 502 | A provider is down or rate-limited (Open-Meteo's own reason is included) |
| 504 | A provider timed out (15 s) |

### `GET /api/geocode/?q=denver`

Autocomplete suggestions: `{"results": [{"label", "lat", "lng"}]}`. Queries shorter than 3 characters return an empty list.

## Running locally

You need Python 3.12+ and Node 20+.

```bash
# Backend
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows; on macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # optional, every value has a default
python manage.py runserver    # http://127.0.0.1:8000

# Frontend, in a second terminal
cd frontend
npm install
npm run dev                   # http://localhost:5173, proxies /api to :8000
```

### Tests and checks

```bash
cd backend && pytest                   # 105 tests, no network needed
cd frontend && npm run lint && npm run build
```

The backend tests cover:

- every wind, rain and snow threshold, plus the values just under each edge
- all three load rules, including exactly 30,000 and 40,000 lb, and the rule that an override never lowers a worse base risk
- each of the four recommendation tie-breakers in isolation, plus No Travel handling
- checkpoint spacing, ETAs and the truck speed cap
- reading wind and precipitation at an exact moment
- the corridor grid
- the full analyze endpoint with OSRM, Photon and Open-Meteo mocked, including timeouts, a missing route and invalid input

## Environment variables

See [`backend/.env.example`](backend/.env.example). The ones you're most likely to change:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DJANGO_SECRET_KEY` | dev key | **Set in production** |
| `DJANGO_DEBUG` | `true` | `false` in production |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Your domain |
| `OSRM_BASE_URL` | public demo server | Self-hosted OSRM for real traffic |
| `OPEN_METEO_BASE_URL` / `OPEN_METEO_API_KEY` | free tier, no key | Commercial endpoint and key for higher limits |
| `TRUCK_MAX_SPEED_MPH` | `65` | Speed cap applied to the car router |
| `WEATHER_CACHE_TTL_SECONDS` | `600` | Forecast and route cache lifetime |

The frontend has one optional variable, `VITE_API_BASE_URL`. Leave it empty when Django serves the built app or when you use the dev proxy.

## Deployment

The simplest deployment is a single service: Django serves both the API and the built React app (through WhiteNoise, from `frontend/dist`).

```bash
# build
cd frontend && npm ci && npm run build && cd ..
pip install -r backend/requirements.txt
# run (from backend/)
gunicorn config.wsgi --bind 0.0.0.0:$PORT --workers 1 --threads 8 --timeout 60
```

**Railway (or any Docker host):** the root `Dockerfile` builds the React app, installs the backend, runs `collectstatic` and starts gunicorn on `$PORT`. Railway picks it up automatically. Set `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS=<your host>` and `DJANGO_CSRF_TRUSTED_ORIGINS=https://<your host>` in the service variables. `DJANGO_DEBUG` defaults to `false` in the image.

```mermaid
flowchart LR
  subgraph Stage1["Stage 1: node:20-slim"]
    N1["npm ci"] --> N2["npm run build<br/>frontend/dist"]
  end
  subgraph Stage2["Stage 2: python:3.12-slim"]
    P1["pip install requirements"] --> P2["copy backend/"]
    P2 --> P3["copy frontend/dist"]
    P3 --> P4["collectstatic"]
    P4 --> P5["gunicorn on PORT"]
  end
  N2 -- "COPY --from" --> P3
  Git["git push main"] --> Railway["Railway builds the<br/>root Dockerfile"] --> Stage1
  P5 --> Live["fullstacktask.up.railway.app"]
```

Without Docker, on Render or Fly.io:

- **Build command:** `cd frontend && npm ci && npm run build && cd ../backend && pip install -r requirements.txt`
- **Start command:** `cd backend && gunicorn config.wsgi --bind 0.0.0.0:$PORT --workers 1 --threads 8 --timeout 60`
- **Environment:** `DJANGO_DEBUG=false`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS=<your host>`, `DJANGO_CSRF_TRUSTED_ORIGINS=https://<your host>`

The cache is in-process memory, so gunicorn runs one worker with threads to keep a single shared cache. For several instances, switch `CACHES` to Redis.

To deploy the frontend separately (for example on Vercel), build with `VITE_API_BASE_URL=https://<api host>` and add that frontend origin to `CORS_ALLOWED_ORIGINS` on the API.

## Limitations

- **Car routing.** OSRM's public profile ignores truck restrictions (height, weight and hazmat). The speed cap fixes optimistic ETAs, not road legality. For production, use a truck-aware router such as an OSRM truck profile, GraphHopper or HERE.
- **No rest breaks.** ETAs assume continuous driving. On trips past about 11 hours, hours-of-service breaks would push later checkpoints into different weather.
- **Free-tier limits.** One long trip at a 10-mile interval asks Open-Meteo for about 450 locations, close to the free per-minute limit. Repeat runs of the same trip are served from the cache. A commercial key removes the limit.
- **Forecast horizon.** Open-Meteo forecasts reach 16 days, so departures are limited to about two weeks out.
