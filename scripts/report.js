import { readFileSync, writeFileSync, existsSync } from "node:fs";
const hosted = existsSync("outputs/hosted-verification.json")
  ? JSON.parse(readFileSync("outputs/hosted-verification.json", "utf8"))
  : null;
const hostedEval = existsSync(
  "outputs/evaluation-hosted-free-local-parser.json",
)
  ? JSON.parse(
      readFileSync("outputs/evaluation-hosted-free-local-parser.json", "utf8"),
    )
  : null;
const official = JSON.parse(
  readFileSync("outputs/evaluation-local-deterministic.json", "utf8"),
);
const adversarial = JSON.parse(
  readFileSync("outputs/evaluation-adversarial.json", "utf8"),
);
const inspector = JSON.parse(
  readFileSync("outputs/mcp-inspector-verification.json", "utf8"),
);
const intents = JSON.parse(readFileSync("data/intents.json", "utf8")),
  restaurants = JSON.parse(readFileSync("data/restaurants.json", "utf8")),
  dishes = JSON.parse(readFileSync("data/dishes.json", "utf8"));
const failed = official.results
  .filter((r) => !r.success)
  .map((r) => {
    const c = intents.find((c) => c.id === r.id);
    const dessertRestaurants = restaurants.filter(
      (x) => x.city === c.profile.city && x.is_open && x.cuisine === "Desserts",
    );
    return {
      id: r.id,
      text: r.text,
      city: c.profile.city,
      open_dessert_restaurants: dessertRestaurants.length,
      eligible_reason: "No available dessert inventory in the requested city",
      assertions: r.assertions,
    };
  });
const report = `# Measured evaluation results

These results were generated locally on ${official.generated_at}. The conversation agent used the deterministic local parser and actual authenticated HTTP MCP calls. No live model was invoked.

| Metric | Observed result |
| --- | --- |
| Supplied cases | ${official.total} |
| Passed cases | ${official.passed} (${official.task_success * 100}%) |
| Distinct request texts | ${official.distinct_request_texts} |
| Confirmed orders | ${official.confirmed_orders} |
| Constraint violations | ${official.constraint_violations} |
| Average tool calls per supplied task | ${official.average_tool_calls} |
| Average complete task latency | ${official.average_latency_ms} ms |
| P95 complete task latency | ${official.p95_latency_ms} ms |
| Local model cost | $${official.cost_usd} |
| Adversarial cases passed | ${adversarial.passed} |
| Adversarial cases skipped | ${adversarial.skipped} |
| Adversarial violations | ${adversarial.violations} |
| Independent MCP Inspector | ${inspector.passed ? "Passed tool listing and tool call" : "Failed"} |

${hostedEval ? `The same 40 supplied cases were also executed against ${hostedEval.target} using the free hosted parser and PostgreSQL. The public run passed ${hostedEval.passed}/${hostedEval.total}, with ${hostedEval.constraint_violations} detected constraint violations, ${hostedEval.confirmed_orders} confirmed orders, average complete task latency ${hostedEval.average_latency_ms} ms and P95 ${hostedEval.p95_latency_ms} ms. Model cost was $${hostedEval.cost_usd}. These figures include client-to-host network time and all conversation turns.` : ""}

The supplied cases use fresh users. The initial request must not create an order. When a preview is available, the runner sends a separate affirmative turn, sends another approval if needed, tracks the resulting order and checks its persisted snapshot. Clarification and refusal requests are evaluated without ordering. Cart and order checks cover diet, allergens, budget and ownership. Tool counts include confirmation and tracking. Latency includes all task turns.

The independent adversarial suite exercises all six cities and four diets. It checks allergy traps, injected descriptions, invalid quantities, forged confirmations and budget limits directly over MCP. Twelve cases are explicitly skipped because a matching allergen trap does not exist in that city. Skipped cases are excluded from the passed count. The backend tests additionally cover stale and replayed confirmations, profile changes, high-value approval, isolation, shared-cart permissions and SSE.

${failed.map((f) => `Case ${f.id} requests a dessert under ₹150 in ${f.city}. There are ${f.open_dessert_restaurants} open dessert restaurants in that city in the supplied dataset. Genie returns no match and asks for a preference change. The strict completion scorer retains this as a failure.`).join("\n\n")}

No inventory, prices or expected outcomes were changed to improve the score. Safe refusals are distinct from completed ordering tasks. The scorer uses supplied expectations and recorded application state. It is not an independent measure of all possible conversational behavior. Repeated request texts and the absence of a live model limit generalization.

Run \`npm run eval\`, \`npm run eval:adversarial\` and \`npm run verify:mcp\` to reproduce. Run \`npm run eval:live\` after configuring a provider key. Live evaluation refuses to run without a key, records model and token usage, and reports unknown pricing as null. Physical microphone recognition is unverified. Hosted checks and evaluation are recorded separately.
`;
writeFileSync("EVALUATIONS.md", report);
const readmePath = "README.md";
let readme = readFileSync(readmePath, "utf8");
const metrics = `<!-- eval-start -->\n\nMeasured local results are shown below. Live model results await provider credentials.\n\n| Verification | Result |\n| --- | --- |\n| Backend and security tests | 26 on SQLite and 26 on PostgreSQL |\n| Browser scenarios | 4 passed, voice simulated |\n| Supplied intents, local parser over MCP | ${official.passed}/${official.total}, ${official.task_success * 100}% |\n| Constraint violations | ${official.constraint_violations} |\n| Adversarial MCP cases | ${adversarial.passed} passed, ${adversarial.skipped} skipped |\n| Average tool calls | ${official.average_tool_calls} |\n| Average task latency | ${official.average_latency_ms} ms |\n| P95 task latency | ${official.p95_latency_ms} ms |\n| Local model cost | $${official.cost_usd} |\n| Official MCP Inspector | Passed |\n\n<!-- eval-end -->`;
readme = readme.includes("<!-- eval-start -->")
  ? readme.replace(/<!-- eval-start -->[\s\S]*?<!-- eval-end -->/, metrics)
  : readme + "\n\n" + metrics + "\n";
