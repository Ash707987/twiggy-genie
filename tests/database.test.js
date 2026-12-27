import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
process.env.DB_PATH = ":memory:";
process.env.NODE_ENV = "test";
const { db, createUser, getUser, all } = await import("../src/store.js");
const { execute } = await import("../src/commerce.js");
const profile = {
  diet: "nonveg",
  allergens: [],
  city: "Bengaluru",
  budget: 100000,
};
const rs = await all("restaurants"),
  dishes = await all("dishes");
const dish = dishes.find((d) =>
  rs.some(
    (r) => r.id === d.restaurant_id && r.city === profile.city && r.is_open,
  ),
);
test("transaction rollback leaves no partial user", async () => {
  const id = randomUUID();
  await assert.rejects(
    () =>
      db.transaction(async () => {
        await db
          .prepare("INSERT INTO users VALUES(?,?,?,?)")
          .run(id, null, null, JSON.stringify(profile));
        throw Error("FORCED_ROLLBACK");
      }),
    /FORCED/,
  );
  await assert.rejects(() => getUser(id), /UNAUTHORIZED/);
});
test("concurrent checkout consumes a confirmation exactly once", async () => {
  const u = await createUser(profile);
  await execute(u.id, "add_to_cart", { dish_id: dish.id, quantity: 1 });
  const p = await execute(u.id, "preview_order");
  const results = await Promise.allSettled([
    execute(u.id, "place_order", { confirmation_id: p.confirmation_id }),
    execute(u.id, "place_order", { confirmation_id: p.confirmation_id }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await execute(u.id, "order_history")).orders.length, 1);
});
test("concurrent cart edits preserve both quantities", async () => {
  const u = await createUser(profile);
  await Promise.all([
    execute(u.id, "add_to_cart", { dish_id: dish.id, quantity: 1 }),
    execute(u.id, "add_to_cart", { dish_id: dish.id, quantity: 1 }),
  ]);
  assert.equal((await execute(u.id, "view_cart")).items[0].quantity, 2);
});
