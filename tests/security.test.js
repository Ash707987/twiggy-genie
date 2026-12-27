import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
const { app } = await import("../src/server.js");
const { db, createUser, all } = await import("../src/store.js");
const { groupAction } = await import("../src/groups.js");
let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise((r) => server.close(r));
});
const p = {
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  budget: 10000,
};
async function post(path, body, token) {
  return fetch(base + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
}
test("signup stores a hash, login checks credentials, forged JWT denied", async () => {
  const email = randomUUID() + "@example.com",
    password = "a sufficiently long test password";
  const r = await post("/api/auth/signup", { email, password, profile: p });
  assert.equal(r.status, 200);
  const { token } = await r.json();
  const stored = await db
    .prepare("SELECT * FROM users WHERE email=?")
    .get(email);
  assert.notEqual(stored.password, password);
  assert.match(stored.password, /^\$2/);
  assert.equal(
    (await post("/api/auth/login", { email, password: "incorrect" })).status,
    401,
  );
  assert.equal(
    (await post("/api/auth/login", { email, password })).status,
    200,
  );
  const forged = token.slice(0, -8) + "tampered";
  assert.equal((await post("/api/tools/view_cart", {}, forged)).status, 401);
});
test("unknown tool and malformed quantity cannot mutate cart", async () => {
  const token = (await (await post("/api/eval/token", p)).json()).token;
  assert.equal((await post("/api/tools/not_a_tool", {}, token)).status, 404);
  assert.equal(
    (
      await post(
        "/api/tools/add_to_cart",
        { dish_id: "D0001", quantity: 1, user_id: "someone" },
        token,
      )
    ).status,
    400,
  );
});
test("group preview invalidates when participant profile changes", async () => {
  const host = (await createUser({ ...p, allergens: [] })).id,
    guest = (await createUser({ ...p, allergens: [] })).id;
  const rs = await all("restaurants");
  const d = (await all("dishes")).find(
    (d) =>
      d.veg_type === "veg" &&
      rs.some(
        (r) => r.id === d.restaurant_id && r.city === p.city && r.is_open,
      ),
  );
  const g = await groupAction(host, "create", { name: "Secure group" });
  await groupAction(guest, "join", { invite: g.invite });
  await groupAction(guest, "add", { id: g.id, dish_id: d.id, quantity: 1 });
  const f = await groupAction(host, "preview", { id: g.id });
  await db
    .prepare("UPDATE users SET profile=? WHERE id=?")
    .run(
      JSON.stringify({ ...p, allergens: [], address: "changed address" }),
      guest,
    );
  await assert.rejects(
    async () =>
      await groupAction(host, "checkout", {
        id: g.id,
        confirmation_id: f.confirmation_id,
      }),
    /INVALID_CONFIRMATION/,
  );
});
