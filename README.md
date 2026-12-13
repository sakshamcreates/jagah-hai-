# Jagah Hai?

*Chalne ki jagah. Kamaane ki jagah.*

Jagah Hai? is a mobile-first web app for documenting usable walking space in Kanpur. Phase 1 adds a public Kanpur map and read-only morning and evening evidence for a selected survey date. The [field protocol](docs/field-protocol.md) covers how to collect readings. Phase 2 adds surveyor sign-in and private photo submissions awaiting review. Phase 3 adds manual verification, separate redacted photo sharing, and printable vending case reports with external submission tracking. Phase 4 adds a field corridor import and [one-vendor pilot checklist](docs/one-vendor-pilot.md). Phase 5 adds the MapLibre walkability homepage and configurable published-evidence scores. The allocation workspace helps staff start a spot request, compare authority-sourced inventory, and record an official outcome. Gemini, offline sync, PWA installation and direct government portal integration are later work.

## Local setup on macOS Intel

Use Node.js 20.9 or later (Node.js 24 recommended), npm, Python 3.10 or later (Python 3.13 recommended), uv and a local PostgreSQL server. Homebrew can install the prerequisites when needed.

### PostgreSQL

If PostgreSQL is already running locally, use its `createdb` and `psql` and skip the Homebrew commands. To install and start a local server without Docker, run:

```sh
brew install postgresql@17
brew services start postgresql@17
export PATH="$(brew --prefix postgresql@17)/bin:$PATH"
```

Create the project database. The default URL uses PostgreSQL's local OS-user role and loopback port 5432, so the role must exist in PostgreSQL and be allowed to connect over loopback. The Homebrew cluster normally starts with your macOS user as the database administrator.

```sh
createdb -h 127.0.0.1 -p 5432 jagah_hai
psql -h 127.0.0.1 -p 5432 -d jagah_hai -c 'SELECT 1;'
```

### API

From the workspace root, run:

```sh
cd services/api
cp -n .env.example .env
uv sync --locked --python 3.13
uv run alembic upgrade head
uv run python -m app.create_surveyor surveyor@example.test
uv run python -m app.create_reviewer reviewer@example.test
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Set `DATABASE_URL` in `services/api/.env` if your PostgreSQL role, port, database or authentication differs. Use a `postgresql+psycopg://` URL. Keep credentials in your local environment. `ALLOWED_ORIGINS` is a comma-separated list of browser origins. It defaults to the frontend on port 3000 at localhost and 127.0.0.1.

Each account command prompts twice for a password of 12–256 characters. Use a local test address or the surveyor's address. Keep passwords out of command arguments, source files and shell history.

Verify the API from another terminal.

```sh
curl -i http://127.0.0.1:8000/health
curl -i http://127.0.0.1:8000/ready
```

`/health` returns HTTP 200 with `{"status":"ok"}`. `/ready` checks PostgreSQL connectivity and returns HTTP 200 with `{"status":"ready"}`, or HTTP 503 when the database is unavailable. Run the migration separately to create the tables.

### Frontend

From the workspace root in another terminal, run:

```sh
cd apps/web
cp -n .env.example .env.local
npm ci
npm run dev
```

