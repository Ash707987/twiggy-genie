import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { all, createUser, db } = await import("../src/store.js");
const { execute, eligible } = await import("../src/commerce.js");
const p = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 100000 };
const user = async () => (await createUser(p)).id;
const available = async () => {
  const dishes = await all("dishes"),
    restaurants = await all("restaurants");
  return dishes.find((d) =>
    restaurants.some(
      (r) => r.id === d.restaurant_id && r.city === p.city && r.is_open,
    ),
  );
};
test("seed preserves all dataset records", async () => {
  assert.equal((await all("restaurants")).length, 120);
  assert.equal((await all("dishes")).length, 3000);
});
test("diet and allergen matrix", async () => {
  for (const d of await all("dishes")) {
    assert.equal(
      eligible(d, { diet: "veg", allergens: [] }),
      d.veg_type === "veg",
    );
    assert.equal(
      eligible(d, { diet: "jain", allergens: [] }),
      d.veg_type === "veg" && d.jain_friendly,
    );
    assert.equal(
      eligible(d, { diet: "eggetarian", allergens: [] }),
      d.veg_type !== "nonveg",
    );
    for (const a of d.allergens)
      assert.equal(eligible(d, { diet: "nonveg", allergens: [a] }), false);
  }
});
test("cart isolation, checkout replay and ownership", async () => {
  const a = await user(),
    b = await user(),
    d = await available();
  await execute(a, "add_to_cart", { dish_id: d.id, quantity: 1 });
  assert.equal((await execute(b, "view_cart")).total, 0);
  const preview = await execute(a, "preview_order");
  await assert.rejects(
    async () =>
      await execute(b, "place_order", {
        confirmation_id: preview.confirmation_id,
      }),
  );
  const o = await execute(a, "place_order", {
    confirmation_id: preview.confirmation_id,
  });
  await assert.rejects(
    async () =>
      await execute(a, "place_order", {
        confirmation_id: preview.confirmation_id,
      }),
  );
  await assert.rejects(
    async () => await execute(b, "track_order", { order_id: o.order_id }),
  );
  assert.equal(
    (await execute(a, "track_order", { order_id: o.order_id })).status,
    "PLACED",
  );
});
test("mutations invalidate preview", async () => {
  const a = await user(),
    d = await available();
  await execute(a, "add_to_cart", { dish_id: d.id, quantity: 1 });
  const f = await execute(a, "preview_order");
  await execute(a, "update_cart_item", { dish_id: d.id, quantity: 2 });
  await assert.rejects(
    async () =>
      await execute(a, "place_order", { confirmation_id: f.confirmation_id }),
  );
});
test("budget and closed restaurant enforcement", async () => {
  const d = await available(),
    u = (await createUser({ ...p, budget: 1 })).id;
  await assert.rejects(
    async () => await execute(u, "add_to_cart", { dish_id: d.id, quantity: 1 }),
    /BUDGET/,
  );
  const closed = (await all("restaurants")).find((r) => !r.is_open);
  const item = (await all("dishes")).find((d) => d.restaurant_id === closed.id);
  await assert.rejects(
    async () =>
      await execute(await user(), "add_to_cart", {
        dish_id: item.id,
        quantity: 1,
      }),
    /CLOSED/,
  );
});
test("expiry and high value approvals", async () => {
  const u = await user(),
    d = await available();
  await execute(u, "add_to_cart", { dish_id: d.id, quantity: 20 });
  const f = await execute(u, "preview_order");
  await assert.rejects(
    async () =>
      await execute(u, "place_order", { confirmation_id: f.confirmation_id }),
    /ADDITIONAL/,
  );
  await db
    .prepare("UPDATE confirmations SET expires=0 WHERE id=?")
    .run(f.confirmation_id);
  await assert.rejects(
    async () =>
      await execute(u, "place_order", {
        confirmation_id: f.confirmation_id,
        high_value_approved: true,
      }),
    /INVALID/,
  );
});
