import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
const { app } = await import("../src/server.js");
const external = process.argv[2];
const server = external ? null : app.listen(0, "127.0.0.1");
if (server) await new Promise((r) => server.once("listening", r));
const base = external || `http://127.0.0.1:${server.address().port}`;
mkdirSync("work/inspector", { recursive: true });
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
const { token } = await response.json();
async function inspect(args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [
        "node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js",
        "--cli",
        base + "/mcp",
        "--transport",
        "http",
        ...args,
        "--header",
        "Authorization: Bearer " + token,
      ],
      {
        env: {
          ...process.env,
          MCP_CATALOG_PATH: resolve("work/inspector/catalog.json"),
          MCP_CLIENT_CONFIG_PATH: resolve("work/inspector/client.json"),
          MCP_AUTO_OPEN_ENABLED: "false",
        },
        windowsHide: true,
      },
    );
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      child.kill();
      reject(Error("INSPECTOR_TIMEOUT"));
    }, 45000);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    });
  });
}
try {
  const listed = await inspect(["--method", "tools/list"]);
  const called = await inspect([
    "--method",
    "tools/call",
    "--tool-name",
    "view_cart",
  ]);
  const report = {
    generated_at: new Date().toISOString(),
    client: "Official MCP Inspector CLI",
    target: base,
    transport: "Streamable HTTP",
    list_exit_code: listed.code,
    call_exit_code: called.code,
    tools_listed:
      listed.stdout.includes("search_restaurants") &&
      listed.stdout.includes("place_order"),
    cart_returned:
      called.stdout.includes("total") && called.stdout.includes("INR"),
    passed: listed.code === 0 && called.code === 0,
    stdout: listed.stdout + "\n" + called.stdout,
    stderr: listed.stderr + "\n" + called.stderr,
  };
  writeFileSync(
    "outputs/mcp-inspector-verification.json",
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        ...report,
        stdout: undefined,
        stderr: report.passed ? undefined : report.stderr,
      },
      null,
      2,
    ),
  );
  if (!report.passed) process.exitCode = 1;
} finally {
  if (server) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