Open [home](http://localhost:3000), [survey](http://localhost:3000/survey) and [review](http://localhost:3000/review). Home opens with the Phase 5 walkability map; vending requests remain available at `/allocations`. [Explore footpath data](http://localhost:3000/footpaths) uses the seeded corridor and defaults to its demo survey date, 1 June 2026. Use `NEXT_PUBLIC_CORRIDOR_ID` and `NEXT_PUBLIC_DEFAULT_SURVEY_DATE` to point it at another corridor and date.

Set `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` in `apps/web/.env.local` to enable the map. Restrict the browser key to the Maps JavaScript API and the frontend's HTTP referrers. `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` defaults to `DEMO_MAP_ID` for local testing. Set it to your own map ID for production. A blank key shows the API-backed survey point list and evidence panel. [Google Maps key setup](https://developers.google.com/maps/documentation/javascript/get-api-key) · [Google Maps advanced marker setup](https://developers.google.com/maps/documentation/javascript/advanced-markers/start)

Restart the dev server after changing frontend environment settings and rebuild for production. Next.js proxies same-origin surveyor and reviewer requests to `SURVEYOR_API_BASE_URL`, which defaults to FastAPI on loopback port 8000.

### Android phone on the same Wi-Fi

1. Find the Mac's Wi-Fi IP address in System Settings → Network → Wi-Fi → Details. Use a trusted local network that permits phone-to-Mac connections.
2. Add the exact browser origin to `services/api/.env`. For example, use `ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,http://192.168.1.50:3000`. Replace the example address with the Mac's address. Keep `SURVEYOR_COOKIE_SECURE=false` for this local HTTP run and restart FastAPI on loopback.
3. In `apps/web`, run `npm run dev -- --hostname 0.0.0.0`. Open `http://192.168.1.50:3000/survey` in Android Chrome. Sign in, select a point, use **Take photo**, verify the preview, submit and retain the receipt. Open `/review` on the same origin with the reviewer account to check the submission. Create local test accounts through the commands above.
4. For the public map or point-list fallback on the phone, set `NEXT_PUBLIC_API_BASE_URL=http://192.168.1.50:8000` in `apps/web/.env.local`, bind FastAPI to `0.0.0.0`, and restart both apps. If using a Maps key, allow the phone-facing frontend referrer in its Google Maps settings.

### Import a field corridor

Copy the [blank template](docs/corridor-import-template.json) and fill it with field-supplied data. Generate a UUID once with `uuidgen` and keep it with the file. List the corridor line as `[longitude, latitude]` pairs in travel order. For points, fill the named latitude and longitude fields and a durable landmark for each of `P01` through `P10`. Use one of `North`, `North-East`, `East`, `South-East`, `South`, `South-West`, `West` or `North-West` for the compass side.

From `services/api`, after migrating:

```sh
uv run python -m app.import_corridor /path/to/completed-field-corridor.json
```

Set `NEXT_PUBLIC_CORRIDOR_ID` to the printed UUID and `NEXT_PUBLIC_DEFAULT_SURVEY_DATE` to the actual survey date in `apps/web/.env.local`. Restart the frontend and check the point list before collecting. Repeating an identical import is safe. The command refuses to change an existing UUID if its corridor or points differ.

For a rehearsal on a disposable database, use the separately labeled fixture:

```sh
uv run python -m app.import_corridor ../../docs/examples/corridor-demo-fixture.json --demo-fixture
```

New survey submissions inherit the selected corridor's demo flag. Before a real pilot, check the configured corridor UUID and use the real corridor for the survey and public map.

### Demo seed

Opt in after migrating. This creates one synthetic corridor, points P01–P10 and 19 published synthetic observations dated 1 June 2026 in Asia/Kolkata. Morning P01 has a measured width of `0 cm`, morning P02 has no width reading, and evening P10 has no observation. Demo photos display a labeled placeholder. A repeat run leaves existing rows intact. The actual field location is still to be selected.

```sh
cd services/api
uv run python -m app.seed
uv run python -m app.seed
```

With the default local database, verify the seed counts and point codes.

```sh
psql -h 127.0.0.1 -p 5432 -d jagah_hai
```

```sql
SELECT count(*) FROM corridors
WHERE id = 'aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4';

SELECT count(*), string_agg(point_code, ', ' ORDER BY sequence)
FROM survey_points
WHERE corridor_id = 'aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4';
```

Expect one corridor and ten points. The demo observations should contain 10 morning and 9 evening rows.

```sql
SELECT o.time_slot, count(*)
FROM observations o
JOIN survey_points p ON p.id = o.survey_point_id
WHERE p.corridor_id = 'aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4' AND o.is_demo
GROUP BY o.time_slot ORDER BY o.time_slot;
```

## Surveyor submissions

Open `/survey`, sign in, select a fixed point, and take or choose a photo. The form previews the selected file and fills the capture time in IST. Correct the time for an existing photo and select the field protocol's Morning or Evening slot. Enter a whole number of centimetres, including `0` for measured complete blockage, or choose **Not measured**. A successful submission shows the observation ID and **Pending review**.

Uploads accept still JPEG, PNG and WebP images. The limit is 10 MiB and 25 megapixels per photo. The API checks the actual image bytes. If a phone offers a HEIC original, use a compatible JPEG export or the camera option. The submitted bytes, including any original metadata, stay private.

`PRIVATE_PHOTO_DIR` defaults to `services/api/.private-photos`. Use a writable directory outside the frontend and any static file roots. A submission persists its photo before the database commit. Retry from the same form after a connection or storage error to reuse the submission ID. The API treats the same point, capture instant, slot, width and exact photo bytes as a replay. Reusing the same ID with changed content returns HTTP 409. The original is available through the authenticated owner-only `GET /api/v1/surveyor/observations/{id}/photo` route. Pending records and private photo references are absent from the public API.

Sessions expire after eight hours. The session cookie is HTTP-only, host-only and scoped to the corresponding role's API. Local HTTP uses `SURVEYOR_COOKIE_SECURE=false`. For an HTTPS deployment, set it to `true`, list the exact HTTPS frontend origins in `ALLOWED_ORIGINS`, and use a same-origin proxy to FastAPI. The API checks the request origin on all surveyor and reviewer writes and a per-session CSRF header on authenticated writes.

## Vending spot allocation

Apply the migration with `uv run alembic upgrade head` before opening [Spot requests](http://localhost:3000/allocations). Use the existing reviewer account for authorized staff. The public [walkthrough](http://localhost:3000/demo-allocation) is a simulation.

1. In **Inventory**, enter the spot code, landmark, locality, coordinates, usable footprint, recurring permitted IST hours and authority source/reference. Record the last confirmation date for confirmed availability. Use **Unverified** when availability is unknown. Demo entries stay out of real shortlists.
2. Save a consenting vendor's request with the preferred locality, stall size and required IST hours. Use **Find candidate spots** to compare the footprint, hours and recorded availability. Locality matching ignores case and spacing. An end time earlier than the start runs into the following day.
3. Recommend a confirmed candidate and link verified observations. A background reading does not measure a proposed layout. The linked evidence report is available when sharing consent was recorded.
4. After sending the case through the external process, record the submission date, channel and reference. Once the authority issues a decision, enter it separately. For an allotment, use the selected spot, authority name, decision date, official reference, approved hours and any conditions. Add a Certificate of Vending reference only if issued.
5. Open the authenticated **private vendor summary** to print or save it and hand it to the vendor privately. Existing and overlapping confirmed hours on the same spot are checked on write. An alternative offer does not reserve a spot.

## Reviewer workflow

Sign in at [localhost:3000/review](http://localhost:3000/review) with the reviewer account. Select an observation, inspect its original photo and IST reading, then save the category and a private review note with **Verify for case**. This leaves public map publication unchanged. Seeded observations can also be verified for demo cases.

To share an image, attach a separate JPEG, PNG or WebP from which identifying details have been removed. Inspect the preview and check the confirmation before saving. The API stores a separate JPEG without the uploaded metadata. The original stays private. Use **Publish with checked photo** or **Publish without photo** to update the public map explicitly. Attaching a replacement leaves the existing public photo in place until another publication action.

In **Cases**, record the proposed location, spot type, stall footprint, placement, proposed IST hours and vendor consent. Link verified readings and describe what each measures. A positive assessment requires a measured, nonzero width for the proposed layout. If the linked evidence lacks a measured proposed layout, the case shows **Needs more evidence**. This is a reviewer assessment and does not determine an authority decision. Demo cases link only demo readings.

After saving, use **Open printable report**, then **Print / Save as PDF** in the browser. Reports for real cases require recorded sharing consent. Reports include only approved redacted images and omit private notes and original photos. Keep vendor contact details out of report fields.

Track **Draft**, **Ready to submit**, **Submitted** and **Response recorded** in the case. Record the date and channel of an external submission, its reference if available, then the actual response and any official reference. These actions update the local record.

## Public API

Check both public endpoints after seeding.

```sh
curl -fsS 'http://127.0.0.1:8000/api/v1/corridors/aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4/points'
curl -fsS 'http://127.0.0.1:8000/api/v1/corridors/aec5b400-a4dd-4e9e-b7ba-e1f9778c02b4/observations?survey_date=2026-06-01'
```

The points endpoint returns a WGS84 line as `[[longitude, latitude], ...]` and points in sequence order. The observations endpoint returns the latest published reading for each point and slot within the selected Asia/Kolkata calendar date. Equal capture timestamps are resolved by descending observation ID. An observation with `usable_width_cm: null` has no width reading. A point and slot with no published reading has no entry. An unknown corridor returns HTTP 404.

## Checks

Run these from the workspace root.

```sh
(cd apps/web && npm run lint && npm run typecheck && npm run build)
(cd services/api && uv run ruff check . && uv run python -m unittest discover -s tests)
```

Test migration reversibility only on a disposable database. Downgrading allocation revision `0006` to `0005` removes the spot inventory, requests and decisions. Run the cycle only on a disposable database before entering allocation data.

```sh
createdb -h 127.0.0.1 -p 5432 jagah_hai_verify
cd services/api
export DATABASE_URL=postgresql+psycopg://127.0.0.1:5432/jagah_hai_verify
uv run alembic upgrade head
uv run alembic downgrade 0005
uv run alembic upgrade head
uv run alembic check
unset DATABASE_URL
```





## Phase 5 — interactive walking-space map

Home is now the MapLibre city map. `/footpaths` retains the optional Google Maps
view, and all survey, reviewer, case and allocation routes remain available.
The homepage uses the same-origin API proxy, including on a phone.

From the project root, install the map dependency and migrate:

```sh
(cd apps/web && npm ci)
cd services/api
uv run alembic upgrade head
uv run python -m app.seed_walkability
uv run python -m app.seed_walkability
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

In another terminal:

```sh
cd '/Users/mac/Desktop/jagah hai?/apps/web'
npm run dev -- --hostname 0.0.0.0
```

Open http://localhost:3000. For Android, use the Wi-Fi instructions above.
Location permission normally requires HTTPS or localhost; phone HTTP can still
use known-location search. The search covers the configured corridor's landmarks
and point codes, without sending search text to an external geocoder.

The Phase 5 demo date is **2 June 2026**, independently configurable with
`NEXT_PUBLIC_WALKABILITY_DATE`. This opt-in seed retains all original observations
and adds 18 synthetic observations, ten stable segments and two unverified demo
candidates. P10 has no observations on that date. P02 morning and P08 evening
have missing widths. P01 morning and P03 evening are measured complete blockages.
All six map colour bands appear in the morning data. Images are unavailable until
an approved public photo exists; originals never appear on this map.

The original ten survey points span approximately 89.6 m. Segment boundaries use
midpoints between successive points and extend the synthetic envelope symmetrically
to 100 m; each fixed point belongs to exactly one segment. This is a synthetic
practice extent, not a claim about a surveyed real street. The seed refuses altered
demo point coordinates and never updates existing observations or real inventory. After a migration cycle it restores display links only for its own unchanged synthetic candidates. `length_m` is computed
with the mean Earth radius and longitude distance at the demo latitude.

`GET /api/v1/walkability/{corridor_id}?survey_date=2026-06-02` returns explicit
WGS84 line segments, associated points, published-only history and latest readings
per slot on that Asia/Kolkata date. Capture timestamp descending, then observation
UUID descending breaks ties. The last timestamp is the latest **published**
observation through that date. If a segment later has several points, the latest
published reading across those points represents it; it is not an assertion of
continuous clearance across the whole segment.

Scoring uses version `clearance-v1-half-up`, with integer half-up rounding and a
100 cap. Set `WALKABILITY_REFERENCE_WIDTH_CM` (default `150`) and
`WALKABILITY_THRESHOLDS` (default `80,60,40`) in the API environment. Restart the API
after changing assumptions. The legend and score explanation use the returned
configuration. Zero, an existing reading without a width, and an absent reading
are separate API states. Scores do not assign legal vending eligibility.

Only inventory explicitly marked `public_display=true` and linked to a segment is
returned, with a safe field projection. Existing private inventory defaults to
false. The seed opts in its two synthetic candidates only. Publication is a
trusted database administrative action in this phase, not automatic inventory
publication. Public candidates never include vendor requests, authority references,
private notes, cases or original photos. Background measurements do not verify a
proposed stall layout. Use the existing staff allocation workflow for real requests.

### Base map and PostGIS

Local development uses standard OSM raster tiles with visible OpenStreetMap
attribution. Follow the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/):
no bulk download, prefetch or offline caching, preserve browser referrers and normal
HTTP cache behavior. This is a best-effort community service, not a production SLA.
For a production/provider account set `NEXT_PUBLIC_MAP_TILE_URL` to an authorized
raster XYZ URL and `NEXT_PUBLIC_MAP_ATTRIBUTION` to the provider-required HTML
attribution. Never put a secret server credential in a public browser variable.
See the [MapLibre raster documentation](https://maplibre.org/maplibre-gl-js/docs/examples/add-a-raster-tile-source/).
Tile failures and lack of WebGL retain the accessible location list and evidence.

PostgreSQL JSONB WGS84 lines are the portable source of truth. If PostGIS is
installed in the database **before migration 0007**, migration 0007 also creates
`street_segments_spatial`, a view containing SRID 4326 LineString geometry for
spatial queries. It does not install extensions or require privileged access.
The migration works without PostGIS. On a PostGIS-capable disposable database,
run `CREATE EXTENSION postgis` before migrating to exercise this optional path.

Disposable migration cycle (never downgrade your working data):

```sh
createdb -h 127.0.0.1 jagah_hai_phase5_verify
cd services/api
export DATABASE_URL=postgresql+psycopg://127.0.0.1:5432/jagah_hai_phase5_verify
uv run alembic upgrade head
uv run python -m app.seed_walkability
uv run alembic downgrade 0006
uv run alembic upgrade head
uv run python -m app.seed_walkability
uv run python -m app.seed_walkability
uv run alembic check
uv run python -m unittest discover -s tests
unset DATABASE_URL
```

## Phase 5.1 frontend

Use the Phase 5 API, migration and demo seed commands above. Install the updated
frontend lockfile with `npm ci` in `apps/web`. Start with `npm run dev` or use
`npm run build` followed by `npm run start`. The production build serves Geist
and the MapLibre worker locally. Map tiles still require network access.

- Open `/` to search the configured corridor, point codes and public vending
  landmarks. Use the arrow keys and Enter to select a result. The mobile sheet
  supports swiping up or down and the labelled toggle. Select the layers icon
  to change which features are visible.
- Open `/demo-allocation` for the fictional chai cart exercise. It reads the
  two public demo candidates and their 2 June readings. The simulated decision
  stays in browser state. No request or decision is saved.
- Staff use `/allocations` to review details before saving a request. Select
  up to two candidates to compare. The private shortlist contains no walking
  measurements of its own. Only a recommendation with a linked evidence case
  supplies those readings. Record external submissions and authority decisions
  only after receiving them through the external process.
- The reviewer queue at `/review` filters by point, landmark and verification
  state. `/survey` retains the separate surveyor account. `/footpaths` retains
  the optional Google map and published point evidence.

The shared visual tokens and responsive overrides live in `app/design.css`.
The score palette in `app/bands.ts` uses the API band names and thresholds.
