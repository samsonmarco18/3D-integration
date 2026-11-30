import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, toast } from "../api.js";
import { createOfficeScene } from "../office/scene.js";
import { loadOfficeModels } from "../office/models.js";
import { Card, Pill, HealthPill, StatusPill, Empty, Loading } from "../components/ui.jsx";
import { useAuth, isIT } from "../auth.jsx";

const LEGEND = [
  { color: "#2dd4a7", label: "Healthy" },
  { color: "#f5a524", label: "Warning" },
  { color: "#f05252", label: "Critical" },
  { color: "#64748b", label: "Offline" },
  { color: "#4cc9f0", label: "Not monitored" },
];

export default function Office() {
  const stageRef = useRef(null);
  const sceneRef = useRef(null);
  const placeRef = useRef(null);
  const cancelRef = useRef(null);

  const [data, setData] = useState(null);
  const [selection, setSelection] = useState(null);
  const [pending, setPending] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [packLoaded, setPackLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [drawer, setDrawer] = useState(null);
  const [params] = useSearchParams();
  const { user } = useAuth();
  const it = isIT(user);

  const load = useCallback(async () => {
    const d = await api("/office");
    setData(d);
    sceneRef.current?.build(d);
    return d;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let scene = null;

    (async () => {
      try {
        // furniture and props come from the low-poly GLB pack
        const models = await loadOfficeModels();
        if (cancelled || !stageRef.current) return;

        scene = createOfficeScene({
          container: stageRef.current,
          models,
          onSelect: (sel) => setSelection(sel),
          onDropAsset: (assetId, point) => placeRef.current?.(assetId, point),
          onRejectDrop: (message) => toast(message, "error"),
          onCancelPending: () => cancelRef.current?.(),
        });
        sceneRef.current = scene;
        setPackLoaded(true);

        const d = await load();
        const wanted = Number(params.get("asset"));
        if (wanted) {
          const asset = d.assets.find((a) => a.id === wanted);
          if (asset) handleSelectAsset(asset, scene);
        }
      } catch (err) {
        if (!cancelled) setLoadError(err.message || "Could not load the 3D environment");
      }
    })();

    return () => {
      cancelled = true;
      scene?.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.setSelected(selection);
  }, [selection]);

  // Esc aborts a pending placement, same as right-clicking the stage; with
  // nothing being placed it just closes the floating drawer
  useEffect(() => {
    if (!pending && !drawer) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (pending) cancelRef.current?.();
      else setDrawer(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, drawer]);

  function handleSelectAsset(asset, scene = sceneRef.current) {
    setSelection({ kind: "asset", asset, assetId: asset.id });
    if (asset.workstation_id) scene?.focus(asset.workstation_id);
    else if (asset.map_x != null) {
      // focus the loose asset by selecting its station-less position
      scene?.setSelected({ kind: "asset", assetId: asset.id });
    }
  }

  async function place(assetId, point) {
    setBusy(true);
    try {
      await api(`/assets/${assetId}/place`, { method: "POST", body: { x: point.x, z: point.z } });
      toast("Asset placed on the blueprint", "ok");
      // the scene mirror is driven from this state only; there is no second copy
      setPending(null);
      sceneRef.current?.setPending(null);
      const d = await load();
      const asset = d.assets.find((a) => a.id === assetId);
      if (asset) setSelection({ kind: "asset", asset, assetId: asset.id });
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }
  placeRef.current = place;

  async function returnAsset(assetId) {
    setBusy(true);
    try {
      await api(`/assets/${assetId}/return`, { method: "POST" });
      toast("Returned to stock — unassigned from its holder", "ok");
      setSelection(null);
      await load();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  function startPlacing(asset) {
    setPending(asset);
    sceneRef.current?.setPending(asset);
    // On touch screens native HTML drag-and-drop is unavailable. Switching to
    // click-to-place also needs to reveal the floor so the next tap can land.
    setDrawer(null);
  }

  function cancelPlacing() {
    setPending(null);
    sceneRef.current?.setPending(null);
  }
  cancelRef.current = cancelPlacing;

  // the stage element must always be mounted — the WebGL canvas is attached to it
  const stations = data?.stations || [];
  const allAssets = data?.assets || [];
  const unplaced = allAssets.filter((a) => !a.workstation_id && a.map_x == null);
  const placed = allAssets.filter((a) => a.workstation_id || a.map_x != null);
  const occupied = stations.filter((s) => allAssets.some((a) => a.workstation_id === s.id)).length;
  const issues = placed.filter((a) => a.health === "warning" || a.health === "critical" || a.health === "offline");
  const occupancy = stations.length ? Math.round((occupied / stations.length) * 100) : 0;

  const tools = [
    { id: "inventory", label: "Inventory", icon: <IconBox />, badge: unplaced.length },
    { id: "legend", label: "Legend", icon: <IconLegend /> },
    { id: "overview", label: "Overview", icon: <IconStats /> },
    { id: "settings", label: "Settings", icon: <IconGear /> },
  ];

  const status = loadError
    ? { text: `3D environment failed: ${loadError}`, error: true }
    : pending
      ? { text: `Place ${pending.asset_tag} — click the floor (Esc to cancel)` }
      : !packLoaded
        ? { text: "Loading low-poly models…" }
        : null;

  return (
    <div className="office">
      <div
        className={`office-stage${pending ? " placing" : ""}${dragOver ? " drag-target" : ""}`}
        ref={stageRef}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDragOver(true);
          sceneRef.current?.previewDrop(e.clientX, e.clientY);
        }}
        onDragLeave={() => {
          setDragOver(false);
          sceneRef.current?.clearPreview();
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const assetId = Number(e.dataTransfer.getData("text/plain"));
          if (!assetId) return;
          if (sceneRef.current?.dropAt(assetId, e.clientX, e.clientY) === "outside") {
            toast("Drop assets inside the floor plan", "error");
          }
        }}
      >
        <nav className="office-toolbar" aria-label="Office tools">
          {tools.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`office-tool${drawer === t.id ? " is-active" : ""}`}
              aria-pressed={drawer === t.id}
              title={t.label}
              onClick={() => setDrawer((cur) => (cur === t.id ? null : t.id))}
            >
              <span className="office-tool-icon">{t.icon}</span>
              <span className="office-tool-label">{t.label}</span>
              {t.badge > 0 && <span className="office-tool-badge">{t.badge}</span>}
            </button>
          ))}
        </nav>

        {status && (
          <div className={`stage-hint${status.error ? " is-error" : ""}`}>{status.text}</div>
        )}

        {data && (
          <div className="stage-tools">
            <button type="button" className="stage-reset" onClick={() => sceneRef.current?.resetView()}>
              Reset view
            </button>
          </div>
        )}

        {!selection && (
          <div className="stage-select-hint">
            {pending
              ? "Click the floor to place — Esc to cancel"
              : it
                ? "Drag an asset from inventory onto the floor, or click equipment to inspect"
                : "Click a desk or device to inspect it"}
          </div>
        )}
      </div>

      {drawer === "inventory" && (
        <Drawer
          title="Inventory"
          subtitle={data ? `${unplaced.length} asset${unplaced.length === 1 ? "" : "s"} not on the plan` : "Loading…"}
          onClose={() => setDrawer(null)}
        >
          <div className="unplaced-list">
            {it && data && unplaced.length > 0 && (
              <p className="unplaced-hint">Drag a card onto the office, or click it and then click the floor.</p>
            )}
            {!data && <Loading label="Loading inventory" />}
            {data && !it && <p className="small faint">Only IT staff can move assets on the plan.</p>}
            {data && unplaced.length === 0 && <Empty title="Everything is mapped" />}
            {unplaced.slice(0, 40).map((a) => (
              <div
                key={a.id}
                className="unplaced-item"
                draggable={it}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", String(a.id));
                  e.dataTransfer.effectAllowed = "copy";
                  // Keep the drag gesture alive while exposing the stage as its
                  // drop target, especially on narrow screens.
                  setDrawer(null);
                }}
                onClick={() => (it ? startPlacing(a) : handleSelectAsset(a))}
                title={it ? "Drag onto the floor (or click, then click the floor)" : a.name}
              >
                {it && <AssetIcon category={a.category} />}
                <span className="unplaced-text">
                  <strong>{a.name}</strong>
                  <small>{a.category}</small>
                </span>
                <span className="tag">{a.asset_tag}</span>
              </div>
            ))}
          </div>
        </Drawer>
      )}

      {drawer === "legend" && (
        <Drawer title="Legend" subtitle="Status colours and object types" onClose={() => setDrawer(null)}>
          <div className="legend-grid">
            {LEGEND.map((l) => (
              <span className="legend-chip" key={l.label}>
                <i style={{ background: l.color }} />
                {l.label}
              </span>
            ))}
          </div>
          <h4 className="insp-h">Objects</h4>
          <div className="legend-grid">
            <span className="legend-chip"><i style={{ background: "#3a4757" }} />Desk</span>
            <span className="legend-chip"><i style={{ background: "#263341" }} />Storage</span>
            <span className="legend-chip"><i style={{ background: "rgba(76, 201, 240, 0.35)" }} />Partition</span>
            <span className="legend-chip"><i style={{ background: "#4cc9f0" }} />Selection</span>
          </div>
        </Drawer>
      )}

      {drawer === "overview" && (
        <Drawer title="Overview" subtitle="Live read-out of the floor plan" onClose={() => setDrawer(null)}>
          <div className="office-stats">
            <div className="office-stat">
              <span>Placed devices</span>
              <strong>{placed.length}</strong>
              <small>of {allAssets.length} tracked</small>
            </div>
            <div className="office-stat">
              <span>Desks occupied</span>
              <strong>{occupied}<em>/{stations.length}</em></strong>
              <small>{occupancy}% occupancy</small>
            </div>
            <div className="office-stat">
              <span>Unplaced assets</span>
              <strong>{unplaced.length}</strong>
              <small>waiting for a spot</small>
            </div>
            <div className={`office-stat${issues.length ? " is-warn" : ""}`}>
              <span>With issues</span>
              <strong>{issues.length}</strong>
              <small>warning · critical · offline</small>
            </div>
          </div>
          <h4 className="insp-h">Desk occupancy</h4>
          <div className="office-meter"><i style={{ width: `${occupancy}%` }} /></div>
          <p className="insp-note">{occupied} of {stations.length} desks hold at least one device.</p>
          <h4 className="insp-h">Needs attention</h4>
          {issues.length === 0 && <p className="insp-note">No health issues on the plan.</p>}
          {issues.slice(0, 6).map((a) => (
            <button
              key={a.id}
              type="button"
              className="office-issue"
              onClick={() => {
                setDrawer(null);
                handleSelectAsset(a);
              }}
            >
              <span>
                <strong>{a.name}</strong>
                <small>{a.asset_tag} · {a.room_name || a.category}</small>
              </span>
              <HealthPill value={a.health} />
            </button>
          ))}
        </Drawer>
      )}

      {drawer === "settings" && (
        <Drawer title="View settings" subtitle="Camera and interaction" onClose={() => setDrawer(null)}>
          <button
            type="button"
            className="office-action"
            onClick={() => sceneRef.current?.resetView()}
          >
            Reset camera to fit the plan
          </button>
          <h4 className="insp-h">Controls</h4>
          <ul className="office-controls">
            <li><span>Orbit the office</span><kbd>drag</kbd></li>
            <li><span>Zoom in / out</span><kbd>scroll</kbd></li>
            <li><span>Cancel placement</span><kbd>esc</kbd></li>
            <li><span>Deselect</span><kbd>click empty floor</kbd></li>
          </ul>
        </Drawer>
      )}

      {selection && (
        <aside className="office-drawer office-drawer-inspector" role="dialog" aria-label="Inspector">
          {data ? (
            <Inspector
              selection={selection}
              it={it}
              busy={busy}
              people={data.people}
              onSelectAsset={handleSelectAsset}
              onClose={() => setSelection(null)}
              onReturn={returnAsset}
            />
          ) : (
            <Card title="Inspector"><Loading label="Preparing scene" /></Card>
          )}
        </aside>
      )}
    </div>
  );
}

