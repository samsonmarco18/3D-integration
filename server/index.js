/**
 * MERIDIAN ITOPS — HTTP API (Bun.serve + SQLite).
 * Session-cookie auth, role-based access control, JSON everywhere.
 */
import { join, resolve } from "node:path";
import { db, company } from "./db.js";
import { initPostgres, scheduleSync } from "./sync.js";

const PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 8787;
const HOST = process.env.HOST || "127.0.0.1";
const DIST = resolve(import.meta.dir, "..", "web", "dist");
const SESSION_TTL_HOURS = 12;
const secureCookie = process.env.NODE_ENV === "production" ? "; Secure" : "";

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
const fail = (message, status = 400) => json({ error: message }, status);

const parseTs = (s) => (s ? Date.parse(s.replace(" ", "T") + "Z") : 0);
const nowTs = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const plusMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString().slice(0, 19).replace("T", " ");
const daysFromNow = (d) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 19).replace("T", " ");

function readCookie(req, name) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function currentUser(req) {
  const sid = readCookie(req, "meridian_sid");
  if (!sid) return null;
  const row = db
    .query(
      `SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`
    )
    .get(sid);
  if (!row) return null;
  if (Date.parse(row.expires_at) < Date.now()) {
    db.query("DELETE FROM sessions WHERE id = ?").run(sid);
    return null;
  }
  const { password_hash, expires_at, ...user } = row;
  return user;
}

const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  department: u.department,
  title: u.title,
  status: u.status,
});

function deviceHealth(metric, lastSeen) {
  if (!lastSeen) return "pending";
  const age = (Date.now() - parseTs(lastSeen)) / 60_000;
  if (age > 15) return "offline";
  if (!metric) return "offline";
  if (metric.cpu >= 95 || metric.mem >= 95 || metric.disk_free < 5) return "critical";
  if (metric.cpu >= 85 || metric.mem >= 85 || metric.disk_free < 20) return "warning";
  return "ok";
}

const latestMetrics = () => {
  const rows = db
    .query(
      `SELECT m.* FROM metrics m
       JOIN (SELECT device_id, MAX(checked_in_at) ts FROM metrics GROUP BY device_id) t
         ON t.device_id = m.device_id AND t.ts = m.checked_in_at`
    )
    .all();
  return new Map(rows.map((r) => [r.device_id, r]));
};

function deviceRows({ status } = {}) {
  const metrics = latestMetrics();
  const rows = db
    .query(
      `SELECT d.*, a.asset_tag, a.name AS asset_name, a.category AS asset_category,
              u.name AS assigned_name, u.id AS assigned_id
       FROM devices d
       LEFT JOIN assets a ON a.id = d.asset_id
       LEFT JOIN users u ON u.id = a.user_id
       ${status ? "WHERE d.status = ?" : ""}
       ORDER BY d.requested_at DESC`
    )
    .all(...(status ? [status] : []));
  return rows.map((d) => {
    const m = metrics.get(d.id) || null;
    return {
      ...d,
      metric: m,
      health: deviceHealth(m, d.last_seen_at),
      open_alerts: db
        .query("SELECT COUNT(*) c FROM alerts WHERE device_id = ? AND resolved_at IS NULL")
        .get(d.id).c,
    };
  });
}

function nextAssetTag() {
  const rows = db.query("SELECT asset_tag FROM assets").all();
  const max = rows.reduce((acc, r) => {
    const n = Number(String(r.asset_tag).replace(/\D/g, ""));
    return Number.isFinite(n) ? Math.max(acc, n) : acc;
  }, 1000);
  return `AST-${String(max + 1).padStart(4, "0")}`;
}

/* ------------------------------------------------------------------ */
/* router                                                              */
/* ------------------------------------------------------------------ */

const routes = [];
const route = (method, path, roles, handler) => {
  const keys = [];
  const pattern = path.replace(/\/:([a-zA-Z_]+)/g, (_, k) => {
    keys.push(k);
    return "/([^/]+)";
  });
  routes.push({ method, re: new RegExp(`^${pattern}$`), keys, roles, handler });
};

function match(method, pathname) {
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = pathname.match(r.re);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
    return { route: r, params };
  }
  return null;
}

const itRoles = ["admin", "it"];

/* ------------------------------------------------------------------ */
/* auth                                                                */
/* ------------------------------------------------------------------ */

route("POST", "/api/auth/login", null, async ({ body }) => {
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const user = db.query("SELECT * FROM users WHERE email = ?").get(email);
  if (!user || !Bun.password.verifySync(password, user.password_hash)) {
    return fail("Incorrect email or password.", 401);
  }
  if (user.status !== "active") return fail("This account is not active.", 403);

  const sid = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  db.query("INSERT INTO sessions (id,user_id,created_at,expires_at) VALUES (?,?,?,?)").run(
    sid,
    user.id,
    nowTs(),
    plusMinutes(SESSION_TTL_HOURS * 60)
  );
  return json(
    { user: publicUser(user) },
    200,
    {
      "set-cookie": `meridian_sid=${sid}; Path=/; HttpOnly; SameSite=Lax${secureCookie}; Max-Age=${
        SESSION_TTL_HOURS * 3600
      }`,
    }
  );
});

route("POST", "/api/auth/logout", null, ({ req }) => {
  const sid = readCookie(req, "meridian_sid");
  if (sid) db.query("DELETE FROM sessions WHERE id = ?").run(sid);
  return json({ ok: true }, 200, { "set-cookie": `meridian_sid=; Path=/; Max-Age=0${secureCookie}` });
});

