---
tldr: Amazon needed a shopping cart that **always accepts writes**, even during network partitions or data-centre failures. Dynamo is a decentralised key-value store that combines **consistent hashing** (partitioning), **sloppy quorums with hinted handoff** (availability), **vector clocks** (conflict detection with application-level merge), **Merkle trees** (anti-entropy) and **gossip** (membership). It chose availability over consistency and inspired Cassandra, Riak and Voldemort.
---

## Why this paper exists

At Amazon, every minute of downtime directly loses revenue and customer trust. Many services — shopping carts, session state, best-seller lists — only needed **primary-key access** and could tolerate **eventual consistency**, but needed extreme availability and predictable latency measured at the **99.9th percentile**.

A relational database was overkill and hard to scale out with high availability. So Amazon designed for one rule: **writes must never be rejected**. "Add to cart" should work even if a data centre is on fire.

## Design principles

- **Incremental scalability:** add one node at a time.
- **Symmetry:** every node has the same responsibilities; no special leaders.
- **Decentralisation:** peer-to-peer rather than central control.
- **Heterogeneity:** distribute work in proportion to server capacity.
- **Always writeable:** resolve conflicts on **read**, not write — and let the **application** decide how.

## The toolbox

| Problem | Technique | Advantage |
|---|---|---|
| Partitioning | Consistent hashing with virtual nodes | Incremental scalability |
| High write availability | Vector clocks, reconcile on read | Version size decoupled from update rate |
| Temporary failures | Sloppy quorum + hinted handoff | Availability when some replicas are down |
| Permanent failures | Anti-entropy with Merkle trees | Background sync of divergent replicas |
| Membership and failure detection | Gossip protocol | Symmetric, no central registry |

### Consistent hashing with virtual nodes

Keys are hashed (MD5) onto a ring. Each node owns many **virtual nodes** (tokens) on the ring, so load spreads evenly, a departing node's load is spread across many others, and more powerful machines can own more tokens. A key's **preference list** is the first N distinct physical nodes clockwise from its position.

```mermaid
flowchart LR
    K["key 'cart:42'<br/>hash → ring position"] --> A["Node A (coordinator)"]
    A --> B["Node B (replica 2)"]
    B --> C["Node C (replica 3)"]
    C -.->|"if C is down,<br/>write goes to D with a hint"| D["Node D (hinted handoff)"]
```

### Tunable quorums: N, R, W

- **N** = number of replicas, **R** = replicas that must answer a read, **W** = replicas that must ack a write.
- If **R + W > N**, read and write sets overlap (in the normal case).
- A common Amazon setting was **(N, R, W) = (3, 2, 2)**. Shopping cart-like services could choose W = 1 for maximum write availability.

### Sloppy quorum and hinted handoff

Strict quorums would reject writes if preference-list nodes were down. Dynamo instead writes to the **first N healthy nodes** it can reach. A substitute node stores the data with a **hint** naming the intended owner, and hands it back when that owner recovers. That keeps writes flowing — at the cost that R + W > N no longer *guarantees* you'll read the latest write.

### Versioning with vector clocks

Every object version carries a **vector clock**: a list of (node, counter) pairs. If one version's clock dominates another's, the older one can be discarded. If neither dominates, they are **concurrent siblings** and both are returned on read. The client **merges** them and writes back the result.

For the shopping cart, the merge is a **union of items** — which is why a deleted item could occasionally reappear. Amazon accepted that trade-off: a resurrected item is far better than a lost "add to cart".

> [!TIP] Conflict resolution belongs to the business
> The data store can detect that two writes conflicted, but only the application knows whether the right answer is "union", "last writer wins", "max" or "ask the user". Dynamo pushes that decision to where the knowledge is — an end-to-end argument in action.

### Anti-entropy with Merkle trees

Replicas that miss updates for a long time are repaired in the background. Each node keeps a **Merkle tree** per key range: leaves are hashes of keys, parents are hashes of children. Two nodes compare roots; if they match, the range is in sync. If not, they descend only into differing branches — transferring minimal data.

### Gossip

Nodes exchange membership and token information with random peers every second, so the whole ring converges on a consistent view without a central registry. Seed nodes prevent logical partitions of the ring.

## Results reported

- Services met strict latency SLAs at the 99.9th percentile; write latencies were higher than reads because writes touch disk.
- A **buffered write** option (writing to memory, with one replica doing a durable write) cut 99.9th-percentile latency significantly during peak traffic.
- Divergent versions were rare: in one 24-hour shopping-cart measurement, **99.94%** of requests saw exactly one version.
- Client-driven coordination (clients route requests to the right node themselves) reduced latency versus routing through a load balancer.

## Design trade-offs

- **Availability over consistency:** clients must handle siblings and merges.
- **Complexity pushed to applications:** not every team wants to write merge logic.
- **Vector clocks can grow;** Dynamo truncated old entries, risking false conflicts.
- **No range queries** — it's a pure key-value store.

## What it changed

- Kicked off the **NoSQL movement** alongside Bigtable.
- **Cassandra** = Dynamo distribution + Bigtable data model. **Riak** and **Voldemort** were close implementations.
- Note: **Amazon DynamoDB** (2012) shares the name and ideas but is a different system — it uses leader-based replication per partition (Multi-Paxos), with optional strong reads, as described in the 2022 DynamoDB paper.

## In your stack

- **Cassandra consistency levels** (`ONE`, `QUORUM`, `LOCAL_QUORUM`) are Dynamo's R and W. `QUORUM` reads + `QUORUM` writes with RF=3 gives overlap.
- **Consistent hashing** appears in Redis Cluster (hash slots), load balancers with sticky routing, and Kafka-like partition assignment.
- **Last-write-wins** is the default merge in many stores and silently drops concurrent updates. For counters or sets, use CRDT-style types or explicit merges.
- Design **idempotent, mergeable** domain operations ("add item X", "remove item Y") rather than "overwrite cart" when you need high availability.

> [!INTERVIEW]
> - *Explain R + W > N.* Overlapping quorums mean a read sees at least one replica with the latest acknowledged write — except under sloppy quorums.
> - *Why virtual nodes?* Even load, faster rebalancing, heterogeneous capacity.
> - *How does Dynamo detect conflicts?* Vector clocks; concurrent versions become siblings resolved on read.
> - *Merkle trees — why?* Efficient comparison of large key ranges, transferring only differences.

## Key takeaways

1. Decide what must never fail (writes) and design everything around it.
2. Consistent hashing with virtual nodes gives smooth scaling.
3. Quorums are tunable dials for latency, durability and consistency.
4. Detect conflicts in storage; resolve them with business logic.
5. Background repair (hinted handoff, Merkle anti-entropy) makes eventual consistency converge.
