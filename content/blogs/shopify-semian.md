---
tldr: Shopify's Rails monolith talks to MySQL, Redis, Memcached and many HTTP services; when any of them slows down, Ruby processes block and the whole platform can stall — fatal during flash sales and Black Friday. Shopify built **Semian**, a library adding **circuit breakers and bulkheads** to network drivers, and **Toxiproxy** to simulate network failures in tests, plus a **resiliency matrix** mapping every dependency failure to its user impact.
---

## The problem

Shopify runs huge traffic spikes (flash sales, Black Friday/Cyber Monday). In a Rails app, each worker process handles one request at a time. If a dependency (say a Redis shard) becomes **slow** rather than down, workers block waiting for it — and soon **all** workers are stuck, so even pages that don't need that dependency fail. A partial failure becomes a total outage.

Timeouts alone weren't enough: even with a 1-second timeout, if every request touches the slow dependency, throughput collapses.

## The resiliency matrix

Shopify started by writing down, for every dependency and every major feature, **what should happen when that dependency is unavailable**:

| Dependency down → | Storefront | Checkout | Admin |
|---|---|---|---|
| Session store | Degrade: anonymous browsing | Must work | Degrade |
| Search | Hide search | Unaffected | Degrade |
| Payment gateway | Unaffected | Show retry / alternative | Unaffected |

(Illustrative.) The matrix exposed many places where the actual behaviour was "everything fails" and drove engineering work to make degradation explicit.

## Semian: circuit breakers + bulkheads in the driver

Semian hooks into the network clients themselves (MySQL, Redis, HTTP) so every call benefits without changing application code.

```mermaid
flowchart LR
    W["Rails worker"] --> B{"Bulkhead: tickets available<br/>for this resource?"}
    B -->|"no"| E["Fail fast (error raised)"]
    B -->|"yes"| CB{"Circuit open?"}
    CB -->|"open"| E
    CB -->|"closed / half-open"| R["Call MySQL / Redis / HTTP"]
    R -. "errors counted" .-> CB
```

- **Circuit breaker:** after a number of errors within a window, open the circuit for that resource (e.g. one Redis shard) and fail immediately; after a timeout, allow a trial call.
- **Bulkhead:** limit how many workers on a host can use a resource at once, using **SysV semaphores shared across processes** (since Ruby apps run many processes per host). If one resource slows down, only a fraction of workers can be stuck on it; the rest keep serving.
- Errors raised by Semian are handled by application code to **degrade** (e.g. render without recommendations).

> [!TIP] Put resilience in the client library
> Wrapping drivers means every query and request is protected by default — no need to remember to annotate every call site.

## Toxiproxy: test the failure modes

To verify the matrix, Shopify built **Toxiproxy**, a TCP proxy that sits between the app and its dependencies in tests and development, and can inject **latency, timeouts, bandwidth limits, connection resets and downtime** via an API. Tests assert behaviour like "if Redis has 1 s latency, the storefront still renders within X ms". It was open-sourced and is widely used outside Shopify.

## Lessons for your systems

1. **Write a resiliency matrix** for your service: each dependency × each feature → expected behaviour. It turns vague "it should degrade" into testable requirements.
2. **Bulkheads per dependency** (Resilience4j `@Bulkhead`, separate HikariCP pools, separate HTTP client pools) — see [resilience patterns](#/concept/resilience).
3. **Circuit breakers per resource instance** (per shard/host), not per whole service, when failures are localised.
4. **Test with injected failures:** Toxiproxy has a Java client and Testcontainers module — add latency to Redis or Kafka in integration tests.
5. **Rehearse peak events:** load tests and game days before big sales.

> [!INTERVIEW]
> - *How do you stop one slow dependency from taking down a monolith?* Timeouts, bulkheads, circuit breakers, graceful degradation.
> - *How do you test resilience?* Fault injection (Toxiproxy, chaos tools), resiliency matrices, game days.
> - *Why did Shopify use semaphores across processes?* Ruby runs multiple processes per host; bulkheads must be shared across them.