route("GET", "/api/auth/me", null, ({ user }) => (user ? json({ user }) : fail("Not authenticated", 401)));

/* ------------------------------------------------------------------ */
/* shared reference data                                               */
/* ------------------------------------------------------------------ */

route("GET", "/api/bootstrap", null, ({ user }) => {
  const stations = db
    .query(
      `SELECT w.*, r.name AS room_name FROM workstations w
       LEFT JOIN rooms r ON r.id = w.room_id ORDER BY w.id`
    )
    .all();
  return json({
    user,
    users: db
      .query("SELECT id,name,email,role,department,title,status FROM users ORDER BY name")
      .all(),
    stations,
    rooms: db.query("SELECT * FROM rooms ORDER BY id").all(),
    categories: db
      .query("SELECT DISTINCT category FROM assets ORDER BY category")
      .all()
      .map((r) => r.category),
    company: { name: company.name, itEmail: company.itEmail },
  });
});

/* ------------------------------------------------------------------ */
/* dashboard                                                           */
/* ------------------------------------------------------------------ */

route("GET", "/api/dashboard", ["admin", "it", "employee"], ({ user }) => {
  const ass = db.query("SELECT status, COUNT(*) c FROM assets GROUP BY status").all();
  const byStatus = Object.fromEntries(ass.map((r) => [r.status, r.c]));
  const totalAssets = ass.reduce((a, r) => a + r.c, 0);

  const devices = deviceRows({ status: "approved" });
  const pending = db.query("SELECT COUNT(*) c FROM devices WHERE status='pending'").get().c;

  const ticketCounts = Object.fromEntries(
    db
      .query("SELECT status, COUNT(*) c FROM tickets GROUP BY status")
      .all()
      .map((r) => [r.status, r.c])
  );
  const resolved = db
    .query("SELECT AVG((julianday(resolved_at) - julianday(created_at)) * 24) h FROM tickets WHERE resolved_at IS NOT NULL")
    .get().h;

  const base = {
    inventory: {
      total: totalAssets,
      assigned: byStatus.assigned || 0,
      in_stock: byStatus.in_stock || 0,
      repair: byStatus.repair || 0,
      retired: byStatus.retired || 0,
    },
    devices: {
      total: devices.length,
      online: devices.filter((d) => d.health === "ok" || d.health === "warning" || d.health === "critical").length,
      warning: devices.filter((d) => d.health === "warning").length,
      critical: devices.filter((d) => d.health === "critical").length,
      offline: devices.filter((d) => d.health === "offline").length,
      pending,
    },
    tickets: {
      open: ticketCounts.open || 0,
      in_progress: ticketCounts.in_progress || 0,
      waiting: ticketCounts.waiting || 0,
      resolved: (ticketCounts.resolved || 0) + (ticketCounts.closed || 0),
      avg_resolution_hours: resolved ? +resolved.toFixed(1) : 0,
    },
  };

  if (user.role === "employee") {
    return json({
      ...base,
      my_assets: db
        .query(
          `SELECT a.*, w.name AS workstation_name, r.name AS room_name
           FROM assets a
           LEFT JOIN workstations w ON w.id = a.workstation_id
           LEFT JOIN rooms r ON r.id = w.room_id
           WHERE a.user_id = ? ORDER BY a.category`
        )
        .all(user.id),
      my_tickets: db
        .query(
          `SELECT t.*, u.name AS assignee_name FROM tickets t
           LEFT JOIN users u ON u.id = t.assignee_id
           WHERE t.requester_id = ? ORDER BY t.created_at DESC`
        )
        .all(user.id),
    });
  }

  const m = latestMetrics();
  return json({
    ...base,
    alerts: db
      .query(
        `SELECT al.*, d.hostname, d.id AS device_id, a.asset_tag
         FROM alerts al JOIN devices d ON d.id = al.device_id
         LEFT JOIN assets a ON a.id = d.asset_id
         WHERE al.resolved_at IS NULL ORDER BY al.created_at DESC`
      )
      .all()
      .map((a) => ({ ...a, health: deviceHealth(m.get(a.device_id), a.created_at) })),
    ticket_queue: db
      .query(
        `SELECT t.*, u.name AS requester_name, x.name AS assignee_name
         FROM tickets t
         JOIN users u ON u.id = t.requester_id
         LEFT JOIN users x ON x.id = t.assignee_id
         WHERE t.status IN ('open','in_progress')
         ORDER BY CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                  t.created_at DESC
         LIMIT 8`
      )
      .all(),
    activity: db
      .query(
        `SELECT e.*, a.asset_tag, a.name AS asset_name, u.name AS actor_name
         FROM asset_events e JOIN assets a ON a.id = e.asset_id
         LEFT JOIN users u ON u.id = e.actor_id
         ORDER BY e.created_at DESC LIMIT 7`
      )
      .all(),
    workload: db
      .query(
        `SELECT u.name, u.id,
           SUM(CASE WHEN t.status IN ('open','in_progress','waiting') THEN 1 ELSE 0 END) open,
           SUM(CASE WHEN t.status IN ('resolved','closed') THEN 1 ELSE 0 END) done
         FROM users u LEFT JOIN tickets t ON t.assignee_id = u.id
         WHERE u.role IN ('it','admin') GROUP BY u.id ORDER BY open DESC`
      )
      .all(),
    pending_preview: deviceRows({ status: "pending" }).slice(0, 4),
  });
});

