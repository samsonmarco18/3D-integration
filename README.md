# Meridian IT Ops

A web-based IT operations and infrastructure management system: centralised inventory, support
tickets, device registration and monitoring, onboarding/offboarding workflows, KPI reporting and an
interactive 3D office blueprint that reads directly from inventory records.

Working demo: `http://127.0.0.1:5173` (API on `http://127.0.0.1:8787`).

```
nadia@meridian.io   demo1234   Administrator (full access)
marcus@meridian.io  demo1234   IT staff (full operations access)
elena@meridian.io   demo1234   Employee (portal only)
```

## Running it

```bash
bun install                 # root (no runtime deps — Bun + SQLite are built in)
cd web && bun install       # React / Three.js frontend

bun run server              # API  → http://127.0.0.1:8787  (creates + seeds server/data.db)
bun run web                 # app  → http://127.0.0.1:5173  (proxies /api to the server)

bun run simulate            # optional: live telemetry for the seeded fleet
bun run agent -- --server http://127.0.0.1:8787 --token meridian-enroll-dev   # enrol this PC
```

`bun run seed` is available for reference; the database self-seeds on first boot when `users` is empty.

## Deploy on Render (free tier)

`render.yaml` provisions both parts in one blueprint: a free Postgres database plus a Docker web
service that serves the built SPA and the API from the same origin.

1. Render → **New + → Blueprint** → pick this repository. Two resources appear: `meridian-db`
   (free Postgres) and `meridian-itops` (Docker, health check `/api/health`).
2. The service gets `DATABASE_URL` from the database, builds `web/dist` inside the image, binds
   `HOST=0.0.0.0` and listens on `$PORT`.
3. **The database sets itself up.** On first boot `server/sync.js` creates every table in Postgres and
   pushes the seeded demo data (`create table if not exists` + upsert). Later boots pull the rows back
   into the SQLite working copy *before* the server starts listening, and every write is mirrored back
   after a 600 ms debounce — so the free tier's ephemeral disk can be discarded on redeploy without
   losing data.
4. Optional: set `DATABASE_URL` locally to run against any Postgres, or leave it unset and the app
   stays SQLite-only as above.

Free-tier caveats: the web service sleeps after ~15 minutes idle (the first request can take about a
minute to wake it), and Render's free Postgres database expires 30 days after creation. This setup is
for a free demo; export anything you need to keep before the database expires. The enrolment agent also
needs a publicly reachable URL rather than `127.0.0.1`.

## Stack note (read this first)

The plan specified **React + PHP + PostgreSQL**. This machine has no PHP, no PostgreSQL, no Docker
and no MySQL — only Node and Bun — so the delivered prototype uses:

| Planned | Delivered | Why |
| --- | --- | --- |
| PHP API | Bun HTTP API (`server/index.js`) | no PHP runtime available; same JSON contract, cookie sessions, RBAC |
| PostgreSQL | SQLite (`bun:sqlite`) working copy, mirrored into Postgres when `DATABASE_URL` is set | no database server on this machine; the schema is created in Postgres automatically and every write is synced |
| Blender GLB office | Low-poly GLB furniture pack + procedural layout | the floor plan and placements are generated from the database; furniture and props are instanced from `LowPolyOfficeTechPack_v1.0` |

Everything else in the plan is implemented as written. `docs/architecture.md` documents the exact
port path to PHP/PostgreSQL and how to swap in a GLB environment.

## What is implemented, by phase

**1 — Planning.** Roles and permissions (admin / IT / employee) enforced server-side on every route.
Workflows, inventory, registration and monitoring requirements captured in the schema and docs;
system architecture in `docs/architecture.md`; local environment is the three `bun` commands above.

**2 — 3D office.** Six rooms (open workspace, engineering lab, IT office, lounge, meeting room,
server room), 13 workstations, 10 loose equipment placements, low-poly people, server racks,
printers, plants, whiteboards, coolers and cabinets. All furniture and props are real GLB models from
the **LowPolyOfficeTechPack v1.0** (`GLB/` → `web/public/models/`, 28 props, ~380 KB), instanced and
lit in the scene; the floor plan, occupancy and equipment are generated from inventory data, so the
view cannot drift from the database. Glass partitions with aluminium mullions, cyan LED skirting,
bloom on screens and light strips, seated staff with hair, faces and name plates turned toward their
monitors, a meeting wall display, orbit/zoom with an animated **Reset view** button, room labels and
health beacons. Clicking a desk opens the person and everything assigned to them; clicking a device
opens its full record (holder, hardware, telemetry, activity, tickets) with a **Return to stock**
action that unequips it from the holder. Placement
is mechanical, not decorative: drag an unplaced asset (or click it, then the floor) and a ghost
footprint follows the pointer, turning red and refusing drops off the plate — the API rejects
  out-of-plan coordinates too. Esc or right-click cancels, hover highlights a desk, and the orbit pivot
  is clamped to the plan so the scene can't be lost. Loose equipment is kept inside a room and clear of
  desks, and props are nudged off workstations when the room is tight.

