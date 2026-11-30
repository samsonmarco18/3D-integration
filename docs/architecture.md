# Meridian IT Ops — technical documentation

## 1. Architecture

```
React 19 (Vite, 127.0.0.1:5173)
  pages ── api.js (fetch, same-origin cookies)
        └─ /api/* proxy (vite.config.js)
Bun HTTP API (127.0.0.1:8787)
  server/index.js   router, auth, RBAC, handlers
  server/db.js      schema, seed, SQLite connection
SQLite  server/data.db (WAL)
Agent / simulator  POST /api/agent/register, /api/agent/checkin
```

Two processes: the API and the Vite dev server. The frontend never talks to SQLite; every read and
write goes through the API, which is the only place permissions are enforced.

### Why not PHP/PostgreSQL

The machine has no PHP binary, no PostgreSQL server, no Docker and no MySQL. Rather than ship an
untestable backend, the API is a Bun server against SQLite. The contract (paths, JSON bodies, status
codes, cookie session) is unchanged, and the schema is deliberately plain SQL.

**Porting to PHP + PostgreSQL**

- `server/db.js` → `schema.sql`: change `INTEGER PRIMARY KEY` to `SERIAL PRIMARY KEY`, `REAL` to
  `NUMERIC`, keep `TEXT` timestamps; `AUTOINCREMENT` drops out.
- `server/index.js` → front controller (`public/index.php`) with the same route table; replace
  `bun:sqlite` with PDO (`PDO::ATTR_EMULATE_PREPARES => false`) and `Bun.password` with
  `password_hash(PASSWORD_ARGON2ID)` / `password_verify`.
- Sessions: same `sessions` table, or a signed HttpOnly cookie.
- The React app is untouched apart from the Vite proxy target.

## 2. Data model

| Table | Purpose |
| --- | --- |
| `users` | staff and employees: role `admin`/`it`/`employee`, department, lifecycle status |
| `sessions` | server-side session ids with expiry |
| `rooms` / `workstations` | floor plan: room boxes and desk coordinates in metres |
| `assets` | inventory: tag, serial, specs, condition, status, holder, desk, map coordinates |
| `asset_events` | audit trail per asset (registered, assigned, returned, placed, note…) |
| `devices` | device identities: uid, hardware report, approval state, last check-in |
| `metrics` | telemetry samples (cpu, mem, disk_free, uptime, timestamp) |
| `alerts` | threshold breaches with severity and resolution time |
| `tickets` / `ticket_events` | support requests and their thread/status history |
| `workflows` / `workflow_tasks` | onboarding and offboarding checklists |

Relationships: `assets.user_id → users`, `assets.workstation_id → workstations`,
`devices.asset_id → assets`, `tickets.asset_id → assets`, `tickets.assignee_id → users`.

## 3. API

Auth is a `meridian_sid` HttpOnly cookie. Unauthenticated calls to protected routes get `401`;
wrong role gets `403`. Every handler validates input and returns `{ error }` on failure.

| Method | Path | Roles | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | public | email + password → session cookie |
| POST | `/api/auth/logout` | any | destroys the session |
| GET | `/api/auth/me` | any | current user or 401 |
| GET | `/api/bootstrap` | any | users, stations, rooms, categories |
| GET | `/api/dashboard` | any | KPIs; employees get their own assets/tickets |
| GET | `/api/assets` | IT | search + category/status/condition filters |
| POST | `/api/assets` | IT | register (tag auto-generated) |
| GET | `/api/assets/:id` | IT, owner | record + device link + events + tickets |
| PATCH | `/api/assets/:id` | IT | whitelisted fields only |
| POST | `/api/assets/:id/assign` | IT | holder + workstation |
| POST | `/api/assets/:id/return` | IT | back to stock |
| POST | `/api/assets/:id/place` | IT | `{x,z}` — snaps to a desk within 1.05 m |
| POST | `/api/assets/:id/note` | IT | internal note |
| GET | `/api/office` | any | rooms, stations, assets with health |
| GET | `/api/tickets` | any | employees see only their own |
| POST | `/api/tickets` | any | employee ticket / IT on behalf |
| GET | `/api/tickets/:id` | IT, requester | ticket + thread |
| PATCH | `/api/tickets/:id` | IT | status, priority, assignee |
| POST | `/api/tickets/:id/comments` | IT, requester | append to thread |
| GET | `/api/registrations?status=` | IT | device requests |
| POST | `/api/registrations/:id/approve` | IT | creates the asset, links device |
| POST | `/api/registrations/:id/reject` | IT | stores a reason |
| GET | `/api/devices` | IT | approved fleet + latest metric + health |
| GET | `/api/devices/:id/history` | IT | metrics + alerts |
| POST | `/api/alerts/:id/resolve` | IT | manual resolution |
| GET | `/api/workflows` | IT | workflow + tasks + templates |
| POST | `/api/workflows` | IT | instantiate checklist |
| PATCH | `/api/workflows/:id/tasks/:taskId` | IT | toggle task, auto-completes workflow |
| GET | `/api/reports` | IT | inventory, tickets, availability, accuracy |
| POST | `/api/agent/register` | token | enrollment (`AGENT_ENROLL_TOKEN`) |
| POST | `/api/agent/checkin` | device uid | telemetry ingest + alert evaluation |
| GET | `/api/health` | public | liveness |

## 4. Security and access control

