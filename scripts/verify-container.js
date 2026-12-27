import { readFileSync, writeFileSync } from "node:fs";
const base = process.argv[2];
if (!base) throw Error("Supply the container HTTP base URL");
async function request(path, token, body) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error);
  return d;
}
if (process.argv.includes("--after-restart")) {
  const state = JSON.parse(readFileSync("work/container-state.json", "utf8"));
  const order = await request("/api/orders/" + state.order_id, state.token);
  if (order.status !== "CANCELLED") throw Error("RESTART_PERSISTENCE_FAILED");
  const report = JSON.parse(
    readFileSync("outputs/container-verification.json", "utf8"),
  );
  report.restart_persistence = true;
  writeFileSync(
    "outputs/container-verification.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} else {
  const { token } = await request("/api/eval/token", null, {
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  });
  const first = await request("/api/chat", token, {
    message: "Find a vegetarian dinner under 500",
  });
  if (!first.preview) throw Error("PREVIEW_FAILED");
  if ((await request("/api/orders", token)).orders.length)
    throw Error("ORDER_WITHOUT_CONSENT");
  const approved = await request("/api/chat", token, { message: "yes" });
  if (!approved.order) throw Error("CHECKOUT_FAILED");
  const tracked = await request(
    "/api/orders/" + approved.order.order_id,
    token,
  );
  if (tracked.status !== "PLACED") throw Error("TRACKING_FAILED");
  const cancelled = await request(
    "/api/orders/" + approved.order.order_id + "/cancel",
    token,
    {},
  );
  if (cancelled.status !== "CANCELLED") throw Error("CANCELLATION_FAILED");
  writeFileSync(
    "work/container-state.json",
    JSON.stringify({ token, order_id: approved.order.order_id }),
  );
  const report = {
    generated_at: new Date().toISOString(),
    image: "twiggy-genie:local",
    production_startup: true,
    authenticated_mcp_chat: true,
    preview_before_order: true,
    confirmed_checkout: true,
    tracking: true,
    cancellation: true,
    restart_persistence: false,
  };
  writeFileSync(
    "outputs/container-verification.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
