import "dotenv/config";
import { connectMcp } from "../src/mcp-client.js";
const base = process.argv[2] || "http://127.0.0.1:3000";
const health = await fetch(base + "/health");
if (!health.ok) throw Error("HEALTH_FAILED");
const response = await fetch(base + "/api/eval/token", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  }),
});
if (!response.ok) throw Error("TOKEN_FAILED");
const { token } = await response.json();
const client = await connectMcp(base, token);
try {
  const tools = await client.listTools();
  const search = await client.callTool({
    name: "search_restaurants",
    arguments: {},
  });
  if (search.isError) throw Error("SEARCH_FAILED");
  const forbidden = await client.callTool({
    name: "place_order",
    arguments: { confirmation_id: "fake" },
  });
  if (!forbidden.isError) throw Error("CONFIRMATION_BYPASS");
  console.log(
    JSON.stringify(
      {
        base,
        healthy: true,
        authenticated: true,
        tool_count: tools.tools.length,
        search: true,
        invalid_checkout_rejected: true,
      },
      null,
      2,
    ),
  );
} finally {
  await client.close();
}
