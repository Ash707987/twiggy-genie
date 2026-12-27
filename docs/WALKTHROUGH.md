# Walkthrough preparation

Demonstrate a vegetarian peanut-free order under ₹300, edit its quantity, review the changed cart and approve in a separate turn. Show tracking, then list the same tools using MCP Inspector. Follow with Hinglish, voice controls and a group invite opened in a second browser session.

Explain that a confirmation is an expiring database capability bound to user and cart version. An edit invalidates it. Checkout revalidates restrictions and consumes the capability exactly once. Demonstrate forged, stale and replayed confirmations being rejected.

Explain ask-versus-act with concrete requests. “Something nice” asks a focused question. “Make it two” needs an unambiguous cart reference. A specific safe request searches and prepares a cart. Allergy conflicts cause refusal or a labelled safe alternative. Checkout waits for the next affirmative turn. Totals above ₹2,000 require another.

Discuss a real development failure. The agent returned an asynchronous preview promise before awaiting it. Cleanup closed the MCP client while preview was still running. End-to-end evaluation exposed connection-closed errors. Awaiting preview before cleanup fixed the lifecycle; conversation tests now cover it.

Discuss the two measured dessert failures honestly. No eligible dessert restaurant exists in those cities under the supplied data. The agent does not invent inventory. Strict task-success retains the failures. Local deterministic results are separate from live model quality, latency and cost, which need provider credentials.

Be ready to explain free Render and Neon deployment, PostgreSQL transactions, SQLite fallback, ETA assumptions, per-user authorization, prompt injection isolation, group fingerprints and cost measurement. Hosted functionality is verified in outputs/hosted-verification.json. Free mode uses a deterministic parser. Live model quality and physical microphone recognition remain unmeasured.
