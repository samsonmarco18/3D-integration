import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import QRCode from "qrcode";
import { api, toast, timeAgo, formatDate } from "../api.js";
import {
  Card, StatusPill, Pill, Modal, Field, Loading, Empty, HealthPill, SectionTitle,
} from "../components/ui.jsx";

const CONDITIONS = ["excellent", "good", "fair", "poor"];

export default function Inventory() {
  const [assets, setAssets] = useState([]);
  const [boot, setBoot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [params] = useSearchParams();
  const [filters, setFilters] = useState(() => ({
    search: params.get("search") || "",
    status: params.get("status") || "",
    category: params.get("category") || "",
    condition: params.get("condition") || "",
  }));
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
    api(`/assets?${qs}`).then((d) => setAssets(d.assets)).finally(() => setLoading(false));
  };

  useEffect(() => {
    api("/bootstrap").then(setBoot);
  }, []);

  useEffect(() => {
    const id = setTimeout(load, 180);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const categories = boot?.categories || [];
  const summary = useMemo(() => {
    const c = { assigned: 0, in_stock: 0, repair: 0 };
    assets.forEach((a) => (c[a.status] = (c[a.status] || 0) + 1));
    return c;
  }, [assets]);

  return (
    <div className="page">
      <div className="kpi-grid">
        <KpiMini label="Matching assets" value={assets.length} />
        <KpiMini label="Assigned" value={summary.assigned || 0} tone="ok" />
        <KpiMini label="Available" value={summary.in_stock || 0} />
        <KpiMini label="In repair" value={summary.repair || 0} tone="warn" />
      </div>

      <Card
        title="Asset register"
        subtitle="Search by tag, model, serial or holder. Select a row for the full record."
        action={
          <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
            + Register asset
          </button>
        }
      >
        <div className="toolbar" style={{ marginBottom: 14 }}>
          <input
            type="search"
            placeholder="Search assets…"
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          />
          <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">Any status</option>
            <option value="assigned">Assigned</option>
            <option value="in_stock">In stock</option>
            <option value="repair">Repair</option>
            <option value="retired">Retired</option>
          </select>
          <select value={filters.condition} onChange={(e) => setFilters({ ...filters, condition: e.target.value })}>
            <option value="">Any condition</option>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <span className="spacer" />
          <span className="small faint">{loading ? "Refreshing…" : `${assets.length} rows`}</span>
        </div>

        {loading && assets.length === 0 ? (
          <Loading label="Loading inventory" />
        ) : assets.length === 0 ? (
          <Empty title="No assets match">Try clearing filters or register a new asset.</Empty>
        ) : (
          <div className="table-wrap" style={{ maxHeight: "58vh" }}>
            <table>
              <thead>
                <tr>
                  <th>Tag</th>
                  <th>Asset</th>
                  <th>Category</th>
                  <th>Serial</th>
                  <th>Condition</th>
                  <th>Status</th>
                  <th>Holder</th>
                  <th>Location</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id} className="clickable" onClick={() => setSelected(a.id)}>
                    <td className="mono">{a.asset_tag}</td>
                    <td>
                      <span className="cell-strong">{a.name}</span>
                      <span className="cell-sub">{a.brand} {a.model}</span>
                    </td>
                    <td className="muted small">{a.category}</td>
                    <td className="mono">{a.serial || "—"}</td>
                    <td><StatusPill value={a.condition} /></td>
                    <td><StatusPill value={a.status} /></td>
                    <td className="small">{a.user_name || <span className="faint">—</span>}</td>
                    <td className="small muted">{a.room_name || a.workstation_name || <span className="faint">In storage</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && <AssetDrawer id={selected} boot={boot} onClose={() => setSelected(null)} onChanged={() => { load(); }} />}
      <RegisterModal open={creating} boot={boot} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); load(); }} />
    </div>
  );
}

function KpiMini({ label, value, tone }) {
  return (
    <div className={`kpi ${tone ? "kpi-" + tone : ""}`} style={{ padding: "12px 14px" }}>
      <span className="kpi-label">{label}</span>
      <strong className="kpi-value" style={{ fontSize: 22 }}>{value}</strong>
    </div>
  );
}

