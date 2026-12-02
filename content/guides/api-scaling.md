---
tldr: Scaling an API is about removing the next bottleneck while protecting the system from overload. The path: **profile and make each request cheap** → **make services stateless and scale horizontally behind load balancers** → **cache at every layer (CDN, gateway, app, Redis)** → **move slow work async with queues** → **protect with rate limits, bulkheads and load shedding** → **tune concurrency (threads, pools, virtual threads, reactive)** → **scale data access** → **autoscale on the right signals** → **go multi-region**. Each step with Spring Boot specifics, capacity maths and the trade-offs interviewers probe.
---

## Know the numbers first

Capacity planning starts with arithmetic:

- **Throughput:** 10M daily active users × 50 requests/day ≈ 500M requests/day ≈ **5,800 RPS average**; peak is often **3–5× average** → plan for ~25,000 RPS.
- **Little's Law:** concurrency = throughput × latency. 25,000 RPS × 100 ms = **2,500 requests in flight**. If each instance handles 200 concurrent requests well, you need ≥13 instances, plus headroom for failures (N+2, zone loss).
- **Per-instance capacity** comes from load tests, not guesses: find the RPS at which p99 crosses your SLO, then run at 50–60% of that.
- **Latency budget:** sum of every hop on the critical path; parallelise independent calls.

```mermaid
flowchart LR
    U["Clients"] --> CDN["CDN / edge cache"] --> LB["Load balancer"] --> GW["API gateway<br/>auth, rate limit"]
    GW --> S1["Stateless API pod"]
    GW --> S2["Stateless API pod"]
    GW --> S3["Stateless API pod"]
    S1 & S2 & S3 --> C[("Redis cache")]
    S1 & S2 & S3 --> DB[("DB primary + replicas")]
    S1 & S2 & S3 --> Q["Kafka / queue"] --> W["Async workers"]
```

## Step 1 — Make each request cheap

Before adding machines, reduce the work per request:
- **Profile** with JFR/async-profiler and distributed traces: where does time go — DB, downstream calls, serialisation, GC?
- **Kill N+1 queries and chatty calls**; batch downstream calls; fetch only needed columns.
- **Parallelise independent I/O** (`CompletableFuture`, structured concurrency, reactive `zip`) instead of sequential calls.
- **Efficient serialisation:** avoid huge payloads; compress responses; Protobuf for internal APIs.
- **Avoid synchronous work that the user doesn't need to wait for** (emails, analytics, search indexing) → async (Step 5).
- **JVM tuning:** right heap size for the container (`-XX:MaxRAMPercentage`), low-pause GC (G1 default; ZGC for latency-critical large heaps), warm-up for JIT (or CDS/CRaC/native images for fast start).

## Step 2 — Stateless services and horizontal scaling

