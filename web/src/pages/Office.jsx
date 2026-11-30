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

  // Esc aborts a pending placement, same as right-clicking the stage
  useEffect(() => {
    if (!pending) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") cancelRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending]);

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

  return (
    <div className="office">
      <aside className="office-panel">
        <Card
          title="Unplaced inventory"
          subtitle={data ? `${unplaced.length} not on the plan` : "Loading…"}
          bodyClass="flush"
        >
          <div className="unplaced-list">
            {it && data && unplaced.length > 0 && (
              <p className="unplaced-hint">Drag a card onto the scene, or click it and then click the floor.</p>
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
                }}
                onClick={() => (it ? startPlacing(a) : handleSelectAsset(a))}
                title={it ? "Drag onto the floor (or click, then click the floor)" : a.name}
              >
                {it && <span className="drag-grip" aria-hidden="true" />}
                <span className="unplaced-text">
                  <strong>{a.name}</strong>
                  <small>{a.category}</small>
                </span>
                <span className="tag">{a.asset_tag}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Legend" subtitle="Status colours on the plan">
          <div className="legend-grid">
            {LEGEND.map((l) => (
              <span className="legend-chip" key={l.label}>
                <i style={{ background: l.color }} />
                {l.label}
              </span>
            ))}
            <span className="legend-chip"><i style={{ background: "#3a4757" }} />Desk</span>
            <span className="legend-chip"><i style={{ background: "#263341" }} />Storage</span>
          </div>
        </Card>
      </aside>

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
        <div className="stage-hint">
          {loadError
            ? `3D environment failed: ${loadError}`
            : pending
              ? `Place ${pending.asset_tag} — click the floor (Esc to cancel)`
              : !packLoaded
                ? "Loading low-poly models…"
                : it
                  ? "Drag an asset from the left, or click equipment to inspect"
                  : "Click a desk or device to inspect it"}
        </div>
        {data && (
          <div className="stage-overlay">
            <span><i style={{ background: "var(--accent)" }} />{placed.length} placed</span>
            <span><i style={{ background: "var(--green)" }} />{occupied}/{stations.length} desks occupied</span>
            <span><i style={{ background: "var(--red)" }} />{issues.length} with issues</span>
            <span>Drag to orbit · scroll to zoom</span>
          </div>
        )}
        {data && (
          <div className="stage-tools">
            <button type="button" className="stage-reset" onClick={() => sceneRef.current?.resetView()}>
              Reset view
            </button>
          </div>
        )}
      </div>

      <aside className="office-panel">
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
    </div>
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
