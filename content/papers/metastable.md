---
tldr: A **metastable failure** is when a system stays broken even after the trigger that broke it is gone — because a **sustaining effect** (retries, cache misses, queue backlogs, GC thrash) keeps load above what the system can handle. Bronson et al. name the pattern behind many of the industry's worst outages, explain the three states (stable, vulnerable, metastable), and argue for designing systems that degrade gracefully and actively break feedback loops.
---

## Why this paper exists

Many large outages share a frustrating shape: a brief trigger (a deploy, a spike, a small network blip) causes a problem, the trigger is fixed — and the system **doesn't recover**. Engineers have to take drastic manual action: shed load, block traffic, restart everything. The authors (from Meta, AWS-adjacent research and academia) observed this pattern across companies and gave it a name, drawing on the physics idea of a metastable state: stable-looking, but a small push sends it into a different, self-sustaining state.

## Three states

```mermaid
stateDiagram-v2
    Stable --> Vulnerable: load rises above the safe point<br/>(still healthy, but no headroom)
    Vulnerable --> Stable: load falls
    Vulnerable --> Metastable: trigger (spike, deploy, cache flush, network blip)
    Metastable --> Metastable: sustaining effect keeps load high<br/>(retries, misses, backlog)
    Metastable --> Stable: drastic intervention<br/>(shed load, reset, add capacity)
```

- **Stable:** load is below the level where a trigger could cause collapse.
- **Vulnerable:** the system works fine — often running efficiently at high utilisation — but a trigger could tip it over. Many systems spend much of their time here because it's cost-efficient.
- **Metastable:** a feedback loop keeps the system in a degraded state where **goodput** (useful work) is very low, even though the trigger has passed.

## Sustaining effects (the feedback loops)

**Retries.** A latency spike causes timeouts; clients retry; the extra load causes more timeouts; more retries. Requests that time out are often still processed, wasting capacity on work nobody waits for. Load now exceeds capacity permanently.

**Cache misses.** A cache is flushed or a cache node restarts; misses send load to the database; the database slows; cache fills time out; the cache never warms. The system was only viable *because* of a high hit rate.

**Queues and backlogs.** A queue builds during a spike; if processing is LIFO-unfriendly or every item is now stale (clients have given up), the system spends its capacity on work that no longer matters.

**Others:** GC pressure from queued requests, connection storms after failover, lock contention, look-up storms against service discovery.

The common pattern: **the work required to recover grows when the system is degraded.**

> [!TIP] Efficiency creates vulnerability
> Systems tuned for high utilisation and high cache hit rates are cheaper — and often closer to the edge. Metastability is the hidden cost of optimising for the steady state.

## Approaches the paper discusses

- **Change policies during overload:** stop retrying, reduce retry budgets, or switch to LIFO queueing so fresh requests (whose clients are still waiting) are served first.
- **Prioritise and shed load early:** reject excess requests quickly and cheaply at the edge rather than doing partial work.
- **Fast error paths:** make failing cheap, so overload doesn't amplify itself.
- **Bound queues and drop stale work:** don't process requests whose deadline has passed (propagate deadlines).
- **Design for cold caches:** know the load the backend must handle with a cold cache; warm caches gradually; rate-limit fills.
- **Test for it:** load tests should include triggers and measure **recovery**, not just peak throughput.
- **Characterise the vulnerable region:** understand how much headroom you need for the triggers you expect.

The paper is a position paper: it frames the problem and calls for research into detection, modelling and prevention, rather than giving a complete solution.

## What it changed

- Gave engineers a shared name for "the system won't come back" outages, now widely referenced in SRE practice.
- Encouraged retry budgets, adaptive concurrency limits, and deadline propagation as defaults.
- A follow-up OSDI 2022 paper (*Metastable Failures in the Wild*, Huang et al.) analysed real incidents across major cloud providers, finding that retries were a common sustaining effect and that many outages lasted hours.

## In your stack

- **Retry budgets:** limit retries to a percentage of traffic (e.g. 10%) or use token-bucket retry policies; Resilience4j retries combined with circuit breakers.
- **Deadline propagation:** pass the remaining time budget downstream (gRPC deadlines, a request-timeout header) and drop work whose caller has already timed out.
- **Load shedding:** Envoy/Istio adaptive concurrency, Spring Cloud Gateway rate limiting, bounded thread pools with fast rejection (`AbortPolicy`) instead of unbounded queues.
- **Cache warm-up and stampede protection** after deploys and Redis failovers.
- **Kafka consumers:** a backlog of stale events (e.g. expired OTPs, notifications) should be skipped or deprioritised, not processed blindly.
- **Game days** that test recovery from a trigger, not just survival of steady load.

> [!INTERVIEW]
> - *What is a metastable failure?* A degraded state sustained by a feedback loop after the trigger is gone.
> - *Give examples of sustaining effects.* Retry storms, cache-miss storms, stale queue backlogs, connection storms.
> - *How do you design to avoid it?* Retry budgets, load shedding, deadlines, bounded queues, LIFO under overload, cold-cache planning.

## Key takeaways

1. Some outages persist because the system's own reaction sustains them.
2. Vulnerable systems look healthy until a trigger arrives.
3. Retries, cache misses and backlogs are the usual feedback loops.
4. Break loops with budgets, shedding, deadlines and bounded queues.
5. Test recovery, not just peak load.
