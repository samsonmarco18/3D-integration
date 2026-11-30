import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, toast, timeAgo, parseUTC } from "../api.js";
import {
  Card, Pill, HealthPill, StatusPill, Modal, Field, Loading, Empty, Bar, SectionTitle, label,
} from "../components/ui.jsx";

const TABS = [
  { id: "pending", label: "Registration requests" },
  { id: "fleet", label: "Fleet health" },
  { id: "alerts", label: "Alerts" },
];

export default function Devices() {
  const [params, setParams] = useSearchParams();
  // tab and health come from the URL, so deep links survive navigation and Back
  const tabParam = params.get("tab");
  const tab = TABS.some((t) => t.id === tabParam) ? tabParam : "pending";
  const health = params.get("health") || "";

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const selectTab = (id) => {
    const next = new URLSearchParams(params);
    next.set("tab", id);
    if (id !== "fleet") next.delete("health");
    setParams(next, { replace: true });
  };
  const [pending, setPending] = useState([]);
  const [fleet, setFleet] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [boot, setBoot] = useState(null);
  const [approving, setApproving] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [p, f, d, b] = await Promise.all([
        api("/registrations?status=pending"),
        api("/devices"),
        api("/dashboard"),
        api("/bootstrap"),
      ]);
      setPending(p.registrations);
      setFleet(f.devices);
      setAlerts(d.alerts);
      setBoot(b);
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="page">
      <div className="spread">
        <div className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => selectTab(t.id)}>
              {t.label}
              <span className="count">
                {t.id === "pending" ? pending.length : t.id === "fleet" ? fleet.length : alerts.length}
              </span>
            </button>
          ))}
        </div>
        <button className="btn btn-sm" onClick={load}>{loading ? "Refreshing…" : "Refresh"}</button>
      </div>

      {health && tab === "fleet" && (
        <div className="filter-bar">
          <button className="filter-chip" onClick={() => setParam("health", "")}>
            Health: {label(health)} <b aria-hidden="true">✕</b>
          </button>
          <span className="small faint">{fleet.filter((d) => d.health === health).length} devices</span>
        </div>
      )}

      {loading && pending.length === 0 && fleet.length === 0 ? (
        <Loading label="Loading device data" />
      ) : tab === "pending" ? (
        <PendingTab items={pending} onApprove={setApproving} onRefresh={load} />
      ) : tab === "fleet" ? (
        <FleetTab
          fleet={health ? fleet.filter((d) => d.health === health) : fleet}
          filter={health}
          onClear={() => setParam("health", "")}
          onSelect={setDetail}
        />
      ) : (
        <AlertsTab alerts={alerts} onRefresh={load} />
      )}

      <ApprovalModal
        device={approving}
        boot={boot}
        onClose={() => setApproving(null)}
        onDone={() => { setApproving(null); load(); }}
      />
      <DeviceModal id={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function PendingTab({ items, onApprove, onRefresh }) {
  async function reject(device) {
    const reason = window.prompt(`Reason for rejecting ${device.hostname}?`, "Not a company-managed device");
    if (reason === null) return;
    try {
      await api(`/registrations/${device.id}/reject`, { method: "POST", body: { reason } });
      toast("Registration rejected", "ok");
      onRefresh();
    } catch (e) {
      toast(e.message, "error");
    }
  }

  return (
    <div className="stack">
      <Card
        title="Devices requesting registration"
        subtitle="A device must be approved by IT before it enters inventory or sends telemetry."
        action={<Pill tone="info">{items.length} waiting</Pill>}
      >
        {items.length === 0 ? (
          <Empty title="No pending requests">Every detected device has been reviewed.</Empty>
        ) : (
          <div className="grid-2-even">
            {items.map((d) => (
              <div className="wf-card" key={d.id}>
                <header>
                  <div>
                    <strong style={{ fontSize: 14 }}>{d.hostname}</strong>
                    <p className="small faint mono" style={{ marginTop: 3 }}>{d.device_uid}</p>
                  </div>
                  <Pill tone="warn" dot>Pending</Pill>
                </header>
                <dl className="detail-grid" style={{ gridTemplateColumns: "86px 1fr" }}>
                  <dt>OS</dt><dd>{d.os || "—"}</dd>
                  <dt>CPU</dt><dd>{d.cpu || "—"}</dd>
                  <dt>Memory</dt><dd>{d.ram_gb} GB · disk {d.disk_gb} GB</dd>
                  <dt>Network</dt><dd className="mono">{d.ip || "unknown"} · {d.mac || "no mac"}</dd>
                  <dt>Agent</dt><dd>v{d.agent_version} · requested {timeAgo(d.requested_at)}</dd>
                </dl>
                <div className="row">
                  <button className="btn btn-primary btn-sm" onClick={() => onApprove(d)}>Approve &amp; add to inventory</button>
                  <button className="btn btn-danger btn-sm" onClick={() => reject(d)}>Reject</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="How devices enrol" subtitle="Authenticated discovery, not a network scan">
        <p className="small muted" style={{ maxWidth: "78ch", marginBottom: 12 }}>
          Each workstation runs the Meridian agent. It fingerprints the machine, registers once with
          the IT enrollment token, and then posts telemetry every minute using its own device UID.
          Nothing is added to inventory until an administrator approves the request above.
        </p>
        <pre className="mono" style={{ overflowX: "auto", background: "#0b1119", border: "1px solid var(--line)", padding: 12, borderRadius: 8, fontSize: 11.5 }}>
{`# on the workstation
bun run agent -- --server http://<server>:8787 --token <enrollment-token>

# simulate the whole fleet (demo)
bun run simulate`}
        </pre>
      </Card>
    </div>
  );
}

function FleetTab({ fleet, filter, onClear, onSelect }) {
  return (
    <Card title="Approved devices" subtitle="Latest telemetry per device. Select a row for history and alerts." bodyClass="flush">
      {fleet.length === 0 ? (
        filter ? (
          <Empty title={`No ${label(filter).toLowerCase()} devices`}>
            <button className="btn btn-sm" onClick={onClear}>Show all devices</button>
          </Empty>
        ) : (
          <Empty title="No approved devices" />
        )
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Host</th>
                <th>Asset</th>
                <th>Health</th>
                <th style={{ width: 120 }}>CPU</th>
                <th style={{ width: 120 }}>Memory</th>
                <th>Disk free</th>
                <th>Alert</th>
                <th>Last check-in</th>
              </tr>
            </thead>
            <tbody>
              {fleet.map((d) => (
                <tr key={d.id} className="clickable" onClick={() => onSelect(d.id)}>
                  <td>
                    <span className="cell-strong">{d.hostname}</span>
                    <span className="cell-sub">{d.os}</span>
                  </td>
                  <td className="mono">{d.asset_tag || "—"}</td>
                  <td><HealthPill value={d.health} /></td>
                  <td>
                    <div className="row" style={{ gap: 7 }}>
                      <Bar label={`${d.hostname} CPU`} value={d.metric?.cpu || 0} tone={d.metric?.cpu >= 85 ? "bad" : d.metric?.cpu >= 70 ? "warn" : "ok"} />
                      <span className="num">{Math.round(d.metric?.cpu || 0)}%</span>
                    </div>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 7 }}>
                      <Bar label={`${d.hostname} memory`} value={d.metric?.mem || 0} tone={d.metric?.mem >= 90 ? "bad" : d.metric?.mem >= 75 ? "warn" : "ok"} />
                      <span className="num">{Math.round(d.metric?.mem || 0)}%</span>
                    </div>
                  </td>
                  <td className="num">{d.metric ? `${d.metric.disk_free} GB` : "—"}</td>
                  <td>{d.open_alerts ? <Pill tone="bad">{d.open_alerts} open</Pill> : <span className="faint small">none</span>}</td>
                  <td className="mono">{timeAgo(d.last_seen_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AlertsTab({ alerts, onRefresh }) {
  async function resolve(alert) {
    try {
      await api(`/alerts/${alert.id}/resolve`, { method: "POST" });
      toast("Alert resolved", "ok");
      onRefresh();
    } catch (e) {
      toast(e.message, "error");
    }
  }

  return (
    <Card title="Unresolved alerts" subtitle="Generated by agent threshold checks (CPU, memory, disk) and missed check-ins.">
      {alerts.length === 0 ? (
        <Empty title="No active alerts">All monitored devices are within thresholds.</Empty>
      ) : (
        alerts.map((a) => (
          <div className="alert-row" key={a.id}>
            <i className={`alert-dot ${a.severity}`} />
            <div style={{ flex: 1 }}>
              <p>{a.message}</p>
              <small>{a.hostname} · {a.asset_tag || "unlinked"} · raised {timeAgo(a.created_at)}</small>
            </div>
            <button className="btn btn-sm" onClick={() => resolve(a)}>Resolve</button>
          </div>
        ))
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */

function ApprovalModal({ device, boot, onClose, onDone }) {
  const [form, setForm] = useState({ name: "", category: "Laptop", user_id: "", workstation_id: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!device) return;
    setError("");
    setForm({
      name: `${device.hostname} workstation`,
      category: String(device.os || "").toLowerCase().includes("server") ? "Server" : "Laptop",
      user_id: "",
      workstation_id: "",
    });
  }, [device]);

  if (!device) return null;

  async function approve() {
    setBusy(true);
    setError("");
    try {
      const res = await api(`/registrations/${device.id}/approve`, {
        method: "POST",
        body: {
          name: form.name,
          category: form.category,
          user_id: form.user_id ? Number(form.user_id) : null,
          workstation_id: form.workstation_id ? Number(form.workstation_id) : null,
        },
      });
      toast(`Approved as ${res.asset_tag}`, "ok");
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Approve ${device.hostname}`}
      subtitle="This creates an inventory record and links the device to it."
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={approve}>
            {busy ? "Approving…" : "Approve device"}
          </button>
        </>
      }
    >
      <div className="form-row">
        <Field label="Asset name"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Category">
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {["Laptop", "Desktop", "Server", "Tablet", "Network"].map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Assign to (optional)">
          <select value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })}>
            <option value="">Unassigned</option>
            {boot?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Workstation (optional)">
          <select value={form.workstation_id} onChange={(e) => setForm({ ...form, workstation_id: e.target.value })}>
            <option value="">No desk</option>
            {boot?.stations.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.room_name}</option>)}
          </select>
        </Field>
      </div>
      <p className="small faint">
        Serial is recorded from the device MAC ({device.mac || "unknown"}); specs and OS come from the agent report.
      </p>
      {error && <p className="small" style={{ color: "var(--red)" }}>{error}</p>}
    </Modal>
  );
}

function DeviceModal({ id, onClose }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!id) return;
    setData(null);
    api(`/devices/${id}/history`).then(setData).catch((e) => toast(e.message, "error"));
  }, [id]);

  if (!id) return null;

  const metrics = data?.metrics || [];
  const maxCpu = Math.max(100, ...metrics.map((m) => m.cpu));

  return (
    <Modal open onClose={onClose} title={data?.device?.hostname || "Device"} subtitle={data?.device?.os} width={680}>
      {!data ? (
        <Loading label="Loading telemetry" />
      ) : (
        <>
          <SectionTitle>Telemetry · last {metrics.length} check-ins</SectionTitle>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 92, padding: "10px 0 4px", borderBottom: "1px solid var(--line)" }}>
            {metrics.map((m) => (
              <span
                key={m.id}
                title={`${new Date(parseUTC(m.checked_in_at)).toLocaleTimeString()} · CPU ${m.cpu}% · MEM ${m.mem}%`}
                style={{
                  flex: 1,
                  height: `${(m.cpu / maxCpu) * 100}%`,
                  minHeight: 2,
                  background: m.cpu >= 90 ? "var(--red)" : m.cpu >= 75 ? "var(--amber)" : "var(--accent)",
                  borderRadius: "2px 2px 0 0",
                  opacity: 0.85,
                }}
              />
            ))}
          </div>
          <div className="legend" style={{ marginBottom: 16 }}>
            <span><i style={{ background: "var(--accent)" }} />CPU normal</span>
            <span><i style={{ background: "var(--amber)" }} />Elevated</span>
            <span><i style={{ background: "var(--red)" }} />Critical</span>
          </div>

          <dl className="detail-grid">
            <dt>Asset</dt><dd className="mono">{data.device.asset_id ? `#${data.device.asset_id}` : "—"}</dd>
            <dt>Device UID</dt><dd className="mono">{data.device.device_uid}</dd>
            <dt>Location</dt><dd>{data.device.location || "—"}</dd>
            <dt>Last check-in</dt><dd>{timeAgo(data.device.last_seen_at)}</dd>
            <dt>Latest</dt>
            <dd>
              {metrics.length
                ? `CPU ${Math.round(metrics.at(-1).cpu)}% · MEM ${Math.round(metrics.at(-1).mem)}% · ${metrics.at(-1).disk_free} GB free`
                : "No telemetry yet"}
            </dd>
          </dl>

          {data.alerts.length > 0 && (
            <>
              <SectionTitle>Alert history</SectionTitle>
              {data.alerts.map((a) => (
                <div className="alert-row" key={a.id}>
                  <i className={`alert-dot ${a.severity}`} />
                  <div style={{ flex: 1 }}>
                    <p>{a.message}</p>
                    <small>{timeAgo(a.created_at)} · {a.resolved_at ? "resolved" : "open"}</small>
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
