---
tldr: Replication keeps copies of data on several nodes for availability, durability and read scale. **Single-leader**, **multi-leader** and **leaderless** designs trade write availability against conflict handling. Consistency models — **linearizable**, **sequential**, **causal**, **read-your-writes**, **monotonic reads**, **eventual** — describe what readers can observe. Choose per operation, not per system.
---

## Three replication topologies

```mermaid
flowchart TB
    subgraph SL["Single leader"]
      L["Leader"] --> F1["Follower"]
      L --> F2["Follower"]
    end
    subgraph ML["Multi-leader"]
      A["Leader (region A)"] <--> B["Leader (region B)"]
    end
    subgraph LL["Leaderless (quorums)"]
      C["Client"] --> N1["Node"] & N2["Node"] & N3["Node"]
    end
```

| Topology | Writes go to | Pros | Cons | Examples |
|---|---|---|---|---|
| **Single leader** | One leader per partition | Simple, no write conflicts, strong reads from leader | Leader failover, write latency to leader's region | MySQL/Postgres replication, Kafka partitions, [DynamoDB](#/paper/dynamodb-2022), Raft systems |
| **Multi-leader** | Any leader (often one per region) | Low-latency local writes, survives region loss | **Write conflicts** need resolution | Multi-region active-active, offline-first apps, CRDT stores |
| **Leaderless** | Any W of N replicas | High availability, no failover | Read repair, quorum tuning, sibling conflicts | [Dynamo](#/paper/dynamo), Cassandra, Riak |

**Synchronous vs asynchronous replication:** synchronous followers guarantee durability on ack but add latency and can block writes; asynchronous is fast but loses recent writes if the leader dies. Most systems use **semi-synchronous** (one sync follower) or **quorum** acknowledgement.

## Replication lag and its anomalies

With asynchronous followers, reads from replicas can be stale. Three user-visible bugs:

1. **Read-your-writes violation:** I update my profile, refresh, and see the old one (read hit a lagging replica).
2. **Monotonic reads violation:** I see a comment, refresh, and it's gone (second read hit a more-lagged replica).
3. **Consistent prefix violation:** I see an answer before the question (causally related writes applied out of order on different partitions).

Fixes: route a user's reads to the leader for a short window after they write, pin sessions to one replica, track replication positions (GTID/LSN) and wait until the replica catches up, or keep causally related data in one partition.

## Consistency models (strongest to weakest)

- **Linearizable:** behaves like a single copy; once a write completes, every later read sees it. Needed for locks, leader election, uniqueness, balances. Costs latency and availability under partitions ([CAP](#/paper/cap)).
- **Sequential:** all nodes see operations in the same order, consistent with each client's order, but not necessarily real-time order.
- **Causal:** operations that are causally related are seen in that order by everyone; concurrent ones may differ. Achievable while remaining available.
- **Session guarantees:** read-your-writes, monotonic reads, monotonic writes, writes-follow-reads ([Werner Vogels' essay](#/blog/amazon-eventual)).
- **Eventual:** if writes stop, replicas converge. No ordering promises in between.

> [!TIP] Ask "what would the user notice?"
> Most product features need read-your-writes plus monotonic reads — not full linearizability. Reserve strong consistency for invariants: money, inventory, uniqueness, locks.

## Conflict resolution (multi-leader and leaderless)

- **Last-writer-wins** by timestamp: simple, silently drops concurrent writes, depends on clocks.
- **Version vectors / siblings:** detect concurrency, let the application merge ([Dynamo](#/paper/dynamo)).
- **CRDTs:** data types that merge automatically ([CRDT paper](#/paper/crdt)).
- **Avoid conflicts:** route all writes for a record to one "home" region.

## In your stack

- **Spring + read replicas:** `AbstractRoutingDataSource` routing `@Transactional(readOnly = true)` to replicas; force primary reads right after writes.
- **Kafka:** single leader per partition; `acks=all` + `min.insync.replicas=2` for durability; consumers see a consistent prefix per partition.
- **MongoDB:** write concern `majority` + read concern `majority`/`linearizable` + causal sessions for read-your-writes.
- **Redis replication is asynchronous:** a failover can lose acknowledged writes; don't treat Redis as a system of record for critical data without care.

> [!INTERVIEW]
> - *Single vs multi-leader vs leaderless?* Trade-offs above; give an example of each.
> - *A user doesn't see their own update — why?* Replica lag; fix with read-your-writes routing.
> - *Linearizable vs eventual?* Single-copy semantics vs convergence eventually; latency/availability costs.
> - *How do you resolve multi-region write conflicts?* LWW, version vectors, CRDTs, or single-home writes.

## Key takeaways

1. Topology decides where conflicts can happen.
2. Async replication causes predictable anomalies; fix them with session guarantees.
3. Use strong consistency only for real invariants.
4. Conflict resolution is a product decision.
5. Configure durability explicitly (acks, write concerns, sync followers).
