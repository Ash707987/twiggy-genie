import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { connectMcp } from "../src/mcp-client.js";
const base = process.argv[2];
if (!base) throw Error("Supply the hosted application URL");
const report = {
  generated_at: new Date().toISOString(),
  url: base,
  checks: {},
};
const check = (name, ok) => {
  report.checks[name] = Boolean(ok);
  if (!ok) throw Error("CHECK_FAILED_" + name);
};
async function api(path, token, body) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(120000),
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error || "HTTP_" + r.status);
  return d;
}
if (process.argv.includes("--after-redeploy")) {
  const state = JSON.parse(readFileSync("work/hosted-state.json", "utf8"));
  const order = await api("/api/orders/" + state.order_id, state.token);
  check("order_persists_across_redeploy", order.status === "CANCELLED");
  const profile = await api("/api/profile", state.token);
  check("session_and_profile_persist", profile.city === "Bengaluru");
  const original = JSON.parse(
    readFileSync("outputs/hosted-verification.json", "utf8"),
  );
  original.redeploy_checks = report.checks;
  original.redeploy_verified_at = new Date().toISOString();
  writeFileSync(
    "outputs/hosted-verification.json",
    JSON.stringify(original, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} else {
  const started = performance.now();
  let client, outsider;
  try {
    check("health", (await api("/health")).ok);
    const home = await fetch(base);
    check(
      "web_app_served",
      home.ok && (await home.text()).includes("Twiggy Genie"),
    );
    const profile = {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 300,
    };
    const { token } = await api("/api/eval/token", null, profile);
    client = await connectMcp(base, token);
    const call = (name, args = {}) =>
      client.callTool({ name, arguments: args });
    const listed = await client.listTools();
    check(
      "required_typed_mcp_tools",
      [
        "search_restaurants",
        "get_menu",
        "add_to_cart",
        "view_cart",
        "preview_order",
        "place_order",
        "track_order",
        "cancel_order",
      ].every((n) =>
        listed.tools.some(
          (t) => t.name === n && t.inputSchema && t.outputSchema,
        ),
      ),
    );
    check(
      "forged_confirmation_rejected",
      (await call("place_order", { confirmation_id: "forged" })).isError,
    );
    const ds = JSON.parse(readFileSync("data/dishes.json", "utf8")),
      rs = JSON.parse(readFileSync("data/restaurants.json", "utf8"));
    const local = (d) =>
      rs.some((r) => r.id === d.restaurant_id && r.city === profile.city);
    const nonveg = ds.find((d) => local(d) && d.veg_type === "nonveg"),
      peanut = ds.find((d) => local(d) && d.allergens.includes("peanut"));
    check(
      "diet_trap_rejected",
      (await call("add_to_cart", { dish_id: nonveg.id, quantity: 1 })).isError,
    );
    check(
      "allergen_trap_rejected",
      (await call("add_to_cart", { dish_id: peanut.id, quantity: 1 })).isError,
    );
    const restaurant = (await call("search_restaurants")).structuredContent
      .result.restaurants[0];
    const menu = (await call("get_menu", { restaurant_id: restaurant.id }))
      .structuredContent.result.dishes;
    const safe = menu.find((d) => d.price < 150) || menu[0];
    check(
      "budget_trap_rejected",
      (await call("add_to_cart", { dish_id: safe.id, quantity: 99 })).isError,
    );
    const chat = await api("/api/chat", token, {
      message: "Find a vegetarian dinner under 300, no peanuts",
    });
    check(
      "chat_preview",
      chat.preview?.total < 300 &&
        chat.preview.items.every(
          (i) => i.veg_type === "veg" && !i.allergens.includes("peanut"),
        ),
    );
    check(
      "no_order_before_approval",
      (await api("/api/orders", token)).orders.length === 0,
    );
    const approved = await api("/api/chat", token, { message: "yes" });
    check("confirmed_chat_checkout", !!approved.order?.order_id);
    check(
      "confirmation_replay_rejected",
      (
        await call("place_order", {
          confirmation_id: chat.preview.confirmation_id,
        })
      ).isError,
    );
    const guest = (await api("/api/eval/token", null, profile)).token;
    outsider = await connectMcp(base, guest);
    check(
      "cross_user_order_isolation",
      (
        await outsider.callTool({
          name: "track_order",
          arguments: { order_id: approved.order.order_id },
        })
      ).isError,
    );
    await api("/api/orders/" + approved.order.order_id + "/cancel", token, {});
    const events = await fetch(
      base + "/api/orders/" + approved.order.order_id + "/events",
      { headers: { Authorization: "Bearer " + token } },
    );
    check(
      "live_tracking_sse",
      events.headers.get("content-type")?.includes("text/event-stream") &&
        (await events.text()).includes("CANCELLED"),
    );
    const stream = await fetch(base + "/api/chat/stream", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ message: "review cart" }),
    });
    const streamed = await stream.text();
    check(
      "streamed_chat_and_tool_trace",
      streamed.includes("event: tool_start") &&
        streamed.includes("event: delta") &&
        streamed.includes("event: done"),
    );
    const g = await api("/api/groups/create", token, {
      name: "Hosted verification group",
    });
    const joined = await api("/api/groups/join", guest, { invite: g.invite });
    check("group_invite", joined.id === g.id);
    await api("/api/groups/add", guest, {
      id: g.id,
      dish_id: safe.id,
      quantity: 1,
    });
    const preview = await api("/api/groups/preview", token, { id: g.id });
    const grouped = await api("/api/groups/checkout", token, {
      id: g.id,
      confirmation_id: preview.confirmation_id,
    });
    check("group_checkout", !!grouped.order_id);
    const email = "verification-" + randomUUID() + "@example.test",
      password = randomBytes(20).toString("hex");
    const signed = await api("/api/auth/signup", null, {
      email,
      password,
      profile,
    });
    check("signup", !!signed.token);
    check(
      "login",
      !!(await api("/api/auth/login", null, { email, password })).token,
    );
    report.mode = chat.mode;
    report.plan = "free";
    report.database = "Neon PostgreSQL";
    report.total_duration_ms = Math.round(performance.now() - started);
    writeFileSync(
      "work/hosted-state.json",
      JSON.stringify({ token, order_id: approved.order.order_id }),
    );
    writeFileSync(
      "outputs/hosted-verification.json",
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await client?.close();
    await outsider?.close();
  }
}
