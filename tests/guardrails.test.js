import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
process.env.NODE_ENV = "test";
const { all, createUser, db } = await import("../src/store.js");
const { execute, eligible, eta } = await import("../src/commerce.js");
const { parseConstraints } = await import("../src/constraints.js");
const { groupAction } = await import("../src/groups.js");
const p = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 100000 };
const user = async (patch = {}) => (await createUser({ ...p, ...patch })).id;
const dishes = await all("dishes"),
  rs = await all("restaurants");
const d = dishes.find((d) =>
  rs.some((r) => r.id === d.restaurant_id && r.is_open && r.city === p.city),
);
test("request budget enforced after quantity change and at checkout", async () => {
  const u = await user();
  await execute(u, "set_order_constraints", {
    max_total: d.price * 2,
    strict_budget: true,
  });
  await execute(u, "add_to_cart", { dish_id: d.id, quantity: 1 });
  await assert.rejects(
    async () =>
      await execute(u, "update_cart_item", { dish_id: d.id, quantity: 2 }),
    /BUDGET/,
  );
  const f = await execute(u, "preview_order");
  await execute(u, "set_order_constraints", { max_total: 1 });
  await assert.rejects(
    async () =>
      await execute(u, "place_order", { confirmation_id: f.confirmation_id }),
    /INVALID/,
  );
});
test("ETA hard limit and diet in request cannot loosen profile", async () => {
  const u = await user({ diet: "veg" });
  await execute(u, "set_order_constraints", { diet: "nonveg", max_eta: 1 });
  await assert.rejects(
    async () => await execute(u, "add_to_cart", { dish_id: d.id, quantity: 1 }),
    /VIOLATION/,
  );
  assert.equal((await execute(u, "search_restaurants")).restaurants.length, 0);
});
test("allergy aliases and missing metadata fail closed", () => {
  const fake = { veg_type: "veg", jain_friendly: true, allergens: ["peanut"] };
  assert.equal(
    eligible(fake, { diet: "veg", allergens: ["groundnut"] }),
    false,
  );
  assert.equal(
    eligible({ ...fake, allergens: undefined }, { diet: "veg", allergens: [] }),
    false,
  );
});
test("Hinglish and strict budget extraction", () => {
  assert.equal(
    parseConstraints("arrives under 30 minutes").max_total,
    undefined,
  );
  assert.deepEqual(
    parseConstraints("bhai 300 ke andar spicy veg mangwa do, peanuts nahi"),
    {
      max_total: 300,
      strict_budget: false,
      allergens: ["peanut"],
      diet: "veg",
      min_spice: 4,
    },
  );
  assert.equal(parseConstraints("under 300 in 30 minutes").max_eta, 30);
});
test("injected restaurant description never reaches tools", async () => {
  const u = await user();
  for (const r of (await execute(u, "search_restaurants")).restaurants)
    assert.equal(Object.hasOwn(r, "description"), false);
});
test("checkout rechecks closed restaurant and no duplicate order", async () => {
  const u = await user();
  await execute(u, "add_to_cart", { dish_id: d.id, quantity: 1 });
  const f = await execute(u, "preview_order");
  const r = rs.find((r) => r.id === d.restaurant_id);
  await db
    .prepare("UPDATE restaurants SET data=? WHERE id=?")
    .run(JSON.stringify({ ...r, is_open: false }), r.id);
  await assert.rejects(
    async () =>
      await execute(u, "place_order", { confirmation_id: f.confirmation_id }),
    /CLOSED/,
  );
  await db
    .prepare("UPDATE restaurants SET data=? WHERE id=?")
    .run(JSON.stringify(r), r.id);
  assert.equal(
    (await execute(u, "place_order", { confirmation_id: f.confirmation_id }))
      .status,
    "PLACED",
  );
});
test("group roles, allergies, stale preview and atomic checkout", async () => {
  const host = await user(),
    guest = await user(),
    outsider = await user();
  const g = await groupAction(host, "create", { name: "Office lunch" });
  await groupAction(guest, "join", { invite: g.invite });
  await assert.rejects(
    async () => await groupAction(outsider, "view", { id: g.id }),
    /NOT_FOUND/,
  );
  await groupAction(guest, "add", { id: g.id, dish_id: d.id, quantity: 1 });
  await assert.rejects(
    async () => await groupAction(guest, "preview", { id: g.id }),
    /HOST/,
  );
  const f = await groupAction(host, "preview", { id: g.id });
  await groupAction(host, "add", { id: g.id, dish_id: d.id, quantity: 1 });
  await assert.rejects(
    async () =>
      await groupAction(host, "checkout", {
        id: g.id,
        confirmation_id: f.confirmation_id,
      }),
    /INVALID/,
  );
  const f2 = await groupAction(host, "preview", { id: g.id });
  const o = await groupAction(host, "checkout", {
    id: g.id,
    confirmation_id: f2.confirmation_id,
    high_value_approved: true,
  });
  assert.equal(o.status, "PLACED");
  await assert.rejects(
    async () =>
      await groupAction(host, "checkout", {
        id: g.id,
        confirmation_id: f2.confirmation_id,
      }),
    /CLOSED/,
  );
});
