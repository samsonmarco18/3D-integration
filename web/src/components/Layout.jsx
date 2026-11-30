import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth, isIT } from "../auth.jsx";
import { api } from "../api.js";

const NAV = [
  { to: "/", label: "Dashboard", badge: "grid" },
  { to: "/office", label: "3D Office", badge: "cube" },
  { to: "/inventory", label: "Inventory", itOnly: true },
  { to: "/devices", label: "Devices", itOnly: true, badge: "pending" },
  { to: "/tickets", label: "Support Tickets", badge: "tickets" },
  { to: "/workflows", label: "Workflows", itOnly: true },
  { to: "/reports", label: "Reports", itOnly: true },
];

const TITLES = {
  "/": ["Overview", "Live state of the estate"],
  "/office": ["3D Office", "Interactive floor plan and asset map"],
  "/inventory": ["Inventory", "Registered assets, assignments and history"],
  "/devices": ["Devices", "Registration requests, health and alerts"],
  "/tickets": ["Support Tickets", "Requests, assignment and resolution"],
  "/workflows": ["Workflows", "Onboarding and offboarding checklists"],
  "/reports": ["Reports", "Inventory accuracy, availability and ticket KPIs"],
};

function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const onToast = (e) => {
      const id = Math.random().toString(36).slice(2);
      setItems((s) => [...s, { id, ...e.detail }]);
      setTimeout(() => setItems((s) => s.filter((i) => i.id !== id)), 4200);
    };
    window.addEventListener("meridian:toast", onToast);
    return () => window.removeEventListener("meridian:toast", onToast);
  }, []);
  return (
    <div className="toaster">
      {items.map((i) => (
        <div key={i.id} className={`toast toast-${i.tone}`}>
          {i.message}
        </div>
      ))}
    </div>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [counts, setCounts] = useState({ pending: 0, tickets: 0, alerts: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [title, subtitle] = TITLES[location.pathname] || ["Meridian IT Ops", ""];
  const it = isIT(user);
  const isOffice = location.pathname === "/office";

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    let alive = true;
    api("/dashboard")
      .then((d) => {
        if (!alive) return;
        setCounts({
          pending: d.devices?.pending || 0,
          alerts: d.alerts?.length || 0,
          tickets: (d.tickets?.open || 0) + (d.tickets?.in_progress || 0),
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  return (
    <div className={`shell${menuOpen ? " menu-open" : ""}${isOffice ? " office-layout" : ""}`}>
      {menuOpen && <button className="sidebar-scrim" type="button" aria-label="Close navigation menu" onClick={() => setMenuOpen(false)} />}
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <strong>MERIDIAN</strong>
            <small>IT Operations</small>
          </div>
        </div>

        <nav>
          {NAV.filter((n) => !n.itOnly || it).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === "/"}
              className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
            >
              <span>{n.label}</span>
              {n.badge === "pending" && counts.pending > 0 && (
                <b className="nav-badge warn">{counts.pending}</b>
              )}
              {n.badge === "tickets" && counts.tickets > 0 && (
                <b className="nav-badge">{counts.tickets}</b>
              )}
              {n.badge === "grid" && counts.alerts > 0 && (
                <b className="nav-badge bad">{counts.alerts}</b>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="who">
            <span className="avatar">{user.name.split(" ").map((p) => p[0]).join("")}</span>
            <div>
              <strong>{user.name}</strong>
              <small>{it ? (user.role === "admin" ? "Administrator" : "IT Staff") : user.department}</small>
            </div>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="Menu">
            ☰
          </button>
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="topbar-right">
            <span className={`env-pill ${it ? "it" : ""}`}>{it ? "IT Department" : "Employee portal"}</span>
            <span className="topbar-date">
              {new Date().toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short" })}
            </span>
          </div>
        </header>

        <Outlet />
      </main>
      <Toaster />
    </div>
  );
}
