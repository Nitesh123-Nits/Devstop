---
tldr: Stripe protects its API with **four layered limiters**: a **request rate limiter** (token bucket per user), a **concurrent requests limiter**, a **fleet usage load shedder** that reserves capacity for critical traffic, and a **worker utilization load shedder** that sheds lower-priority traffic first. Built on Redis token buckets and rolled out carefully, they turn overload from an outage into a graceful slowdown for the least important requests.
---

## Rate limiting vs load shedding

- **Rate limiting** caps how much an individual client can send — fairness and abuse protection. Applies all the time.
- **Load shedding** decides what to drop when the **whole system** is under stress — survival. Based on system health, not who you are.

Stripe uses both, in layers.

## The four limiters

```mermaid
flowchart LR
    Req["API request"] --> L1["1. Request rate limiter<br/>token bucket per user"]
    L1 --> L2["2. Concurrent requests limiter<br/>max in-flight per user"]
    L2 --> L3["3. Fleet usage load shedder<br/>reserve capacity for critical requests"]
    L3 --> L4["4. Worker utilization load shedder<br/>shed by traffic priority"]
    L4 --> API["API handlers"]
```

**1. Request rate limiter.** Each user gets N requests per second, via a **token bucket** — allowing short bursts (e.g. a batch job starting) while capping the sustained rate. By far the most frequently triggered limiter, and what most users mean by "rate limit". Clients get **429** responses.

**2. Concurrent requests limiter.** Caps how many requests a user can have **in flight** at once. Some endpoints are expensive and slow; a client retrying aggressively against them could tie up many workers even within its request-rate allowance. This limiter protects against resource-intensive bursts and clients that retry too eagerly.

**3. Fleet usage load shedder.** Divides traffic into **critical** (e.g. creating charges) and **non-critical** (e.g. listing historical charges). It always **reserves a share of infrastructure capacity** (Stripe gave 20% as an example) for critical requests: if non-critical traffic would push usage above its share, those requests get a 503. Payments keep flowing during a spike in reporting traffic.

**4. Worker utilization load shedder.** The last line of defence. Each API server has a pool of workers. When workers are saturated, it sheds traffic **by category**, lowest priority first:
1. Critical methods (e.g. charges)
2. POSTs
3. GETs
4. Test mode traffic

It sheds gradually and recovers gradually, to avoid flapping.

> [!TIP] Not all requests are equal
> Under overload, dropping a test-mode GET to keep a live charge working is the right trade. Prioritisation turns load shedding into a business decision encoded in software.

## Implementation notes from the post

- Limiters are implemented as **token buckets in Redis**, checked in middleware before request processing.
- **Fail open:** if the limiter itself (e.g. Redis) has problems, requests are allowed through rather than blocking the API.
- **Roll out safely:** run limiters in **dark launch** mode first (log decisions without enforcing), tune thresholds, then enforce.
- **Make limits visible:** good error messages and documentation so users can handle 429s properly (back off, retry later).
- **Build in a kill switch** for each limiter.
- Start with the request rate limiter; it gives the biggest benefit.

## Lessons for your systems

1. **Separate per-client limits from system-wide shedding.**
2. **Token bucket + Redis Lua** for distributed per-key limits ([rate limiting algorithms](#/concept/rate-limiting)); **Bucket4j** or Spring Cloud Gateway `RedisRateLimiter` in Java.
3. **Concurrency limits** for expensive endpoints (Resilience4j `@Bulkhead` semaphores, per-tenant).
4. **Classify endpoints by criticality** and reserve capacity for the critical ones.
5. **Dark launch** new limits and decide fail-open vs fail-closed explicitly.

> [!INTERVIEW]
> - *Rate limiting vs load shedding?* Per-client fairness vs system-wide survival under overload.
> - *Why limit concurrency in addition to rate?* Slow, expensive requests can exhaust workers within rate limits.
> - *How would you design Stripe-style prioritised load shedding?* Traffic classes, reserved capacity, utilisation-based shedding, gradual recovery.
