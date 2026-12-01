---
tldr: Rate limiting caps how much work a client (or the whole system) can request per unit of time, protecting availability and fairness. The common algorithms — **token bucket**, **leaky bucket**, **fixed window**, **sliding window log** and **sliding window counter** — trade burst tolerance, accuracy and memory. In distributed systems, enforce limits with a shared store (Redis + atomic Lua scripts) or local limits with approximate coordination.
---

## Why rate limit

- **Protect capacity** from spikes, bugs and abuse (a runaway script hammering your API).
- **Fairness** between tenants — one noisy customer shouldn't starve others.
- **Cost control** for expensive operations (LLM calls, SMS, third-party APIs).
- **Security** against brute force and scraping.

[Stripe](#/blog/stripe-ratelimiters) runs several limiters in layers: per-user request rate, concurrent requests, fleet-wide load shedding for non-critical traffic, and worker-utilisation shedding.

## Algorithms

**Token bucket.** A bucket holds up to `capacity` tokens and refills at `rate` per second. Each request takes a token; empty bucket → reject (or wait). Allows **bursts** up to capacity while enforcing an average rate. The most common choice (AWS API Gateway, Stripe, Guava `RateLimiter`, Bucket4j).

```mermaid
flowchart LR
    R["Refill: r tokens/sec"] --> B[("Bucket (capacity C)")]
    Q["Request"] -->|"take 1 token"| B
    B -->|"token available"| OK["Allow"]
    B -->|"empty"| NO["429 Too Many Requests"]
```

**Leaky bucket.** Requests enter a queue that drains at a constant rate; overflow is dropped. Smooths traffic into a steady stream — good for protecting a downstream with fixed throughput (shaping, not just policing).

**Fixed window counter.** Count requests per key per window (e.g. per minute). Simple and cheap, but allows **2× bursts at window boundaries** (end of one minute + start of the next).

**Sliding window log.** Store timestamps of each request; count those within the last window. Accurate, but memory grows with request rate.

**Sliding window counter.** Weighted combination of the current and previous fixed windows: `count = current + previous × (overlap fraction)`. Nearly as accurate as the log with fixed memory — popular at scale (Cloudflare described this approach for its rate limiting).

| Algorithm | Bursts | Accuracy | Memory |
|---|---|---|---|
| Token bucket | Allowed up to C | Good | O(1) per key |
| Leaky bucket | Smoothed | Good | Queue |
| Fixed window | 2× at edges | Low | O(1) |
| Sliding log | Precise | Exact | O(requests) |
| Sliding counter | Approximated | High | O(1) |

## Distributed rate limiting

With many API instances, limits must be shared:
- **Central store:** Redis with an atomic **Lua script** (read-modify-write in one step) for token bucket or sliding window; key by `tenant:endpoint`. Fast, but Redis becomes a dependency — decide whether to **fail open** (allow) or **fail closed** when it's down.
- **Local limits:** each instance enforces `limit / instanceCount` — no network hop, approximate, uneven with skewed load balancing.
- **Hybrid:** local buckets that sync periodically with a central counter.
- **At the edge:** API gateway / CDN limits (Spring Cloud Gateway `RequestRateLimiter` with Redis, Envoy global rate limit service, Cloudflare).

> [!TIP] Tell clients what happened
> Return **429** with `Retry-After` and rate-limit headers (`RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`). Well-behaved clients back off; badly behaved ones are at least identifiable.

## Design decisions

- **Key:** API key, user, tenant, IP (careful with NAT and IPv6), endpoint.
- **Tiers:** different limits per plan; separate limits for expensive endpoints.
- **Concurrency limits** often matter more than rate (long-running requests).
- **Priorities:** under overload, shed low-priority traffic first.

## In your stack

- **Bucket4j** (token bucket, with Redis/Hazelcast backends) or **Resilience4j RateLimiter** inside Spring Boot services.
- **Spring Cloud Gateway** `RedisRateLimiter` (token bucket via Lua) at the edge.
- **Outbound limits:** respect third-party API quotas with a client-side limiter (and queue requests).
- **Observability:** metrics for allowed/throttled per key; alerts on unusual throttling.

> [!INTERVIEW]
> - *Design a distributed rate limiter.* Algorithm choice, Redis + Lua atomicity, keys, headers, fail-open vs closed, multi-region.
> - *Token bucket vs leaky bucket?* Burst-friendly policing vs constant-rate shaping.
> - *Fixed window problem?* Double bursts at boundaries; sliding windows fix it.

## Key takeaways

1. Token bucket is the default: average rate plus bounded bursts.
2. Sliding window counters give accuracy at constant memory.
3. Distributed limits need atomic operations in a shared store — or accept approximation.
4. Limit concurrency as well as rate.
5. Communicate limits clearly to clients.
