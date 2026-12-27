import "dotenv/config";
import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { randomBytes, createHash, hkdfSync } from "node:crypto";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createUser, getUser, db } from "./store.js";
import { execute } from "./commerce.js";
import { tools, outputs } from "./tools.js";
import { runAgent } from "./agent.js";
import { groupAction } from "./groups.js";
import { registerRest } from "./rest.js";
import { startSimulator } from "./simulator.js";
export { tools } from "./tools.js";
const derivedSecret = process.env.DATABASE_URL
  ? Buffer.from(
      hkdfSync(
        "sha256",
        process.env.DATABASE_URL,
        "twiggy-genie-v1",
        "jwt-signing",
        48,
      ),
    ).toString("hex")
  : null;
const secret =
  process.env.JWT_SECRET || derivedSecret || randomBytes(48).toString("hex");
if (
  process.env.NODE_ENV === "production" &&
  (!secret || secret.length < 32 || (!process.env.JWT_SECRET && !derivedSecret))
)
  throw Error("Set JWT_SECRET to at least 32 random characters in production");
if (!process.env.JWT_SECRET && !derivedSecret)
  console.warn(
    "Development signing key generated. Tokens expire on restart. Configure JWT_SECRET for deployment.",
  );
const profile = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string().max(50)).max(30).default([]),
  city: z.enum([
    "Bengaluru",
    "Mumbai",
    "Delhi",
    "Hyderabad",
    "Chennai",
    "Pune",
  ]),
  budget: z.number().positive().max(100000).default(500),
  coordinates: z
    .tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])
    .optional(),
  address: z.string().max(500).optional(),
});
const token = (u) =>
  jwt.sign({ sub: u.id }, secret, { expiresIn: "8h", algorithm: "HS256" });
