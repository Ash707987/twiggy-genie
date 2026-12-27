import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
export async function connectMcp(base, bearer) {
  const client = new Client({
    name: "Twiggy Genie web agent",
    version: "1.1.0",
  });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", base), {
        requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
      }),
    );
    return client;
  } catch (e) {
    await client.close().catch(() => {});
    throw e;
  }
}
