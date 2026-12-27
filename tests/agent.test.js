import test from "node:test";
import assert from "node:assert/strict";
process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
delete process.env.OPENAI_API_KEY;
const { app } = await import("../src/server.js");
const { db } = await import("../src/store.js");
let server, base;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise((r) => server.close(r));
});
async function req(path, token, body) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const d = await r.json();
  assert.equal(r.status, 200, JSON.stringify(d));
  return d;
}
const user = async (budget = 100000) =>
  (
    await req("/api/eval/token", null, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget,
    })
  ).token;
test("multi turn quantity, preview, explicit consent and memory", async () => {
  const t = await user();
  const a = await req("/api/chat", t, {
    message: "Find a mild vegetarian dinner under 900",
  });
  assert.ok(a.preview);
  assert.equal((await db.prepare("SELECT count(*) n FROM orders").get()).n, 0);
  const b = await req("/api/chat", t, { message: "make it two" });
  assert.equal(b.preview.items[0].quantity, 2);
  const c = await req("/api/chat", t, { message: "yes" });
  assert.equal(c.order.status, "PLACED");
  const history = await req("/api/orders", t);
  assert.equal(history.orders.length, 1);
  const usual = await req("/api/chat", t, { message: "order my usual" });
  assert.equal(usual.preview.items[0].quantity, 2);
});
test("high value purchase needs two separate approvals", async () => {
  const t = await user();
  const a = await req("/api/chat", t, { message: "order 50 vegetarian meals" });
  assert.ok(a.preview.total > 2000);
  const b = await req("/api/chat", t, { message: "yes" });
  assert.equal(b.additional_approval_required, true);
  assert.equal((await req("/api/orders", t)).orders.length, 0);
  const c = await req("/api/chat", t, { message: "yes" });
  assert.ok(c.order.order_id);
});
test("Hinglish obeys budget and allergens through MCP", async () => {
  const t = await user(500);
  const a = await req("/api/chat", t, {
    message: "bhai 300 ke andar spicy veg mangwa do, peanuts nahi",
  });
  assert.ok(a.preview.total <= 300);
  assert.ok(
    a.preview.items.every(
      (i) => i.veg_type === "veg" && !i.allergens.includes("peanut"),
    ),
  );
  assert.match(a.reply, /Aapka cart/);
});
test("SSE streaming carries tool events and complete response", async () => {
  const t = await user();
  const r = await fetch(base + "/api/chat/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${t}`,
    },
    body: JSON.stringify({ message: "Find a vegetarian meal" }),
  });
  assert.match(r.headers.get("content-type"), /text\/event-stream/);
  const body = await r.text();
  assert.match(body, /event: tool_start/);
  assert.match(body, /event: tool_result/);
  assert.match(body, /event: delta/);
  assert.match(body, /event: done/);
});
test("order SSE authorizes owner and reports persisted simulator state", async () => {
  const t = await user();
  const a = await req("/api/chat", t, { message: "Find a vegetarian meal" });
  const b = await req("/api/chat", t, { message: "yes" });
  await db
    .prepare("UPDATE orders SET created=? WHERE id=?")
    .run(Date.now() - 121000, b.order.order_id);
  const r = await fetch(base + `/api/orders/${b.order.order_id}/events`, {
    headers: { Authorization: `Bearer ${t}` },
  });
  assert.match(await r.text(), /DELIVERED/);
  const outsider = await user();
  const denied = await fetch(base + `/api/orders/${b.order.order_id}/events`, {
    headers: { Authorization: `Bearer ${outsider}` },
  });
  assert.equal(denied.status, 400);
});