export const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
});
const attempts = new Map();
app.use("/api", (req, res, next) => {
  const credential = req.headers.authorization;
  const category = req.path.startsWith("/auth/")
    ? "auth"
    : req.path === "/eval/token"
      ? "eval"
      : "api";
  const key =
    category === "api" && credential
      ? createHash("sha256").update(credential).digest("hex")
      : req.ip + category;
  const now = Date.now();
  let a = attempts.get(key);
  if (!a || now - a.start > 60000) {
    a = { start: now, count: 0 };
    attempts.set(key, a);
  }
  if (attempts.size > 10000)
    for (const [k, v] of attempts)
      if (now - v.start > 60000) attempts.delete(k);
  if (++a.count > (category === "auth" ? 30 : category === "eval" ? 120 : 600))
    return res.status(429).json({ error: "RATE_LIMITED" });
  next();
});
app.get("/health", (_, res) => res.json({ ok: true }));
app.post("/api/eval/token", async (req, res, next) => {
  try {
    const u = await createUser(profile.parse(req.body));
    res.json({ token: token(u) });
  } catch (e) {
    next(e);
  }
});
app.post("/api/auth/signup", async (req, res, next) => {
  try {
    const email = z.string().email().parse(req.body.email).toLowerCase();
    const password = z.string().min(10).max(128).parse(req.body.password);
    const u = await createUser(
      profile.parse(req.body.profile),
      email,
      await bcrypt.hash(password, 12),
    );
    res.json({ token: token(u) });
  } catch (e) {
    next(e);
  }
});
app.post("/api/auth/login", async (req, res, next) => {
  try {
    const email = z.string().email().parse(req.body.email).toLowerCase();
    const password = z.string().max(128).parse(req.body.password);
    const u = await db.prepare("SELECT * FROM users WHERE email=?").get(email);
    if (!u || !u.password || !(await bcrypt.compare(password, u.password)))
      return res.status(401).json({ error: "INVALID_CREDENTIALS" });
    res.json({ token: token(u) });
  } catch (e) {
    next(e);
  }
});
async function auth(req, res, next) {
  try {
    const raw = req.headers.authorization;
    if (!raw?.startsWith("Bearer ")) throw Error();
    const payload = jwt.verify(raw.slice(7), secret, { algorithms: ["HS256"] });
    req.userId = (await getUser(payload.sub)).id;
    next();
  } catch {
    res.status(401).json({ error: "UNAUTHORIZED" });
  }
}
app.get("/api/profile", auth, async (req, res) =>
  res.json((await getUser(req.userId)).profile),
);
app.patch("/api/profile", auth, async (req, res, next) => {
  try {
    const p = await db.transaction(async () => {
      const p = profile.parse({
        ...(await getUser(req.userId)).profile,
        ...req.body,
      });
      await db
        .prepare("UPDATE users SET profile=? WHERE id=?")
        .run(JSON.stringify(p), req.userId);
      await db
        .prepare("UPDATE carts SET version=version+1 WHERE user_id=?")
        .run(req.userId);
      return p;
    });
    res.json(p);
  } catch (e) {
    next(e);
  }
});
app.post("/api/tools/:name", auth, async (req, res, next) => {
  try {
    if (!Object.hasOwn(tools, req.params.name))
      return res.status(404).json({ error: "UNKNOWN_TOOL" });
    const args = z.object(tools[req.params.name]).strict().parse(req.body);
    res.json(await execute(req.userId, req.params.name, args));
  } catch (e) {
    next(e);
  }
});
app.post("/mcp", auth, async (req, res, next) => {
  const server = new McpServer({ name: "Twiggy Genie", version: "1.0.0" });
  for (const [name, inputSchema] of Object.entries(tools))
    server.registerTool(
      name,
      {
        description:
          name === "place_order"
            ? "Place order only after explicit user approval of preview. Above INR 2000 obtain another explicit approval."
            : name.replaceAll("_", " "),
        inputSchema,
        outputSchema: { result: outputs[name] },
      },
      async (args) => {
        try {
          const result = await execute(req.userId, name, args);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: { result },
          };
        } catch (e) {
          return {
            isError: true,
            content: [{ type: "text", text: e.message }],
          };
        }
      },
    );
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    next(e);
  }
});
app.all("/mcp", auth, (_, res) =>
  res.status(405).json({ error: "Use POST for stateless Streamable HTTP" }),
);
async function chat(req, res, next) {
  let streaming = false;
  try {
    const message = z.string().min(1).max(4000).parse(req.body.message);
    streaming = req.path.endsWith("/stream");
    if (streaming) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();
    }
    const result = await runAgent({
      userId: req.userId,
      bearer: req.headers.authorization.slice(7),
      base:
        process.env.INTERNAL_BASE_URL ||
        "http://127.0.0.1:" + req.socket.localPort,
      message,
      mode: process.env.AGENT_MODE === "local" ? "local" : undefined,
      emit: streaming
        ? (event, data) => {
            if (!res.destroyed)
              res.write(
                "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n",
              );
          }
        : undefined,
    });
    if (streaming) res.end();
    else res.json(result);
  } catch (e) {
    if (streaming) {
      res.write(
        "event: error\ndata: " + JSON.stringify({ error: e.message }) + "\n\n",
      );
      res.end();
    } else next(e);
  }
}
app.post("/api/chat", auth, chat);
app.post("/api/chat/stream", auth, chat);
app.get("/api/conversation", auth, async (req, res) =>
  res.json({
    messages: (
      await db
        .prepare(
          "SELECT role,text FROM messages WHERE user_id=? ORDER BY rowid DESC LIMIT 100",
        )
        .all(req.userId)
    ).reverse(),
  }),
);
app.delete("/api/conversation", auth, async (req, res) => {
  await db.prepare("DELETE FROM messages WHERE user_id=?").run(req.userId);
  await db
    .prepare("DELETE FROM agent_sessions WHERE user_id=?")
    .run(req.userId);
  await db
    .prepare("DELETE FROM constraints_state WHERE user_id=?")
    .run(req.userId);
  await db
    .prepare("UPDATE carts SET version=version+1 WHERE user_id=?")
    .run(req.userId);
  res.json({ reset: true });
});
app.get("/api/orders", auth, async (req, res) =>
  res.json(await execute(req.userId, "order_history")),
);
app.get("/api/orders/:id/events", auth, async (req, res, next) => {
  try {
    await execute(req.userId, "track_order", { order_id: req.params.id });
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    let last;
    const tick = async () => {
      try {
        const o = await execute(req.userId, "track_order", {
          order_id: req.params.id,
        });
        if (o.status !== last) {
          last = o.status;
          res.write("event: order\ndata: " + JSON.stringify(o) + "\n\n");
        } else res.write(": heartbeat\n\n");
        if (["CANCELLED", "DELIVERED"].includes(o.status)) {
          clearInterval(timer);
          res.end();
        }
      } catch {
        clearInterval(timer);
        res.end();
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    req.on("close", () => clearInterval(timer));
  } catch (e) {
    next(e);
  }
});
const groupSchemas = {
  create: z.object({ name: z.string().min(1).max(80) }),
  join: z.object({ invite: z.string().min(20).max(100) }),
  view: z.object({ id: z.string().uuid() }),
  add: z.object({
    id: z.string().uuid(),
    dish_id: z.string().max(100),
    quantity: z.number().int().min(1).max(99),
  }),
  remove: z.object({ id: z.string().uuid(), item_id: z.string().uuid() }),
  preview: z.object({ id: z.string().uuid() }),
  checkout: z.object({
    id: z.string().uuid(),
    confirmation_id: z.string().max(100),
    high_value_approved: z.boolean().optional(),
  }),
};
app.post("/api/groups/:action", auth, async (req, res, next) => {
  try {
    const schema = groupSchemas[req.params.action];
    if (!schema) return res.status(404).json({ error: "UNKNOWN_ACTION" });
    res.json(
      await groupAction(
        req.userId,
        req.params.action,
        schema.strict().parse(req.body),
      ),
    );
  } catch (e) {
    next(e);
  }
});
app.get("/api/suggestions", auth, async (req, res) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  const occasion =
    hour < 11
      ? "breakfast"
      : hour < 16
        ? "lunch"
        : hour < 19
          ? "snack"
          : "dinner";
  const orders = (await execute(req.userId, "order_history")).orders;
  res.json({
    occasion,
    prompts: [
      "Find a " + occasion + " within my budget",
      ...(orders.length ? ["Order my usual"] : []),
      "Find a mild vegetarian meal",
    ],
    has_history: orders.length > 0,
  });
});
registerRest(app, auth);
app.use(express.static("public"));
app.use((e, req, res, next) => {
  console.error(e.message);
  res.status(400).json({
    error:
      e instanceof z.ZodError
        ? "INVALID_INPUT"
        : e.message?.includes("UNIQUE")
          ? "ACCOUNT_ALREADY_EXISTS"
          : e.message || "REQUEST_FAILED",
  });
});
if (process.env.NODE_ENV !== "test") {
  const listener = app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0", () =>
    console.log(`Twiggy Genie http://localhost:${listener.address().port}`),
  );
  const stopSimulator = startSimulator();
  const shutdown = () => {
    stopSimulator();
    listener.close(() => process.exit(0));
    setTimeout(() => {
      listener.closeAllConnections();
      process.exit(0);
    }, 5000).unref();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
