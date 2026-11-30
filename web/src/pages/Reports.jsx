import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, toast } from "../api.js";
import { Card, Kpi, Loading, Empty, StatusPill, Pill } from "../components/ui.jsx";
import { BarChart, ChartsLegend } from "../components/charts.jsx";

const titleCase = (s) => String(s).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const ASSIGNED = "linear-gradient(90deg,var(--accent-dim),var(--accent))";
const REMAINING = "rgba(76,201,240,.22)";

const PRIORITY_COLOR = {
  critical: "linear-gradient(90deg,#8f2222,var(--red))",
  high: "linear-gradient(90deg,#8a5a10,var(--amber))",
  medium: "linear-gradient(90deg,#2b4f92,var(--blue))",
  low: "rgba(139,157,177,.45)",
};

const HEALTH_COLOR = {
  ok: "linear-gradient(90deg,#16896b,var(--green))",
  warning: "linear-gradient(90deg,#8a5a10,var(--amber))",
  critical: "linear-gradient(90deg,#8f2222,var(--red))",
  offline: "rgba(139,157,177,.45)",
  pending: "linear-gradient(90deg,#2b4f92,var(--blue))",
};

const CONDITION_COLOR = {
  excellent: "linear-gradient(90deg,#16896b,var(--green))",
  good: "linear-gradient(90deg,var(--accent-dim),var(--accent))",
  fair: "linear-gradient(90deg,#8a5a10,var(--amber))",
  poor: "linear-gradient(90deg,#8f2222,var(--red))",
};

