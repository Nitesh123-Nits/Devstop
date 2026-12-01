---
tldr: In distributed systems, dependencies are slow or down all the time. Resilience patterns keep one failing component from taking down everything: **timeouts** (bound waiting), **retries with backoff and jitter** (absorb transient faults), **circuit breakers** (stop calling a failing dependency), **bulkheads** (isolate resources), **load shedding and rate limiting** (protect capacity), and **fallbacks/graceful degradation** (keep the core experience working).
---

## Failure is partial and slow

The dangerous failure isn't a dependency that's **down** (fast errors are easy) — it's one that's **slow**. Slow calls hold threads, connections and memory; requests pile up; the caller becomes slow; its callers become slow. That's a **cascading failure**.

## The patterns

**Timeouts.** Every remote call needs connect and request timeouts, chosen from the dependency's latency percentiles. Propagate **deadlines** so downstream work stops when the caller has given up ([Amazon on timeouts](#/blog/amazon-retries)).

**Retries.** Only for transient errors and idempotent operations; exponential backoff + **jitter**; small max attempts; **retry budgets**; retry at **one layer** to avoid multiplicative amplification ([metastable failures](#/paper/metastable)).

**Circuit breaker.** Tracks failures; after a threshold it **opens** and fails fast without calling the dependency, then **half-opens** to test recovery.

```mermaid
stateDiagram-v2
    Closed --> Open: failure rate over threshold
    Open --> HalfOpen: wait duration elapsed
    HalfOpen --> Closed: trial calls succeed
    HalfOpen --> Open: trial calls fail
```

**Bulkhead.** Separate thread pools, connection pools or semaphores per dependency (or per tenant), so one slow dependency can't exhaust shared resources. Named after ship compartments ([Netflix Hystrix](#/blog/netflix-hystrix), [Shopify Semian](#/blog/shopify-semian)).

**Load shedding.** When overloaded, reject excess work early and cheaply (HTTP 503/429) instead of queueing it until everything times out. Prioritise critical traffic (checkout over recommendations). Bounded queues, adaptive concurrency limits.

**Rate limiting.** Protect services from abusive or buggy clients ([rate limiting algorithms](#/concept/rate-limiting), [Stripe's limiters](#/blog/stripe-ratelimiters)).

**Fallbacks and graceful degradation.** Return cached or default data, hide non-essential features, or queue work for later. A product page without personalised recommendations is better than an error.

**Static stability.** Design so the system keeps working without needing to make changes (scale up, call a control plane) during a failure — pre-provision capacity across AZs ([Amazon static stability](#/blog/amazon-static-stability)).

> [!TIP] Fail fast, recover gracefully
> A quick, cheap failure is better than a slow one. Fast failure frees resources, keeps latency predictable, and gives callers a chance to degrade.

## Putting it together (order of decorators)

A typical call chain: **bulkhead → time limiter → circuit breaker → retry → call** (outer to inner varies by library; in Resilience4j's Spring Boot annotations the default aspect order is Retry(CircuitBreaker(RateLimiter(TimeLimiter(Bulkhead(function)))))). Make sure retries don't hide an open circuit, and timeouts cover the whole retry sequence if callers have a deadline.

## Testing resilience

- **Chaos engineering** — inject latency, errors, instance kills ([Netflix Simian Army](#/blog/netflix-chaos)).
- **Load tests with failure triggers** — measure recovery, not just peak.
- **Game days** for incident response.

## In your stack

- **Resilience4j** with Spring Boot: `@CircuitBreaker`, `@Retry`, `@Bulkhead`, `@TimeLimiter`, `@RateLimiter`; metrics exported via Micrometer.
- **HTTP clients:** set timeouts on `RestClient`/`WebClient`/Feign; connection pool limits per dependency.
- **Service mesh** (Istio/Linkerd/Envoy) for retries, timeouts, outlier detection — don't double-configure with app-level retries.
- **Kubernetes:** readiness probes that reflect the ability to serve (not dependency health for liveness), PodDisruptionBudgets, resource limits.

> [!INTERVIEW]
> - *How do you prevent cascading failures?* Timeouts, circuit breakers, bulkheads, load shedding, fallbacks.
> - *Circuit breaker states?* Closed, open, half-open; thresholds and wait duration.
> - *Retries — dangers?* Amplification and retry storms; budgets, jitter, single layer, idempotency.
> - *What is graceful degradation?* Preserving core functionality by dropping non-essential features under failure.

## Key takeaways

1. Slow dependencies are more dangerous than dead ones.
2. Timeouts everywhere; deadlines propagated.
3. Retries need budgets, backoff, jitter and idempotency.
4. Circuit breakers and bulkheads contain failure.
5. Shed load and degrade gracefully instead of collapsing.
