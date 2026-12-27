import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { db, all, opaque } from "./store.js";
import { effectiveProfile, constraintDish } from "./constraints.js";
import { eligible, eta } from "./commerce.js";
if (!(await db.hasColumn("group_previews", "binding")))
  await db.exec(
    "ALTER TABLE group_previews ADD COLUMN binding TEXT NOT NULL DEFAULT ''",
  );
export async function groupAction(userId, action, args = {}) {
  return db.transaction(() => groupInternal(userId, action, args));
}
async function groupInternal(userId, action, args = {}) {
  if (action === "create") {
    const id = randomUUID(),
      invite = opaque();
    await db
      .prepare("INSERT INTO groups(id,owner_id,name,invite) VALUES(?,?,?,?)")
      .run(id, userId, args.name, invite);
    await db.prepare("INSERT INTO group_members VALUES(?,?)").run(id, userId);
    return { id, invite };
  }
  if (action === "join") {
    const g = await db
      .prepare("SELECT * FROM groups WHERE invite=? AND closed=0")
      .get(args.invite);
    if (!g) throw Error("INVITE_NOT_FOUND");
    await db
      .prepare("INSERT OR IGNORE INTO group_members VALUES(?,?)")
      .run(g.id, userId);
    return { id: g.id };
  }
  const g = await db.prepare("SELECT * FROM groups WHERE id=?").get(args.id);
  if (
    !g ||
    !(await db
      .prepare("SELECT 1 FROM group_members WHERE group_id=? AND user_id=?")
      .get(g.id, userId))
  )
    throw Error("GROUP_NOT_FOUND");
  const owner = () => {
    if (g.owner_id !== userId) throw Error("HOST_ONLY");
  };
  const items = async () =>
    await db.prepare("SELECT * FROM group_items WHERE group_id=?").all(g.id);
  const dishes = await all("dishes"),
    restaurants = await all("restaurants");
  async function validated() {
    const rows = await items(),
      totals = new Map(),
      ids = new Set();
    if (!rows.length) throw Error("EMPTY_CART");
    for (const row of rows) {
      const d = dishes.find((d) => d.id === row.dish_id),
        r = restaurants.find((r) => r.id === d?.restaurant_id),
        p = await effectiveProfile(row.user_id);
      if (!d || !r || !r.is_open) throw Error("RESTAURANT_CLOSED");
      if (!eligible(d, p) || !constraintDish(d, r, p, eta))
        throw Error("PARTICIPANT_RESTRICTION");
      const host = await effectiveProfile(g.owner_id);
      if (r.city !== p.city || p.city !== host.city)
        throw Error("CITY_MISMATCH");
      ids.add(r.id);
      totals.set(
        row.user_id,
        (totals.get(row.user_id) || 0) + d.price * row.quantity,
      );
    }
    if (ids.size > 1) throw Error("ONE_RESTAURANT_PER_CART");
    for (const [id, total] of totals) {
      const p = await effectiveProfile(id);
      if (
        total > p.budget ||
        (p.request.strict_budget && total >= p.request.max_total)
      )
        throw Error("PARTICIPANT_BUDGET_EXCEEDED");
    }
    const total = [...totals.values()].reduce((s, t) => s + t, 0);
    if (total > (await effectiveProfile(g.owner_id)).budget)
      throw Error("HOST_BUDGET_EXCEEDED");
    return {
      rows,
      total,
      subtotals: [...totals].map(([user_id, total]) => ({ user_id, total })),
    };
  }
  const view = async () => ({
    id: g.id,
    name: g.name,
    owner: g.owner_id === userId,
    closed: !!g.closed,
    version: g.version,
    items: (await items()).map((row) => ({
      ...row,
      name: dishes.find((d) => d.id === row.dish_id)?.name,
      price: dishes.find((d) => d.id === row.dish_id)?.price,
    })),
    invite: g.owner_id === userId ? g.invite : undefined,
  });
  if (action === "view") return view();
  if (g.closed) throw Error("GROUP_CLOSED");
  if (action === "add") {
    try {
      const d = dishes.find((d) => d.id === args.dish_id);
      if (!d) throw Error("DISH_NOT_FOUND");
      await db
        .prepare("INSERT INTO group_items VALUES(?,?,?,?,?)")
        .run(randomUUID(), g.id, userId, args.dish_id, args.quantity);
      await validated();
      await db
        .prepare("UPDATE groups SET version=version+1 WHERE id=?")
        .run(g.id);
      return await groupAction(userId, "view", { id: g.id });
    } catch (e) {
      throw e;
    }
  }
  if (action === "remove") {
    const row = await db
      .prepare("SELECT * FROM group_items WHERE id=? AND group_id=?")
      .get(args.item_id, g.id);
    if (!row || (row.user_id !== userId && g.owner_id !== userId))
      throw Error("ITEM_NOT_FOUND");
    await db.prepare("DELETE FROM group_items WHERE id=?").run(row.id);
    await db
      .prepare("UPDATE groups SET version=version+1 WHERE id=?")
      .run(g.id);
    return await groupAction(userId, "view", { id: g.id });
  }
  const binding = async () =>
    createHash("sha256")
      .update(
        JSON.stringify([
          await effectiveProfile(g.owner_id),
          await Promise.all(
            (await items()).map(async (i) => [
              i,
              await effectiveProfile(i.user_id),
            ]),
          ),
        ]),
      )
      .digest("hex");
  owner();
  if (action === "preview") {
    const v = await validated(),
      confirmation_id = opaque();
    await db
      .prepare(
        "INSERT INTO group_previews(id,group_id,version,expires,consumed,binding) VALUES(?,?,?,?,0,?)",
      )
      .run(
        confirmation_id,
        g.id,
        g.version,
        Date.now() + 300000,
        await binding(),
      );
    return {
      ...(await view()),
      total: v.total,
      subtotals: v.subtotals,
      confirmation_id,
      requires_additional_approval: v.total > 2000,
    };
  }
  if (action === "checkout") {
    try {
      const p = await db
        .prepare("SELECT * FROM group_previews WHERE id=? AND group_id=?")
        .get(args.confirmation_id, g.id);
      if (
        !p ||
        p.consumed ||
        p.expires < Date.now() ||
        p.version !== g.version ||
        p.binding !== (await binding())
      )
        throw Error("INVALID_CONFIRMATION");
      const v = await validated();
      if (v.total > 2000 && !args.high_value_approved)
        throw Error("ADDITIONAL_APPROVAL_REQUIRED");
      const id = randomUUID();
      const hostProfile = await effectiveProfile(g.owner_id);
      const snapshot = {
        version: g.version,
        items: v.rows.map((i) => ({
          ...dishes.find((d) => d.id === i.dish_id),
          ...i,
        })),
        total: v.total,
        currency: "INR",
        eta_minutes: Math.max(
          ...v.rows.map((i) => {
            const d = dishes.find((d) => d.id === i.dish_id);
            return eta(
              d,
              restaurants.find((r) => r.id === d.restaurant_id),
              hostProfile,
            );
          }),
        ),
        group_id: g.id,
      };
      await db
        .prepare("INSERT INTO orders VALUES(?,?,?,?,0)")
        .run(id, userId, JSON.stringify(snapshot), Date.now());
      await db
        .prepare("UPDATE group_previews SET consumed=1 WHERE id=?")
        .run(p.id);
      await db.prepare("UPDATE groups SET closed=1 WHERE id=?").run(g.id);
      return { order_id: id, status: "PLACED" };
    } catch (e) {
      throw e;
    }
  }
  throw Error("UNKNOWN_ACTION");
}
