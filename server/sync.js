/**
 * Boot-time wiring between the SQLite working copy and Postgres.
 *
 * Start-up: ensure the schema exists, then either seed Postgres from the local
 * demo data (empty database) or replace the local data with what Postgres has
 * (a redeploy on ephemeral disk).
 */
import { db } from "./db.js";
import { PgMirror, bunPostgresClient } from "./pg.js";

const TABLES = db
  .query("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
  .all();

/** every table with its columns, primary key and current rows */
export function snapshotSqlite() {
  const snapshot = {};
  for (const { name, sql } of TABLES) {
    const info = db.query(`PRAGMA table_info("${name}")`).all();
    snapshot[name] = {
      ddl: sql,
      cols: info.map((c) => c.name),
      pk: info.filter((c) => c.pk > 0).map((c) => c.name),
      rows: db.query(`SELECT * FROM "${name}"`).all(),
    };
  }
  return snapshot;
}

const tablesIn = (target) =>
  target
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all()
    .map((r) => r.name);

/** replace a local working copy with the rows held in Postgres */
export function hydrate(data, target = db) {
  target.exec("PRAGMA foreign_keys = OFF");
  try {
    target.exec("BEGIN");
    for (const name of tablesIn(target)) {
      const rows = data[name] || [];
      target.query(`DELETE FROM "${name}"`).run();
      for (const row of rows) {
        const cols = Object.keys(row);
        const sql = `INSERT INTO "${name}" (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${cols
          .map(() => "?")
          .join(",")})`;
        target.query(sql).run(...cols.map((c) => row[c]));
      }
    }
    target.exec("COMMIT");
  } catch (err) {
    target.exec("ROLLBACK");
    throw err;
  } finally {
    target.exec("PRAGMA foreign_keys = ON");
  }
}

let mirror = null;
let timer = null;

export async function initPostgres(log = console) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    log.log("[pg] DATABASE_URL not set — SQLite only");
    return null;
  }

  const client = bunPostgresClient(url);
  mirror = new PgMirror(client, snapshotSqlite(), { log });
  await mirror.ensureSchema();

  if (await mirror.isEmpty()) {
    await mirror.sync();
    log.log("[pg] schema created, demo data pushed");
  } else {
    hydrate(await mirror.pull());
    log.log("[pg] local working copy hydrated from Postgres");
  }
  return mirror;
}

/** debounce a full push after a write; the dataset is small enough for this */
export function scheduleSync() {
  if (!mirror) return;
  if (timer) clearTimeout(timer);
  mirror.snapshot = snapshotSqlite();
  timer = setTimeout(() => {
    timer = null;
    mirror.sync();
  }, 600);
}

/** flush any pending push (used on shutdown) */
export async function flushSync() {
  if (!mirror) return;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  await mirror.sync();
}