/* ------------------------------------------------------------------ */
/* inventory                                                           */
/* ------------------------------------------------------------------ */

route("GET", "/api/assets", ["admin", "it"], ({ url }) => {
  const search = (url.searchParams.get("search") || "").trim();
  const status = url.searchParams.get("status") || "";
  const category = url.searchParams.get("category") || "";
  const condition = url.searchParams.get("condition") || "";

  const where = [];
  const params = [];
  if (search) {
    where.push("(a.asset_tag LIKE ? OR a.name LIKE ? OR a.model LIKE ? OR a.serial LIKE ? OR u.name LIKE ?)");
    for (let i = 0; i < 5; i++) params.push(`%${search}%`);
  }
  if (status) {
    where.push("a.status = ?");
    params.push(status);
  }
  if (category) {
    where.push("a.category = ?");
    params.push(category);
  }
  if (condition) {
    where.push("a.condition = ?");
    params.push(condition);
  }

  const rows = db
    .query(
      `SELECT a.*, u.name AS user_name, w.name AS workstation_name, r.name AS room_name,
              d.id AS device_id,
              (SELECT MAX(checked_in_at) FROM metrics m WHERE m.device_id = d.id) AS last_checkin
       FROM assets a
       LEFT JOIN users u ON u.id = a.user_id
       LEFT JOIN workstations w ON w.id = a.workstation_id
       LEFT JOIN rooms r ON r.id = w.room_id
       LEFT JOIN devices d ON d.asset_id = a.id AND d.status = 'approved'
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY a.asset_tag`
    )
    .all(...params);
  return json({ assets: rows });
});

route("GET", "/api/assets/:id", ["admin", "it", "employee"], ({ params, user }) => {
  const asset = db
    .query(
      `SELECT a.*, u.name AS user_name, u.email AS user_email,
              w.name AS workstation_name, w.code AS workstation_code, r.name AS room_name
       FROM assets a
       LEFT JOIN users u ON u.id = a.user_id
       LEFT JOIN workstations w ON w.id = a.workstation_id
       LEFT JOIN rooms r ON r.id = w.room_id
       WHERE a.id = ?`
    )
    .get(params.id);
  if (!asset) return fail("Asset not found", 404);
  if (user.role === "employee" && asset.user_id !== user.id) return fail("Forbidden", 403);

  const device = db
    .query("SELECT * FROM devices WHERE asset_id = ? AND status = 'approved'")
    .get(asset.id);
  const metric = device
    ? db.query("SELECT * FROM metrics WHERE device_id = ? ORDER BY checked_in_at DESC LIMIT 1").get(device.id)
    : null;

  return json({
    asset,
    device: device
      ? { ...device, metric, health: deviceHealth(metric, device.last_seen_at) }
      : null,
    events: db
      .query(
        `SELECT e.*, u.name AS actor_name FROM asset_events e
         LEFT JOIN users u ON u.id = e.actor_id
         WHERE e.asset_id = ? ORDER BY e.created_at DESC`
      )
      .all(asset.id),
    tickets: db
      .query("SELECT id,ref,subject,status,priority,created_at FROM tickets WHERE asset_id = ? ORDER BY created_at DESC")
      .all(asset.id),
  });
});