function Drawer({ title, subtitle, onClose, children }) {
  return (
    <section className="office-drawer" role="dialog" aria-label={title}>
      <header className="office-drawer-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
      </header>
      <div className="office-drawer-body">{children}</div>
    </section>
  );
}

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

function IconBox() {
  return (
    <svg {...iconProps}>
      <path d="M12 3 20 7v10l-8 4-8-4V7l8-4Z" />
      <path d="m4 7 8 4 8-4M12 11v10" />
    </svg>
  );
}

function IconLegend() {
  return (
    <svg {...iconProps}>
      <path d="M4 6h16M4 12h16M4 18h10" />
      <circle cx="18.5" cy="18" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconStats() {
  return (
    <svg {...iconProps}>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  );
}

function IconGear() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.2v2.1M12 18.7v2.1M4.8 7.9l1.8 1.1M17.4 15l1.8 1.1M4.8 16.1l1.8-1.1M17.4 9l1.8-1.1" />
    </svg>
  );
}

function AssetIcon({ category }) {
  const type = category?.toLowerCase();
  return (
    <svg className="asset-icon" {...iconProps}>
      {type === "laptop" ? (
        <><rect x="5" y="4" width="14" height="11" rx="1.5" /><path d="M3 19h18l-1.5-3H4.5L3 19Z" /></>
      ) : type === "monitor" ? (
        <><rect x="3.5" y="4" width="17" height="12" rx="1.5" /><path d="M12 16v4m-4 0h8" /></>
      ) : type === "tablet" || type === "phone" ? (
        <><rect x="6" y="2.5" width="12" height="19" rx="2" /><path d="M11 18.5h2" /></>
      ) : type === "desktop" ? (
        <><rect x="2.5" y="4" width="13" height="11" rx="1.5" /><path d="M9 15v4m-3 0h6" /><rect x="18" y="5" width="3.5" height="14" rx="1" /></>
      ) : (
        <><path d="m12 3 8 4v10l-8 4-8-4V7l8-4Z" /><path d="m4 7 8 4 8-4M12 11v10" /></>
      )}
    </svg>
  );
}

