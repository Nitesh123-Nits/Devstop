---
tldr: Instead of shipping fixed primitives like "a lock" or "leader election", ZooKeeper offers a small, file-system-like API of **znodes** with **wait-free** operations, **watches** and two ordering guarantees — **linearizable writes** and **FIFO client order**. With those, clients build locks, barriers, queues, configuration and leader election themselves. It powered Hadoop, HBase, Kafka (before KRaft) and countless service registries.
---

## Why this paper exists

Every large distributed application needs **coordination**: who's the leader, which servers are alive, what's the current config, who holds the lock. Google's Chubby offered a lock service. Yahoo! wanted something more general and faster for read-heavy workloads, without the blocking behaviour of lock-based primitives where one slow client can hold everyone up.

## The API: a tree of znodes

Data lives in a hierarchical namespace like a file system (`/app/config`, `/app/workers/w-0001`). Each **znode** holds a small amount of data (KBs) plus metadata such as a version.

- **Regular znodes** live until deleted.
- **Ephemeral znodes** are deleted automatically when the session that created them ends — perfect for liveness.
- **Sequential flag** appends a monotonically increasing counter to the name (`lock-0000000042`).

Operations: `create`, `delete`, `exists`, `getData`, `setData` (with an optional expected version for compare-and-set), `getChildren`, and `sync`. All are **wait-free**: no operation blocks waiting on other clients. There are no open/close handles and no locks inside ZooKeeper.

**Watches:** a read can set a one-shot watch; the client is notified when the data changes. Clients cache data and use watches instead of polling.

## Guarantees

1. **Linearizable writes:** all updates are serialised in one global order.
2. **FIFO client order:** each client's requests execute in the order it sent them.

Reads are **served locally** by whichever server the client is connected to — so reads may be slightly stale, but they scale with the number of servers. A client that needs the latest value calls `sync` before reading.

> [!TIP] Why this split works
> Coordination workloads are read-dominated (often 10:1 or more). Linearizing only writes, and letting any replica serve reads, gives high read throughput while still providing a total order for state changes.

## Building primitives from the API

**Configuration management:** store config in `/app/config`; processes read it with a watch and re-read on change.

**Group membership:** each process creates an ephemeral child under `/app/members`. List children to see who's alive; crashed processes disappear automatically.

**Simple lock:** create an ephemeral `/lock`; if it exists, watch it and retry when deleted. This causes a **herd effect** — every waiter wakes at once.

**Lock without herd effect:**
1. Create ephemeral sequential `/lock/lock-` → get `lock-0000000007`.
2. List children. If yours is the lowest, you hold the lock.
3. Otherwise, set a watch on the **next-lower** node only, and wait.
4. On notification, repeat step 2.

```mermaid
flowchart LR
    A["lock-0001<br/>holder"] --- B["lock-0002<br/>watches 0001"] --- C["lock-0003<br/>watches 0002"] --- D["lock-0004<br/>watches 0003"]
```

**Leader election** uses the same pattern: lowest sequential ephemeral node is leader. **Read/write locks, double barriers and queues** follow similarly.

**Ready znode trick:** a new leader deletes `/ready`, updates many config znodes, then creates `/ready`. Because of FIFO order and watch ordering, a client that sees `/ready` is guaranteed to see all the earlier changes.

## Implementation

```mermaid
flowchart TB
    Clients --> F1["Follower"]
    Clients --> F2["Follower"]
    Clients --> L["Leader"]
    F1 -- "forward writes" --> L
    F2 -- "forward writes" --> L
    L -- "Zab atomic broadcast" --> F1
    L -- "Zab atomic broadcast" --> F2
```

- The full data tree is **replicated in memory** on every server, with a write-ahead log and periodic **fuzzy snapshots**.
- **Writes** go to the leader, which converts them to **idempotent transactions** (e.g. "set version to 5", not "increment") and broadcasts them with **Zab**, an atomic broadcast protocol needing a majority quorum.
- **Reads** are answered locally from memory.
- **Sessions** have timeouts; a client keeps them alive with heartbeats and can reconnect to another server.

Reported performance: tens to hundreds of thousands of operations per second for read-dominated workloads, with throughput rising as you add servers for reads but falling slightly for writes (more replicas to broadcast to).

## Design trade-offs

| Choice | Gain | Cost |
|---|---|---|
| Wait-free API, not locks | No blocking on slow clients | Clients implement recipes (and can get them wrong) |
| Local reads | Read scalability | Stale reads unless `sync` is used |
| Full in-memory replica | Fast | Data size limited to RAM; small znodes only |
| Majority quorum writes | Strong ordering | Write throughput limited; cross-DC writes slow |

## What it changed

- Became the standard coordination service for the Hadoop ecosystem: **HBase**, **Kafka** (controller and metadata until KRaft), **Solr**, **Storm**, **Hadoop HA**.
- Popularised the **recipe** model — a small primitive API plus documented patterns. Apache Curator packaged the recipes for Java.
- **etcd** (Raft, key-value with leases and watches) brought the same model to Kubernetes.

## In your stack

- **Kafka** moved from ZooKeeper to **KRaft** (Kafka 4.0 removed ZooKeeper mode), embedding a Raft quorum inside Kafka itself — simpler operations, faster controller failover, more partitions.
- **Spring Cloud Zookeeper** and **Spring Integration's `LockRegistry`** use ZooKeeper (or Redis/JDBC) for distributed locks and leader election — the recipes above.
- A **distributed lock is not a correctness guarantee** by itself: a GC pause can let a lock expire while the old holder still thinks it owns it. Use **fencing tokens** (a monotonically increasing number checked by the resource), e.g. ZooKeeper's znode version or zxid.
- **Ephemeral nodes** are a clean model for service discovery and worker heartbeats.

> [!INTERVIEW]
> - *How do you implement a distributed lock without a herd effect?* Sequential ephemeral nodes; watch only your predecessor.
> - *Are ZooKeeper reads linearizable?* No, only writes; use `sync` before a read for the latest value.
> - *Why did Kafka drop ZooKeeper?* Two systems to operate, metadata scalability limits, slower controller failover.

## Key takeaways

1. Offer primitives, not policies; let clients build the coordination they need.
2. Wait-free operations avoid one slow client blocking everyone.
3. Linearize writes, scale reads locally.
4. Ephemeral and sequential znodes plus watches cover most coordination recipes.
5. Locks need fencing tokens to be safe against pauses.
