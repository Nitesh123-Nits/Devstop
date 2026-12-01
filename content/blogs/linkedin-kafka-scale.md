---
tldr: After Kafka became LinkedIn's data backbone, running it reliably at hundreds of billions of messages per day became its own discipline. LinkedIn's approach: organise clusters by purpose and tier, **mirror** data between clusters with MirrorMaker, **audit** every message end to end to prove completeness, and invest heavily in monitoring, quotas and tooling. The lesson is that a log platform is a product with SLAs, not just a piece of infrastructure.
---

## The scale

By the mid-2010s, LinkedIn ran Kafka for nearly everything: user activity tracking, metrics, logs, database change streams (via their **Databus**/CDC efforts), queueing between services and stream processing with Samza. Volume grew into **hundreds of billions** of messages per day (LinkedIn later reported over a trillion per day), across many clusters and data centres.

## Cluster architecture

LinkedIn didn't run one giant cluster. Instead:

- **Local clusters** in each data centre receive messages produced there. Producers always write locally, for low latency and to avoid cross-data-centre dependencies.
- **Aggregate clusters** receive copies of data from all local clusters via **MirrorMaker** (Kafka's cross-cluster replication tool), giving a complete view for consumers that need all data (e.g. Hadoop loading).
- Clusters are separated by **use case** (tracking, metrics, queuing, logging) so a problem in one workload can't harm another.

```mermaid
flowchart LR
    subgraph DC1["Data centre 1"]
      P1["Producers"] --> L1[("Local Kafka")]
    end
    subgraph DC2["Data centre 2"]
      P2["Producers"] --> L2[("Local Kafka")]
    end
    L1 -->|"MirrorMaker"| A1[("Aggregate cluster")]
    L2 -->|"MirrorMaker"| A1
    A1 --> HD["Hadoop / offline consumers"]
    L1 --> RT["Real-time consumers (local)"]
```

## Auditing completeness

With data passing through producers, local clusters, mirrors and aggregate clusters, how do you know nothing was lost? LinkedIn built an **audit** system:

- Producers and each tier emit **counts of messages per topic per time window** to a special audit topic.
- An auditing service compares counts at each tier. If the aggregate cluster has fewer messages for a window than the producers sent, something was lost or delayed — and alerts fire.

This made **data completeness a measurable SLA** rather than an assumption. (LinkedIn later open-sourced **Kafka Monitor**/Xinfra Monitor and the **Burrow** consumer-lag checker in this spirit.)

> [!TIP] Prove the pipeline, don't trust it
> End-to-end counts per window are a cheap, powerful way to detect silent data loss across multi-hop pipelines.

## Operating at scale

Lessons LinkedIn shared from running Kafka:

- **Monitor consumer lag**, not just broker health; lag is what users of the data feel. (Burrow evaluates lag trends rather than fixed thresholds.)
- **Quotas** protect clusters from a single misbehaving producer or consumer.
- **Partition balance matters:** uneven partition leadership overloads some brokers; tooling (later open-sourced as **Cruise Control**) automates rebalancing.
- **Upgrades and hardware** — rolling broker upgrades, disks, network bandwidth for replication and mirroring — need careful planning.
- **Retention** is a capacity decision; tiered and per-topic retention policies.
- **Schema management** for tracking events (they used Avro with a schema registry) keeps producers and consumers compatible.

## Lessons for your systems

1. **Produce locally, replicate asynchronously** across regions (MirrorMaker 2, Confluent Replicator, or managed equivalents).
2. **Separate clusters or tenants by workload** — e.g. don't put latency-critical order events next to bulk log shipping.
3. **Watch consumer lag** with Prometheus + Kafka exporter or Burrow; alert on growing lag, not one-off spikes.
4. **Enforce schemas** (Avro/Protobuf + Schema Registry) with compatibility rules to avoid breaking consumers.
5. **Use quotas** in multi-team clusters.
6. **Audit important pipelines**: compare counts at source and sink per window (or use reconciliation jobs).

> [!INTERVIEW]
> - *How do you run Kafka across multiple data centres?* Local clusters + async mirroring to aggregate clusters, or stretched clusters with trade-offs.
> - *How would you detect data loss in a pipeline?* Per-window counts/audits, reconciliation, idempotent writes.
> - *What is consumer lag and why does it matter?* Distance between latest offset and committed offset; it's the freshness of downstream data.