route("POST", "/api/assets", ["admin", "it"], ({ body, user }) => {
  const required = ["name", "category"];
  for (const k of required) if (!body[k]) return fail(`${k} is required`);
  const tag = body.asset_tag?.trim() || nextAssetTag();
  if (db.query("SELECT id FROM assets WHERE asset_tag = ?").get(tag)) return fail("Asset tag already exists");

  const info = db
    .query(
      `INSERT INTO assets (asset_tag,name,category,brand,model,serial,specs,os,condition,status,
        user_id,workstation_id,purchase_date,warranty_until,notes,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      tag,
      body.name,
      body.category,
      body.brand || null,
      body.model || null,
      body.serial || null,
      body.specs || null,
      body.os || null,
      body.condition || "good",
      body.user_id ? "assigned" : "in_stock",
      body.user_id ? Number(body.user_id) : null,
      body.workstation_id ? Number(body.workstation_id) : null,
      body.purchase_date || null,
      body.warranty_until || null,
      body.notes || null,
      nowTs()
    );
  const id = Number(info.lastInsertRowid);
  db.query("INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)").run(
    id,
    "registered",
    `Registered by ${user.name}${body.user_id ? " · assigned on intake" : ""}`,
    user.id,
    nowTs()
  );
  return json({ asset: db.query("SELECT * FROM assets WHERE id = ?").get(id) }, 201);
});

route("PATCH", "/api/assets/:id", ["admin", "it"], ({ params, body, user }) => {
  const asset = db.query("SELECT * FROM assets WHERE id = ?").get(params.id);
  if (!asset) return fail("Asset not found", 404);
  const allowed = ["name", "category", "brand", "model", "serial", "specs", "os", "condition", "status", "notes", "purchase_date", "warranty_until"];
  const sets = [];
  const vals = [];
  for (const k of allowed) {
    if (k in body) {
      sets.push(`${k} = ?`);
      vals.push(body[k]);
    }
  }
  if (!sets.length) return fail("Nothing to update");
  vals.push(params.id);
  db.query(`UPDATE assets SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
  db.query("INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)").run(
    Number(params.id),
    "updated",
    `Record updated by ${user.name}`,
    user.id,
    nowTs()
  );
  return json({ asset: db.query("SELECT * FROM assets WHERE id = ?").get(params.id) });
});

route("POST", "/api/assets/:id/assign", ["admin", "it"], ({ params, body, user }) => {
  const asset = db.query("SELECT * FROM assets WHERE id = ?").get(params.id);
  if (!asset) return fail("Asset not found", 404);
  const target = db.query("SELECT * FROM users WHERE id = ?").get(body.user_id);
  if (!target) return fail("User not found", 404);
  const station = body.workstation_id
    ? db.query("SELECT * FROM workstations WHERE id = ?").get(body.workstation_id)
    : null;

  db.query("UPDATE assets SET user_id = ?, workstation_id = ?, status = 'assigned' WHERE id = ?").run(
    target.id,
    station ? station.id : null,
    asset.id
  );
  db.query("INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)").run(
    asset.id,
    "assigned",
    `Assigned to ${target.name}${station ? ` · ${station.name}` : ""}`,
    user.id,
    nowTs()
  );
  return json({ ok: true });
});

route("POST", "/api/assets/:id/return", ["admin", "it"], ({ params, user }) => {
  const asset = db.query("SELECT * FROM assets WHERE id = ?").get(params.id);
  if (!asset) return fail("Asset not found", 404);
  db.query("UPDATE assets SET user_id = NULL, workstation_id = NULL, status = 'in_stock' WHERE id = ?").run(asset.id);
  db.query("INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)").run(
    asset.id,
    "returned",
    `Returned to stock by ${user.name}`,
    user.id,
    nowTs()
  );
  return json({ ok: true });
});

route("POST", "/api/assets/:id/place", ["admin", "it"], ({ params, body, user }) => {
  const asset = db.query("SELECT * FROM assets WHERE id = ?").get(params.id);
  if (!asset) return fail("Asset not found", 404);
  const x = Number(body.x);
  const z = Number(body.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return fail("x and z are required");

  // reject drops that land off the floor plan
  const rooms = db.query("SELECT x,z,w,d FROM rooms").all();
  const pad = 0.4;
  const inX = x >= Math.min(...rooms.map((r) => r.x - r.w / 2)) - pad && x <= Math.max(...rooms.map((r) => r.x + r.w / 2)) + pad;
  const inZ = z >= Math.min(...rooms.map((r) => r.z - r.d / 2)) - pad && z <= Math.max(...rooms.map((r) => r.z + r.d / 2)) + pad;
  if (!inX || !inZ) return fail("Place the asset inside the floor plan", 400);
  let stationId = null;
  if (body.workstation_id) {
    stationId = Number(body.workstation_id);
  } else {
    // snap to the nearest desk when dropped close to one
    const stations = db.query("SELECT * FROM workstations").all();
    let best = null;
    for (const s of stations) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < 1.05 && (!best || d < best.d)) best = { ...s, d };
    }
    if (best) stationId = best.id;
  }
  db.query("UPDATE assets SET map_x = ?, map_y = ?, workstation_id = ? WHERE id = ?").run(
    x,
    z,
    stationId,
    asset.id
  );
  const station = stationId ? db.query("SELECT name FROM workstations WHERE id = ?").get(stationId) : null;
  db.query("INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)").run(
    asset.id,
    "placed",
    `Placed on blueprint${station ? ` at ${station.name}` : " on the open floor"}`,
    user.id,
    nowTs()
  );
  return json({ ok: true, workstation_id: stationId });
});

