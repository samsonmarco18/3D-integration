# Meridian IT Ops — user guide

## Signing in

Open the app, enter your Meridian email and password. Demo accounts are listed on the login card and
all use `demo1234`:

| Account | Role | What you see |
| --- | --- | --- |
| nadia@meridian.io | Administrator | Everything, including approvals, workflows and reports |
| marcus@meridian.io | IT staff | Same operational screens as admin |
| elena@meridian.io | Employee | Personal dashboard, equipment, support requests |

## Employee portal

**Dashboard** — your equipment, open and resolved requests, and a shortcut to raise a new one.

**Support tickets** — "New request" asks for a subject, category, priority and description; you can
attach one of your devices so the ticket lands in that device's history. The list shows every request
you have raised with its live status. When an engineer replies it appears in the thread.

**3D Office** — read-only: click a desk or device to see who it belongs to and its health. You cannot
move equipment.

## IT console

### Dashboard
Six KPIs (assets, repairs, open tickets, devices online, unresolved alerts, pending approvals), the
priority queue, alert list, recent asset activity and technician workload. Every row links onward.

### Inventory
- Search by tag, model, serial or holder; filter by category, status and condition.
- **Register asset** — create a record with its specs; the asset tag is generated automatically.
- Click a row for the full record: serial, specs, OS, purchase/warranty, holder, desk, linked device,
  a printable QR label, linked tickets and the complete history.
- **Assign** sets the holder and, optionally, a desk. **Return to stock** clears both. Notes append
  to the asset history.

### 3D Office
- Drag unplaced equipment from the left onto the floor, or click the item and then the floor.
  Dropping near a desk snaps the asset to that workstation.
- Click a desk to inspect its occupant and equipment; click a rack or printer for that asset.
- Colours encode live health: green healthy, amber warning, red critical, grey offline, cyan not
  monitored. The overlay counts placed assets, desk occupancy and devices with issues.
- Drag to orbit, scroll to zoom.

### Devices
- **Registration requests** — approve (creates the inventory record, links the device, optional holder
  and desk) or reject with a reason. The panel at the bottom explains how workstations enrol.
- **Fleet health** — per-device CPU, memory, disk and last check-in. Click a row for the telemetry
  chart and the device's alert history.
- **Alerts** — everything currently breaching a threshold; resolve manually if the condition is gone.

### Tickets
Queue ordered by status then priority. Select a ticket to change status, priority or assignee, read the
thread and reply. Resolving stamps the resolution time used in the reports.

### Workflows
Start an onboarding or offboarding checklist for an employee; the standard tasks are created
automatically. Tick tasks as they are completed — the workflow closes itself when the last one is done,
and onboarding sets the employee active. Overdue workflows are flagged against their due date.

### Reports
Device availability, inventory accuracy, ticket load by status/priority/category, resolution time per
technician and asset condition — the numbers auditors and managers ask for.

## Enrolling a real workstation

On the machine (Bun or Node installed, repository checked out):

```bash
bun run agent -- --server http://<server-ip>:8787 --token meridian-enroll-dev --interval 60
```

The agent registers once, then reports every minute. Until an administrator approves it, check-ins are
rejected with `accepted: false`. To change the enrollment token, set `AGENT_ENROLL_TOKEN` for the server
and pass the same value to the agent.

For a quick demo of a populated fleet, run `bun run simulate` instead; it posts telemetry for the seeded
devices and leaves `NAS-01` offline so the alert path stays visible.