**3 — Foundation.** React 19 + Vite frontend, JSON API, session-cookie auth (HttpOnly, SameSite=Lax,
12-hour expiry, session table), role-based access control, IT console and employee portal, responsive
layouts down to mobile.

**4 — Inventory.** Asset register with auto-generated asset tags, serials, specs, OS, condition,
status, holder, workstation, purchase/warranty dates, notes, per-asset event history, assignment and
return, search + category/status/condition filters, and a printable QR label per asset (generated
client-side, encoding tag + id + name).

**5 — 3D integration.** `/api/office` joins stations, assets, users, devices and telemetry; the scene
renders occupants, equipment and health colours; clicking a desk or device opens an inspector; assets
can be dragged from the sidebar onto the floor (or click-then-click), snapping to the nearest desk and
writing through to inventory; status colours show healthy/warning/critical/offline/unmonitored, and
empty desks read as empty.

**6 — Device registration.** Agent (`agent/agent.js`) fingerprints the machine, registers with an
enrollment token, polls approval and then checks in. Requests appear in Devices → Registration
requests; approval creates the inventory record (auto tag, serial from MAC, specs from the report) and
links the device; rejection records a reason. Telemetry is authenticated by the device UID issued at
registration.

**7 — Ticketing.** Employees raise requests with category, priority, description and an optional
device; IT gets a queue with status/priority/assignee controls, a full event thread, comments, and
resolution timestamps. Tickets link to employees and assets and surface in both histories.

**8 — Monitoring.** CPU, memory, free disk, uptime and last check-in per device; threshold evaluation
on ingest (warnings at 85%, critical at 95% CPU/memory, <5 GB disk), offline detection after 15
minutes, alert de-duplication and auto-resolution, 48-sample history chart, alerts surfaced on the
dashboard and encoded in the 3D blueprint colours.

**9 — Workflows & reporting.** Onboarding/offboarding checklists generated from templates, per-task
completion with automatic workflow completion, due dates and overdue flags, employee status changes,
and a reports page covering availability, inventory accuracy, ticket load by status/priority/category,
per-technician resolution time and asset condition.

**10 — Testing & deployment.** Verified flows are listed in `docs/architecture.md`; the app binds to
127.0.0.1, sessions are server-side, every route checks auth and role, and SQL is parameterised.
AI-assisted ticket triage (optional in the plan) is not implemented.

## Layout

```
server/                 Bun API, schema + seed, SQLite database
web/                    React application (pages, components, 3D scene)
web/public/models/      LowPolyOfficeTechPack GLB props used by the 3D office
agent/                  device agent + fleet simulator
docs/                   architecture, API reference, user guide
tools/inspect-glb.js    dev helper: model dimensions / node names
archive/                previous AXIOM 3D site from this workspace
```

## 3D asset pack

The office is dressed with the supplied low-poly pack rather than primitives:
`office_desk`, `office_chair`, `monitor`, `laptop`, `keyboard`, `computer_mouse`, `desktop_tower`,
`headset`, `server_rack`, `printer`, `photocopier`, `whiteboard`, `bookshelf`, `filing_cabinet`,
`water_cooler`, `office_plant`, `trash_bin`, `desk_lamp`, `wifi_router`, `tablet`, `smartphone`,
`projector`, `coffee_mug`, `desk_speaker`, `paper_stack`, `pen_cup`, `stapler`, `wall_clock`.

`web/src/office/models.js` loads each file once, enables shadows and clones per instance; monitor and
laptop `screen` materials are cloned per device so health colours stay individual. To add a prop, drop
the GLB into `web/public/models/` and add a line to `MANIFEST`. Models are authored Y-up in metres with
their origin at the base, so they sit directly on the floor plan with no scaling. The `.blend` sources
and FBX/OBJ variants remain in `LowPolyOfficeTechPack_v1.0/` untouched.

The pack contains no character model, so staff figures are still procedural low-poly capsules.
