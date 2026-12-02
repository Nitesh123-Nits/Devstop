---
tldr: A production-grade API is a **long-lived contract** that must stay correct under retries, concurrency, partial failure and 100× growth. This playbook walks the decisions a staff engineer makes, in order — requirements and SLOs, resource and contract design, errors, pagination, **idempotency**, **concurrency control**, **timeouts/retries/circuit breakers**, **rate limiting**, **async and long-running work**, caching, observability, security and rollout — each with the Spring Boot implementation and the interview framing.
---

## How a staff engineer approaches an API

Junior engineers start with endpoints. Senior engineers start with **consumers, invariants and failure modes**. Before writing a controller, answer:

1. **Who calls it?** Web SPA, mobile apps (which you can't force-upgrade), internal services, partners, or the public? Each changes versioning, auth and compatibility rules.
2. **What must never go wrong?** Double charges, lost orders, leaked data, overselling stock. These are your **invariants** — they decide idempotency, transactions and consistency.
3. **What are the numbers?** Peak requests/sec, payload sizes, read/write ratio, latency budget (p99), availability target, data growth per year.
4. **What happens when dependencies fail?** Every downstream call will be slow or down at some point.
5. **How will it evolve?** The first version is the easiest one; the tenth is where design quality shows.

```mermaid
flowchart LR
    R["1. Requirements<br/>consumers, invariants,<br/>SLOs, scale"] --> C["2. Contract<br/>resources, schemas,<br/>errors, versioning"]
    C --> S["3. Correctness<br/>idempotency, concurrency,<br/>transactions"]
    S --> F["4. Failure handling<br/>timeouts, retries,<br/>breakers, limits"]
    F --> P["5. Performance & scale<br/>caching, pagination,<br/>async, statelessness"]
    P --> O["6. Operability<br/>observability, security,<br/>rollout, docs"]
```

## Step 1 — Requirements and SLOs

Write a one-page API brief before any code:

| Item | Example |
|---|---|
| Consumers | Android/iOS apps (2-year support window), web, 3 internal services |
| Core operations | Create order, get order, list orders, cancel order |
| Invariants | An order is charged at most once; stock never goes negative |
| Scale | 2,000 RPS peak reads, 300 RPS writes, 5× during sales |
| SLOs | 99.95% availability; p99 < 300 ms reads, < 800 ms writes |
| Data | 50M orders/year, 7-year retention |
| Compliance | PII, PCI scope avoided by tokenising cards |

The SLOs drive everything later: an availability target of 99.95% allows about 22 minutes of failure a month ([error budgets](#/blog/google-sre-errorbudgets)), and a p99 budget must be split across every downstream call.

**Latency budget example:** 300 ms p99 = 20 ms gateway + 30 ms auth + 150 ms service logic and DB + 60 ms downstream calls + 40 ms headroom. If a dependency's p99 is 200 ms, it can't be on the synchronous path.

## Step 2 — Choose the style: REST, gRPC, GraphQL, events

| Style | Best for | Watch out |
|---|---|---|
| **REST/JSON over HTTP** | Public and partner APIs, web/mobile, cacheable reads | Over/under-fetching; loose contracts unless you use OpenAPI |
| **gRPC/Protobuf** | Internal service-to-service, low latency, streaming, strict contracts | Browser support needs a proxy; harder to debug by hand; L7 load balancing needed |
| **GraphQL** | Many client shapes (mobile + web) over many backends; BFF | Caching, query cost limits, N+1 resolvers, authorization per field |
| **Async events (Kafka)** | Notifying many consumers, decoupling, high write throughput | Eventual consistency; schema governance ([messaging](#/concept/messaging)) |

A common mature setup: **REST (or GraphQL BFF) at the edge, gRPC inside, events between domains.**

## Step 3 — Model resources and the contract

**Resource-oriented design.** Nouns, not verbs; hierarchy only where ownership is real.

```
POST   /v1/orders                    create
GET    /v1/orders/{orderId}          read
GET    /v1/orders?customerId=…&status=…&limit=50&cursor=…   list
PATCH  /v1/orders/{orderId}          partial update
POST   /v1/orders/{orderId}:cancel   state transition (custom method)
GET    /v1/orders/{orderId}/items    sub-collection
```

Rules that age well:
- **Use opaque, stable IDs** (`ord_01HZX…`, UUIDv7/ULID) — never expose auto-increment IDs (enumeration, shard coupling).
- **State transitions as explicit actions** (`:cancel`, `:refund`) rather than letting clients PATCH `status` to anything. The server enforces the state machine.
- **Consistent naming:** camelCase JSON fields, plural collections, ISO-8601 UTC timestamps (`2026-12-02T10:15:30Z`), amounts as **integer minor units + currency** (`{"amount": 129900, "currency": "INR"}`) — never floats for money.
- **Enums are open sets:** document that clients must handle unknown values (critical for mobile compatibility — see the [versioning playbook](#/guide/api-versioning)).
- **Contract-first:** write the **OpenAPI** (or `.proto`) spec, review it like code, generate server stubs/clients, and lint it (Spectral) in CI.

**HTTP semantics matter** because caches, proxies, SDKs and retry logic rely on them:

| Method | Safe | Idempotent | Typical use |
|---|---|---|---|
| GET | ✓ | ✓ | Read; cacheable |
| PUT | ✗ | ✓ | Full replace at a known URL |
| DELETE | ✗ | ✓ | Delete (repeat → still deleted, return 204 or 404 consistently) |
| PATCH | ✗ | ✗ (unless designed) | Partial update |
| POST | ✗ | ✗ | Create, actions — **make it idempotent with keys** |

## Step 4 — Errors that clients can act on

Use **RFC 9457 Problem Details** (`application/problem+json`) consistently:

```json
{
  "type": "https://api.example.com/errors/insufficient-stock",
  "title": "Insufficient stock",
  "status": 409,
  "detail": "Only 2 units of SKU-123 are available.",
  "instance": "/v1/orders",
  "code": "INSUFFICIENT_STOCK",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "errors": [{ "field": "items[0].quantity", "message": "max 2" }]
}
```

Status code discipline:
- **400** malformed request; **422** semantically invalid (validation).
- **401** not authenticated; **403** authenticated but not allowed; **404** not found (also use for "exists but you can't see it" to avoid leaking existence).
- **409** conflict (state machine violation, duplicate, version mismatch); **412** precondition failed (`If-Match` mismatch).
- **429** rate limited (+ `Retry-After`); **503** overloaded/unavailable (+ `Retry-After`); **504** upstream timeout.
- Never return **200 with an error body**. Never leak stack traces.

**Machine-readable `code`** values are part of the contract — clients branch on them, so treat them like API fields (never rename).

**Retryability must be inferable:** 429/503/504 and network errors are retryable (with backoff); 4xx validation errors are not. Document it.

In Spring Boot 3: `@RestControllerAdvice` + `ProblemDetail` (`spring.mvc.problemdetails.enabled=true`), mapping domain exceptions to types and codes in one place.

## Step 5 — Pagination, filtering and large responses

**Never return unbounded lists.** Default `limit` (e.g. 50), max (e.g. 200).

| Approach | How | Pros | Cons |
|---|---|---|---|
| Offset (`?page=10&size=50`) | `LIMIT 50 OFFSET 500` | Simple, jump to page | Slow on deep pages (DB scans skipped rows); duplicates/misses when data changes |
| **Cursor / keyset** (`?cursor=…`) | `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT 50` | Fast at any depth, stable under inserts | No random page jumps |

Use **opaque cursors** (base64 of the last sort key, optionally signed) so you can change the implementation later. Return `{ "data": [...], "nextCursor": "…" }` and stop when `nextCursor` is null. Back the sort with a **composite index** matching the `ORDER BY`.

Also: **field selection** (`?fields=id,status,total`) or GraphQL for bandwidth-sensitive mobile clients, **compression** (gzip/br), and **async export jobs** for anything big (CSV of a million rows is a job, not a GET).

## Step 6 — Idempotency: make every write safe to retry

Retries happen at every layer — the mobile app, the gateway, the HTTP client, the user's double tap. Without idempotency, retries create duplicates. ([Idempotency primer](#/concept/idempotency), [Stripe's design](#/blog/stripe-idempotency).)

```mermaid
sequenceDiagram
    participant App as Client
    participant API as Order API
    participant DB as Postgres (one transaction)
    App->>API: POST /v1/orders  Idempotency-Key: 7c9e…  (retry-safe)
    API->>DB: INSERT idempotency_keys(key, user, request_hash, status='IN_PROGRESS')
    alt key exists, COMPLETED, same hash
      API-->>App: replay stored status + body
    else key exists, IN_PROGRESS
      API-->>App: 409 Conflict (request in flight) — retry later
    else key exists, different hash
      API-->>App: 422 key reused with different payload
    else new key
      API->>DB: create order + update key → COMPLETED with response (same tx)
      API-->>App: 201 Created
    end
```

Implementation rules:
- **Client generates the key** (UUID) per logical operation; reuses it on retry. Scope keys **per user/tenant**.
- **Unique constraint** on `(tenant_id, key)` — the database detects races, not your `if`.
- Store **request hash** (detect misuse) and the **response** (replay exactly).
- Business write and key update in the **same transaction**. If the operation calls an external system (payment gateway), use the three-phase pattern: record intent → call with a **derived idempotency key** → record result ([Airbnb Orpheus](#/blog/airbnb-payments)).
- **Expire keys** (24 h–7 days) with a cleanup job.
- Read the key table from the **primary**, never a replica.
- Make **naturally idempotent** designs where possible: `PUT` with client-chosen IDs, upserts on business keys, state transitions that are no-ops if already in the target state (`cancel` on a cancelled order returns 200 with the same body).

## Step 7 — Concurrency control: no lost updates

Two clients read version 5 and both write — one update is silently lost unless you prevent it.

**Optimistic concurrency (default for APIs):**
- Return `ETag: "v5"` (or a `version` field) on reads.
- Clients send `If-Match: "v5"` on updates; server does `UPDATE … SET …, version = 6 WHERE id = ? AND version = 5`.
- 0 rows updated → **412 Precondition Failed** (or 409); client re-reads and retries.
- JPA: `@Version` on the entity gives this for free (`OptimisticLockException` → map to 409/412).

**Pessimistic locking** (`SELECT … FOR UPDATE`) only for short, high-contention critical sections (seat booking, wallet debit) — keep transactions tiny and never hold locks across network calls.

**Atomic conditional updates** beat read-modify-write: `UPDATE inventory SET stock = stock - 2 WHERE sku = ? AND stock >= 2` — check the affected row count.

**Distributed locks** (Redis/ZooKeeper/etcd) only with **fencing tokens** ([consensus primer](#/concept/consensus)); prefer designing contention away (single-writer partitions, per-key queues).

## Step 8 — Transactions across services

If an API call changes data owned by several services, you don't get a single ACID transaction.
- **Outbox pattern** to publish events reliably after a local commit.
- **Sagas** with compensations for multi-service workflows, ideally orchestrated (Temporal/Camunda) for visibility.
- Return **202 Accepted** with a status resource when the workflow is long-running.

Details: [distributed transactions, sagas & outbox](#/concept/transactions-sagas).

## Step 9 — Long-running and async operations

Anything that may exceed your latency budget becomes asynchronous:

```
POST /v1/reports            → 202 Accepted
                              Location: /v1/operations/op_123
GET  /v1/operations/op_123  → {"status":"RUNNING","progress":0.4}
GET  /v1/operations/op_123  → {"status":"SUCCEEDED","result":{"url":"…"}}
```

- Back it with a **queue/Kafka** and workers; operation state in a DB table.
- Offer **webhooks** for completion: sign payloads (HMAC with timestamp), retry with backoff, include an event ID so receivers dedupe, provide a replay endpoint.
- For real-time UIs: **SSE** or **WebSockets** (with reconnection and "since cursor" catch-up).

## Step 10 — Resilience: assume every dependency fails

For **every** outbound call (DB, cache, other services, third parties):

| Mechanism | Rule of thumb | Spring/Java |
|---|---|---|
| **Timeouts** | Connect ~1 s; read from dependency p99.9; whole request bounded by the client's deadline | `RestClient`/`WebClient` timeouts, HikariCP `connectionTimeout`, JDBC `queryTimeout` |
| **Retries** | Only idempotent/keyed ops, max 2–3, exponential backoff + **jitter**, retry at **one layer**, retry budget | Resilience4j `@Retry` ([why jitter](#/blog/amazon-retries)) |
| **Circuit breaker** | Open on failure-rate/slow-call threshold; fail fast; half-open probes | Resilience4j `@CircuitBreaker` |
| **Bulkhead** | Separate pools per dependency so one slow dependency can't take all threads | `@Bulkhead`, separate connection pools |
| **Fallback** | Cached/default data or feature degradation agreed with product | fallback methods, stale cache |
| **Load shedding** | Reject early (429/503) when saturated; prioritise critical endpoints | gateway limits, bounded queues |
| **Deadline propagation** | Pass remaining time downstream; drop work whose caller has gone | `grpc-timeout`, custom header |

Watch for [metastable failures](#/paper/metastable): retries and cache misses that keep a system down after the trigger is gone. Full patterns: [resilience primer](#/concept/resilience).

## Step 11 — Rate limiting and quotas

- **Per client/tenant token buckets** at the gateway (burst + sustained rate), **concurrency limits** for expensive endpoints, **global load shedding** with priorities ([Stripe's four limiters](#/blog/stripe-ratelimiters)).
- Return **429** with `Retry-After` and `RateLimit-*` headers; document limits per plan.
- Separate limits for **expensive operations** (search, exports, LLM calls) — often by cost units, not request count.
- Implementation: Spring Cloud Gateway `RedisRateLimiter`, Bucket4j + Redis, or Envoy global rate limiting ([algorithms](#/concept/rate-limiting)).

## Step 12 — Performance and statelessness

- **Stateless services:** no in-memory sessions; JWT or Redis-backed sessions; any instance can serve any request → horizontal scaling and safe deploys.
- **Avoid N+1 queries:** fetch joins / `@EntityGraph`, batch loading, projections (DTO queries) instead of loading whole entity graphs.
- **Connection pools sized deliberately:** HikariCP pool ≈ a small multiple of DB cores, not 200 per pod × 50 pods (that's 10,000 DB connections — use PgBouncer/RDS Proxy).
- **Caching layers:** HTTP caching (`Cache-Control`, `ETag` + `If-None-Match` → 304) for public reads; CDN for static and cacheable GETs; Redis for hot objects with TTL + invalidation ([caching primer](#/concept/caching)).
- **Payload discipline:** compress, paginate, avoid chatty APIs (aggregate in a BFF), use Protobuf internally.
- **Virtual threads** (Java 21, `spring.threads.virtual.enabled=true`) for blocking I/O-heavy services; still bound concurrency to protect downstreams.

Detailed scaling steps: [scaling an API layer](#/guide/api-scaling).

## Step 13 — Security (summary)

Authentication (OAuth2/OIDC, JWT validation, mTLS internally), **object-level authorization on every request** (the #1 API vulnerability, BOLA), input validation, mass-assignment protection, rate limits, secrets management, audit logs, PII minimisation. Full checklist: [API security playbook](#/guide/api-security).

## Step 14 — Observability built in

- **RED metrics per endpoint** (rate, errors, duration histograms) with low-cardinality labels (route template, method, status class) — not raw URLs or user IDs.
- **Distributed tracing** with W3C `traceparent` propagated through HTTP, gRPC and Kafka; trace ID in every log line and in error responses.
- **Structured JSON logs**; never log secrets, tokens or full PII.
- **SLO-based alerting** on burn rate; dashboards per dependency (latency, errors, breaker state, pool saturation).
- **Audit trail** for sensitive operations (who did what, when, from where).

See [observability primer](#/concept/observability).

## Step 15 — Versioning and evolution (summary)

Additive changes only within a version; never remove/rename fields or change types; tolerant readers; explicit deprecation with `Deprecation`/`Sunset` headers; mobile apps need min-version gates and long support windows. Full guide: [versioning & backward compatibility](#/guide/api-versioning).

## Step 16 — Ship it safely

- **Contract tests** (Spring Cloud Contract / Pact) so providers can't break consumers.
- **Load tests** at 2–3× expected peak (Gatling/k6), including dependency failures and cold caches.
- **Feature flags + canary releases**; automated rollback on SLO regression.
- **Expand–contract database migrations** (Flyway/Liquibase), never breaking the running version ([Stripe's online migrations](#/blog/stripe-migrations)).
- **Docs and SDKs:** generated from OpenAPI, with examples, error catalogue, rate limits, idempotency and pagination guides, changelog.

## The production-readiness checklist

| Area | Question | ✓ |
|---|---|---|
| Contract | OpenAPI/proto reviewed, linted, versioned? Error catalogue? | |
| Correctness | All POSTs idempotent (keys or natural)? Optimistic locking on updates? | |
| Consistency | Cross-service changes via outbox/saga? Read-your-writes where users expect it? | |
| Resilience | Timeouts on every call? Retries bounded with jitter? Breakers + bulkheads? Fallbacks defined? | |
| Capacity | Load tested at 2–3× peak? Pagination limits? Rate limits per tenant? | |
| Data | Indexes for every query path? Migrations backward compatible? Retention defined? | |
| Security | AuthN, object-level authZ, validation, secrets, audit logs, PII handling? | |
| Observability | RED metrics, traces, structured logs, SLO alerts, runbook? | |
| Evolution | Deprecation policy? Mobile min-version gate? Contract tests? | |
| Rollout | Feature flags, canary, rollback plan? | |

> [!TIP] Design for the retry, the race and the outage
> Most production API incidents come from three things: a request that ran twice, two requests that raced, and a dependency that was slow. If your design has a clear answer for each, you're designing like a staff engineer.

> [!INTERVIEW]
> - *Walk me through designing a production API for creating orders.* Requirements and SLOs → resource model and OpenAPI → idempotency keys with unique constraint and stored responses → optimistic locking → outbox for events → timeouts/retries/breakers on dependencies → rate limits → pagination for lists → observability → versioning and rollout.
> - *How do you make POST idempotent?* Client-generated Idempotency-Key, unique (tenant, key) constraint, request hash, stored response, same transaction as the write, expiry, primary reads.
> - *How do you prevent lost updates in a REST API?* ETags/versions with If-Match → conditional UPDATE … WHERE version = ? → 412/409 on mismatch; JPA @Version.
> - *Offset vs cursor pagination?* Offset is simple but slow and unstable on deep pages; keyset cursors are O(log n) with a matching index and stable under inserts.
> - *A downstream service is slow — what protects your API?* Timeouts, bulkheads, circuit breaker, fallback, load shedding, deadline propagation.
> - *When do you return 202 instead of 201?* When work continues asynchronously; return an operation resource to poll or a webhook.
> - *How do you choose between REST, gRPC and GraphQL?* Public/cacheable vs internal low-latency strict contracts vs many client shapes with a BFF.

## Key takeaways

1. Start from consumers, invariants and SLOs — not endpoints.
2. The contract (resources, errors, pagination, versioning) is a product; design it first.
3. Idempotency and optimistic concurrency make writes correct under retries and races.
4. Every dependency needs timeouts, bounded retries, breakers and bulkheads.
5. Statelessness, caching, pagination and async work make it scale; observability and safe rollout keep it healthy.
