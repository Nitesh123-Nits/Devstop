---
tldr: After moving to AWS, Netflix decided the only way to be sure the system survives failure is to cause failure on purpose, in production, during business hours. **Chaos Monkey** randomly terminates instances; the wider **Simian Army** injected latency, killed whole regions' worth of capacity, and checked for misconfiguration. It turned resilience from a hope into a tested property and founded the discipline of **chaos engineering**.
---

## The context

Netflix began moving from its own data centres to **AWS** after a major database corruption incident in 2008. In the cloud, individual instances can disappear at any time, and Netflix chose to build stateless, horizontally scaled services that should survive that.

But "should survive" isn't "does survive". Failure-handling code that never runs tends to rot. The team's reasoning: if failures are inevitable, the best time to experience one is **when engineers are at their desks**, not at 3 a.m.

## Chaos Monkey

**Chaos Monkey** randomly terminates virtual machine instances in production, during working hours. Every service team knows any instance can vanish at any moment, so they must design for it: no local state that matters, multiple instances behind load balancers, automatic replacement via auto-scaling groups.

The famous analogy: imagine a monkey loose in your data centre, unplugging cables. If your system keeps serving customers anyway, you're resilient.

## The Simian Army

Netflix extended the idea into a family of tools, each targeting a different failure class:

| Tool | What it did |
|---|---|
| **Chaos Monkey** | Randomly terminate instances |
| **Latency Monkey** | Inject artificial delays into RESTful calls to simulate degraded services (and, with very high delay, outages) |
| **Conformity Monkey** | Find instances not following best practices (e.g. not in an auto-scaling group) and shut them down |
| **Doctor Monkey** | Health checks (CPU load etc.) to remove unhealthy instances |
| **Janitor Monkey** | Find and remove unused cloud resources to cut waste |
| **Security Monkey** | Find security violations and misconfigured security groups |
| **10–18 Monkey** | Detect localisation and configuration problems across regions/languages |
| **Chaos Gorilla** | Simulate the outage of an entire AWS Availability Zone |

**Chaos Kong** later simulated losing an entire AWS **region**, exercising Netflix's ability to shift traffic to other regions.

```mermaid
flowchart LR
    H["Hypothesis:<br/>steady state holds"] --> I["Inject failure<br/>(kill, delay, AZ loss)"]
    I --> M["Measure steady-state metric<br/>(e.g. stream starts per second)"]
    M --> D{"Deviation?"}
    D -->|"no"| C["Confidence ↑"]
    D -->|"yes"| F["Fix weakness, repeat"]
```

## From tools to a discipline

Netflix later formalised **chaos engineering** (the *Principles of Chaos Engineering*):

1. Define **steady state** with a business-level metric (Netflix uses stream starts per second, "SPS").
2. Hypothesise that steady state continues in both control and experiment groups.
3. Introduce real-world events: server crashes, network latency, dependency failures.
4. Try to disprove the hypothesis by looking for differences.
5. Run in production, automate experiments, and **minimise blast radius**.

Netflix built **FIT** (Failure Injection Testing) and later **ChAP** (Chaos Automation Platform) to inject failures into a small percentage of requests and compare against a control group.

Resilience libraries grew alongside: **Hystrix** (circuit breakers, bulkheads, fallbacks), now in maintenance, succeeded by **Resilience4j** in the Java world.

> [!TIP] Business metrics, not CPU graphs
> The steady state is defined by what customers experience. A chaos experiment passes if users keep streaming — not if CPU stays flat.

## Lessons for your systems

1. **Start small:** kill one pod of a stateless service in staging, watch dashboards, then production with a tiny blast radius.
2. **Kubernetes already does some chaos** (node drains, evictions); make sure readiness probes, graceful shutdown and PodDisruptionBudgets are right.
3. Tools: **Chaos Mesh**, **LitmusChaos**, **AWS Fault Injection Service**, **Gremlin**, and **Chaos Monkey for Spring Boot** (inject latency/exceptions into beans).
4. **Test dependency failures:** what happens to checkout if the recommendation service times out? You should have a tested fallback.
5. **Game days:** scheduled exercises where teams practise incident response under controlled failure.

> [!INTERVIEW]
> - *What is chaos engineering?* Controlled experiments that inject failure to verify a system's steady-state behaviour, ideally in production with minimal blast radius.
> - *How is it different from testing?* Tests check known behaviours; chaos experiments discover unknown weaknesses in the real environment.
> - *What would you measure?* A business steady-state metric, plus error rates and latency.
