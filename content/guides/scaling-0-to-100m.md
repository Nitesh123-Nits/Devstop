---
tldr: Systems don't get designed for 100 million users on day one — they **evolve through stages**, each triggered by a specific bottleneck. This guide walks the journey: **single server → separate database → load-balanced stateless app tier → caching and CDN → read replicas → async queues → microservices and domain databases → sharding and polyglot storage → multi-region and cells**, with the trigger, the change, the new problems introduced, and the numbers that justify each step. It ends with how to present this as a structured interview answer.
---

## How to think about scale

- **Scale is driven by a few numbers:** daily active users (DAU), requests per user, read/write ratio, data per user, peak-to-average ratio, latency and availability targets.
- **Premature scaling is expensive:** every stage adds operational complexity. The right architecture is the simplest one that meets current needs with **one stage of headroom** planned.
- **Each stage solves one bottleneck and introduces new problems** (consistency, operations, cost). Knowing both sides is what interviewers look for.

Quick back-of-envelope (useful at every stage):

| Users (DAU) | Requests/day (×50) | Average RPS | Peak RPS (×4) |
|---|---|---|---|
| 1,000 | 50K | ~0.6 | ~3 |
| 100,000 | 5M | ~58 | ~230 |
| 1 million | 50M | ~580 | ~2,300 |
| 10 million | 500M | ~5,800 | ~23,000 |
| 100 million | 5B | ~58,000 | ~230,000 |

```mermaid
flowchart LR
    A["Stage 1<br/>0–1K users<br/>single box"] --> B["Stage 2<br/>1K–10K<br/>app + managed DB"]
    B --> C["Stage 3<br/>10K–100K<br/>LB + stateless app,<br/>HA DB"]
    C --> D["Stage 4<br/>100K–1M<br/>cache, CDN,<br/>read replicas, async"]
    D --> E["Stage 5<br/>1M–10M<br/>services, domain DBs,<br/>search/analytics, autoscaling"]
    E --> F["Stage 6<br/>10M–100M+<br/>sharding, multi-region,<br/>cells, platform teams"]
```

## Stage 1 — 0 to ~1,000 users: one server

**Architecture:** one VM or a simple PaaS running the app (Spring Boot monolith) and the database together, or app + managed DB in the cheapest tier.

