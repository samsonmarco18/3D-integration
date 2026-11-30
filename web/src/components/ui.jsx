import { useEffect } from "react";
import { Link } from "react-router-dom";

export const HEALTH = {
  ok: { label: "Healthy", tone: "ok" },
  warning: { label: "Warning", tone: "warn" },
  critical: { label: "Critical", tone: "bad" },
  offline: { label: "Offline", tone: "muted" },
  pending: { label: "Pending", tone: "info" },
};

const STATUS_TONE = {
  assigned: "ok",
  in_stock: "info",
  repair: "warn",
  retired: "muted",
  open: "info",
  in_progress: "warn",
  waiting: "muted",
  resolved: "ok",
  closed: "muted",
  critical: "bad",
  high: "warn",
  medium: "info",
  low: "muted",
  active: "ok",
  onboarding: "info",
  offboarding: "warn",
  complete: "ok",
  done: "ok",
  todo: "muted",
  approved: "ok",
  rejected: "bad",
};

export const label = (s) =>
  String(s || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

export function Pill({ tone = "muted", children, dot = false }) {
  return (
    <span className={`pill pill-${tone}`}>
      {dot && <i className="pill-dot" />}
      {children}
    </span>
  );
}

export function StatusPill({ value }) {
  return <Pill tone={STATUS_TONE[value] || "muted"}>{label(value)}</Pill>;
}

export function HealthPill({ value }) {
  if (!value) return <Pill tone="muted">Not monitored</Pill>;
  const h = HEALTH[value] || HEALTH.pending;
  return (
    <Pill tone={h.tone} dot>
      {h.label}
    </Pill>
  );
}

export function Card({ title, subtitle, action, children, className = "", bodyClass = "" }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          <div>
            {title && <h2 className="card-title">{title}</h2>}
            {subtitle && <p className="card-sub">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={`card-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Kpi({ label: l, value, note, tone = "", to }) {
  const inner = (
    <>
      <span className="kpi-label">{l}</span>
      <strong className="kpi-value">{value}</strong>
      {note && <span className="kpi-note">{note}</span>}
      {to && <span className="kpi-go" aria-hidden="true">↗</span>}
    </>
  );
  const cls = `kpi ${tone ? "kpi-" + tone : ""} ${to ? "kpi-link" : ""}`;
  if (!to) return <div className={cls}>{inner}</div>;
  return (
    <Link className={cls} to={to} title={`Open ${l.toLowerCase()}`}>
      {inner}
    </Link>
  );
}

export function Bar({ value, tone = "accent", label }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <span className={`bar bar-${tone}`} title={label ? `${label}: ${Math.round(v)}%` : undefined}>
      <span style={{ width: `${v}%` }} />
    </span>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, width = 560 }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: width }} role="dialog" aria-modal="true">
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Field({ label: l, children, hint }) {
  return (
    <label className="field">
      <span>{l}</span>
      {children}
      {hint && <em>{hint}</em>}
    </label>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Loading({ label: l = "Loading" }) {
  return (
    <div className="loading">
      <span className="spinner" />
      {l}…
    </div>
  );
}

export function SectionTitle({ children, action }) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      {action}
    </div>
  );
}
