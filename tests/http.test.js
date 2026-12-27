import test from "node:test";
import assert from "node:assert/strict";
process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
const { app } = await import("../src/server.js");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } =
  await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
const { tools } = await import("../src/tools.js");
test("HTTP auth and actual MCP SDK client", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let client;
  try {
    const denied = await fetch(base + "/api/profile");
    assert.equal(denied.status, 401);
    const r = await fetch(base + "/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      }),
    });
    assert.equal(r.status, 200);
    const { token } = await r.json();
    client = new Client({ name: "integration-test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    const list = await client.listTools();
    assert.equal(list.tools.length, Object.keys(tools).length);
    const result = await client.callTool({ name: "view_cart", arguments: {} });
    assert.equal(result.structuredContent.result.total, 0);
    const invalid = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: "fake" },
    });
    assert.equal(invalid.isError, true);
  } finally {
    if (client) await client.close();
    await new Promise((r) => server.close(r));
  }
});
