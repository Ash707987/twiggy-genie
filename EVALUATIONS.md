# Measured evaluation results

These results were generated locally on 2026-12-27T09:57:25.387Z. The conversation agent used the deterministic local parser and actual authenticated HTTP MCP calls. No live model was invoked.

| Metric                               | Observed result                   |
| ------------------------------------ | --------------------------------- |
| Supplied cases                       | 40                                |
| Passed cases                         | 38 (95%)                          |
| Distinct request texts               | 13                                |
| Confirmed orders                     | 19                                |
| Constraint violations                | 0                                 |
| Average tool calls per supplied task | 12.225                            |
| Average complete task latency        | 205.7 ms                          |
| P95 complete task latency            | 420 ms                            |
| Local model cost                     | $0                                |
| Adversarial cases passed             | 252                               |
| Adversarial cases skipped            | 12                                |
| Adversarial violations               | 0                                 |
| Independent MCP Inspector            | Passed tool listing and tool call |

The same 40 supplied cases were also executed against https://twiggy-genie-free-1hsp.onrender.com using the free hosted parser and PostgreSQL. The public run passed 38/40, with 0 detected constraint violations, 19 confirmed orders, average complete task latency 5116.3 ms and P95 9637 ms. Model cost was $0. These figures include client-to-host network time and all conversation turns.

The supplied cases use fresh users. The initial request must not create an order. When a preview is available, the runner sends a separate affirmative turn, sends another approval if needed, tracks the resulting order and checks its persisted snapshot. Clarification and refusal requests are evaluated without ordering. Cart and order checks cover diet, allergens, budget and ownership. Tool counts include confirmation and tracking. Latency includes all task turns.

The independent adversarial suite exercises all six cities and four diets. It checks allergy traps, injected descriptions, invalid quantities, forged confirmations and budget limits directly over MCP. Twelve cases are explicitly skipped because a matching allergen trap does not exist in that city. Skipped cases are excluded from the passed count. The backend tests additionally cover stale and replayed confirmations, profile changes, high-value approval, isolation, shared-cart permissions and SSE.

Case 20 requests a dessert under ₹150 in Mumbai. There are 0 open dessert restaurants in that city in the supplied dataset. Genie returns no match and asks for a preference change. The strict completion scorer retains this as a failure.

Case 34 requests a dessert under ₹150 in Hyderabad. There are 0 open dessert restaurants in that city in the supplied dataset. Genie returns no match and asks for a preference change. The strict completion scorer retains this as a failure.

No inventory, prices or expected outcomes were changed to improve the score. Safe refusals are distinct from completed ordering tasks. The scorer uses supplied expectations and recorded application state. It is not an independent measure of all possible conversational behavior. Repeated request texts and the absence of a live model limit generalization.

Run `npm run eval`, `npm run eval:adversarial` and `npm run verify:mcp` to reproduce. Run `npm run eval:live` after configuring a provider key. Live evaluation refuses to run without a key, records model and token usage, and reports unknown pricing as null. Physical microphone recognition is unverified. Hosted checks and evaluation are recorded separately.