**Focus:** product–market fit, not scale. Choose boring, productive technology. Use a **modular monolith** with clean domain packages ([Shopify's lesson](#/blog/shopify-monolith)) so you can split later.

**Do from day one anyway** (cheap now, expensive later):
- Backups and a tested restore.
- Infrastructure as code, CI/CD.
- Structured logs, basic metrics, error tracking.
- Stateless-friendly code (no local file storage; sessions not in memory if you can avoid it).
- Idempotency keys on payment-like writes ([API design playbook](#/guide/api-design)).
- For mobile: client version headers and a force-update gate ([versioning playbook](#/guide/api-versioning)).

**Bottleneck that ends this stage:** app and DB compete for CPU/memory; one machine failure = full outage.

## Stage 2 — ~1K to 10K users: separate the database

**Changes:**
- Move the database to a **managed service** (RDS/Aurora/Cloud SQL) with automated backups, PITR and **Multi-AZ standby** for failover.
- App on its own instance(s) or container platform.
- **Object storage** (S3) for files/images; serve them via a **CDN**.
- Add basic caching of hot reference data in-process.

**Why:** independent scaling and failure of app vs data tier; managed DB removes operational toil.

**New concerns:** network latency between app and DB (keep them in the same region/AZ); connection limits.

## Stage 3 — 10K to 100K users: horizontal app tier

**Trigger:** a single app server's CPU/memory is saturated at peak, or deploys cause downtime.

**Changes:**
- **Load balancer** + **multiple stateless app instances** across availability zones ([load balancing](#/concept/load-balancing)).
- **Sessions** in Redis or stateless JWTs.
- **Zero-downtime deploys:** rolling or blue/green, readiness probes, graceful shutdown.
- **Vertical scale the DB** and fix the slow queries surfaced by real traffic ([database scaling Steps 0–4](#/guide/database-scaling)).
- **Connection pooling discipline** (HikariCP sizing; PgBouncer/RDS Proxy as pods grow).
- **Rate limiting** at the edge to prevent abuse.
- Monitoring with **SLOs** and alerting.

**New concerns:** shared state assumptions in code break (local caches out of sync, scheduled jobs running on every instance → use ShedLock or a single scheduler), more moving parts to observe.

## Stage 4 — 100K to 1M users: cache, replicas and async

**Trigger:** database CPU/IOPS high from reads; latency rising; spiky features (notifications, imports) slow requests.

**Changes:**
- **Distributed cache (Redis)** for hot entities and computed results: cache-aside, TTL with jitter, stampede protection, CDC-based invalidation ([caching](#/concept/caching)).
- **CDN** for static assets and cacheable API responses; HTTP caching headers.
- **Read replicas** with read/write splitting; read-your-writes routing after a user's own writes ([replication & consistency](#/concept/replication-consistency)).
- **Message queue/log (Kafka, RabbitMQ, SQS)** for async work: emails, notifications, image processing, analytics events, search indexing. **Outbox pattern** for reliable publishing ([sagas & outbox](#/concept/transactions-sagas)).
- **Search engine** (Elasticsearch/OpenSearch) fed from the DB change stream instead of `LIKE` queries.
- **Background workers** scaled independently, autoscaled on queue lag.
- **Feature flags** and canary releases.

**New concerns:** eventual consistency (cache, replicas, search index lag), cache invalidation bugs, idempotent consumers, DLQs and replay tooling, more infrastructure to run.

## Stage 5 — 1M to 10M users: split by domain, platformise

**Trigger:** the monolith's deploys are slow and risky with many teams; one domain's load hurts others; the single primary database is hitting write or size limits.

**Changes:**
- **Extract services along domain boundaries** where there's a real need (independent scaling, team ownership, different reliability needs) — e.g. payments, search, notifications, catalog — using the **strangler fig** pattern ([Airbnb's migration](#/blog/airbnb-soa), [Uber's DOMA](#/blog/uber-doma) for what happens if you overdo it).
- **Database per service / vertical partitioning:** each domain owns its data; cross-domain reads via APIs, events or replicated read models ([Figma's vertical partitioning](#/blog/figma-sharding)).
- **Event-driven integration** on Kafka with schema registry and compatibility rules ([The Log](#/blog/linkedin-log)).
- **API gateway + BFFs** for web and mobile.
- **Table partitioning and archiving** for the biggest tables.
- **Analytics separated** from OLTP: CDC → warehouse/lake ([Dremel](#/paper/dremel)).
- **Kubernetes + autoscaling** on meaningful metrics; service mesh or standard client libraries for mTLS, retries, timeouts.
- **Resilience engineering:** timeouts, circuit breakers, bulkheads, load shedding, chaos experiments ([resilience](#/concept/resilience), [Netflix](#/blog/netflix-chaos)).
- **Observability at scale:** distributed tracing, SLOs per service, on-call rotations, incident process.
- **Platform team:** golden paths, service templates, internal developer portal ([Backstage](#/blog/spotify-backstage)).

**New concerns:** distributed transactions (sagas), network failures, versioning between services (contract tests), operational overhead, cost management, microservice sprawl.

## Stage 6 — 10M to 100M+ users: shard, go multi-region, use cells

**Trigger:** single-primary write throughput or storage limits for core data; global user base needs low latency; one region outage is unacceptable; blast radius of any incident is huge.

**Changes:**
- **Horizontal sharding** of the hottest datasets by a well-chosen key (user/tenant/entity), with many logical shards, a routing layer (Vitess/Citus/custom), global IDs and an online resharding process ([sharding](#/concept/sharding), [Slack/Vitess](#/blog/slack-vitess), [Pinterest-style ID schemes](#/concept/sharding)) — or a **distributed SQL/NoSQL** database ([Spanner](#/paper/spanner), [DynamoDB](#/paper/dynamodb-2022)).
- **Purpose-built storage** for extreme workloads: wide-column stores for messages/events ([Discord](#/blog/discord-trillions)), graph caches ([TAO](#/blog/meta-tao)), blob storage, time-series stores.
- **Multi-region:** active-passive for simpler systems; **active-active** with home-region data placement, conflict handling or globally consistent stores for the core; global traffic management (latency DNS/anycast).
- **Cell-based architecture:** many independent stacks each serving a slice of users/tenants, so failures and bad deploys affect a fraction ([Shopify pods](#/blog/shopify-pods)).
- **Edge computing** for latency-sensitive logic; aggressive CDN use.
- **Static stability and capacity buffers** so zone/region loss doesn't require emergency scaling ([AWS static stability](#/blog/amazon-static-stability)).
- **Sophisticated traffic management:** prioritised load shedding, adaptive concurrency limits, request hedging for tail latency ([Tail at Scale](#/paper/tail-at-scale)).
- **Organisation:** platform teams for data, infra, observability, developer productivity; fleet-wide automation ([Spotify fleet management](#/blog/spotify-fleet)).

**New concerns:** cross-shard queries and transactions, data residency laws, global consistency trade-offs ([CAP/PACELC](#/paper/cap)), enormous operational and cost management, metastable failure modes ([metastable failures](#/paper/metastable)).

## What changes at each stage (summary table)

| Stage | Users | Key additions | Main new problem |
|---|---|---|---|
| 1 | 0–1K | Monolith on one box | Single point of failure |
| 2 | 1K–10K | Managed DB, object storage, CDN | Tier coupling, connections |
| 3 | 10K–100K | LB, stateless app instances, HA DB, query tuning | Shared-state bugs, deploy safety |
| 4 | 100K–1M | Redis cache, read replicas, queues, search | Eventual consistency, invalidation |
| 5 | 1M–10M | Domain services, DB per domain, events, k8s, platform | Distributed transactions, sprawl |
| 6 | 10M–100M+ | Sharding, multi-region, cells, specialised stores | Global consistency, ops complexity |

(User counts are rough — a write-heavy B2B system may need Stage 5 at 100K users; a read-heavy content site may stay at Stage 4 for tens of millions.)

## Cross-cutting concerns that grow with scale

- **Reliability:** SLOs and error budgets, incident management, postmortems ([Google SRE](#/blog/google-sre-errorbudgets)).
- **Security:** from basic auth to zero-trust networking, central authorization ([Zanzibar](#/paper/zanzibar)), audit and compliance ([API security](#/guide/api-security)).
- **Data:** from backups to PITR, multi-region replication, retention and residency.
- **Cost:** right-sizing, autoscaling, reserved capacity, caching ROI, storage tiering.
- **Developer productivity:** CI/CD speed, golden paths, contract tests, fleet-wide upgrades.

## Presenting this in an interview

1. **Clarify** requirements and numbers: DAU, read/write ratio, latency, availability, data growth. Do a quick estimate (RPS, storage, bandwidth).
2. **Start simple:** "At launch, a modular monolith on a managed database is enough."
3. **Evolve with triggers:** for each stage say *what metric breaks* and *what you add*: "At ~2K peak RPS the DB reads dominate → Redis cache and read replicas; side effects move to Kafka."
4. **Name the trade-offs:** consistency (cache/replica lag), complexity, cost.
5. **Deep-dive where asked:** database ladder, caching strategy, sharding key, multi-region approach.
6. **Close with reliability and operations:** observability, SLOs, failure handling, deployments.

> [!TIP] Triggers, not buzzwords
> "We add sharding when the primary's write throughput or storage approaches its limit after replicas, caching and vertical splits" is a staff-level sentence. "We use microservices and Kafka for scale" is not.

> [!INTERVIEW]
> - *How would you scale a system from zero to 100 million users?* Walk the stages with triggers: single server → managed DB → LB + stateless app → cache/CDN/replicas/queues → domain services and DBs → sharding, multi-region and cells; mention trade-offs at each step.
> - *What's the first thing you'd do when the database becomes the bottleneck?* Measure and optimise queries/indexes and pooling before replicas, caching or sharding.
> - *When do you move from monolith to microservices?* When team/deploy coupling or independent scaling needs justify the distributed-systems cost; extract along domain boundaries with the strangler fig.
> - *How do you make the system survive a region outage?* Multi-region replication, active-passive or active-active with home regions, global traffic management, static stability, tested failovers.
> - *How do you estimate capacity?* DAU × requests/user → average RPS → peak multiplier; Little's Law for concurrency; storage per user × growth; validate with load tests.

## Key takeaways

1. Scale in stages, each triggered by a measured bottleneck.
2. Keep the app tier stateless early; it unlocks everything else.
3. Caching, replicas and async queues carry you surprisingly far.
4. Split by domain before sharding by key; shard only the data that needs it.
5. At massive scale, blast-radius control (cells, regions, static stability) matters as much as throughput.
