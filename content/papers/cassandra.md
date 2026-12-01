---
tldr: Facebook built Cassandra for Inbox Search: billions of writes a day, across data centres, with no single point of failure. It merges **Dynamo's** peer-to-peer distribution (consistent hashing, replication, gossip, tunable consistency) with **Bigtable's** data model and LSM storage (column families, commit log, memtable, SSTables). The result became one of the most widely used open-source databases for write-heavy, always-on workloads.
---

## Why this paper exists

Facebook's **Inbox Search** let users search their messages by keyword and by sender. That meant a huge write rate (every message indexed), data spread across data centres, and an expectation of constant availability on commodity hardware. Avinash Lakshman — one of the Dynamo authors — co-designed Cassandra to combine the best of Dynamo and Bigtable.

## Data model

A table is a distributed multi-dimensional map indexed by a **row key**. Columns are grouped into **column families** (simple or super column families, in the original paper). Like Bigtable, operations on a single row key are atomic per replica. Columns within a row can be sorted by name or by time — Inbox Search sorted message IDs by time so the latest results come first.

Modern Cassandra exposes this through **CQL**: a table's **partition key** decides placement, and **clustering columns** decide sort order within the partition.

## Architecture: Dynamo for distribution

```mermaid
flowchart LR
    Client --> Coord["Any node acts as coordinator"]
    Coord --> R1["Replica 1"]
    Coord --> R2["Replica 2"]
    Coord --> R3["Replica 3"]
    R1 <-. "gossip (Scuttlebutt)" .-> R2
    R2 <-.-> R3
```

- **Partitioning:** consistent hashing with an order-preserving hash option. Rather than Dynamo's virtual nodes, the original paper used **lightweight load balancing**: lightly loaded nodes move position on the ring to relieve heavy ones. (Later Cassandra versions added virtual nodes.)
- **Replication:** each key is stored on N nodes. Policies are **Rack Unaware**, **Rack Aware** and **Datacenter Aware**. A leader elected via ZooKeeper assigned ranges so that each node is responsible for at most N−1 ranges, and that metadata is cached locally.
- **Membership:** gossip based on **Scuttlebutt**, an efficient anti-entropy protocol.
- **Failure detection:** the **φ (phi) accrual failure detector**. Instead of a binary up/down, each node computes a suspicion level φ from heartbeat inter-arrival times. Applications choose a threshold, so detection adapts to network conditions. (With φ = 1, the chance of a mistaken suspicion is about 10%; with φ = 2 about 1%, and so on.)
- **Bootstrapping:** a new node picks a random token, and positions are persisted locally and in ZooKeeper. Nodes are added by an explicit administrative action — not automatically on every gossip blip — to avoid churn from transient outages.

## Storage: Bigtable for the local engine

1. A write goes to the **commit log** (a dedicated disk for sequential throughput) and then the in-memory structure (memtable).
2. When a memtable crosses a size or object-count threshold, it's flushed to disk as an immutable data file with an index — an SSTable.
3. Background **compaction** merges files.
4. Reads check memory first, then on-disk files newest to oldest, using a **Bloom filter** per file and **column indices** to skip irrelevant data.

Because writes are sequential appends and never update in place, **writes are cheap** and no read-before-write is needed.

## Consistency

Following Dynamo, clients choose how many replicas must respond. Reads can trigger **read repair**, updating stale replicas with the newest version found. Modern Cassandra uses **last-write-wins by timestamp** for conflicts (not vector clocks), plus **lightweight transactions** (Paxos) for compare-and-set.

## Results reported

For Inbox Search at the time of the paper: about **50+ TB** on a **150-node** cluster across the US East and West coasts. Reported latencies were on the order of milliseconds for searches — interactions and term searches averaging around 15–18 ms.

## Lessons from running it

- Add features only when a real need appears; resist building general-purpose machinery early.
- Atomicity beyond a row was rarely missed for their use cases.
- Failure detection, partition-aware replication and operational tooling matter as much as the core design.

## Design trade-offs

| Trait | Benefit | Cost |
|---|---|---|
| Masterless | No single point of failure, multi-DC | Harder reasoning about consistency |
| LSM storage | Massive write throughput | Compaction, tombstones, read amplification |
| Query-first modelling | Predictable single-partition reads | Denormalisation, data duplicated per query |
| LWW conflicts | Simple | Concurrent writes can be silently lost; needs synced clocks |

## In your stack

- **Model tables per query.** In Cassandra you design one table per access pattern (e.g. `messages_by_conversation`, `messages_by_user`) and write to several — the opposite of normalised SQL.
- Keep **partitions bounded**: a partition key like `(channel_id, bucket)` stops a single partition growing forever. Discord learned this the hard way (see their posts in Tech Blogs).
- **Tombstones** from deletes and TTLs can wreck read latency; avoid delete-heavy queue-like patterns in Cassandra.
- Use **LOCAL_QUORUM** for multi-DC deployments so requests don't wait on cross-region replicas.
- Spring Data Cassandra makes mapping easy, but it can't save you from a bad partition key.

> [!INTERVIEW]
> - *Cassandra vs DynamoDB vs MongoDB for a write-heavy time-series workload?* Discuss partition keys, LSM, multi-DC and operational burden.
> - *What is the phi accrual failure detector?* A continuous suspicion score based on heartbeat timing statistics rather than a fixed timeout.
> - *Why are deletes expensive?* Tombstones must be kept until compaction after gc_grace to prevent resurrection.

## Key takeaways

1. Combine proven ideas: Dynamo distribution + Bigtable storage.
2. Masterless rings with gossip remove single points of failure.
3. Sequential, append-only writes give enormous write throughput.
4. Adaptive failure detection beats fixed timeouts.
5. Data modelling is query-driven; partition keys make or break the system.
