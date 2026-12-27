import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import { mkdirSync } from "node:fs";

pg.types.setTypeParser(20, Number);
const context = new AsyncLocalStorage();
const databaseUrl =
  process.env.DB_PATH === ":memory:"
    ? process.env.TEST_DATABASE_URL
    : process.env.DATABASE_URL;
const postgres = Boolean(databaseUrl);
const { DatabaseSync } = postgres ? {} : await import("node:sqlite");
const connectionUrl = databaseUrl ? new URL(databaseUrl) : null;
const testSchema =
  postgres && process.env.DB_PATH === ":memory:"
    ? `twiggy_test_${process.pid}`
    : null;
if (connectionUrl?.searchParams.get("sslmode") === "require")
  connectionUrl.searchParams.set("sslmode", "verify-full");
mkdirSync("var", { recursive: true });
const sqlite = postgres
  ? null
  : new DatabaseSync(process.env.DB_PATH || "var/twiggy.sqlite");
const pool = postgres
  ? new pg.Pool({
      connectionString: connectionUrl.toString(),
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 20000,
      allowExitOnIdle: true,
      ...(testSchema ? { options: `-c search_path=${testSchema}` } : {}),
    })
  : null;
if (testSchema) await pool.query(`CREATE SCHEMA IF NOT EXISTS ${testSchema}`);
pool?.on("error", () => console.error("DATABASE_POOL_CONNECTION_ERROR"));
let queue = Promise.resolve();
async function exclusive(fn) {
  const before = queue;
  let release;
  queue = new Promise((r) => (release = r));
  await before;
  try {
    return await fn();
  } finally {
    release();
  }
}
function sqlForPostgres(sql) {
  let i = 0;
  let result = sql
    .replace(/\?/g, () => "$" + ++i)
    .replace(/\browid\b/g, "sequence");
  if (/INSERT OR IGNORE/i.test(result)) {
    result = result.replace(/INSERT OR IGNORE/i, "INSERT");
    result += " ON CONFLICT DO NOTHING";
  }
  return result;
}
async function query(sql, args = []) {
  const current = context.getStore();
  if (postgres) {
    const client = current?.client || pool;
    return client.query(sqlForPostgres(sql), args);
  }
  const run = () => {
    const statement = sqlite.prepare(sql);
    return /^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)
      ? { rows: statement.all(...args) }
      : statement.run(...args);
  };
  return current ? run() : exclusive(run);
}
export const db = {
  dialect: postgres ? "postgres" : "sqlite",
  prepare(sql) {
    return {
      async all(...args) {
        return (await query(sql, args)).rows || [];
      },
      async get(...args) {
        return (await query(sql, args)).rows?.[0];
      },
      async run(...args) {
        const r = await query(sql, args);
        return {
          changes: r.rowCount ?? r.changes,
          lastInsertRowid: r.lastInsertRowid,
        };
      },
    };
  },
  async exec(sql) {
    if (postgres) {
      sql = sql
        .replace(/PRAGMA[^;]*;/g, "")
        .replace(/\b(created|expires|occurred) INTEGER\b/g, "$1 BIGINT")
        .replace(
          "role TEXT NOT NULL,text TEXT NOT NULL);",
          "role TEXT NOT NULL,text TEXT NOT NULL,sequence BIGSERIAL);",
        );
      if (!sql.trim()) return;
      return (context.getStore()?.client || pool).query(sql);
    }
    const fn = () => sqlite.exec(sql);
    return context.getStore() ? fn() : exclusive(fn);
  },
  async transaction(fn) {
    if (context.getStore()) return fn();
    if (postgres) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(781234567)");
        const value = await context.run({ client }, fn);
        await client.query("COMMIT");
        return value;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    }
    return exclusive(async () => {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const result = await context.run({ sqlite: true }, fn);
        sqlite.exec("COMMIT");
        return result;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    });
  },
  async hasColumn(table, column) {
    if (!/^[a-z_]+$/.test(table)) throw Error("INVALID_TABLE");
    if (postgres)
      return Boolean(
        (
          await query(
            "SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? AND column_name=?",
            [table, column],
          )
        ).rows.length,
      );
    return (await query(`PRAGMA table_info(${table})`)).rows.some(
      (c) => c.name === column,
    );
  },
  async close() {
    if (pool) await pool.end();
    else sqlite.close();
  },
};
