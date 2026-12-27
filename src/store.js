import { readFileSync } from "node:fs";
import { db } from "./database.js";
export { db } from "./database.js";
import { randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
await db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,profile TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS restaurants(id TEXT PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dishes(id TEXT PRIMARY KEY,restaurant_id TEXT NOT NULL REFERENCES restaurants(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS carts(user_id TEXT PRIMARY KEY REFERENCES users(id),version INTEGER NOT NULL DEFAULT 0,items TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS confirmations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),version INTEGER NOT NULL,expires INTEGER NOT NULL,consumed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),data TEXT NOT NULL,created INTEGER NOT NULL,cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),role TEXT NOT NULL,text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS orders_user_created ON orders(user_id,created);
CREATE INDEX IF NOT EXISTS messages_user ON messages(user_id);
CREATE INDEX IF NOT EXISTS confirmations_user ON confirmations(user_id);`);
const seedSchemas = {
  restaurants: z.object({
    id: z.string().regex(/^R\d{3}$/),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    description: z.string(),
    lat: z.number(),
    lng: z.number(),
    rating: z.number().min(0).max(5),
    open_hours: z.string(),
    is_open: z.boolean(),
    price_band: z.number().int().min(1).max(4),
  }),
  dishes: z.object({
    id: z.string().regex(/^D\d{4}$/),
    restaurant_id: z.string(),
    name: z.string(),
    veg_type: z.enum(["veg", "egg", "nonveg"]),
    jain_friendly: z.boolean(),
    spice_level: z.number().int().min(0).max(5),
    allergens: z.array(z.string()),
    price: z.number().int().positive(),
    prep_minutes: z.number().positive(),
    rating: z.number().min(0).max(5),
  }),
};
export async function seed() {
  return db.transaction(async () => {
    for (const name of ["restaurants", "dishes"]) {
      const rows = JSON.parse(readFileSync(`data/${name}.json`, "utf8")).map(
        (row) => seedSchemas[name].parse(row),
      );
      for (let offset = 0; offset < rows.length; offset += 100) {
        const batch = rows.slice(offset, offset + 100),
          values = batch.flatMap((row) =>
            name === "restaurants"
              ? [row.id, JSON.stringify(row)]
              : [row.id, row.restaurant_id, JSON.stringify(row)],
          );
        await db
          .prepare(
            `INSERT OR IGNORE INTO ${name} VALUES ${batch.map(() => (name === "restaurants" ? "(?,?)" : "(?,?,?)")).join(",")}`,
          )
          .run(...values);
      }
    }
  });
}
await seed();
await db.exec(`CREATE TABLE IF NOT EXISTS constraints_state(user_id TEXT PRIMARY KEY REFERENCES users(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agent_sessions(user_id TEXT PRIMARY KEY REFERENCES users(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS groups(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,invite TEXT NOT NULL UNIQUE,version INTEGER NOT NULL DEFAULT 0,closed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS group_items(id TEXT PRIMARY KEY,group_id TEXT NOT NULL REFERENCES groups(id),user_id TEXT NOT NULL REFERENCES users(id),dish_id TEXT NOT NULL,quantity INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS group_members(group_id TEXT NOT NULL REFERENCES groups(id),user_id TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(group_id,user_id));
CREATE TABLE IF NOT EXISTS group_previews(id TEXT PRIMARY KEY,group_id TEXT NOT NULL,version INTEGER NOT NULL,expires INTEGER NOT NULL,consumed INTEGER NOT NULL DEFAULT 0);`);
export const readState = async (table, id) =>
  JSON.parse(
    (
      await db
        .prepare(
          `SELECT data FROM ${table === "agent_sessions" ? "agent_sessions" : "constraints_state"} WHERE user_id=?`,
        )
        .get(id)
    )?.data || "{}",
  );
export const writeState = async (table, id, data) =>
  await db
    .prepare(
      `INSERT INTO ${table === "agent_sessions" ? "agent_sessions" : "constraints_state"} VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data`,
    )
    .run(id, JSON.stringify(data));
export const all = async (table) =>
  (
    await db
      .prepare(
        `SELECT data FROM ${table === "restaurants" ? "restaurants" : "dishes"}`,
      )
      .all()
  ).map((x) => JSON.parse(x.data));
export const getUser = async (id) => {
  const u = await db.prepare("SELECT * FROM users WHERE id=?").get(id);
  if (!u) throw Error("UNAUTHORIZED");
  return { ...u, profile: JSON.parse(u.profile) };
};
export async function createUser(profile, email = null, password = null) {
  return db.transaction(async () => {
    const id = randomUUID();
    await db
      .prepare("INSERT INTO users VALUES(?,?,?,?)")
      .run(id, email, password, JSON.stringify(profile));
    await db.prepare("INSERT INTO carts(user_id) VALUES(?)").run(id);
    return await getUser(id);
  });
}
export const cart = async (id) => {
  const c = await db.prepare("SELECT * FROM carts WHERE user_id=?").get(id);
  return { ...c, items: JSON.parse(c.items) };
};
export const saveCart = async (id, items) =>
  await db
    .prepare("UPDATE carts SET items=?,version=version+1 WHERE user_id=?")
    .run(JSON.stringify(items), id);
export const opaque = () => randomBytes(32).toString("hex");
