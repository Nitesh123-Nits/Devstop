---
tldr: Werner Vogels, Amazon's CTO, explains why very large systems accept **eventual consistency**, and gives practical vocabulary for the guarantees in between: **causal**, **read-your-writes**, **session**, **monotonic reads** and **monotonic writes**. On the server side, the **N/W/R** quorum model shows how replication settings choose between consistency, availability and latency. A short, foundational essay for anyone designing replicated systems.
---

## The context

Vogels wrote *Eventually Consistent* (first in 2007, revised for ACM Queue/CACM in 2008–2009) to explain the thinking behind systems like Dynamo and S3. At Amazon's scale, failures are constant, and data is replicated across machines and data centres. CAP means that under network partitions you must choose between consistency and availability, and Amazon frequently chose availability — with the consistency model made explicit.

## Client-side consistency: what the developer sees

Imagine a storage system and three independent processes A, B and C. A writes a value.

- **Strong consistency:** after the write completes, any subsequent read (by A, B or C) returns the new value.
- **Weak consistency:** the system doesn't guarantee subsequent reads return the new value; several conditions must be met first. The period between the write and the moment all readers are guaranteed to see it is the **inconsistency window**.
- **Eventual consistency:** a specific form of weak consistency — if no new updates are made, eventually all reads return the last updated value. The inconsistency window depends on communication delays, load and the number of replicas.

Variations of eventual consistency that are often what applications actually need:

| Model | Guarantee |
|---|---|
| **Causal consistency** | If A tells B it updated a value, B's reads reflect that update; writes related by causality are seen in order. |
| **Read-your-writes** | After a process writes, it always sees its own write (others may not yet). |
| **Session consistency** | Read-your-writes within a session; if the session ends, guarantees reset. |
| **Monotonic reads** | Once a process has seen a value, it never sees an older one later. |
| **Monotonic writes** | Writes by one process are applied in the order issued. |

Vogels notes that **monotonic reads and read-your-writes** together are often the most desirable in practice, and that these properties can be combined.

## Server-side consistency: N, W and R

- **N** = number of replicas storing the data.
- **W** = replicas that must acknowledge a write before it completes.
- **R** = replicas contacted on a read.

```mermaid
flowchart LR
    Cfg["Choose N, W, R"] --> S{"W + R > N ?"}
    S -->|"yes: read and write sets overlap"| Strong["Strong(er) consistency"]
    S -->|"no"| Weak["Eventual consistency,<br/>faster or more available"]
```

- If **W + R > N**, the read set and write set always overlap, so reads can see the latest write (in the normal case).
- Typical primary/backup setups with synchronous replication: N = 2, W = 2, R = 1.
- **Read-optimised:** R = 1, W = N (fast reads, writes need all replicas).
- **Write-optimised:** W = 1, R = N (fast writes, at risk of losing data if the one replica fails before propagating).
- If **W + R ≤ N**, you get weak/eventual consistency — with lower latency and higher availability.
- Asynchronous replication (lazy propagation to backups) also yields eventual consistency.

He also discusses that when the write set can't be reached (failures), systems choosing availability write to other nodes (sloppy quorums, as in Dynamo) — trading consistency guarantees for staying writeable.

> [!TIP] Name the guarantee you need
> "Eventual consistency" is not one thing. Most user-facing features need something specific — usually read-your-writes plus monotonic reads — which is much cheaper than full strong consistency.

## Lessons for your systems

1. **Read-your-writes with read replicas:** after a user updates their profile, read from the primary for a short time (or use the replication position/GTID), otherwise they may see the old value from a lagging replica.
2. **Monotonic reads:** pin a user's session to one replica (sticky routing) so they don't see data go "backwards" when bouncing between replicas.
3. **Caches:** update-or-invalidate on write and accept a small inconsistency window — but don't let users see their own changes vanish.
4. **Cassandra/DynamoDB:** choose consistency levels per query (`QUORUM`, `LOCAL_QUORUM`, `ConsistentRead=true`).
5. **UI design** can hide inconsistency windows: optimistic updates on the client.

> [!INTERVIEW]
> - *Strong vs eventual vs read-your-writes?* Define each and give an example where each fits.
> - *Explain W + R > N.* Overlapping quorums ensure a read touches at least one up-to-date replica.
> - *A user updates their name but sees the old one after refresh — why and how to fix?* Replica lag/cache; route reads to primary, session consistency, cache invalidation.
