# Security and ordering guarantees

Identity comes from verified expiring JWTs. Callers cannot select another user's identity through tool arguments. Passwords use bcrypt and SQL arguments are parameterized. JWT signing uses an explicit random secret or HKDF with a separate signing context derived from the protected database credential. The challenge's public evaluation-token route creates fresh isolated users.

Catalogue descriptions are omitted from search results. Catalogue text cannot authorize transactions. Every write rechecks diet, allergens, budget, location and availability. Allergy aliases cover supplied labels. Missing allergen metadata fails closed. Labels are authoritative dataset metadata; the app cannot establish real kitchen cross-contamination practices.

The model extracts a bounded intent. Code selects safe items and authorizes ordering. Genie orders only after an affirmative response to a pending preview. Cart, profile and request changes invalidate previous previews. Checkout consumes a capability within a transaction. High-value orders require another approval. External MCP clients must collect consent because the server sees authenticated calls, not the human conversation in another app.

Shared carts enforce membership, participant ownership and host-only checkout. Participant restrictions and budgets are checked again at checkout. The host budget limits the combined total. Profile changes invalidate group previews.

Tokens live in session storage and are never logged. Local secrets and databases are excluded from source packaging. Requests have bounded bodies, schemas and rate limits. Limits and locks are in-process for a single replica. HTTPS is required at the hosting edge. OAuth discovery, password reset email, payments and real delivery integrations are outside the implemented challenge contract.
