---
tldr: In this Amazon Builders' Library article, Marc Brooker explains how Amazon makes distributed calls resilient without causing self-inflicted outages. **Timeouts** bound how long you wait (set them from measured latency percentiles); **retries** recover from transient failures but multiply load and must be limited; **exponential backoff** spaces retries out; and **jitter** spreads them randomly so clients don't retry in synchronised waves. Retry only idempotent operations — and retry at one layer, not every layer.
---

## The core tension

Failures in distributed systems are often **transient** — a dropped packet, a brief overload, a host restart. Retrying makes those invisible to customers. But retries are also **selfish**: when a service is overloaded, retries add more load exactly when it can least handle it, turning a blip into a sustained outage.

## Timeouts

Without a timeout, a client can wait forever, holding threads, connections and memory. Amazon's guidance:

- **Set timeouts on every remote call**, including connection timeouts and request timeouts.
- **Choose values from data:** pick an acceptable rate of false timeouts (e.g. 0.1%) and set the timeout at the matching latency percentile of the downstream service (e.g. p99.9).
- Be careful when downstream latency has a long tail or when clients are geographically far — the percentile changes.
- Too short a timeout causes retries of requests that would have succeeded, increasing load; too long ties up resources.

## Retries and their danger

Retries help with transient failures but can amplify load. The article highlights:

- **Retry amplification across layers:** if a request passes through 5 layers and each retries 3 times, a failure at the bottom can produce **3⁵ = 243** attempts. Amazon's guidance is to **retry at a single point** in the stack (typically the layer closest to the failure or the edge), not every layer.
- **Limit retries** with a maximum attempt count, and consider a **token bucket** for retries: each retry consumes a token, successes replenish tokens, so retries stop when failure is widespread. (AWS SDKs use retry quotas like this.)
- **Only retry idempotent operations**, or use idempotency tokens for writes (AWS APIs accept client tokens) — otherwise a retried "create" makes duplicates.
- **Don't retry non-transient errors** (e.g. validation failures).

## Backoff

Exponential backoff increases wait time between retries: e.g. base × 2^attempt, capped at a maximum. It gives the overloaded dependency time to recover.

## Jitter

If many clients fail at the same moment (say, a downstream restart), deterministic backoff makes them all retry at the **same** moments — synchronised spikes of load. Adding **randomness** (jitter) to the delay spreads retries out.

```mermaid
flowchart TB
    subgraph NoJitter["Backoff without jitter"]
      A1["t=1s: spike"] --> A2["t=2s: spike"] --> A3["t=4s: spike"]
    end
    subgraph Jitter["Backoff with full jitter"]
      B1["retries spread randomly<br/>across each interval → smooth load"]
    end
```

Amazon's earlier analysis (*Exponential Backoff And Jitter*, AWS Architecture Blog, 2015) compared strategies and found that **full jitter** — `sleep = random(0, min(cap, base × 2^attempt))` — gives a good balance, completing work with fewer calls and less contention than no jitter. Jitter is also useful for any **periodic work** (cron jobs, timers, cache refreshes) to avoid synchronised load.

> [!TIP] Retries are a load multiplier
> Every retry policy should answer: what happens when *everything* fails at once? If the answer is "N times more traffic", you need limits, backoff, jitter and a single retry layer.

## Lessons for your systems

1. **Resilience4j Retry** supports exponential backoff with randomisation (`IntervalFunction.ofExponentialRandomBackoff`); set max attempts low (e.g. 3).
2. **Set timeouts everywhere**: HTTP clients (connect + read/response timeouts), JDBC (`queryTimeout`), Kafka producer `delivery.timeout.ms`, and Resilience4j **TimeLimiter**.
3. **Retry in one layer**: if the gateway retries, internal services shouldn't also retry the same call.
4. **Combine with circuit breakers**: stop calling a dependency that's clearly down; retries only for transient blips.
5. **Idempotency keys** for retried writes.
6. **Add jitter to scheduled jobs** (`@Scheduled` across many pods all firing at :00 causes spikes).

> [!INTERVIEW]
> - *How do you choose a timeout?* From downstream latency percentiles and acceptable false-timeout rate.
> - *Why is jitter important?* Prevents synchronised retry storms (thundering herd).
> - *What's retry amplification?* Retries at multiple layers multiply attempts exponentially; retry at one layer.
> - *Retries vs circuit breakers?* Retries handle transient faults; breakers stop sending traffic during sustained failure.
