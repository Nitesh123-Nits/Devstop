---
tldr: Google SRE treats 100% reliability as the wrong target: users can't tell 99.999% from 100%, and chasing it kills velocity. Instead, define **SLIs** (what you measure), set **SLOs** (the target, like 99.9% of requests succeed), and the gap between the SLO and 100% is an **error budget** — the amount of unreliability you're allowed. While budget remains, ship features; when it's spent, focus on reliability. This aligns product and operations around one number.
---

## Why not 100%?

The *Site Reliability Engineering* book (Google, 2016; free online at sre.google) argues:

- **Users can't perceive** the difference between very high availability levels because other things — their phone, Wi-Fi, ISP — are much less reliable than your service.
- **Cost rises steeply:** each extra "nine" costs far more in redundancy, engineering effort and reduced feature velocity.
- **Velocity suffers:** if any outage is unacceptable, every change is a threat, so releases slow down.

So reliability should be set at the level that keeps users happy — and no higher.

## SLIs, SLOs and SLAs

- **SLI (Service Level Indicator):** a carefully defined quantitative measure of service behaviour, usually a ratio of good events to total events. Examples: request success rate, fraction of requests faster than 300 ms, data freshness.
- **SLO (Service Level Objective):** a target for an SLI over a window, e.g. *99.9% of HTTP requests in a rolling 30 days return successfully*.
- **SLA (Service Level Agreement):** a contract with consequences (refunds) if objectives are missed. SLAs are usually looser than internal SLOs.

| SLO | Allowed unavailability per 30 days |
|---|---|
| 99% | ~7.2 hours |
| 99.9% | ~43 minutes |
| 99.95% | ~22 minutes |
| 99.99% | ~4.3 minutes |

Advice from the book: choose SLIs that reflect **user experience**, not server internals; keep the number of SLOs small; measure from as close to the user as possible (load balancer logs or client telemetry rather than just server metrics); and use percentiles for latency, not averages.

## Error budgets

```mermaid
flowchart LR
    SLO["SLO 99.9%"] --> EB["Error budget = 0.1%<br/>(≈ 43 min/month or 1 in 1000 requests)"]
    EB --> Q{"Budget left?"}
    Q -->|"yes"| Ship["Ship features, run experiments,<br/>accept some risk"]
    Q -->|"no"| Freeze["Freeze risky launches,<br/>prioritise reliability work"]
```

The **error budget** is 1 − SLO. If the SLO is 99.9%, you may fail 0.1% of requests in the window.

- Product teams want to ship fast; SRE teams want stability. The budget turns that conflict into a **shared, objective rule**: spend the budget on launches, experiments and planned maintenance.
- If a release burns the budget (outages, bad deploys), launches pause until the service is back within SLO — enforced by an agreed **error budget policy**.
- Budgets also justify **not** doing reliability work when you're comfortably within SLO.

> [!TIP] Reliability is a feature with a price
> An error budget makes reliability a product decision: how much unreliability can we afford in exchange for speed? Everyone can see the number.

## Alerting on SLOs

The SRE Workbook recommends **burn-rate alerts**: page when the error budget is being consumed much faster than sustainable (e.g. a fast-burn alert if 2% of the monthly budget is spent in an hour, and a slow-burn ticket for steady consumption over days), instead of alerting on every CPU spike or individual error. This keeps pages meaningful and actionable.

## Related SRE principles

- **Toil** (manual, repetitive, automatable operational work) should be capped — SREs spend at most around 50% of time on operations, the rest on engineering that reduces toil.
- **Blameless postmortems** after incidents, focused on systemic fixes.
- **Gradual rollouts** (canaries) because most outages come from changes.

## Lessons for your systems

1. **Pick 2–3 SLIs per user-facing service**: availability (non-5xx ratio) and latency (p95/p99 under threshold) from the gateway or ingress.
2. **Implement with Prometheus + Micrometer**: `http_server_requests_seconds` histograms in Spring Boot give success ratios and latency percentiles; tools like **Sloth** or **Pyrra** generate SLO and burn-rate rules.
3. **Write an error budget policy** with your product owner: what happens when the budget is exhausted.
4. **Alert on burn rate**, not raw error counts.
5. **Dependencies:** your SLO can't exceed what your critical dependencies provide unless you add redundancy or degrade gracefully.

> [!INTERVIEW]
> - *What's the difference between SLI, SLO and SLA?* Metric, target, contract.
> - *What is an error budget and how is it used?* 1 − SLO; spend on change, stop launches when depleted.
> - *How would you set up alerting for a service?* SLO-based burn-rate alerts with multiple windows; symptoms over causes.
