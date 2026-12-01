---
tldr: Ten years after launch, AWS described how **DynamoDB** delivers predictable single-digit-millisecond performance at any scale. Despite the name, it's not the 2007 Dynamo design: each partition is a **Multi-Paxos replication group** with a leader, storage nodes keep a B-tree plus write-ahead log, and a request router fronts it all. The paper's real content is operational: **adaptive capacity and global admission control** instead of rigid per-partition throughput, **burst capacity**, **on-demand mode**, continuous data verification, and avoiding **metastable** dependencies.
---

## Why this paper exists

DynamoDB launched in 2012 as a fully managed NoSQL database. By 2021, it powered Amazon.com (e.g. Prime Day traffic peaking at **89.2 million requests per second**, per the paper) and hundreds of thousands of customers. The 2022 USENIX ATC paper explains what it took to keep latency **predictable** while scaling, and how the design evolved from the original provisioning model.

## Goals

- **Fully managed:** no servers, patching or manual sharding.
- **Multi-tenant:** many customers share hardware, but must not affect each other.
- **Boundless scale** of storage and throughput.
- **Predictable performance:** consistent low latency regardless of table size.
- **Highly available:** 99.99% (single-region) and 99.999% (global tables) SLAs.
- **Flexible use cases:** key-value and document models, strong or eventual consistency.

## Architecture

```mermaid
flowchart LR
    C["Client SDK"] --> RR["Request routers<br/>(auth, routing, admission)"]
    RR --> MD[("Partition metadata service")]
    RR --> L["Partition leader (storage node)"]
    L <-->|"Multi-Paxos"| F1["Replica (other AZ)"]
    L <-->|"Multi-Paxos"| F2["Replica (other AZ)"]
    L -.-> LR["Log replicas (WAL only)"]
```

- Tables are split into **partitions** by the hash of the partition key. Each partition has **three replicas in different Availability Zones**, forming a **Multi-Paxos group**. One replica is the **leader**: it handles all writes and strongly consistent reads; eventually consistent reads can go to any replica.
- A write is acknowledged once the leader has persisted it to its **write-ahead log** and a **quorum** of replicas has too.
- Storage replicas keep a **B-tree** of items plus the WAL. To heal faster, DynamoDB adds **log replicas** — members that store only the recent WAL — so a quorum can be restored in seconds while a full replica rebuilds.
- **Request routers** authenticate, look up partition metadata (cached), and route to the right storage node.
- Supporting services: **autoadmin** (the control plane — health, scaling, splits), **global secondary indexes** maintained asynchronously, **streams**, backups and point-in-time restore.

## From provisioned partitions to adaptive capacity

**Original model:** a table's provisioned throughput (RCUs/WCUs) was **divided equally** among its partitions. Partitions were split when they grew or throughput rose — which **reduced** each partition's share. Real workloads are **non-uniform**: a few hot keys get most traffic. So customers saw **throttling** on hot partitions while the table as a whole was under its limit — the infamous "hot partition" problem.

**Improvements over time:**
1. **Bursting:** a partition can temporarily use **unused throughput** it accumulated (up to ~5 minutes' worth), if the storage node has spare capacity.
2. **Adaptive capacity:** monitor consumption and **boost** throughput for hot partitions when the table overall has headroom (and split partitions by traffic, not just size — e.g. splitting at the key ranges receiving traffic).
3. **Global admission control (GAC):** throughput is tracked **per table**, not per partition, with token buckets coordinated by a GAC service; request routers obtain tokens. Partitions keep local token buckets as a safety limit, but throttling is no longer tied to an equal split.
4. **Proactive balancing** of partitions across storage nodes based on throughput to avoid noisy neighbours.
5. **On-demand tables:** no capacity planning — DynamoDB scales partitions based on observed traffic (allowing up to double the previous peak instantly).

> [!TIP] Static per-shard limits fight real traffic
> Workloads are skewed. Dividing capacity evenly across shards guarantees throttling somewhere. Admission control at the table level, plus splitting by load, matches capacity to where traffic actually goes.

## Durability and correctness

- **Write-ahead logs archived to S3**; checksums on every log entry, message and file; **continuous verification** compares archived data against replicas to catch silent corruption.
- **Formal methods:** AWS used **TLA+** to verify the replication protocol, and the paper describes reasoning about failure cases before shipping.
- **Backups and restore** built from archived logs and snapshots, without affecting table performance.

## Availability

- **Leader election** uses leases; a new leader waits for the old lease to expire before serving to avoid two leaders.
- **Gray failures:** a follower that can't reach the leader no longer triggers elections on its own; it first checks with other replicas whether the leader is actually unhealthy — avoiding false failovers.
- **Metadata availability:** request routers originally depended on a metadata service whose load spiked when caches were cold (e.g. after a router fleet restart) — a **metastable** risk. DynamoDB built **MemDS**, a distributed in-memory metadata store, and made routers asynchronously refresh caches so that a cold cache doesn't cause a burst of synchronous calls. A key principle: **constant work** — routers query metadata at a steady rate regardless of cache hit rate, so load doesn't spike during recovery.

## Results reported

Predictable single-digit-millisecond latencies at both average and p99, independent of table size; tables scaling to hundreds of terabytes and millions of requests per second; very high availability across years of operation.

## In your stack

- **Partition key design** still matters: high cardinality, evenly accessed. Use write sharding (suffixes) for unavoidably hot keys.
- **Strongly consistent reads** go to the leader and cost more; use them only where you need read-after-write.
- **Single-table design** with composite sort keys models multiple entity types and access patterns in one table; GSIs are eventually consistent.
- **On-demand vs provisioned:** on-demand for spiky or unknown traffic; provisioned + autoscaling for steady, cost-sensitive workloads.
- Steal the **constant-work** idea: background refreshers instead of synchronous fetch-on-miss for critical metadata (service config, feature flags).

> [!INTERVIEW]
> - *How is DynamoDB different from the Dynamo paper?* Leader-based Multi-Paxos per partition, strong reads available, managed service — not leaderless sloppy quorums with vector clocks.
> - *What is the hot partition problem and how did DynamoDB fix it?* Even split of capacity vs skewed traffic; bursting, adaptive capacity, global admission control, split-for-heat.
> - *What does "constant work" mean for availability?* Doing the same amount of work regardless of cache state, so recovery doesn't trigger load spikes.

## Key takeaways

1. Predictable latency is a product feature that drives architecture.
2. Leader-based replication per partition gives strong reads and simple writes.
3. Capacity must follow skewed traffic: admission control and split-for-heat.
4. Verify data continuously and use formal methods for protocols.
5. Avoid metastable dependencies with constant-work designs.
