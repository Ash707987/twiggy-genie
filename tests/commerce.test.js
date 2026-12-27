import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { all, createUser, db } = await import("../src/store.js");
const { execute, eligible } = await import("../src/commerce.js");
const p = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 100000 };
const user = () => createUser(p).id;
const available = () =>
  all("dishes").find((d) =>
    all("restaurants").some(
      (r) => r.id === d.restaurant_id && r.city === p.city && r.is_open,
    ),
  );
test("seed preserves all dataset records", () => {
  assert.equal(all("restaurants").length, 120);
  assert.equal(all("dishes").length, 3000);
});
test("diet and allergen matrix", () => {
  for (const d of all("dishes")) {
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
test("cart isolation, checkout replay and ownership", () => {
  const a = user(),
    b = user(),
    d = available();
  execute(a, "add_to_cart", { dish_id: d.id, quantity: 1 });
  assert.equal(execute(b, "view_cart").total, 0);
  const preview = execute(a, "preview_order");
  assert.throws(() =>
    execute(b, "place_order", { confirmation_id: preview.confirmation_id }),
  );
  const o = execute(a, "place_order", {
    confirmation_id: preview.confirmation_id,
  });
  assert.throws(() =>
    execute(a, "place_order", { confirmation_id: preview.confirmation_id }),
  );
  assert.throws(() => execute(b, "track_order", { order_id: o.order_id }));
  assert.equal(
    execute(a, "track_order", { order_id: o.order_id }).status,
    "PLACED",
  );
});
test("mutations invalidate preview", () => {
  const a = user(),
    d = available();
  execute(a, "add_to_cart", { dish_id: d.id, quantity: 1 });
  const f = execute(a, "preview_order");
  execute(a, "update_cart_item", { dish_id: d.id, quantity: 2 });
  assert.throws(() =>
    execute(a, "place_order", { confirmation_id: f.confirmation_id }),
  );
});
test("budget and closed restaurant enforcement", () => {
  const d = available(),
    u = createUser({ ...p, budget: 1 }).id;
  assert.throws(
    () => execute(u, "add_to_cart", { dish_id: d.id, quantity: 1 }),
    /BUDGET/,
  );
  const closed = all("restaurants").find((r) => !r.is_open);
  const item = all("dishes").find((d) => d.restaurant_id === closed.id);
  assert.throws(
    () => execute(user(), "add_to_cart", { dish_id: item.id, quantity: 1 }),
    /CLOSED/,
  );
});
test("expiry and high value approvals", () => {
  const u = user(),
    d = available();
  execute(u, "add_to_cart", { dish_id: d.id, quantity: 20 });
  const f = execute(u, "preview_order");
  assert.throws(
    () => execute(u, "place_order", { confirmation_id: f.confirmation_id }),
    /ADDITIONAL/,
  );
  db.prepare("UPDATE confirmations SET expires=0 WHERE id=?").run(
    f.confirmation_id,
  );
  assert.throws(
    () =>
      execute(u, "place_order", {
        confirmation_id: f.confirmation_id,
        high_value_approved: true,
      }),
    /INVALID/,
  );
});
