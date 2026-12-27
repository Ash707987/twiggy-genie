import test from "node:test";
import assert from "node:assert/strict";
process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
delete process.env.OPENAI_API_KEY;
const { app } = await import("../src/server.js");
test("model extraction cannot widen persisted constraints during a quantity edit", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const originalFetch = globalThis.fetch,
    oldBase = process.env.OPENAI_BASE_URL,
    previousMode = process.env.AGENT_MODE;
  async function req(path, token, body) {
    const r = await fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
    const d = await r.json();
    assert.equal(r.status, 200, JSON.stringify(d));
    return d;
  }
  try {
    const t = (
      await req("/api/eval/token", null, {
        diet: "veg",
        city: "Bengaluru",
        allergens: [],
        budget: 1000,
      })
    ).token;
    await req("/api/tools/set_order_constraints", t, {
      max_total: 300,
      max_eta: 30,
      diet: "veg",
    });
    const restaurants = (await req("/api/tools/search_restaurants", t, {}))
      .restaurants;
    let chosen;
    for (const r of restaurants) {
      chosen = (
        await req("/api/tools/get_menu", t, { restaurant_id: r.id })
      ).dishes.find((d) => d.price > 150 && d.price < 300);
      if (chosen) break;
    }
    assert.ok(chosen);
    await req("/api/tools/add_to_cart", t, { dish_id: chosen.id, quantity: 1 });
    process.env.OPENAI_API_KEY = "test-only-placeholder";
    process.env.AGENT_MODE = "llm";
    process.env.OPENAI_BASE_URL = "https://mock-provider.invalid/v1";
    globalThis.fetch = async (url, options) =>
      String(url).startsWith("https://mock-provider.invalid")
        ? new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      action: "quantity",
                      query: "",
                      quantity: 2,
                      constraints: {
                        max_total: 1000,
                        max_eta: 100,
                        diet: "nonveg",
                      },
                    }),
                  },
                },
              ],
              usage: { prompt_tokens: 10, completion_tokens: 10 },
            }),
            { headers: { "Content-Type": "application/json" } },
          )
        : originalFetch(url, options);
    const result = await req("/api/chat", t, { message: "make it two" });
    assert.equal(result.constraint_error, "BUDGET_EXCEEDED");
    const p = (await req("/api/tools/get_profile", t, {})).profile;
    assert.equal(p.request.max_total, 300);
    assert.equal(p.request.max_eta, 30);
    assert.equal(p.request.diet, "veg");
  } finally {
    globalThis.fetch = originalFetch;
    if (previousMode === undefined) delete process.env.AGENT_MODE;
    else process.env.AGENT_MODE = previousMode;
    delete process.env.OPENAI_API_KEY;
    if (oldBase === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = oldBase;
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