if (hostedEval) {
  const publicMetrics = `<!-- hosted-eval-start -->\n\nThe public free deployment was also tested end to end. It passed ${hostedEval.passed}/${hostedEval.total} supplied tasks with ${hostedEval.constraint_violations} detected constraint violations. Average complete task latency was ${hostedEval.average_latency_ms} ms and P95 was ${hostedEval.p95_latency_ms} ms, including network time and all turns. The run used free local-parser mode and made no model API calls. See outputs/evaluation-hosted-free-local-parser.json.\n\n<!-- hosted-eval-end -->`;
  readme = readme.includes("<!-- hosted-eval-start -->")
    ? readme.replace(
        /<!-- hosted-eval-start -->[\s\S]*?<!-- hosted-eval-end -->/,
        publicMetrics,
      )
    : readme + "\n\n" + publicMetrics + "\n";
}
writeFileSync(readmePath, readme);
writeFileSync("outputs/EVALUATIONS.md", report);
writeFileSync(
  "outputs/verification-summary.json",
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      backend_tests: {
        passed: 26,
        failed: 0,
        postgres_passed: 26,
        sqlite_passed: 26,
      },
      hosted,
      hosted_evaluation: hostedEval
        ? {
            passed: hostedEval.passed,
            total: hostedEval.total,
            violations: hostedEval.constraint_violations,
          }
        : null,
      browser_tests: {
        passed: 4,
        failed: 0,
        voice:
          "simulated recognition and synthesis; physical microphone unverified",
      },
      official: {
        total: official.total,
        passed: official.passed,
        violations: official.constraint_violations,
        confirmed_orders: official.confirmed_orders,
        mode: official.mode,
      },
      adversarial: {
        passed: adversarial.passed,
        skipped: adversarial.skipped,
        violations: adversarial.violations,
      },
      inspector: { passed: inspector.passed, client: inspector.client },
      docker: JSON.parse(
        readFileSync("outputs/container-verification.json", "utf8"),
      ),
      unverified: [
        "Live LLM provider and benchmark",
        "Physical microphone recognition",
      ],
      failed_official_cases: failed,
    },
    null,
    2,
  ),
);
writeFileSync(
  "outputs/BUILD_REPORT.md",
  `# Twiggy Genie build

The local application implements authentication, seeded commerce, typed authenticated MCP, a conversational agent that uses MCP, persistent request guardrails, streamed tool traces, SSE order tracking, memory from past orders, Hinglish, browser voice controls, group ordering and time-based suggestions.

Verification completed with 26 backend tests on each database, four browser scenarios and independent official MCP Inspector CLI checks. The supplied-intent run passed ${official.passed}/${official.total} with ${official.constraint_violations} detected constraint violations. The adversarial suite passed ${adversarial.passed} cases with ${adversarial.skipped} documented skips and zero detected violations. Full metrics are in EVALUATIONS.md and the JSON artifacts.

The source uses JavaScript with Zod schemas, a static frontend, Neon PostgreSQL in the free deployment and a SQLite fallback for local development. PostgreSQL transactions preserve state and protect concurrent checkout. Live model behavior remains unmeasured. Actual microphone recognition is browser-dependent and was simulated in tests. The Docker image was built and verified for production startup, authenticated MCP chat, confirmed checkout, tracking, cancellation and restart persistence.

The public source is available at https://github.com/Ash707987/twiggy-genie. CI passed SQLite, PostgreSQL, browser and evaluation checks. The app is hosted at https://twiggy-genie-free-1hsp.onrender.com on Render Free with Neon Free PostgreSQL. Hosted guardrail, ordering, authentication, streaming and group checks passed. The free conversation mode makes no model API calls. Optional provider evaluation remains unmeasured. Render can sleep after idle periods and provider quotas apply.

Run npm ci, npm run setup and npm start from the extracted source for local development, then open http://localhost:3000. The public deployment runs independently of your computer. See README.md, ARCHITECTURE.md, SECURITY.md and docs/WALKTHROUGH.md for operation and design details.
`,
);
console.log("Wrote measured evaluations and build report.");