function Inspector({ selection, it, busy, people = [], onSelectAsset, onClose, onReturn }) {
  const assetId = selection?.kind === "asset" ? selection.assetId : null;
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!assetId) {
      setDetail(null);
      return undefined;
    }
    let live = true;
    setLoading(true);
    api(`/assets/${assetId}`)
      .then((d) => live && setDetail(d))
      .catch(() => live && setDetail(null))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [assetId]);

  if (!selection) {
    return (
      <Card title="Inspector" subtitle="Select a desk or a device">
        <p className="insp-help">
          Click a desk to see who sits there and everything assigned to them, or click a device for
          its full record, holder and service history.
        </p>
        {it && (
          <p className="insp-note">
            {busy ? "Saving…" : "IT staff can return equipment to stock straight from this panel."}
          </p>
        )}
      </Card>
    );
  }

  if (selection.kind === "station") {
    const { station, assets } = selection;
    if (!station) return null;
    const occupantId = assets.find((a) => a.user_id)?.user_id;
    const person = people.find((p) => p.id === occupantId) || null;
    const issues = assets.filter((a) => ["warning", "critical", "offline"].includes(a.health)).length;

    return (
      <Card
        title={person?.name || station.code}
        subtitle={person ? `${station.room_name} · ${station.code}` : `${station.room_name} · empty desk`}
        action={<button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>}
      >
        <div className="insp-person">
          <span className="insp-avatar" aria-hidden="true">{person ? person.name.slice(0, 1) : "–"}</span>
          <div>
            <div className="insp-person-name">{person ? person.name : "Unoccupied"}</div>
            <div className="insp-person-role">
              {person ? `${person.title || "—"} · ${person.department || "—"}` : station.name}
            </div>
            {person && <div className="insp-person-role">{person.status === "active" ? "Active staff" : person.status}</div>}
          </div>
        </div>

        <dl className="insp-facts">
          <div><dt>Desk</dt><dd>{station.code}</dd></div>
          <div><dt>Room</dt><dd>{station.room_name}</dd></div>
          <div><dt>Equipment</dt><dd>{assets.length} item{assets.length === 1 ? "" : "s"}</dd></div>
          <div><dt>Issues</dt><dd>{issues}</dd></div>
        </dl>

        <h4 className="insp-h">Assigned equipment</h4>
        {assets.length === 0 && <p className="insp-note">Nothing is assigned to this desk.</p>}
        {assets.map((a) => (
          <div className="insp-item" key={a.id}>
            <div className="insp-item-main">
              <strong>{a.name}</strong>
              <span className="insp-item-meta">
                {a.asset_tag} · {a.category}
              </span>
            </div>
            <div className="insp-item-side">
              <HealthPill value={a.health} />
              <button type="button" className="insp-link" onClick={() => onSelectAsset(a)}>Details</button>
            </div>
          </div>
        ))}
        {it && assets.length > 0 && (
          <p className="insp-note">
            Open Details and use Return to stock to unequip an item from {person ? person.name : "this desk"}.
          </p>
        )}
      </Card>
    );
  }

  const a = detail?.asset || selection.asset;
  if (!a) return null;
  const device = detail?.device;
  const events = detail?.events || [];
  const tickets = detail?.tickets || [];
  const diskFree = device?.metric ? device.metric.disk_free ?? device.metric.disk : null;

  return (
    <Card
      title={a.name}
      subtitle={`${a.asset_tag} · ${a.category}`}
      action={<button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>}
    >
      <div className="row" style={{ marginBottom: 10 }}>
        <StatusPill value={a.status} />
        <HealthPill value={a.health ?? device?.health} />
        <StatusPill value={a.condition} />
      </div>

      {loading && !detail && <p className="insp-note">Loading full record…</p>}

      <h4 className="insp-h">Holder</h4>
      <dl className="insp-facts">
        <div><dt>Person</dt><dd>{a.user_name || "Unassigned"}</dd></div>
        <div><dt>Email</dt><dd>{a.user_email || "—"}</dd></div>
        <div><dt>Desk</dt><dd>{a.workstation_code || a.workstation_name || (a.workstation_id ? `Station #${a.workstation_id}` : "—")}</dd></div>
        <div><dt>Room</dt><dd>{a.room_name || "—"}</dd></div>
      </dl>

      <h4 className="insp-h">Hardware</h4>
      <dl className="insp-facts">
        <div><dt>Brand</dt><dd>{a.brand || "—"}</dd></div>
        <div><dt>Model</dt><dd>{a.model || "—"}</dd></div>
        <div><dt>Serial</dt><dd className="mono">{a.serial || "—"}</dd></div>
        <div><dt>Specs</dt><dd>{a.specs || "—"}</dd></div>
        <div><dt>OS</dt><dd>{a.os || "—"}</dd></div>
        <div><dt>Purchased</dt><dd>{String(a.purchase_date || "—").slice(0, 10)}</dd></div>
        <div><dt>Warranty</dt><dd>{String(a.warranty_until || "—").slice(0, 10)}</dd></div>
      </dl>

      <h4 className="insp-h">Telemetry</h4>
      <dl className="insp-facts">
        <div><dt>Agent</dt><dd>{device ? device.hostname : "not monitored"}</dd></div>
        <div><dt>CPU</dt><dd>{device?.metric ? `${Math.round(device.metric.cpu)}%` : "—"}</dd></div>
        <div><dt>Memory</dt><dd>{device?.metric ? `${Math.round(device.metric.mem)}%` : "—"}</dd></div>
        <div><dt>Disk free</dt><dd>{diskFree != null ? `${Number(diskFree).toFixed(1)} GB` : "—"}</dd></div>
      </dl>

      {a.notes && (
        <>
          <h4 className="insp-h">Notes</h4>
          <p className="insp-text">{a.notes}</p>
        </>
      )}

      <h4 className="insp-h">Recent activity</h4>
      {events.length === 0 && <p className="insp-note">No asset events yet.</p>}
      {events.slice(0, 4).map((e) => (
        <div className="insp-event" key={e.id}>
          <span>{e.detail}</span>
          <time>{String(e.created_at).slice(0, 10)}</time>
        </div>
      ))}

      {tickets.length > 0 && (
        <>
          <h4 className="insp-h">Linked tickets</h4>
          {tickets.slice(0, 3).map((t) => (
            <div className="insp-event" key={t.id}>
              <span>{t.ref} · {t.subject}</span>
              <time>{t.status}</time>
            </div>
          ))}
        </>
      )}

      {it && (
        <div className="insp-actions">
          <button
            type="button"
            className="insp-action"
            disabled={busy || (!a.user_id && !a.workstation_id)}
            onClick={() => onReturn(a.id)}
          >
            Return to stock — unequip from holder
          </button>
        </div>
      )}
    </Card>
  );
}
