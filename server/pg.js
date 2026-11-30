/**
 * PostgreSQL mirror for the SQLite working copy.
 *
 * Render's free tier has an ephemeral disk, so the app keeps using SQLite in
 * process and mirrors the whole (small) dataset into Postgres:
 *   - on boot, the schema is created from the SQLite definition if missing
 *   - the first boot with an empty database pushes the seeded demo data
 *   - every later boot pulls the data back before the server starts listening
 *   - every write schedules a debounced push
 *
 * The driver is injected as `{ query(text, params) => rows }` so the same code
 * runs against Bun.SQL in production and PGlite in tests.
 */

const ident = (name) => `"${String(name).replace(/"/g, '""')}"`;

/** SQLite DDL is close enough to Postgres once these types are widened. */
function toPgDdl(sql) {
  return sql
    .replace(/\bAUTOINCREMENT\b/gi, "")
    .replace(/\bREAL\b/gi, "double precision")
    .replace(/\bBLOB\b/gi, "bytea");
}

export class PgMirror {
  constructor(client, snapshot, { log = console } = {}) {
    this.client = client;
    this.snapshot = snapshot;
    this.log = log;
    this.ready = false;
    this.queue = Promise.resolve();
  }

  async query(text, params = []) {
    return this.client.query(text, params);
  }

  /** create every table that does not exist yet, in dependency order */
  async ensureSchema() {
    for (const [table, { ddl }] of Object.entries(this.snapshot)) {
      if (!ddl) continue;
      await this.query(`CREATE TABLE IF NOT EXISTS ${ident(table)} ${toPgDdl(ddl).replace(/^CREATE TABLE (IF NOT EXISTS )?"?[\w]+"?/i, "").trim()}`);
    }
    this.ready = true;
  }

  async countRows(table) {
    const rows = await this.query(`SELECT count(*)::int AS n FROM ${ident(table)}`);
    return Number(rows?.[0]?.n ?? 0);
  }

  /** true when the database has no application data yet */
  async isEmpty(keyTable = "users") {
    if (!this.snapshot[keyTable]) return true;
    try {
      return (await this.countRows(keyTable)) === 0;
    } catch {
      return true;
    }
  }

  async push({ tables = Object.keys(this.snapshot) } = {}) {
    // Keep one consistent view for this transaction. scheduleSync replaces the
    // snapshot object whenever a write lands, so an in-flight push must not
    // mix rows captured at different times.
    const snapshot = this.snapshot;
    await this.query("BEGIN");
    try {
      for (const table of tables) {
        const { cols, pk, rows } = snapshot[table];
        const colList = cols.map(ident).join(",");
        const placeholders = cols.map((_, i) => `$${i + 1}`).join(",");
        const updates = cols
          .filter((c) => !pk.includes(c))
          .map((c) => `${ident(c)}=excluded.${ident(c)}`)
          .join(",");
        const conflict = pk.length ? ` ON CONFLICT (${pk.map(ident).join(",")}) DO UPDATE SET ${updates}` : "";

        if (!rows.length) {
          await this.query(`DELETE FROM ${ident(table)}`);
          continue;
        }

        const sql = `INSERT INTO ${ident(table)} (${colList}) VALUES (${placeholders})${conflict || ""}`;
        for (const row of rows) {
          await this.query(sql, cols.map((c) => row[c] ?? null));
        }

        if (pk.length === 1) {
          const key = pk[0];
          const values = rows.map((r) => r[key]);
          const args = values.map((_, i) => `$${i + 1}`).join(",");
          await this.query(`DELETE FROM ${ident(table)} WHERE ${ident(key)} NOT IN (${args})`, values);
        }
      }
      await this.query("COMMIT");
    } catch (err) {
      await this.query("ROLLBACK").catch(() => {});
      throw err;
    }
  }

  /** read everything back out of Postgres, keyed by table */
  async pull() {
    const out = {};
    for (const table of Object.keys(this.snapshot)) {
      out[table] = await this.query(`SELECT * FROM ${ident(table)}`);
    }
    return out;
  }

  /** serialise pushes so an overlapping debounce can't interleave */
  sync() {
    this.queue = this.queue.then(
      () => this.push(),
      () => this.push()
    );
    return this.queue.catch((err) => this.log.error("[pg] sync failed:", err.message));
  }
}

/** Bun's built-in Postgres client, no extra dependency. */
export function bunPostgresClient(url) {
  const sql = new Bun.SQL(url, { max: 4 });
  return {
    query: async (text, params = []) => sql.unsafe(text, params),
    close: () => sql.close(),
  };
}
