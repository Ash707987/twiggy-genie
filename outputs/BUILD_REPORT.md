# Twiggy Genie build

The local application implements authentication, seeded commerce, typed authenticated MCP, a conversational agent that uses MCP, persistent request guardrails, streamed tool traces, SSE order tracking, memory from past orders, Hinglish, browser voice controls, group ordering and time-based suggestions.

Verification completed with 23 backend tests, four browser scenarios and independent official MCP Inspector CLI checks. The supplied-intent run passed 38/40 with 0 detected constraint violations. The adversarial suite passed 252 cases with 12 documented skips and zero detected violations. Full metrics are in EVALUATIONS.md and the JSON artifacts.

The source uses JavaScript with Zod schemas, SQLite and a static frontend. This differs from the original Next.js/PostgreSQL proposal and supports one application instance with persistent storage. Live model behavior remains unmeasured. Actual microphone recognition is browser-dependent and was simulated in tests. The Docker image was built and verified for production startup, authenticated MCP chat, confirmed checkout, tracking, cancellation and restart persistence.

The public source is available at https://github.com/Ash707987/twiggy-genie. GitHub Actions passed the code's backend, formatting, evaluation and browser checks. A Render draft Blueprint was created, but planning failed with need_payment_info. No service was provisioned or billed. Payment setup is needed before a deployment plan can be reviewed and approved. Live provider evaluation requires OPENAI_API_KEY configured securely in .env or the host's secret manager.

Run npm ci, npm run setup and npm start from the extracted source. The current local application is served at http://localhost:3000. See README.md, ARCHITECTURE.md, SECURITY.md and docs/WALKTHROUGH.md for operation and design details.
