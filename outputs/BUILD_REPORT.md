# Twiggy Genie build

The local application implements authentication, seeded commerce, typed authenticated MCP, a conversational agent that uses MCP, persistent request guardrails, streamed tool traces, SSE order tracking, memory from past orders, Hinglish, browser voice controls, group ordering and time-based suggestions.

Verification completed with 26 backend tests on each database, four browser scenarios and independent official MCP Inspector CLI checks. The supplied-intent run passed 38/40 with 0 detected constraint violations. The adversarial suite passed 252 cases with 12 documented skips and zero detected violations. Full metrics are in EVALUATIONS.md and the JSON artifacts.

The source uses JavaScript with Zod schemas, a static frontend, Neon PostgreSQL in the free deployment and a SQLite fallback for local development. PostgreSQL transactions preserve state and protect concurrent checkout. Live model behavior remains unmeasured. Actual microphone recognition is browser-dependent and was simulated in tests. The Docker image was built and verified for production startup, authenticated MCP chat, confirmed checkout, tracking, cancellation and restart persistence.

The public source is available at https://github.com/Ash707987/twiggy-genie. CI passed SQLite, PostgreSQL, browser and evaluation checks. The app is hosted at https://twiggy-genie-free-1hsp.onrender.com on Render Free with Neon Free PostgreSQL. Hosted guardrail, ordering, authentication, streaming and group checks passed. The free conversation mode makes no model API calls. Optional provider evaluation remains unmeasured. Render can sleep after idle periods and provider quotas apply.

Run npm ci, npm run setup and npm start from the extracted source for local development, then open http://localhost:3000. The public deployment runs independently of your computer. See README.md, ARCHITECTURE.md, SECURITY.md and docs/WALKTHROUGH.md for operation and design details.