route("POST", "/api/assets/:id/note", ["admin", "it"], ({ params, body, user }) => {
  if (!body.detail) return fail("detail is required");
  db.query("INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)").run(
    Number(params.id),
    "note",
    body.detail,
    user.id,
    nowTs()
  );
  return json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* office blueprint                                                    */
/* ------------------------------------------------------------------ */

route("GET", "/api/office", ["admin", "it", "employee"], () => {
  const metrics = latestMetrics();
  const assets = db
    .query(
      `SELECT a.id,a.asset_tag,a.name,a.category,a.status,a.user_id,a.workstation_id,a.map_x,a.map_y,
              a.condition, u.name AS user_name, d.id AS device_id, d.last_seen_at
       FROM assets a
       LEFT JOIN users u ON u.id = a.user_id
       LEFT JOIN devices d ON d.asset_id = a.id AND d.status = 'approved'`
    )
    .all()
    .map((a) => {
      const m = a.device_id ? metrics.get(a.device_id) : null;
      return {
        ...a,
        health: a.device_id ? deviceHealth(m, a.last_seen_at) : null,
        cpu: m ? m.cpu : null,
        mem: m ? m.mem : null,
      };
    });

  const stations = db
    .query(
      `SELECT w.*, r.name AS room_name, r.kind AS room_kind FROM workstations w
       LEFT JOIN rooms r ON r.id = w.room_id ORDER BY w.id`
    )
    .all();

  return json({
    rooms: db.query("SELECT * FROM rooms ORDER BY id").all(),
    stations,
    assets,
    people: db
      .query("SELECT id,name,title,department,status FROM users WHERE status IN ('active','onboarding')")
      .all(),
  });
});

/* ------------------------------------------------------------------ */
/* tickets                                                             */
/* ------------------------------------------------------------------ */

route("GET", "/api/tickets", ["admin", "it", "employee"], ({ url, user }) => {
  const status = url.searchParams.get("status") || "";
  const scope = url.searchParams.get("scope") || "";
  const where = [];
  const params = [];
  if (user.role === "employee") {
    where.push("t.requester_id = ?");
    params.push(user.id);
  }
  if (status) {
    where.push("t.status = ?");
    params.push(status);
  }
  if (scope === "assigned" && user.role !== "employee") {
    where.push("t.assignee_id = ?");
    params.push(user.id);
  }
  const rows = db
    .query(
      `SELECT t.*, u.name AS requester_name, u.department AS requester_department,
              x.name AS assignee_name, a.asset_tag
       FROM tickets t
       JOIN users u ON u.id = t.requester_id
       LEFT JOIN users x ON x.id = t.assignee_id
       LEFT JOIN assets a ON a.id = t.asset_id
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'waiting' THEN 2 ELSE 3 END,
                CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                t.created_at DESC`
    )
    .all(...params);
  return json({ tickets: rows });
});

route("POST", "/api/tickets", ["admin", "it", "employee"], ({ body, user }) => {
  if (!body.subject || !body.description) return fail("Subject and description are required");
  const requesterId = user.role === "employee" ? user.id : Number(body.requester_id || user.id);
  const info = db
    .query(
      `INSERT INTO tickets (ref,subject,description,category,priority,status,requester_id,assignee_id,asset_id,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      "TMP",
      body.subject,
      body.description,
      body.category || "Other",
      body.priority || "medium",
      "open",
      requesterId,
      body.assignee_id ? Number(body.assignee_id) : null,
      body.asset_id ? Number(body.asset_id) : null,
      nowTs(),
      nowTs()
    );
  const id = Number(info.lastInsertRowid);
  const ref = `TCK-${1000 + id}`;
  db.query("UPDATE tickets SET ref = ? WHERE id = ?").run(ref, id);
  db.query("INSERT INTO ticket_events (ticket_id,author_id,kind,body,created_at) VALUES (?,?,?,?,?)").run(
    id,
    user.id,
    "created",
    "Ticket submitted",
    nowTs()
  );
  return json({ ticket: db.query("SELECT * FROM tickets WHERE id = ?").get(id) }, 201);
});

route("GET", "/api/tickets/:id", ["admin", "it", "employee"], ({ params, user }) => {
  const t = db
    .query(
      `SELECT t.*, u.name AS requester_name, u.email AS requester_email, u.department AS requester_department,
              x.name AS assignee_name, a.asset_tag, a.name AS asset_name
       FROM tickets t JOIN users u ON u.id = t.requester_id
       LEFT JOIN users x ON x.id = t.assignee_id
       LEFT JOIN assets a ON a.id = t.asset_id
       WHERE t.id = ?`
    )
    .get(params.id);
  if (!t) return fail("Ticket not found", 404);
  if (user.role === "employee" && t.requester_id !== user.id) return fail("Forbidden", 403);
  return json({
    ticket: t,
    events: db
      .query(
        `SELECT e.*, u.name AS author_name FROM ticket_events e
         LEFT JOIN users u ON u.id = e.author_id
         WHERE e.ticket_id = ? ORDER BY e.created_at ASC`
      )
      .all(t.id),
  });
});

route("PATCH", "/api/tickets/:id", ["admin", "it"], ({ params, body, user }) => {
  const t = db.query("SELECT * FROM tickets WHERE id = ?").get(params.id);
  if (!t) return fail("Ticket not found", 404);
  const sets = [];
  const vals = [];
  const events = [];

  if (body.status && body.status !== t.status) {
    sets.push("status = ?");
    vals.push(body.status);
    events.push(`Status changed ${t.status} → ${body.status}`);
    if (body.status === "resolved" || body.status === "closed") {
      sets.push("resolved_at = ?");
      vals.push(nowTs());
    }
  }
  if (body.priority && body.priority !== t.priority) {
    sets.push("priority = ?");
    vals.push(body.priority);
    events.push(`Priority changed ${t.priority} → ${body.priority}`);
  }
  if ("assignee_id" in body) {
    sets.push("assignee_id = ?");
    vals.push(body.assignee_id ? Number(body.assignee_id) : null);
    const who = body.assignee_id
      ? db.query("SELECT name FROM users WHERE id = ?").get(body.assignee_id)?.name
      : null;
    events.push(who ? `Assigned to ${who}` : "Unassigned");
  }
  if (!sets.length) return fail("Nothing to update");

  sets.push("updated_at = ?");
  vals.push(nowTs());
  vals.push(t.id);
  db.query(`UPDATE tickets SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
  for (const e of events) {
    db.query("INSERT INTO ticket_events (ticket_id,author_id,kind,body,created_at) VALUES (?,?,?,?,?)").run(
      t.id,
      user.id,
      "status",
      e,
      nowTs()
    );
  }
  return json({ ticket: db.query("SELECT * FROM tickets WHERE id = ?").get(t.id) });
});

route("POST", "/api/tickets/:id/comments", ["admin", "it", "employee"], ({ params, body, user }) => {
  const t = db.query("SELECT * FROM tickets WHERE id = ?").get(params.id);
  if (!t) return fail("Ticket not found", 404);
  if (user.role === "employee" && t.requester_id !== user.id) return fail("Forbidden", 403);
  if (!body.body?.trim()) return fail("Comment cannot be empty");
  db.query("INSERT INTO ticket_events (ticket_id,author_id,kind,body,created_at) VALUES (?,?,?,?,?)").run(
    t.id,
    user.id,
    "comment",
    body.body.trim(),
    nowTs()
  );
  db.query("UPDATE tickets SET updated_at = ? WHERE id = ?").run(nowTs(), t.id);
  return json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* device registration + monitoring                                    */
/* ------------------------------------------------------------------ */

route("GET", "/api/registrations", ["admin", "it"], ({ url }) => {
  const status = url.searchParams.get("status") || "pending";
  return json({ registrations: deviceRows({ status }) });
});

route("POST", "/api/registrations/:id/approve", ["admin", "it"], ({ params, body, user }) => {
  const device = db.query("SELECT * FROM devices WHERE id = ?").get(params.id);
  if (!device) return fail("Device not found", 404);
  if (device.status !== "pending") return fail("Device already decided");

  const tag = body.asset_tag?.trim() || nextAssetTag();
  if (db.query("SELECT id FROM assets WHERE asset_tag = ?").get(tag)) return fail("Asset tag already in use");

  const category = body.category || (String(device.os).toLowerCase().includes("macos") || String(device.os).toLowerCase().includes("windows") ? "Laptop" : "Desktop");
  const name = body.name || `${device.hostname} workstation`;

  const info = db
    .query(
      `INSERT INTO assets (asset_tag,name,category,brand,model,serial,specs,os,condition,status,
        user_id,workstation_id,purchase_date,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      tag,
      name,
      category,
      body.brand || null,
      body.model || device.cpu,
      device.mac,
      `${device.cpu} · ${device.ram_gb} GB RAM · ${device.disk_gb} GB disk`,
      device.os,
      body.condition || "good",
      body.user_id ? "assigned" : "in_stock",
      body.user_id ? Number(body.user_id) : null,
      body.workstation_id ? Number(body.workstation_id) : null,
      nowTs().slice(0, 10),
      nowTs()
    );
  const assetId = Number(info.lastInsertRowid);

  db.query(
    "UPDATE devices SET status='approved', asset_id=?, location=?, decided_at=?, decided_by=? WHERE id=?"
  ).run(
    assetId,
    body.location ||
      (body.workstation_id
        ? db.query("SELECT name FROM workstations WHERE id = ?").get(body.workstation_id)?.name
        : "Unassigned"),
    nowTs(),
    user.id,
    device.id
  );

  db.query("INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)").run(
    assetId,
    "registered",
    `Registered from device ${device.hostname} (${device.device_uid}) · approved by ${user.name}`,
    user.id,
    nowTs()
  );

  return json({ asset_id: assetId, asset_tag: tag });
});

route("POST", "/api/registrations/:id/reject", ["admin", "it"], ({ params, body, user }) => {
  const device = db.query("SELECT * FROM devices WHERE id = ?").get(params.id);
  if (!device) return fail("Device not found", 404);
  if (device.status !== "pending") return fail("Device already decided");
  db.query("UPDATE devices SET status='rejected', decided_at=?, decided_by=?, location=? WHERE id=?").run(
    nowTs(),
    user.id,
    body.reason || "Rejected by IT",
    device.id
  );
  return json({ ok: true });
});

route("GET", "/api/devices", ["admin", "it"], () => json({ devices: deviceRows({ status: "approved" }) }));

route("GET", "/api/devices/:id/history", ["admin", "it"], ({ params }) => {
  const device = db.query("SELECT * FROM devices WHERE id = ?").get(params.id);
  if (!device) return fail("Device not found", 404);
  return json({
    device,
    metrics: db
      .query("SELECT * FROM metrics WHERE device_id = ? ORDER BY checked_in_at DESC LIMIT 48")
      .all(device.id)
      .reverse(),
    alerts: db
      .query("SELECT * FROM alerts WHERE device_id = ? ORDER BY created_at DESC")
      .all(device.id),
  });
});

route("POST", "/api/alerts/:id/resolve", ["admin", "it"], ({ params }) => {
  db.query("UPDATE alerts SET resolved_at = ? WHERE id = ? AND resolved_at IS NULL").run(nowTs(), params.id);
  return json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* workflows                                                           */
/* ------------------------------------------------------------------ */

const ONBOARDING_TASKS = [
  "Prepare laptop and image it",
  "Create directory, email and SSO accounts",
  "Assign desk and update floor plan",
  "Issue building badge and parking pass",
  "Security and acceptable-use briefing",
  "Send week-one check-in to manager",
];
const OFFBOARDING_TASKS = [
  "Recover laptop and peripherals",
  "Disable accounts and revoke sessions",
  "Collect badge and keys",
  "Archive mailbox and files",
  "Close open tickets and reassign work",
];

route("GET", "/api/workflows", ["admin", "it"], () => {
  const rows = db
    .query(
      `SELECT w.*, u.name AS employee_name, u.email AS employee_email, u.department, u.title
       FROM workflows w JOIN users u ON u.id = w.employee_id ORDER BY w.started_at DESC`
    )
    .all();
  const tasks = db.query("SELECT * FROM workflow_tasks ORDER BY sort").all();
  return json({
    workflows: rows.map((w) => ({
      ...w,
      tasks: tasks.filter((t) => t.workflow_id === w.id),
      overdue: w.status !== "complete" && w.due_at && parseTs(w.due_at) < Date.now(),
    })),
    templates: { onboarding: ONBOARDING_TASKS, offboarding: OFFBOARDING_TASKS },
  });
});

route("POST", "/api/workflows", ["admin", "it"], ({ body, user }) => {
  const kind = body.kind === "offboarding" ? "offboarding" : "onboarding";
  const employeeId = Number(body.employee_id);
  const employee = db.query("SELECT * FROM users WHERE id = ?").get(employeeId);
  if (!employee) return fail("Employee not found", 404);

  const open = db
    .query("SELECT id FROM workflows WHERE employee_id = ? AND kind = ? AND status != 'complete'")
    .get(employeeId, kind);
  if (open) return fail("An open workflow of this type already exists for this employee");

  const info = db
    .query("INSERT INTO workflows (kind,employee_id,status,started_at,due_at) VALUES (?,?,?,?,?)")
    .run(kind, employeeId, "in_progress", nowTs(), daysFromNow(kind === "onboarding" ? 7 : 14));
  const wfId = Number(info.lastInsertRowid);
  const labels = kind === "onboarding" ? ONBOARDING_TASKS : OFFBOARDING_TASKS;
  labels.forEach((label, i) =>
    db
      .query("INSERT INTO workflow_tasks (workflow_id,label,status,assignee_id,completed_at,sort) VALUES (?,?,?,?,?,?)")
      .run(wfId, label, "todo", user.id, null, i)
  );
  db.query("UPDATE users SET status = ? WHERE id = ?").run(kind === "onboarding" ? "onboarding" : "offboarding", employeeId);
  return json({ id: wfId }, 201);
});

route("PATCH", "/api/workflows/:id/tasks/:taskId", ["admin", "it"], ({ params, body }) => {
  const task = db.query("SELECT * FROM workflow_tasks WHERE id = ? AND workflow_id = ?").get(
    params.taskId,
    params.id
  );
  if (!task) return fail("Task not found", 404);
  const status = body.status === "done" ? "done" : "todo";
  db.query("UPDATE workflow_tasks SET status = ?, completed_at = ? WHERE id = ?").run(
    status,
    status === "done" ? nowTs() : null,
    task.id
  );

  const left = db
    .query("SELECT COUNT(*) c FROM workflow_tasks WHERE workflow_id = ? AND status != 'done'")
    .get(params.id).c;
  if (left === 0) {
    db.query("UPDATE workflows SET status = 'complete', completed_at = ? WHERE id = ?").run(nowTs(), params.id);
    const wf = db.query("SELECT * FROM workflows WHERE id = ?").get(params.id);
    db.query("UPDATE users SET status = 'active' WHERE id = ? AND ? = 'onboarding'").run(
      wf.employee_id,
      wf.kind
    );
  } else {
    db.query("UPDATE workflows SET status = 'in_progress', completed_at = NULL WHERE id = ?").run(params.id);
  }
  return json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* reports                                                             */
/* ------------------------------------------------------------------ */

route("GET", "/api/reports", ["admin", "it"], () => {
  const byCategory = db
    .query("SELECT category, COUNT(*) total, SUM(CASE WHEN status='assigned' THEN 1 ELSE 0 END) assigned FROM assets GROUP BY category ORDER BY total DESC")
    .all();
  const byCondition = db.query("SELECT condition, COUNT(*) c FROM assets GROUP BY condition").all();
  const byStatus = db.query("SELECT status, COUNT(*) c FROM assets GROUP BY status").all();
  const ticketsByStatus = db.query("SELECT status, COUNT(*) c FROM tickets GROUP BY status").all();
  const ticketsByPriority = db.query("SELECT priority, COUNT(*) c FROM tickets GROUP BY priority").all();
  const ticketsByCategory = db
    .query("SELECT category, COUNT(*) c FROM tickets GROUP BY category ORDER BY c DESC")
    .all();
  const resolution = db
    .query(
      `SELECT x.name, COUNT(t.id) resolved,
              ROUND(AVG((julianday(t.resolved_at) - julianday(t.created_at)) * 24), 1) avg_hours
       FROM tickets t JOIN users x ON x.id = t.assignee_id
       WHERE t.resolved_at IS NOT NULL GROUP BY x.id ORDER BY resolved DESC`
    )
    .all();

  const devices = deviceRows({ status: "approved" });
  const online = devices.filter((d) => d.health !== "offline").length;

  const complete = db
    .query(
      `SELECT COUNT(*) c FROM assets WHERE serial IS NOT NULL AND serial != '' AND user_id IS NOT NULL`
    )
    .get().c;
  const assigned = db.query("SELECT COUNT(*) c FROM assets WHERE status='assigned'").get().c;

  return json({
    inventory: { by_category: byCategory, by_condition: byCondition, by_status: byStatus },
    tickets: {
      by_status: ticketsByStatus,
      by_priority: ticketsByPriority,
      by_category: ticketsByCategory,
      resolution,
    },
    devices: {
      total: devices.length,
      online,
      availability: devices.length ? Math.round((online / devices.length) * 100) : 0,
      health: Object.entries(
        devices.reduce((acc, d) => {
          acc[d.health] = (acc[d.health] || 0) + 1;
          return acc;
        }, {})
      ).map(([health, c]) => ({ health, c })),
    },
    accuracy: {
      asset_records: db.query("SELECT COUNT(*) c FROM assets").get().c,
      traceable: complete,
      assigned,
      percent: assigned ? Math.round((complete / assigned) * 100) : 100,
    },
  });
});

/* ------------------------------------------------------------------ */
/* device agent                                                        */
/* ------------------------------------------------------------------ */

route("POST", "/api/agent/register", null, ({ body }) => {
  if (body.enrollment_token !== company.enrollToken) return fail("Invalid enrollment token", 401);
  const uid = body.device_uid;
  if (!uid || !body.hostname) return fail("device_uid and hostname are required");
  const existing = db.query("SELECT * FROM devices WHERE device_uid = ?").get(uid);
  if (existing) return json({ status: existing.status, device_uid: uid }, 200);
  db.query(
    `INSERT INTO devices (device_uid,hostname,os,cpu,ram_gb,disk_gb,ip,mac,agent_version,status,requested_at,last_seen_at)
     VALUES (?,?,?,?,?,?,?,?,?,'pending',?,?)`
  ).run(
    uid,
    body.hostname,
    body.os || null,
    body.cpu || null,
    Number(body.ram_gb) || null,
    Number(body.disk_gb) || null,
    body.ip || null,
    body.mac || null,
    body.agent_version || "1.0.0",
    nowTs(),
    nowTs()
  );
  return json({ status: "pending", device_uid: uid }, 201);
});

route("POST", "/api/agent/checkin", null, ({ body }) => {
  const device = db.query("SELECT * FROM devices WHERE device_uid = ?").get(body.device_uid);
  if (!device) return fail("Device not registered", 404);
  if (device.status !== "approved") return json({ status: device.status, accepted: false });

  const cpu = Math.max(0, Math.min(100, Number(body.cpu) || 0));
  const mem = Math.max(0, Math.min(100, Number(body.mem) || 0));
  const disk = Number(body.disk_free) || 0;
  const up = Number(body.uptime_hours) || 0;

  db.query("INSERT INTO metrics (device_id,cpu,mem,disk_free,uptime_hours,checked_in_at) VALUES (?,?,?,?,?,?)").run(
    device.id,
    cpu,
    mem,
    disk,
    up,
    nowTs()
  );
  db.query("UPDATE devices SET last_seen_at = ? WHERE id = ?").run(nowTs(), device.id);

  const checks = [
    { kind: "cpu", value: cpu, critical: cpu >= 95, warning: cpu >= 85, message: `CPU at ${Math.round(cpu)}%` },
    { kind: "memory", value: mem, critical: mem >= 95, warning: mem >= 85, message: `Memory at ${Math.round(mem)}%` },
    { kind: "disk", value: disk, critical: disk < 5, warning: disk < 20, message: `Only ${disk.toFixed(1)} GB free on the system disk` },
  ];

  for (const c of checks) {
    const open = db
      .query("SELECT * FROM alerts WHERE device_id = ? AND kind = ? AND resolved_at IS NULL")
      .get(device.id, c.kind);
    if (c.critical || c.warning) {
      const severity = c.critical ? "critical" : "warning";
      if (!open) {
        db.query("INSERT INTO alerts (device_id,severity,kind,message,created_at) VALUES (?,?,?,?,?)").run(
          device.id,
          severity,
          c.kind,
          `${device.hostname}: ${c.message}`,
          nowTs()
        );
      } else if (open.severity !== severity) {
        db.query("UPDATE alerts SET severity = ?, message = ? WHERE id = ?").run(severity, `${device.hostname}: ${c.message}`, open.id);
      }
    } else if (open) {
      db.query("UPDATE alerts SET resolved_at = ? WHERE id = ?").run(nowTs(), open.id);
    }
  }

  return json({ status: "ok", accepted: true });
});

route("GET", "/api/health", null, () => json({ ok: true, service: "meridian-itops", time: nowTs() }));

/* ------------------------------------------------------------------ */
/* server                                                              */
/* ------------------------------------------------------------------ */

/** the built SPA, so one service hosts the app and the API in production */
async function serveStatic(pathname) {
  const rel = pathname === "/" ? "/index.html" : pathname;
  const file = Bun.file(join(DIST, rel));
  if (file && resolve(DIST, "." + rel).startsWith(DIST) && (await file.exists())) {
    return new Response(file, {
      headers: { "cache-control": rel.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" },
    });
  }
  const index = Bun.file(join(DIST, "index.html"));
  if (await index.exists()) return new Response(index, { headers: { "cache-control": "no-cache" } });
  return fail("Not found", 404);
}

await initPostgres();

Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return serveStatic(url.pathname);
    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "http://127.0.0.1:5173",
          "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
          "access-control-allow-headers": "content-type",
          "access-control-allow-credentials": "true",
        },
      });
    }

    let body = {};
    if (req.method === "POST" || req.method === "PATCH") {
      try {
        body = await req.json();
      } catch {
        body = {};
      }
    }

    const found = match(req.method, url.pathname);
    if (!found) return fail("Not found", 404);

    const { route: r, params } = found;
    let user = null;
    if (r.roles) {
      user = currentUser(req);
      if (!user) return fail("Not authenticated", 401);
      if (!r.roles.includes(user.role)) return fail("Forbidden", 403);
    } else {
      user = currentUser(req);
    }

    try {
      const response = await r.handler({ req, url, params, body, user });
      // push writes into Postgres shortly after they land locally
      if (req.method !== "GET" && response.status < 400) scheduleSync();
      return response;
    } catch (err) {
      console.error(err);
      return fail("Server error: " + err.message, 500);
    }
  },
});

console.log(`MERIDIAN ITOPS listening on http://${HOST}:${PORT}`);
