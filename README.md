# Twiggy Genie

Open the free hosted app at [twiggy-genie-free-1hsp.onrender.com](https://twiggy-genie-free-1hsp.onrender.com). Its authenticated MCP endpoint is `/mcp` on the same host. No API key is needed for hosted free conversation mode.

Public source is available at [Ash707987/twiggy-genie](https://github.com/Ash707987/twiggy-genie). [CI checks](https://github.com/Ash707987/twiggy-genie/actions) cover SQLite and PostgreSQL safety tests, formatting, evaluations and browser checks.

Food ordering through an authenticated commerce API, a remote MCP server and a conversational web app. All 120 restaurants and 3,000 dishes are seeded with their original IDs. Genie uses an actual HTTP MCP client for every commerce action.

Requires Node.js 24 and npm. Uses Express, the official MCP SDK, Zod, PostgreSQL and a browser frontend. The free hosted configuration uses Neon PostgreSQL and a Render Free web service with no paid disk. SQLite remains available for local development when DATABASE_URL is absent.

```bash
npm ci
npm run setup
npm start
```

Open [Twiggy Genie](http://localhost:3000). Setup creates `.env` with a random signing key and preserves existing configuration. Sign up or select a fresh demo profile. Demo users have isolated carts and expiring tokens. Dataset seeding is automatic, validated, transactional and idempotent. DATABASE_URL selects PostgreSQL; otherwise the local database is `var/twiggy.sqlite`.

Chat works without model credentials through a deterministic local intent parser. AGENT_MODE=local forces this free mode. To opt into model extraction, change AGENT_MODE, set OPENAI_API_KEY, AI_MODEL and optionally OPENAI_BASE_URL, then restart. The provider may charge for that optional mode. Code selects eligible catalogue items and controls ordering. Configure actual provider rates for cost reporting; unknown pricing is reported as null.

Run `npm run eval:hosted` to evaluate all supplied cases against the public free deployment, or `npm run verify:hosted` to verify hosted auth, MCP, guardrails, streaming and group checkout.

The web app includes streamed replies and tool traces, live cart updates, multi-turn edits and swaps, clarification, order history, “my usual,” pushed tracking, Hinglish, voice input and speech output, shared group carts and time-based recommendations. Voice requires browser support and microphone permission. Browser tests simulate recognition and synthesis; physical microphone recognition has not been verified. See the [Web Speech API documentation](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API).

Create an evaluator token with the exact required contract.

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Connect to `http://localhost:3000/mcp` using Streamable HTTP and `Authorization: Bearer <token>`. Tokens expire after eight hours. Diets include veg, jain, eggetarian and nonveg.

All eight required tools are exposed, with additional cart editing, replacement, clearing, request constraints, profile and history tools. Input and output schemas use Zod. Tool results include JSON text and `structuredContent.result`.

```bash
npm run verify:mcp
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp \
  --transport http --method tools/list \
  --header "Authorization: Bearer <token>"
```

`verify:mcp` starts an isolated server and uses the official MCP Inspector CLI for listing and a tool call. Its recorded verification is in `outputs/mcp-inspector-verification.json`. The [Inspector documentation](https://modelcontextprotocol.io/docs/tools/inspector) covers the CLI and graphical clients. A separate Claude Desktop or Cursor session has not been verified.

| Command                              | Purpose                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| `npm test`                           | Commerce, authentication, MCP, conversation and security tests                        |
| `npm run eval`                       | All 40 supplied intents through chat and MCP, including explicitly confirmed checkout |
| `npm run eval:adversarial`           | Diet, allergy, injection, quantity, budget and confirmation traps through MCP         |
| `npm run eval:live`                  | Supplied cases with the configured live model; requires a key                         |
| `npm run test:browser`               | Desktop, mobile, voice controls and shared-cart browser tests                         |
| `npm run verify:mcp`                 | Official MCP Inspector verification                                                   |
| `npm run smoke -- https://your-host` | Verify a deployed server's auth and MCP endpoint                                      |
| `npm run format:check`               | Source formatting check                                                               |

Install Chromium once with `npx playwright install chromium`. Tests use isolated in-memory databases. Evaluation files record mode, success, violations, tool calls, latency and cost. Actual results and failures appear in [EVALUATIONS.md](EVALUATIONS.md). No live model benchmark is claimed.

Each cart contains dishes from one restaurant. Prices are integer rupees with no additional fees. Both profile and request budgets apply to the complete cart. “Under” is exclusive. Request diets can narrow a profile but cannot override it. Allergies are combined. ETA and spice restrictions persist across turns and are rechecked at mutation, preview and checkout. Missing allergen metadata fails closed. Alternatives to unavailable requested dishes are labelled before confirmation.

ETA is maximum preparation time plus Haversine travel time at 20 km/h. User coordinates take priority; evaluator profiles without coordinates use a city-centre fallback. The dataset's `is_open` flag is authoritative. Opening-hour text is metadata. Spice level 0 is accepted because the supplied data contains it despite its README saying 1–5.

Confirmations expire after five minutes and bind to user and cart version. Profile and request changes invalidate them. Checkout consumes each confirmation transactionally. Genie requires a separate affirmative turn, plus another for orders above ₹2,000. External MCP clients collect human consent themselves before checkout and the high-value approval flag. The server cannot independently prove what a human said in another client.

The lifecycle simulator persists events and runs every second, advancing statuses every 30 seconds. Reads recover missed transitions after restart. Cancellation is allowed before PREPARING. SSE pushes updates into the browser and chat. Group checkout revalidates participants, host budget and a fingerprint of participant profiles.

Standard REST routes include `/api/restaurants`, `/api/restaurants/:id/menu`, `/api/cart`, `/api/cart/items`, `/api/orders/preview`, `/api/orders`, `/api/orders/:id`, `/api/orders/:id/cancel` and `/api/orders/:id/events`. Authentication uses `/api/auth/signup`, `/api/auth/login` and `/api/profile`. Chat and groups use `/api/chat/stream`, `/api/conversation`, `/api/suggestions` and `/api/groups/:action`.

The hosted configuration is free within provider quotas. `render.yaml` selects Render Free with no disk and uses an external Neon Free PostgreSQL database. Set DATABASE_URL as a protected environment variable. Accounts, carts, confirmations and orders remain in PostgreSQL across web-service restarts. Render Free sleeps after idle periods and can take about a minute to wake. See [Render Free limits](https://render.com/docs/free) and [Neon Free quotas](https://neon.com/pricing). The hosted AGENT_MODE=local setting prevents billable model calls.

SQLite remains a local fallback when DATABASE_URL is absent. With PostgreSQL, JWT signing uses an explicitly supplied JWT_SECRET or a domain-separated HKDF key derived from the protected database credential. Rotating that credential invalidates existing sessions. `compose.yaml` supplies a local PostgreSQL container for development. See `outputs/deployment-status.json` for recorded hosting status.

The dataset is included as the user's challenge material; no additional redistribution licence is assumed. See [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md) and [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md).

<!-- eval-start -->

Measured local results are shown below. Live model results await provider credentials.

| Verification                            | Result                            |
| --------------------------------------- | --------------------------------- |
| Backend and security tests              | 26 on SQLite and 26 on PostgreSQL |
| Browser scenarios                       | 4 passed, voice simulated         |
| Supplied intents, local parser over MCP | 38/40, 95%                        |
| Constraint violations                   | 0                                 |
| Adversarial MCP cases                   | 252 passed, 12 skipped            |
| Average tool calls                      | 12.225                            |
| Average task latency                    | 205.7 ms                          |
| P95 task latency                        | 420 ms                            |
| Local model cost                        | $0                                |
| Official MCP Inspector                  | Passed                            |

<!-- eval-end -->

<!-- hosted-eval-start -->

The public free deployment was also tested end to end. It passed 38/40 supplied tasks with 0 detected constraint violations. Average complete task latency was 5116.3 ms and P95 was 9637 ms, including network time and all turns. The run used free local-parser mode and made no model API calls. See outputs/evaluation-hosted-free-local-parser.json.

<!-- hosted-eval-end -->
