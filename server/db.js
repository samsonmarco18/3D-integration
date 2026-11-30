/**
 * MERIDIAN ITOPS — data layer
 * Bun + SQLite (bun:sqlite). Schema is written against standard SQL so the
 * same tables port to PostgreSQL with minor type changes.
 */
import { Database } from "bun:sqlite";
import { join } from "node:path";

export const db = new Database(join(import.meta.dir, "data.db"), { create: true });
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','it','employee')),
  department TEXT,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  x REAL NOT NULL,
  z REAL NOT NULL,
  w REAL NOT NULL,
  d REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS workstations (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  room_id INTEGER REFERENCES rooms(id),
  x REAL NOT NULL,
  z REAL NOT NULL,
  rotation REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY,
  asset_tag TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  serial TEXT,
  specs TEXT,
  os TEXT,
  condition TEXT NOT NULL DEFAULT 'good',
  status TEXT NOT NULL DEFAULT 'in_stock',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  workstation_id INTEGER REFERENCES workstations(id) ON DELETE SET NULL,
  map_x REAL,
  map_y REAL,
  purchase_date TEXT,
  warranty_until TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS asset_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_uid TEXT NOT NULL UNIQUE,
  hostname TEXT NOT NULL,
  os TEXT,
  cpu TEXT,
  ram_gb REAL,
  disk_gb REAL,
  ip TEXT,
  mac TEXT,
  agent_version TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  asset_id INTEGER REFERENCES assets(id) ON DELETE SET NULL,
  location TEXT,
  requested_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by INTEGER REFERENCES users(id),
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  cpu REAL NOT NULL,
  mem REAL NOT NULL,
  disk_free REAL NOT NULL,
  uptime_hours REAL NOT NULL,
  checked_in_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  severity TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  subject TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  requester_id INTEGER NOT NULL REFERENCES users(id),
  assignee_id INTEGER REFERENCES users(id),
  asset_id INTEGER REFERENCES assets(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS ticket_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id INTEGER REFERENCES users(id),
  kind TEXT NOT NULL,
  body TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  employee_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'in_progress',
  started_at TEXT NOT NULL,
  due_at TEXT,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS workflow_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo',
  assignee_id INTEGER REFERENCES users(id),
  completed_at TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);
CREATE INDEX IF NOT EXISTS idx_metrics_device ON metrics(device_id, checked_in_at);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
`);

const iso = (offsetMinutes = 0) =>
  new Date(Date.now() + offsetMinutes * 60_000).toISOString().slice(0, 19).replace("T", " ");
const days = (n) => iso(n * 24 * 60);
const assetTag = (n) => `AST-${String(n).padStart(4, "0")}`;

function seed() {
  const hash = Bun.password.hashSync("demo1234");
  const insUser = db.prepare(
    `INSERT INTO users (id,name,email,password_hash,role,department,title,status,created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`
  );

  const users = [
    [1, "Nadia Ortiz", "nadia@meridian.io", "admin", "IT Operations", "Head of IT", "active"],
    [2, "Marcus Vale", "marcus@meridian.io", "it", "IT Operations", "Systems Administrator", "active"],
    [3, "Priya Raman", "priya@meridian.io", "it", "IT Support", "Support Engineer", "active"],
    [4, "Elena Fischer", "elena@meridian.io", "employee", "Design", "Product Designer", "active"],
    [5, "Tomás Duarte", "tomas@meridian.io", "employee", "Engineering", "Backend Engineer", "active"],
    [6, "Aiko Tanaka", "aiko@meridian.io", "employee", "Finance", "Finance Analyst", "active"],
    [7, "Sofia Lindqvist", "sofia@meridian.io", "employee", "Engineering", "Frontend Engineer", "onboarding"],
    [8, "Daniel Reyes", "daniel@meridian.io", "employee", "Design", "Visual Designer", "offboarding"],
  ];
  for (const [id, name, email, role, dept, title, status] of users) {
    insUser.run(id, name, email, hash, role, dept, title, status, days(-300));
  }

  /* ---------------- floor plan ---------------- */
  const insRoom = db.prepare(
    `INSERT INTO rooms (id,name,kind,x,z,w,d) VALUES (?,?,?,?,?,?,?)`
  );
  const rooms = [
    [1, "Open Workspace", "workspace", -6, 4, 6, 8],
    [2, "Engineering Lab", "workspace", 1, 4, 8, 8],
    [3, "IT Office", "it", 7, 4, 4, 8],
    [4, "Lounge", "lounge", -6, -4.5, 6, 7],
    [5, "Meeting Room", "meeting", 1, -4.5, 8, 7],
    [6, "Server Room", "server", 7, -4.5, 4, 7],
  ];
  for (const r of rooms) insRoom.run(...r);

  const insWs = db.prepare(
    `INSERT INTO workstations (id,code,name,room_id,x,z,rotation) VALUES (?,?,?,?,?,?,?)`
  );
  const stations = [
    [1, "WS-01", "Design Desk 1", 1, -7.6, 5.6, 0],
    [2, "WS-02", "Design Desk 2", 1, -5.4, 5.6, 0],
    [3, "WS-03", "Design Desk 3", 1, -7.6, 2.6, 0],
    [4, "WS-04", "Flex Desk A", 1, -5.4, 2.6, 0],
    [5, "WS-05", "Engineering Desk 1", 2, -1.6, 5.6, 0],
    [6, "WS-06", "Engineering Desk 2", 2, 0.6, 5.6, 0],
    [7, "WS-07", "Engineering Desk 3", 2, 2.9, 5.6, 0],
    [8, "WS-08", "Engineering Desk 4", 2, -1.6, 2.6, 0],
    [9, "WS-09", "Engineering Desk 5", 2, 0.6, 2.6, 0],
    [10, "WS-10", "Engineering Desk 6", 2, 2.9, 2.6, 0],
    [11, "WS-11", "IT Desk 1", 3, 6.4, 5.8, 0],
    [12, "WS-12", "IT Desk 2", 3, 6.4, 3.2, 0],
    [13, "WS-13", "IT Desk 3", 3, 6.4, 0.6, 0],
  ];
  for (const s of stations) insWs.run(...s);

  /* ---------------- inventory ---------------- */
  const insAsset = db.prepare(
    `INSERT INTO assets (id,asset_tag,name,category,brand,model,serial,specs,os,condition,status,
      user_id,workstation_id,map_x,map_y,purchase_date,warranty_until,notes,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );

  // [name, category, brand, model, serial, specs, os, condition, status, user, ws, mapx, mapz]
  const rows = [
    ["Design Workstation", "Laptop", "Apple", "MacBook Pro 14 M3", "C02X1K9LMD6M", "M3 Pro · 18GB · 1TB", "macOS 15.1", "excellent", "assigned", 4, 1],
    ["Backend Workstation", "Laptop", "Lenovo", "ThinkPad X1 Carbon G12", "PF4X9K21", "Ultra 7 · 32GB · 1TB", "Ubuntu 24.04", "good", "assigned", 5, 5],
    ["Finance Laptop", "Laptop", "Dell", "Latitude 7440", "5CG2K4TL", "i7-1365U · 16GB · 512GB", "Windows 11 Pro", "good", "assigned", 6, 8],
    ["IT Admin Laptop", "Laptop", "Apple", "MacBook Air 15 M2", "C02Y7T2KQ6L4", "M2 · 16GB · 512GB", "macOS 15.1", "excellent", "assigned", 2, 11],
    ["Support Laptop", "Laptop", "Lenovo", "ThinkPad T14 Gen 5", "PF3M8R72", "Ryzen 7 · 16GB · 512GB", "Windows 11 Pro", "good", "assigned", 3, 12],
    ["Spare Laptop", "Laptop", "Dell", "Latitude 5440", "5CG3P1QZ", "i5-1345U · 16GB · 512GB", "Windows 11 Pro", "excellent", "in_stock", null, null],
    ["Spare Laptop", "Laptop", "Lenovo", "ThinkPad E14 Gen 6", "PF2L5N31", "Ryzen 5 · 16GB · 512GB", "Windows 11 Pro", "good", "in_stock", null, null],
    ["Design Desktop", "Desktop", "Dell", "OptiPlex 7010", "7XK2M41", "i7-13700 · 32GB · 1TB", "Windows 11 Pro", "good", "assigned", 4, 2],
    ["CAD Desktop", "Desktop", "HP", "Z2 Mini G9", "HP9K3T12", "i9-13900 · 64GB · 2TB", "Windows 11 Pro", "good", "assigned", 5, 9],
    ["Reception PC", "Desktop", "Dell", "OptiPlex 3000", "8DK4N55", "i5-12500 · 8GB · 256GB", "Windows 11 Pro", "fair", "in_stock", null, null],

    ["Studio Display", "Monitor", "Dell", "U2723QE", "CN0K9T4X", "27\" 4K IPS", null, "excellent", "assigned", 4, 1],
    ["Studio Display", "Monitor", "Dell", "U2723QE", "CN0K9T5B", "27\" 4K IPS", null, "excellent", "assigned", 5, 5],
    ["Finance Display", "Monitor", "Dell", "P2422H", "CN0M2L7R", "24\" FHD", null, "good", "assigned", 6, 8],
    ["IT Display", "Monitor", "LG", "27UP850", "LG2K7T88", "27\" 4K", null, "good", "assigned", 2, 11],
    ["Support Display", "Monitor", "LG", "24MP60", "LG5K1T20", "24\" FHD", null, "good", "assigned", 3, 12],
    ["Spare Monitor", "Monitor", "Dell", "P2422H", "CN0M2L9C", "24\" FHD", null, "good", "in_stock", null, null],

    ["USB-C Dock", "Peripheral", "CalDigit", "TS4", "CD4T9K11", "Thunderbolt 4 · 98W", null, "good", "assigned", 4, 1],
    ["USB-C Dock", "Peripheral", "Lenovo", "ThinkPad Dock G5", "LN5D2K81", "USB-C · 90W", null, "good", "assigned", 5, 5],
    ["Wireless Headset", "Peripheral", "Jabra", "Evolve2 65", "JB65K921", "Bluetooth · ANC", null, "good", "assigned", 6, 8],
    ["Wireless Headset", "Peripheral", "Jabra", "Evolve2 65", "JB65K933", "Bluetooth · ANC", null, "fair", "repair", null, null],
    ["Mechanical Keyboard", "Peripheral", "Keychron", "K8 Pro", "KQ8P2M11", "Wireless · ISO", null, "excellent", "assigned", 4, 1],

    ["Floor Printer", "Printer", "HP", "LaserJet Pro M404dn", "HP404DN72", "Duplex · 40ppm", null, "good", "assigned", null, null, -6, -6.2],
    ["IT Printer", "Printer", "Canon", "imageRUNNER 1643i", "CN1643I88", "A4 mono MFP", null, "good", "assigned", null, null, 6.4, -6.4],

    ["Primary Rack Server", "Server", "Dell", "PowerEdge R750", "PE750K21", "2× Xeon Gold · 256GB · 8TB RAID", "Windows Server 2022", "good", "assigned", null, null, 6.6, -5.6],
    ["Backup NAS", "Server", "Synology", "RS1221+", "SY1221K09", "8× 8TB · RAID6", "DSM 7.2", "good", "assigned", null, null, 7.8, -5.6],

    ["Core Switch", "Network", "Cisco", "Catalyst 9200L", "CS9200L41", "48-port PoE+", "IOS-XE", "good", "assigned", null, null, 6.4, -2.8],
    ["Edge Firewall", "Network", "Fortinet", "FortiGate 60F", "FG60F2K77", "10 Gbps", "FortiOS 7.4", "good", "assigned", null, null, 7.7, -2.8],

    ["Field Tablet", "Tablet", "Apple", "iPad Air 11", "DMP2K9T41", "M2 · 256GB · LTE", "iPadOS 18", "excellent", "in_stock", null, null],
    ["Loaner Tablet", "Tablet", "Microsoft", "Surface Pro 9", "SP9K4T12", "i5 · 16GB · 256GB", "Windows 11", "fair", "repair", null, null],
  ];

  rows.forEach((r, i) => {
    const [name, category, brand, model, serial, specs, os, condition, status, user, ws, mx, mz] = r;
    insAsset.run(
      i + 1,
      assetTag(1001 + i),
      name,
      category,
      brand,
      model,
      serial,
      specs,
      os,
      condition,
      status,
      user ?? null,
      ws ?? null,
      mx ?? null,
      mz ?? null,
      days(-420 + i * 7),
      days(300 - i * 5),
      null,
      days(-400 + i * 6)
    );
  });

  const insEvent = db.prepare(
    `INSERT INTO asset_events (asset_id,kind,detail,actor_id,created_at) VALUES (?,?,?,?,?)`
  );
  insEvent.run(1, "registered", "Asset registered into inventory", 2, days(-400));
  insEvent.run(1, "assigned", "Assigned to Elena Fischer · Design Desk 1", 2, days(-380));
  insEvent.run(2, "registered", "Asset registered into inventory", 2, days(-394));
  insEvent.run(2, "assigned", "Assigned to Tomás Duarte · Engineering Desk 1", 3, days(-370));
  insEvent.run(4, "registered", "Asset registered into inventory", 2, days(-382));
  insEvent.run(6, "registered", "Asset registered into inventory", 3, days(-360));
  insEvent.run(20, "condition", "Marked for repair — crackling headband hinge", 3, days(-9));
  insEvent.run(24, "registered", "Asset registered into inventory", 2, days(-330));
  insEvent.run(24, "assigned", "Racked in Server Room", 2, days(-328));

  /* ---------------- devices ---------------- */
  const insDevice = db.prepare(
    `INSERT INTO devices (device_uid,hostname,os,cpu,ram_gb,disk_gb,ip,mac,agent_version,status,
      asset_id,location,requested_at,decided_at,decided_by,last_seen_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );

  const devices = [
    ["dev-a1f3-1001", "ELENA-MBP", "macOS 15.1", "Apple M3 Pro", 18, 1024, "10.20.4.21", "A4:83:E7:11:20:01", "1.4.0", "approved", 1, "Design Desk 1", days(-380), days(-380), 2, iso(-1)],
    ["dev-b2c4-1002", "TOMAS-X1", "Ubuntu 24.04", "Intel Ultra 7 155H", 32, 1024, "10.20.4.35", "A4:83:E7:11:20:02", "1.4.0", "approved", 2, "Engineering Desk 1", days(-370), days(-370), 3, iso(-2)],
    ["dev-c3d5-1003", "AIKO-LAT", "Windows 11 Pro", "Intel i7-1365U", 16, 512, "10.20.4.42", "A4:83:E7:11:20:03", "1.4.0", "approved", 3, "Engineering Desk 4", days(-360), days(-360), 3, iso(-1)],
    ["dev-d4e6-1004", "MARCUS-MBA", "macOS 15.1", "Apple M2", 16, 512, "10.20.4.10", "A4:83:E7:11:20:04", "1.4.0", "approved", 4, "IT Desk 1", days(-350), days(-350), 2, iso(-1)],
    ["dev-e5f7-1024", "PE-R750", "Windows Server 2022", "2× Xeon Gold 6338", 256, 8192, "10.20.9.5", "F0:1E:34:AA:00:24", "1.4.0", "approved", 24, "Server Room", days(-328), days(-328), 2, iso(-1)],
    ["dev-f6a8-1025", "NAS-01", "DSM 7.2", "AMD Ryzen V1500B", 8, 64000, "10.20.9.9", "F0:1E:34:AA:00:25", "1.4.0", "approved", 25, "Server Room", days(-326), days(-326), 2, iso(-95)],
    ["dev-1a2b-3c4d", "DESKTOP-7QK2", "Windows 11 Pro", "Intel i5-12400", 16, 512, "10.20.5.66", "B8:27:EB:44:10:9A", "1.3.2", "pending", null, null, iso(-140), null, null, iso(-140)],
    ["dev-5e6f-7a8b", "LAPTOP-VEGA", "Windows 11 Home", "AMD Ryzen 7 7735U", 16, 512, "10.20.5.71", "B8:27:EB:44:10:A1", "1.3.2", "pending", null, null, iso(-52), null, null, iso(-52)],
    ["dev-9c0d-1e2f", "MACMINI-STUDIO", "macOS 14.6", "Apple M2", 8, 256, "10.20.5.88", "B8:27:EB:44:10:B7", "1.2.9", "pending", null, null, iso(-18), null, null, iso(-18)],
  ];
  for (const d of devices) insDevice.run(...d);

  const devId = (uid) =>
    db.query("SELECT id FROM devices WHERE device_uid = ?").get(uid).id;

  const insMetric = db.prepare(
    `INSERT INTO metrics (device_id,cpu,mem,disk_free,uptime_hours,checked_in_at) VALUES (?,?,?,?,?,?)`
  );
  // 12 samples of history per approved device
  const profiles = {
    "dev-a1f3-1001": { cpu: 34, mem: 62, disk: 412, up: 122 },
    "dev-b2c4-1002": { cpu: 71, mem: 78, disk: 201, up: 340 },
    "dev-c3d5-1003": { cpu: 88, mem: 91, disk: 22, up: 640 },
    "dev-d4e6-1004": { cpu: 22, mem: 54, disk: 300, up: 96 },
    "dev-e5f7-1024": { cpu: 93, mem: 87, disk: 4.1, up: 2100 },
    "dev-f6a8-1025": { cpu: 41, mem: 66, disk: 1800, up: 1980 },
  };
  for (const [uid, p] of Object.entries(profiles)) {
    const id = devId(uid);
    for (let i = 11; i >= 0; i--) {
      const drift = i === 0 ? 0 : (Math.sin(i * 1.7 + id) + 1) * 6;
      insMetric.run(
        id,
        Math.min(99, Math.round(p.cpu + drift)),
        Math.min(99, Math.round(p.mem + drift * 0.6)),
        Math.max(1, +(p.disk - i * 0.4).toFixed(1)),
        +(p.up + (11 - i) * 2).toFixed(1),
        iso(-i * 5)
      );
    }
  }

  const insAlert = db.prepare(
    `INSERT INTO alerts (device_id,severity,kind,message,created_at,resolved_at) VALUES (?,?,?,?,?,?)`
  );
  insAlert.run(devId("dev-e5f7-1024"), "critical", "disk", "Primary Rack Server has 4.1 GB free on C: — under the 5 GB threshold", iso(-12), null);
  insAlert.run(devId("dev-c3d5-1003"), "warning", "memory", "Memory usage sustained above 90% for 45 minutes", iso(-40), null);
  insAlert.run(devId("dev-f6a8-1025"), "warning", "offline", "NAS-01 has not checked in for 95 minutes", iso(-30), null);
  insAlert.run(devId("dev-b2c4-1002"), "warning", "cpu", "CPU usage above 85% for 20 minutes", iso(-260), iso(-200));

  /* ---------------- tickets ---------------- */
  const insTicket = db.prepare(
    `INSERT INTO tickets (id,ref,subject,description,category,priority,status,requester_id,assignee_id,asset_id,created_at,updated_at,resolved_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  const tickets = [
    [1, "TCK-1001", "VPN drops every 20 minutes", "Remote VPN disconnects repeatedly while working from home. Reconnects but drops the session.", "Network", "high", "open", 4, null, 1, days(-1), days(-1), null],
    [2, "TCK-1002", "Adobe CC license expired", "Photoshop shows a licensing error on the design workstation.", "Software", "medium", "in_progress", 4, 3, 1, days(-2), days(-1), null],
    [3, "TCK-1003", "Laptop fan runs constantly", "Fan spins up even when idle and the underside gets warm.", "Hardware", "low", "open", 5, null, 2, days(-2), days(-2), null],
    [4, "TCK-1004", "Cannot access finance share", "Access denied to the \\\\fs01\\finance share after the password reset.", "Access", "high", "in_progress", 6, 2, 3, days(-3), days(-1), null],
    [5, "TCK-1005", "Floor printer jams on duplex", "The lounge printer jams every time it prints double-sided.", "Hardware", "medium", "waiting", 6, 3, 21, days(-4), days(-2), null],
    [6, "TCK-1006", "New starter account setup", "Sofia Lindqvist starts Monday — needs accounts, laptop and badge.", "Onboarding", "medium", "resolved", 2, 3, null, days(-9), days(-7), days(-7)],
    [7, "TCK-1007", "External monitor flickers", "Second display flickers when connected through the dock.", "Hardware", "high", "resolved", 5, 2, 2, days(-8), days(-6), days(-6)],
    [8, "TCK-1008", "Email signature update", "Update job title and phone number in the company signature.", "Software", "low", "closed", 4, 3, null, days(-14), days(-12), days(-12)],
    [9, "TCK-1009", "Backup job finished with warnings", "Nightly backup to NAS reports 3 skipped files and a checksum warning.", "Infrastructure", "critical", "open", 2, null, 24, iso(-180), iso(-180), null],
    [10, "TCK-1010", "Headset microphone not detected", "Jabra headset audio works but the microphone is not listed in Teams.", "Hardware", "medium", "open", 6, null, 18, iso(-300), iso(-300), null],
    [11, "TCK-1011", "Request second monitor", "Would like a second display for design reviews.", "Hardware", "low", "waiting", 4, null, null, days(-6), days(-3), null],
    [12, "TCK-1012", "Wi-Fi slow in meeting room", "Video calls stutter in the large meeting room.", "Network", "medium", "resolved", 5, 2, null, days(-18), days(-16), days(-16)],
  ];
  for (const t of tickets) insTicket.run(...t);

  const insTe = db.prepare(
    `INSERT INTO ticket_events (ticket_id,author_id,kind,body,created_at) VALUES (?,?,?,?,?)`
  );
  insTe.run(1, 4, "comment", "Started this morning — happens on both Wi-Fi and ethernet.", days(-1));
  insTe.run(2, 3, "comment", "Checked the license pool; seat was released from a departed user. Reissuing now.", days(-1));
  insTe.run(2, 3, "status", "Status changed to in progress", days(-1));
  insTe.run(3, 5, "comment", "Happens mostly while Docker is running.", days(-2));
  insTe.run(4, 2, "comment", "Group membership was dropped during the reset. Re-adding and testing.", days(-1));
  insTe.run(5, 3, "comment", "Replaced the pickup roller; monitoring for the rest of the week.", days(-2));
  insTe.run(6, 3, "comment", "Laptop AST-1007 imaged, accounts created, badge issued.", days(-7));
  insTe.run(9, 2, "comment", "Backup log shows 3 skipped files under /exports — investigating.", iso(-170));
  insTe.run(10, 6, "comment", "Tried a different USB-C port, same result.", iso(-290));

  /* ---------------- workflows ---------------- */
  const insWf = db.prepare(
    `INSERT INTO workflows (id,kind,employee_id,status,started_at,due_at,completed_at) VALUES (?,?,?,?,?,?,?)`
  );
  insWf.run(1, "onboarding", 7, "in_progress", days(-3), days(1), null);
  insWf.run(2, "offboarding", 8, "in_progress", days(-1), days(9), null);

  const insTask = db.prepare(
    `INSERT INTO workflow_tasks (workflow_id,label,status,assignee_id,completed_at,sort) VALUES (?,?,?,?,?,?)`
  );
  const onb = [
    ["Prepare laptop (AST-1007) and image it", "done", 3, days(-2)],
    ["Create directory, email and SSO accounts", "done", 2, days(-2)],
    ["Assign desk WS-06 and update floor plan", "done", 2, days(-1)],
    ["Issue building badge and parking pass", "todo", 2, null],
    ["Security and acceptable-use briefing", "todo", 3, null],
    ["Send week-one check-in to manager", "todo", 3, null],
  ];
  onb.forEach((t, i) => insTask.run(1, t[0], t[1], t[2], t[3], i));

  const offb = [
    ["Recover laptop and peripherals", "todo", 3, null],
    ["Disable accounts and revoke sessions", "todo", 2, null],
    ["Collect badge and keys", "todo", 2, null],
    ["Archive mailbox and design files", "todo", 2, null],
    ["Close open tickets and reassign work", "todo", 1, null],
  ];
  offb.forEach((t, i) => insTask.run(2, t[0], t[1], t[2], t[3], i));

  console.log("Seeded database: %d users, %d assets, %d tickets", users.length, rows.length, tickets.length);
}

if (db.query("SELECT COUNT(*) AS c FROM users").get().c === 0) {
  seed();
}

export const company = {
  name: "Meridian Systems",
  itEmail: "it@meridian.io",
  enrollToken: process.env.AGENT_ENROLL_TOKEN || "meridian-enroll-dev",
};