export default function Reports() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api("/reports").then(setData).catch((e) => toast(e.message, "error"));
  }, []);

  if (!data) return <div className="page"><Loading label="Building reports" /></div>;

  const resolved = data.tickets.resolution.reduce((n, r) => n + r.resolved, 0);
  const totalTickets = data.tickets.by_status.reduce((n, r) => n + r.c, 0);

  const categoryRows = data.inventory.by_category.map((r) => ({
    key: r.category,
    label: r.category,
    value: r.total,
    note: `${r.assigned} assigned · ${r.total - r.assigned} available`,
    parts: [
      { label: "Assigned", value: r.assigned, color: ASSIGNED },
      { label: "Available / other", value: r.total - r.assigned, color: REMAINING },
    ],
    to: `/inventory?category=${encodeURIComponent(r.category)}`,
  }));

  const statusRows = data.tickets.by_status.map((r) => ({
    key: r.status,
    label: titleCase(r.status),
    value: r.c,
    note: `${totalTickets ? Math.round((r.c / totalTickets) * 100) : 0}% of all tickets`,
    color: ASSIGNED,
    to: `/tickets?status=${encodeURIComponent(r.status)}`,
  }));

  const priorityRows = data.tickets.by_priority.map((r) => ({
    key: r.priority,
    label: titleCase(r.priority),
    value: r.c,
    note: `${totalTickets ? Math.round((r.c / totalTickets) * 100) : 0}% of all tickets`,
    color: PRIORITY_COLOR[r.priority] || ASSIGNED,
    to: `/tickets?priority=${encodeURIComponent(r.priority)}`,
  }));

  const requestRows = data.tickets.by_category.map((r) => ({
    key: r.category,
    label: r.category,
    value: r.c,
    note: `${totalTickets ? Math.round((r.c / totalTickets) * 100) : 0}% of all tickets`,
    color: ASSIGNED,
    to: `/tickets?category=${encodeURIComponent(r.category)}`,
  }));

  const conditionRows = data.inventory.by_condition.map((r) => ({
    key: r.condition,
    label: titleCase(r.condition),
    value: r.c,
    note: `${data.accuracy.asset_records ? Math.round((r.c / data.accuracy.asset_records) * 100) : 0}% of assets`,
    color: CONDITION_COLOR[r.condition] || ASSIGNED,
    to: `/inventory?condition=${encodeURIComponent(r.condition)}`,
  }));

  const healthRows = data.devices.health.map((h) => ({
    key: h.health,
    label: titleCase(h.health),
    value: h.c,
    note: `${data.devices.total ? Math.round((h.c / data.devices.total) * 100) : 0}% of approved devices`,
    color: HEALTH_COLOR[h.health] || ASSIGNED,
    to: `/devices?tab=fleet&health=${encodeURIComponent(h.health)}`,
  }));

  return (
    <div className="page">
      <div className="kpi-grid">
        <Kpi label="Device availability" value={`${data.devices.availability}%`} note={`${data.devices.online} of ${data.devices.total} reporting`} tone={data.devices.availability >= 90 ? "ok" : "warn"} to="/devices?tab=fleet" />
        <Kpi label="Inventory accuracy" value={`${data.accuracy.percent}%`} note={`${data.accuracy.traceable} complete records of ${data.accuracy.assigned} assigned`} tone={data.accuracy.percent >= 90 ? "ok" : "warn"} to="/inventory" />
        <Kpi label="Tickets resolved" value={resolved} note={`of ${totalTickets} lifetime`} to="/tickets?status=resolved" />
        <Kpi label="Assets in service" value={data.accuracy.asset_records} note="Excluding retired hardware" to="/inventory" />
      </div>

      <div className="grid-2">
        <Card
          title="Inventory by category"
          subtitle="Total vs assigned"
          action={<Link className="btn btn-sm" to="/inventory">Inventory</Link>}
        >
          <BarChart rows={categoryRows} />
          <ChartsLegend items={[{ label: "Assigned", color: ASSIGNED }, { label: "Available / other", color: REMAINING }]} />
        </Card>

        <Card
          title="Ticket load"
          subtitle="By status and priority"
          action={<Link className="btn btn-sm" to="/tickets">Queue</Link>}
        >
          <BarChart rows={statusRows} />
          <div style={{ height: 16 }} />
          <BarChart rows={priorityRows} />
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Resolution performance" subtitle="Average hours to resolve, per technician">
          {data.tickets.resolution.length === 0 ? (
            <Empty title="No resolved tickets yet" />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Technician</th><th>Resolved</th><th>Avg hours</th><th>Load</th></tr>
                </thead>
                <tbody>
                  {data.tickets.resolution.map((r) => (
                    <tr key={r.name}>
                      <td className="cell-strong">{r.name}</td>
                      <td className="num">{r.resolved}</td>
                      <td className="num">{r.avg_hours}h</td>
                      <td>
                        <Pill tone={r.avg_hours > 48 ? "warn" : "ok"}>
                          {r.avg_hours > 48 ? "Above target" : "On target"}
                        </Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Request categories" subtitle="Where support time goes">
          <BarChart rows={requestRows} />
        </Card>
      </div>

      <div className="grid-2-even">
        <Card title="Asset condition" subtitle="Physical state across the estate">
          <BarChart rows={conditionRows} />
        </Card>

        <Card title="Fleet health" subtitle="Derived from the latest agent telemetry">
          <BarChart rows={healthRows} />
          <p className="small faint" style={{ marginTop: 12 }}>
            Availability counts devices that checked in within the last 15 minutes.
          </p>
        </Card>
      </div>

      <Card title="Inventory accuracy" subtitle="Records complete enough to audit" action={<Link className="btn btn-sm" to="/inventory">Fix records</Link>}>
        <div className="row" style={{ gap: 20 }}>
          <div style={{ flex: 1 }}>
            <p className="small muted" style={{ marginBottom: 8 }}>
              {data.accuracy.traceable} assigned assets have both a serial number and a named holder.
              Missing fields reduce audit confidence.
            </p>
            <div className="progress"><i style={{ width: `${data.accuracy.percent}%` }} /></div>
          </div>
          <strong style={{ fontSize: 22 }}>{data.accuracy.percent}%</strong>
        </div>
      </Card>
    </div>
  );
}
