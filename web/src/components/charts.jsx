import { useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

function Tooltip({ tip }) {
  if (!tip) return null;
  const width = 232;
  const left = clamp(tip.x + 16, 8, window.innerWidth - width - 12);
  const top = tip.above ? tip.y - 8 : clamp(tip.y + 18, 8, window.innerHeight - 140);
  return createPortal(
    <div className={`hover-tip ${tip.above ? "is-above" : ""}`} style={{ left, top, width }} role="status">
      <strong className="hover-tip-title">{tip.title}</strong>
      <span className="hover-tip-value">{tip.value}</span>
      {tip.parts.map((p) => (
        <span className="hover-tip-line" key={p.label}>
          <i style={{ background: p.color }} />
          <span>{p.label}</span>
          <b>{p.value}</b>
        </span>
      ))}
      {tip.note && <span className="hover-tip-note">{tip.note}</span>}
    </div>,
    document.body,
  );
}

/**
 * rows: [{ key, label, value, to, note, color, parts: [{ label, value, color }] }]
 * The whole row is the hit target: hovering reports the exact numbers, and rows
 * with `to` navigate on click, kept, or entered with the keyboard.
 */
export function BarChart({ rows, unit = "", labelWidth = 120 }) {
  const [tip, setTip] = useState(null);
  const max = Math.max(1, ...rows.map((r) => Number(r.value) || 0));

  const show = (e, row) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const above = window.innerHeight - rect.bottom < 170;
    setTip({
      title: row.label,
      value: `${row.value}${unit}`,
      parts: (row.parts || []).map((p) => ({ ...p, value: `${p.value}${unit}` })),
      note: row.note,
      above,
      x: rect.right - 40,
      y: above ? rect.top : rect.bottom - 10,
    });
  };

  return (
    <div className="chart" onMouseLeave={() => setTip(null)}>
      {rows.map((row) => {
        const linked = Boolean(row.to);
        const Tag = linked ? Link : "div";
        const parts = row.parts?.length
          ? row.parts
          : [{ value: row.value, color: row.color || "linear-gradient(90deg,var(--accent-dim),var(--accent))" }];
        return (
          <Tag
            key={row.key ?? row.label}
            to={row.to}
            className={`chart-row ${linked ? "chart-row-link" : ""}`}
            style={{ gridTemplateColumns: linked ? `${labelWidth}px 1fr 46px 11px` : `${labelWidth}px 1fr 46px` }}
            tabIndex={linked ? undefined : 0}
            role={linked ? undefined : "button"}
            onMouseEnter={(e) => show(e, row)}
            onFocus={(e) => show(e, row)}
            onBlur={() => setTip(null)}
            aria-label={`${row.label}: ${row.value}${unit}${linked ? " — open" : ""}`}
          >
            <span className="chart-label">{row.label}</span>
            <span className="track">
              {parts.map((p, i) => (
                <i
                  key={i}
                  style={{
                    width: `${(Number(p.value) / max) * 100}%`,
                    background: p.color,
                  }}
                />
              ))}
            </span>
            <span className="chart-value">
              {row.value}
              {unit}
            </span>
            {linked && <span className="chart-go" aria-hidden="true">›</span>}
          </Tag>
        );
      })}
      <Tooltip tip={tip} />
    </div>
  );
}

export function ChartsLegend({ items }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label}>
          <i style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}
