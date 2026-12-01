---
tldr: On 4 January 2021 — the first working day after the holidays — Slack went down for hours. Network capacity between Slack's systems in AWS (via **Transit Gateways**) hadn't scaled up fast enough for the surge of returning users, causing packet loss. Slack's own **autoscaling** then reacted to misleading signals, and its **provisioning and monitoring** systems were impaired by the same network problems, turning a capacity issue into a prolonged outage. A classic study of how automation can amplify failure.
---

## What happened

Slack runs on AWS. Traffic between parts of its infrastructure flowed through **AWS Transit Gateways (TGWs)**, which scale automatically with traffic. After the quiet holiday period, Monday-morning traffic in the Americas ramped up sharply as people returned to work.

1. **Network degradation.** The TGWs didn't scale up quickly enough for the sudden surge, and packet loss grew between Slack's servers. Requests became slow and failed.
2. **Autoscaling reacted to the wrong signal.** Slack's web tier autoscaled on CPU utilisation. With requests stuck waiting on the network, servers' CPU usage **dropped** — so autoscaling **removed** instances. Later, as the backlog and errors grew, it tried to **add a large number of instances** all at once.
3. **Provisioning broke under the surge.** Slack's provisioning service, which configures new instances, couldn't handle the sudden volume of new instances on a degraded network — hitting limits (including operating-system limits on open files and AWS quotas) — so many new instances never became healthy, adding load without capacity.
4. **Monitoring was impaired.** Dashboards and alerting relied on the same degraded network, so engineers had limited visibility during the critical period.

```mermaid
flowchart LR
    S["Holiday-end traffic surge"] --> TGW["Transit Gateways scale too slowly<br/>→ packet loss"]
    TGW --> L["Requests wait on network<br/>→ low CPU"]
    L --> D["Autoscaling removes instances"]
    D --> B["Backlog + errors grow"]
    B --> U["Autoscaling adds many instances at once"]
    U --> P["Provisioning overwhelmed<br/>(limits, degraded network)"]
    P --> B
    TGW --> M["Monitoring impaired"]
```

## Recovery

AWS engineers manually increased TGW capacity, and Slack stabilised the provisioning pipeline and capacity. Service was restored over several hours, with degraded performance for some time after.

## Remediations Slack described

- Work with AWS to **pre-scale TGWs** ahead of predictable traffic surges, and improve their autoscaling behaviour.
- **Reconsider autoscaling signals and limits**: avoid scaling down during incidents and add guardrails on how fast fleets can change.
- **Harden provisioning** for large bursts (raise OS limits, quotas, and improve resilience to network issues).
- Make **monitoring independent** of the systems it monitors where possible.
- Review network architecture to remove single scaling bottlenecks.

> [!TIP] Automation needs the right signals and brakes
> Autoscaling on CPU assumes CPU reflects load. When the bottleneck is elsewhere (network, locks, downstream latency), automation can remove capacity exactly when you need it — and then add too much too fast.

## Lessons for your systems

1. **Scale on the right metric:** for I/O-bound Spring services, CPU may be misleading; consider request rate, concurrency, queue depth or latency (Kubernetes HPA with custom metrics, KEDA for queue lag).
2. **Scale-in protections:** stabilisation windows, max scale-down rates, and disabling scale-in during incidents.
3. **Pre-warm for known peaks** (Monday mornings, sales, holidays) — load balancers, gateways, databases and caches too.
4. **Bootstrap resilience:** new instances should start reliably under degraded conditions; cap concurrent provisioning.
5. **Out-of-band observability:** keep critical monitoring and access paths independent ([Meta's 2021 outage](#/blog/meta-outage-2021) shows the same lesson).
6. **Watch for feedback loops** — this is a [metastable failure](#/paper/metastable) pattern.

> [!INTERVIEW]
> - *Why can autoscaling make an outage worse?* Wrong signals (CPU drop when I/O-bound), rapid scale changes overwhelming provisioning and dependencies.
> - *What would you autoscale a web tier on?* Request concurrency/latency/queue depth alongside CPU, with stabilisation windows.
> - *How do you prepare for predictable traffic surges?* Pre-scaling, load testing, quota checks, coordination with cloud providers.