function AssetDrawer({ id, boot, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [qr, setQr] = useState("");
  const [assignOpen, setAssignOpen] = useState(false);
  const [assign, setAssign] = useState({ user_id: "", workstation_id: "" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api(`/assets/${id}`).then(setData);

  useEffect(() => {
    load();
  }, [id]);

  useEffect(() => {
    if (!data) return;
    QRCode.toDataURL(
      JSON.stringify({ tag: data.asset.asset_tag, id: data.asset.id, name: data.asset.name }),
      { margin: 1, width: 180, color: { dark: "#0a0e13", light: "#ffffff" } }
    ).then(setQr).catch(() => {});
  }, [data]);

  async function act(fn, message) {
    setBusy(true);
    try {
      await fn();
      toast(message, "ok");
      await load();
      onChanged?.();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <>
        <div className="drawer-scrim" onClick={onClose} />
        <aside className="drawer">
          <div className="drawer-head"><h2>Loading…</h2></div>
        </aside>
      </>
    );
  }

  const { asset, device, events, tickets } = data;

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer">
        <div className="drawer-head">
          <div>
            <h2>{asset.name}</h2>
            <p>{asset.asset_tag} · {asset.category}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="drawer-body">
          <div className="row">
            <StatusPill value={asset.status} />
            <StatusPill value={asset.condition} />
            {device ? <HealthPill value={device.health} /> : <Pill tone="muted">Not monitored</Pill>}
          </div>

          <div className="qr-box">
            {qr ? <img src={qr} alt={`QR label for ${asset.asset_tag}`} /> : <div style={{ width: 92, height: 92 }} />}
            <div>
              <strong style={{ fontSize: 12.5 }}>Asset label</strong>
              <p className="small muted" style={{ marginTop: 4 }}>
                Print for the device. Scanning resolves to <span className="mono">{asset.asset_tag}</span>.
              </p>
            </div>
          </div>

          <dl className="detail-grid">
            <dt>Brand / model</dt><dd>{asset.brand} {asset.model}</dd>
            <dt>Serial</dt><dd className="mono">{asset.serial || "—"}</dd>
            <dt>Specs</dt><dd>{asset.specs || "—"}</dd>
            <dt>Operating system</dt><dd>{asset.os || "—"}</dd>
            <dt>Holder</dt><dd>{asset.user_name || "Unassigned"}</dd>
            <dt>Location</dt><dd>{asset.workstation_name || asset.room_name || "Not placed on the plan"}</dd>
            <dt>Purchased</dt><dd>{formatDate(asset.purchase_date)}</dd>
            <dt>Warranty</dt><dd>{formatDate(asset.warranty_until)}</dd>
            {device && (
              <>
                <dt>Device agent</dt><dd>{device.hostname} · {device.os}</dd>
                <dt>Last check-in</dt><dd>{timeAgo(device.last_seen_at)}</dd>
              </>
            )}
          </dl>

          <div>
            <SectionTitle>Actions</SectionTitle>
            <div className="row">
              <button className="btn btn-sm" onClick={() => { setAssign({ user_id: asset.user_id || "", workstation_id: asset.workstation_id || "" }); setAssignOpen(true); }}>
                {asset.user_id ? "Reassign" : "Assign"}
              </button>
              {asset.user_id && (
                <button className="btn btn-sm" disabled={busy} onClick={() => act(() => api(`/assets/${asset.id}/return`, { method: "POST" }), "Returned to stock")}>
                  Return to stock
                </button>
              )}
              <button className="btn btn-sm" disabled={busy} onClick={() => act(() => api(`/assets/${asset.id}`, { method: "PATCH", body: { condition: asset.condition === "good" ? "fair" : "good" } }), "Condition updated")}>
                Toggle condition
              </button>
              <Link className="btn btn-sm" to={`/office?asset=${asset.id}`}>Locate on 3D plan</Link>
            </div>
          </div>

          {tickets.length > 0 && (
            <div>
              <SectionTitle>Linked tickets</SectionTitle>
              {tickets.map((t) => (
                <div className="spread" key={t.id} style={{ padding: "6px 0", borderBottom: "1px solid var(--line-soft)" }}>
                  <span className="small"><span className="mono">{t.ref}</span> {t.subject}</span>
                  <StatusPill value={t.status} />
                </div>
              ))}
            </div>
          )}

          <div>
            <SectionTitle>History</SectionTitle>
            <div className="timeline">
              {events.map((e) => (
                <div className="timeline-item" key={e.id}>
                  <p>{e.detail}</p>
                  <small>{e.actor_name || "System"} · {timeAgo(e.created_at)}</small>
                </div>
              ))}
            </div>
            <div className="reply">
              <textarea
                placeholder="Add an internal note to this asset's history…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className="btn btn-sm"
                disabled={!note.trim() || busy}
                onClick={() => act(async () => {
                  await api(`/assets/${asset.id}/note`, { method: "POST", body: { detail: note.trim() } });
                  setNote("");
                }, "Note added")}
              >
                Add note
              </button>
            </div>
          </div>
        </div>
      </aside>

      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign asset"
        subtitle={`${asset.asset_tag} · ${asset.name}`}
        footer={
          <>
            <button className="btn" onClick={() => setAssignOpen(false)}>Cancel</button>
            <button
              className="btn btn-primary"
              disabled={!assign.user_id || busy}
              onClick={async () => {
                await act(
                  () => api(`/assets/${asset.id}/assign`, { method: "POST", body: { user_id: Number(assign.user_id), workstation_id: assign.workstation_id ? Number(assign.workstation_id) : null } }),
                  "Asset assigned"
                );
                setAssignOpen(false);
              }}
            >
              Assign
            </button>
          </>
        }
      >
        <Field label="Assign to">
          <select value={assign.user_id} onChange={(e) => setAssign({ ...assign, user_id: e.target.value })}>
            <option value="">Select employee…</option>
            {boot?.users.filter((u) => u.role !== "admin" || true).map((u) => (
              <option key={u.id} value={u.id}>{u.name} — {u.department}</option>
            ))}
          </select>
        </Field>
        <Field label="Workstation" hint="Optional — ties the asset to a desk on the 3D plan.">
          <select value={assign.workstation_id} onChange={(e) => setAssign({ ...assign, workstation_id: e.target.value })}>
            <option value="">No desk</option>
            {boot?.stations.map((s) => (
              <option key={s.id} value={s.id}>{s.code} — {s.room_name}</option>
            ))}
          </select>
        </Field>
      </Modal>
    </>
  );
}

function RegisterModal({ open, boot, onClose, onCreated }) {
  const [form, setForm] = useState({
    name: "", category: "Laptop", brand: "", model: "", serial: "", specs: "", os: "",
    condition: "good", user_id: "", workstation_id: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) setError("");
  }, [open]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api("/assets", {
        method: "POST",
        body: {
          ...form,
          user_id: form.user_id ? Number(form.user_id) : null,
          workstation_id: form.workstation_id ? Number(form.workstation_id) : null,
        },
      });
      toast("Asset registered", "ok");
      setForm({ name: "", category: "Laptop", brand: "", model: "", serial: "", specs: "", os: "", condition: "good", user_id: "", workstation_id: "" });
      onCreated();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register asset"
      subtitle="A unique asset tag is generated automatically."
      width={620}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !form.name} onClick={submit}>
            {busy ? "Saving…" : "Register"}
          </button>
        </>
      }
    >
      <div className="form-row">
        <Field label="Asset name">
          <input value={form.name} onChange={set("name")} placeholder="Design workstation" />
        </Field>
        <Field label="Category">
          <select value={form.category} onChange={set("category")}>
            {["Laptop", "Desktop", "Monitor", "Peripheral", "Printer", "Server", "Network", "Tablet"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Brand"><input value={form.brand} onChange={set("brand")} /></Field>
        <Field label="Model"><input value={form.model} onChange={set("model")} /></Field>
      </div>
      <div className="form-row">
        <Field label="Serial number"><input value={form.serial} onChange={set("serial")} /></Field>
        <Field label="Condition">
          <select value={form.condition} onChange={set("condition")}>
            {CONDITIONS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Specs"><input value={form.specs} onChange={set("specs")} placeholder="i7 · 16GB · 512GB" /></Field>
        <Field label="Operating system"><input value={form.os} onChange={set("os")} /></Field>
      </div>
      <div className="form-row">
        <Field label="Assign to (optional)">
          <select value={form.user_id} onChange={set("user_id")}>
            <option value="">Unassigned</option>
            {boot?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Workstation (optional)">
          <select value={form.workstation_id} onChange={set("workstation_id")}>
            <option value="">No desk</option>
            {boot?.stations.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.room_name}</option>)}
          </select>
        </Field>
      </div>
      {error && <p style={{ color: "var(--red)" }} className="small">{error}</p>}
    </Modal>
  );
}