- **No local state that matters:** sessions in Redis or JWTs; uploads to object storage; caches are only caches.
- Any pod can serve any request → add pods to scale, kill pods safely, deploy without sticky sessions.
- **Load balancing:** L7 balancing with least-outstanding-requests or power-of-two-choices; health checks and outlier detection; connection draining on shutdown ([load balancing primer](#/concept/load-balancing)).
- **Graceful shutdown:** `server.shutdown=graceful`, readiness probe goes false first, finish in-flight requests, preStop hook delay so the LB stops routing.
- **Kubernetes:** Deployments with resource requests/limits, PodDisruptionBudgets, topology spread across zones.

## Step 3 — Cache at every layer

| Layer | What to cache | Notes |
|---|---|---|
| **Client** | Static assets, `ETag`/`Last-Modified` validators | `Cache-Control: max-age`, 304 responses |
| **CDN / edge** | Static content, public GETs, images | Cache keys, purge on change, `stale-while-revalidate` |
| **Gateway** | Idempotent public responses | Careful with per-user data |
| **In-process** | Config, reference data, hot keys | Caffeine; short TTL; invalidate via pub/sub |
| **Distributed** | Entities, computed results, sessions | Redis cache-aside, TTL + jitter, stampede protection |
| **Database** | Materialised views, summary tables | Refresh strategies |

Details and failure modes (stampedes, hot keys, cold caches): [caching primer](#/concept/caching).

## Step 4 — Scale the data path

The API usually scales faster than its database. Apply the [database scaling ladder](#/guide/database-scaling): indexes and query fixes, connection pooling (PgBouncer/RDS Proxy — 100 pods × 20 connections = 2,000 connections), read replicas for read-heavy endpoints, CQRS read models, partitioning, and eventually sharding.

**Watch the connection maths** whenever you autoscale pods: more pods can mean more DB connections than the database can handle — autoscaling the API can take the database down.

## Step 5 — Go asynchronous

Move work off the request path with a queue or log ([messaging primer](#/concept/messaging)):
- **Fire-and-forget side effects:** notifications, audit, analytics, search indexing → publish an event (via the **outbox** for reliability) and return.
- **Long-running jobs:** return **202 Accepted** + status resource; workers process from Kafka/SQS/RabbitMQ.
- **Load levelling:** queues absorb spikes; workers process at a sustainable rate; scale workers on **queue lag** (KEDA).
- **Fan-out writes** (feeds, notifications) handled by workers, not the API thread.

Async trades latency for throughput and resilience — and requires idempotent consumers and DLQs.

## Step 6 — Concurrency model and resource pools

Throughput per instance depends on how you handle concurrency:

| Model | How | Good for | Watch |
|---|---|---|---|
| **Thread-per-request (Tomcat)** | 200 platform threads by default | Simple blocking code | Threads exhausted by slow I/O |
| **Virtual threads (Java 21+)** | `spring.threads.virtual.enabled=true`; millions of cheap threads | Blocking I/O-heavy services with simple code | Downstream pools become the limit; pinning with `synchronized` in older JDKs; ThreadLocal-heavy libraries |
| **Reactive (WebFlux/Netty)** | Event loops, non-blocking end to end | Streaming, very high concurrency, backpressure | Complexity, debugging; any blocking call stalls the loop ([Netflix Zuul 2](#/blog/netflix-zuul2)) |

Whatever the model, **bound concurrency to protect dependencies:** connection pool sizes, HTTP client max connections per route, semaphores/bulkheads per dependency. Unbounded concurrency just moves the queue somewhere worse.

## Step 7 — Protect the system: limits and degradation

At scale, overload and dependency failures are normal events:
- **Rate limiting** per client/tenant at the gateway; **concurrency limits** for expensive endpoints; **prioritised load shedding** (keep checkout, drop recommendations) — [Stripe's limiters](#/blog/stripe-ratelimiters).
- **Timeouts, bounded retries with jitter, circuit breakers, bulkheads, fallbacks** on every dependency ([resilience primer](#/concept/resilience)).
- **Bounded queues** everywhere; reject early rather than queue forever.
- **Graceful degradation plan** per feature ([Shopify's resiliency matrix](#/blog/shopify-semian)).
- Beware **retry storms and cold caches** — classic [metastable failure](#/paper/metastable) triggers.

## Step 8 — Autoscaling on the right signals

- **HPA on CPU** works for CPU-bound services; for I/O-bound services use **request rate, concurrency, latency or queue lag** (custom metrics via Prometheus Adapter, KEDA).
- **Stabilisation windows** and max scale-down rates to avoid flapping; scale-in protection during incidents ([Slack's 2021 outage](#/blog/slack-outage-2021)).
- **Pre-scale** for known events (sales, launches, Monday mornings) — including LBs, caches, DB capacity and third-party quotas.
- **Fast startup** matters for autoscaling: smaller images, lazy initialisation where safe, CDS/CRaC or GraalVM native images.
- Keep **minimum capacity across zones** so a zone loss doesn't require scaling ([static stability](#/blog/amazon-static-stability)).

## Step 9 — Edge, gateway and API composition

- **CDN and edge compute** for latency and offload (static, cacheable responses, auth token checks at the edge).
- **API gateway** for cross-cutting concerns: auth, rate limits, routing, request validation, canary routing.
- **BFF (backend for frontend)** per client type to aggregate calls server-side and keep mobile payloads small.
- **GraphQL** gateways with query cost limits and DataLoader batching for N+1 resolvers.

## Step 10 — Multi-region

When one region can't meet latency or availability goals:
- **Active-passive:** standby region with replicated data; simpler; failover takes minutes; RPO depends on replication lag.
- **Active-active:** users served from the nearest region; requires data partitioning by region/user ("home region"), conflict handling for multi-region writes ([replication & consistency](#/concept/replication-consistency), [CRDTs](#/paper/crdt)), or a globally consistent database (Spanner, CockroachDB) at higher write latency.
- **Global traffic management:** latency-based DNS / anycast; health-based failover.
- **Cell-based architecture:** many independent copies of the stack, each serving a subset of tenants, to cap blast radius ([Shopify pods](#/blog/shopify-pods)).

## Load testing and capacity validation

- **Tools:** Gatling, k6, JMeter, Locust; production-like data and traffic mix.
- **Test types:** baseline, stress (find breaking point), soak (memory leaks, connection leaks over hours), spike (sudden 5×), failure injection (dependency latency, zone loss).
- **Measure:** RPS vs p50/p95/p99 latency, error rate, saturation (CPU, pools, GC, DB) — find the knee of the curve.
- **Repeat** before major launches and after architectural changes.

## Scaling checklist

| Area | Question | ✓ |
|---|---|---|
| Numbers | Peak RPS, concurrency (Little's Law), per-instance capacity measured? | |
| Efficiency | Profiled; no N+1; parallel I/O; payloads compact? | |
| Statelessness | No local session/state; graceful shutdown; zone spread? | |
| Caching | CDN/HTTP caching for public reads; Redis with TTL/jitter/stampede protection? | |
| Data | Indexed queries; pooler; replicas; connection maths for max pods? | |
| Async | Side effects via outbox + queue; long jobs return 202; workers scale on lag? | |
| Protection | Rate limits, concurrency limits, load shedding, breakers, bulkheads, timeouts? | |
| Autoscaling | Right metric; stabilisation; pre-scaling; min capacity per zone? | |
| Validation | Load, soak, spike and failure tests at 2–3× peak? | |

> [!TIP] Scaling is moving the bottleneck on purpose
> Every fix reveals the next limit — CPU, then the DB, then connections, then a downstream quota. Measure after each change and know where the next wall is before you hit it.

> [!INTERVIEW]
> - *How would you scale an API from 1,000 to 100,000 RPS?* Make requests cheap, stateless horizontal scaling, caching layers, DB scaling ladder and pooling, async for side effects, rate limits and load shedding, autoscaling on the right metrics, load tests, then multi-region if needed.
> - *How many instances do you need for 20,000 RPS at 100 ms latency?* Little's Law: 2,000 concurrent; divide by measured per-instance concurrency at SLO, add headroom for zone loss.
> - *Why can autoscaling pods hurt the database?* Each pod adds connections and load; use poolers, cap max pods, scale the DB tier.
> - *Virtual threads vs WebFlux?* Virtual threads keep blocking-style code with cheap concurrency; WebFlux for streaming/backpressure; both need bounded downstream concurrency.
> - *What do you scale on besides CPU?* RPS, in-flight requests, latency, queue lag.

## Key takeaways

1. Do the capacity maths; validate with load tests.
2. Cheap, stateless requests scale horizontally.
3. Cache aggressively and move non-critical work async.
4. Protect dependencies with bounded concurrency, limits and degradation.
5. Autoscale on meaningful signals, pre-scale for known peaks, and plan for zone and region failure.
