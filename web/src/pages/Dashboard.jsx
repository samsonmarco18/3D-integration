import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, timeAgo } from "../api.js";
import { useAuth, isIT } from "../auth.jsx";
import { Card, Kpi, StatusPill, HealthPill, Loading, Empty, Pill } from "../components/ui.jsx";

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const it = isIT(user);

  useEffect(() => {
    api("/dashboard").then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="page"><Empty title="Could not load dashboard">{error}</Empty></div>;
  if (!data) return <div className="page"><Loading /></div>;

  if (!it) return <EmployeeDashboard data={data} user={user} />;

  const totalTickets = data.tickets.open + data.tickets.in_progress + data.tickets.waiting;

  return (
    <div className="page">
      <div className="kpi-grid">
        <Kpi label="Assets tracked" value={data.inventory.total} note={`${data.inventory.assigned} assigned · ${data.inventory.in_stock} available`} to="/inventory" />
        <Kpi label="In repair" value={data.inventory.repair} note="Out of circulation" tone={data.inventory.repair ? "warn" : ""} to="/inventory?status=repair" />
        <Kpi label="Open tickets" value={totalTickets} note={`${data.tickets.avg_resolution_hours}h avg resolution`} tone={totalTickets > 4 ? "warn" : ""} to="/tickets?status=open" />
        <Kpi label="Devices online" value={`${data.devices.online}/${data.devices.total}`} note={`${data.devices.offline} offline`} tone="ok" to="/devices?tab=fleet" />
        <Kpi label="Alerts" value={data.alerts.length} note="Unresolved monitoring alerts" tone={data.alerts.length ? "bad" : "ok"} to="/devices?tab=alerts" />
        <Kpi label="Awaiting approval" value={data.devices.pending} note="Device registrations" tone={data.devices.pending ? "warn" : ""} to="/devices?tab=pending" />
      </div>

      <div className="dash-grid">
        <Card
          title="Priority queue"
          subtitle="Open and in-progress tickets, ordered by priority"
          action={<Link className="btn btn-sm" to="/tickets">All tickets</Link>}
          bodyClass="flush"
        >
          {data.ticket_queue.length === 0 ? (
            <Empty title="Queue is clear">No open tickets right now.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ref</th>
                    <th>Subject</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Owner</th>
                    <th>Age</th>
                  </tr>
                </thead>
                <tbody>
                  {data.ticket_queue.map((t) => (
                    <tr key={t.id} className="clickable" onClick={() => navigate(`/tickets?id=${t.id}`)}>
                      <td className="mono">{t.ref}</td>
                      <td>
                        <span className="cell-strong">{t.subject}</span>
                        <span className="cell-sub">{t.requester_name}</span>
                      </td>
                      <td><StatusPill value={t.priority} /></td>
                      <td><StatusPill value={t.status} /></td>
                      <td className="muted small">{t.assignee_name || "Unassigned"}</td>
                      <td className="mono">{timeAgo(t.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title="Needs attention"
          subtitle={`${data.alerts.length} unresolved alert${data.alerts.length === 1 ? "" : "s"}`}
          action={<Link className="btn btn-sm" to="/devices">Monitor</Link>}
        >
          {data.alerts.length === 0 ? (
            <Empty title="Everything nominal">No unresolved alerts across the fleet.</Empty>
          ) : (
            data.alerts.map((a) => (
              <div className="alert-row clickable" key={a.id} onClick={() => navigate("/devices?tab=alerts")}>
                <i className={`alert-dot ${a.severity}`} />
                <div style={{ flex: 1 }}>
                  <p>{a.message}</p>
                  <small>
                    {a.hostname} · {a.asset_tag || "unassigned"} · {timeAgo(a.created_at)}
                  </small>
                </div>
              </div>
            ))
          )}
        </Card>
      </div>

      <div className="dash-grid">
        <Card title="Recent asset activity" subtitle="Registrations, assignments and placement changes">
          {data.activity.length === 0 ? (
            <Empty title="No activity recorded" />
          ) : (
            <div className="timeline">
              {data.activity.map((a) => (
                <div className="timeline-item" key={a.id}>
                  <p>
                    <span className="mono">{a.asset_tag}</span> {a.detail}
                  </p>
                  <small>
                    {a.actor_name || "System"} · {timeAgo(a.created_at)}
                  </small>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Technician workload"
          subtitle="Open vs resolved tickets"
          action={<Pill tone="info">{data.devices.pending} pending devices</Pill>}
        >
          <div className="workload">
            {data.workload.map((w) => {
              const total = (w.open || 0) + (w.done || 0) || 1;
              return (
                <div className="workload-row" key={w.id}>
                  <span className="muted">{w.name}</span>
                  <span className="stacked-bar" title={`${w.open} open · ${w.done} resolved`}>
                    <i style={{ width: `${((w.done || 0) / total) * 100}%`, background: "var(--green)" }} />
                    <i style={{ width: `${((w.open || 0) / total) * 100}%`, background: "var(--amber)" }} />
                  </span>
                  <span>{w.open || 0} open</span>
                </div>
              );
            })}
          </div>
          <div className="legend">
            <span><i style={{ background: "var(--amber)" }} />Open</span>
            <span><i style={{ background: "var(--green)" }} />Resolved</span>
          </div>

          {data.pending_preview.length > 0 && (
            <>
              <div className="section-title" style={{ marginTop: 18 }}>
                <h3>Device registrations waiting</h3>
                <Link className="btn btn-sm" to="/devices">Review</Link>
              </div>
              {data.pending_preview.map((d) => (
                <div className="alert-row" key={d.id}>
                  <i className="alert-dot" style={{ color: "var(--accent)" }} />
                  <div style={{ flex: 1 }}>
                    <p>{d.hostname}</p>
                    <small>
                      {d.os} · {d.cpu} · requested {timeAgo(d.requested_at)}
                    </small>
                  </div>
                </div>
              ))}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

function EmployeeDashboard({ data, user }) {
  const openTickets = data.my_tickets.filter((t) => ["open", "in_progress", "waiting"].includes(t.status));

  return (
    <div className="page">
      <div className="kpi-grid">
        <Kpi label="My equipment" value={data.my_assets.length} note="Assigned to you" to="/office" />
        <Kpi label="Open requests" value={openTickets.length} note="Being handled by IT" tone={openTickets.length ? "warn" : "ok"} to="/tickets" />
        <Kpi label="Resolved" value={data.my_tickets.filter((t) => ["resolved", "closed"].includes(t.status)).length} note="Lifetime" />
        <Kpi label="Department" value={user.department} note={user.title} />
      </div>

      <div className="dash-grid">
        <Card
          title="My support requests"
          subtitle="Track what you have raised with IT"
          action={<Link className="btn btn-sm btn-primary" to="/tickets">New request</Link>}
          bodyClass="flush"
        >
          {data.my_tickets.length === 0 ? (
            <Empty title="No requests yet">Raise a ticket and the IT team will pick it up.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ref</th>
                    <th>Subject</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {data.my_tickets.map((t) => (
                    <tr key={t.id}>
                      <td className="mono">{t.ref}</td>
                      <td className="cell-strong">{t.subject}</td>
                      <td className="muted">{t.category}</td>
                      <td><StatusPill value={t.status} /></td>
                      <td className="mono">{timeAgo(t.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="My equipment" subtitle="Registered to your name" action={<Link className="btn btn-sm" to="/office">Find on map</Link>}>
          {data.my_assets.length === 0 ? (
            <Empty title="Nothing assigned">No equipment is registered to you.</Empty>
          ) : (
            data.my_assets.map((a) => (
              <div className="asset-mini" key={a.id}>
                <div className="spread">
                  <strong style={{ fontSize: 13 }}>{a.name}</strong>
                  <StatusPill value={a.condition} />
                </div>
                <span className="small muted">
                  {a.brand} {a.model} · <span className="mono">{a.asset_tag}</span>
                </span>
                <span className="small faint">{a.workstation_name || "Not on the floor plan"}</span>
              </div>
            ))
          )}
        </Card>
      </div>

      <Card title="Something not working?" subtitle="IT responds to high-priority requests first">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <p className="muted small" style={{ maxWidth: "54ch" }}>
            Describe the problem, pick a category and priority, and link the device if you can.
            Every ticket becomes part of the asset's history.
          </p>
          <Link className="btn btn-primary" to="/tickets">Submit a support request</Link>
        </div>
      </Card>
    </div>
  );
}