- Passwords hashed with Argon2id (`Bun.password`); seed accounts all use `demo1234`.
- Sessions are random 256-bit ids stored server-side with a 12-hour expiry; the cookie is HttpOnly,
  SameSite=Lax, and never readable from JavaScript.
- Role checks live in the route table, before handlers run; the frontend hides navigation but the
  server is the authority (verified by requesting an IT route as an employee → `403`).
- Employees are scoped to their own assets and tickets at query level, not in the UI.
- All SQL uses bound parameters; the asset PATCH field list is whitelisted.
- The agent must present the enrollment token to enroll, and a device UID to report. Approving a
  device is the only way telemetry gets attached to inventory.
- 3D placement and approvals are IT-only routes; the scene simply mirrors the API's answer.

## 5. Monitoring rules

Evaluated on each check-in:

| Signal | Warning | Critical |
| --- | --- | --- |
| CPU | ≥ 85% | ≥ 95% |
| Memory | ≥ 85% | ≥ 95% |
| Free disk | < 20 GB | < 5 GB |
| Last check-in | — | > 15 min ⇒ `offline` |

One open alert per device/kind; severity is updated in place, and the alert auto-resolves when the
signal returns to normal. Health shown in the UI and on the blueprint is derived from the latest
sample, so the 3D view never states something the monitor disagrees with.

## 6. 3D blueprint

`web/src/office/scene.js` builds one Three.js scene from `GET /api/office`:

- rooms and desks come from the database (metres, x/z, rotation);
- furniture and props are GLB instances from **LowPolyOfficeTechPack v1.0** (`web/public/models/`,
  loaded once in `web/src/office/models.js` and cloned per placement);
- each desk renders its assigned monitor/laptop/tower, a chair and, when occupied, a figure;
  screens take the health colour of the device that owns them;
- meeting room, lounge, IT office and server room are dressed with the pack's table chairs, whiteboards,
  bookshelves, cabinets, coolers, plants and bins;
- clicking a desk or device selects it and opens the inspector;
- dragging an unplaced asset from the sidebar raycasts the floor, snaps to the nearest desk within 1.05 m
  and writes `POST /api/assets/:id/place`; the scene rebuilds from the server response.

Asset pipeline: the pack ships Y-up, metre-scale GLBs with their origin at the base, so a prop is
placed with `position.set(x, y, z)` and no scaling. `loadOfficeModels()` caches every scene; `spawnModel()`
clones it, enables shadows, and clones `screen` materials per device so health tinting is per-instance.
Disposal only frees geometry/materials flagged `userData.owned` (the procedural beacons, hit volumes,
labels and people) because GLB clones share the cached buffers.

To swap in a different environment (for example a full Blender export of the office shell), load the
GLB in `createOfficeScene` and map node names to `stationId`/`assetId` userData; `build(data)` continues
to layer the live equipment on top, so picking, placement and inventory sync keep working unchanged.

## 7. Verification performed

- API: login/me/dashboard/assets/office/tickets/reports exercised with `curl` against the running server.
- UI: signed in as administrator through the login form; dashboard, 3D office, inventory (29 rows),
  devices, tickets (12 rows), workflows and reports all rendered with live data and no React exceptions.
- Ticket detail opened from the queue with status/priority/assignee controls and the event thread.
- Device registration and monitoring exercised through the simulator (5 devices checking in), which
  demonstrates ingest, health derivation and alert evaluation.
- 3D office: the low-poly GLB pack loads (28 props), the plan renders with glass partitions, cyan LED
  skirting, seated staff, a meeting wall display, desks, chairs, monitors, laptops, racks, printers,
  plants, whiteboards and coolers; clicking a desk opened WS-01 with its linked assets (AST-1001,
  AST-1011, AST-1017) in the inspector; no console errors; the camera fit and Reset view restore a
  full-plan framing at the panel widths tested (≈660 px stacked).
- 3D mechanics: a canvas click selects a desk/device through the pointer-capture path; a drag-drop at
  an off-plan point is refused with "Drop assets inside the floor plan" and writes nothing to the
  database; a drop on the plate writes `map_x/map_y` and a `placed` event; `POST /api/assets/:id/place`
  rejects out-of-plan coordinates with HTTP 400. Camera animation, hover ring and the placement ghost
  need a visible tab (rAF is paused in a hidden one) and were not exercised end to end.
- `bun run build` passes for the frontend (single bundle; only the chunk-size notice from Three.js).
- 3D office rendered in a real browser engine (headless Chrome, 1600×900, WebGL via SwiftShader):
  name plates float above the partition line and no longer sit on monitors, one plate per person;
  the placement ghost follows the pointer in cyan and turns red off the plate; hover paints a ring on
  the desk under the cursor; Reset view animates from an orbited frame back to the fitted frame.
- Postgres mirror exercised against a real Postgres engine (PGlite, same SQL): schema creation for all
  13 tables, seed push (29 assets / 1197 metrics rows), round-trip, update and delete propagation,
  unicode and NULL values, and the redeploy path that refills an empty SQLite working copy.
- Single-service production mode: `GET /office` returns the built SPA from `web/dist`, `GET /api/health`
  answers, and unauthenticated `/api/office` still returns 401.

Not covered: a second physical machine posting telemetry (simulator used instead), PostgreSQL/PHP
execution (stack unavailable), Blender authoring, and automated test suites.
