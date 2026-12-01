---
tldr: Consensus lets a group of machines agree on a value or an ordered log despite crashes and message loss. It underpins leader election, locks, configuration and replicated databases. The essentials: **majority quorums (2f+1 tolerate f failures)**, **terms/epochs** to detect stale leaders, **leases** for fast reads, and **fencing tokens** so a paused old leader can't corrupt data.
---

## Why you need consensus

Whenever a distributed system must have exactly **one** of something — one leader, one owner of a lock, one agreed config, one order of writes — it needs consensus. Without it, a network partition can produce **split brain**: two nodes both believe they're the leader and both accept writes.

## The core ideas

**Majority quorums.** With 2f+1 nodes, any two majorities overlap in at least one node, so decisions made by one majority are visible to the next. 3 nodes tolerate 1 failure; 5 tolerate 2. Even numbers add cost but no extra tolerance.

**Replicated log (state machine replication).** Agree on a sequence of commands; every node applies them in the same order and reaches the same state ([Lamport](#/paper/lamport-clocks)). [Paxos](#/paper/paxos) and [Raft](#/paper/raft) produce this log.

**Terms / epochs.** Each leadership period gets an increasing number. Messages from an older term are rejected, so a deposed leader that wakes up can't make progress.

```mermaid
sequenceDiagram
    participant L1 as Old leader (term 4)
    participant C as Cluster majority
    participant L2 as New leader (term 5)
    participant S as Storage
    Note over L1: long GC pause…
    C->>L2: elected, term 5
    L2->>S: write with token 5
    L1->>S: write with token 4 (wakes up)
    S-->>L1: rejected — token 4 < 5
```

**Fencing tokens.** A lock or leadership grant comes with a monotonically increasing token; the protected resource rejects operations with older tokens. This is what makes locks safe against GC pauses and network delays ([Chubby sequencers](#/paper/chubby), ZooKeeper zxid, etcd revision).

**Leases.** A leader holds a time-bounded lease; it can serve reads locally without a quorum round trip while the lease is valid. Requires bounded clock drift — and care, because pauses can make a leader believe its lease is still valid.

## Algorithms you'll meet

| Algorithm | Where | Notes |
|---|---|---|
| **Paxos / Multi-Paxos** | Chubby, Spanner, DynamoDB partitions | General, hard to implement |
| **Raft** | etcd, Consul, CockroachDB, TiKV, Kafka KRaft, RabbitMQ quorum queues | Designed for understandability |
| **Zab** | ZooKeeper | Primary-backup atomic broadcast |
| **Viewstamped Replication** | Research, TigerBeetle | Predates Paxos publication |
| **PBFT / HotStuff** | Blockchains | Byzantine (malicious) failures; 3f+1 nodes |

## Limits

- **FLP impossibility:** in a fully asynchronous system with one crash, no deterministic algorithm guarantees termination. Practical systems use timeouts and randomised elections: always safe, live when the network behaves.
- **Latency:** every write needs a majority round trip; cross-region consensus costs tens to hundreds of milliseconds.
- **Throughput:** the leader is a bottleneck; scale by partitioning into many consensus groups (Spanner, CockroachDB "ranges", Kafka partitions).

> [!TIP] Use it, don't build it
> Implementing consensus correctly takes years ([Paxos Made Live](#/paper/paxos)). Put your coordination needs on etcd, ZooKeeper, Consul, a database with serializable transactions, or a Kubernetes Lease.

## In your stack

- **Leader election for schedulers:** Kubernetes `Lease` via Spring Cloud Kubernetes leader election, Spring Integration `LockRegistryLeaderInitiator` (JDBC/Redis/ZooKeeper), or ShedLock for `@Scheduled` jobs (DB-based lock with lock-until timestamps).
- **Fence everything:** include the lease/lock version in writes (`UPDATE … WHERE version = ?`), so a stale holder fails.
- **Redis locks (Redlock)** are debated for correctness under clock jumps and pauses; for correctness-critical locks prefer a consensus-backed store plus fencing.
- **Odd cluster sizes:** 3 or 5 etcd/ZooKeeper/KRaft controllers, spread across AZs.

> [!INTERVIEW]
> - *What is split brain and how do you prevent it?* Two leaders after a partition; majority quorums, terms, fencing.
> - *Why 3 or 5 nodes?* 2f+1 majority quorums.
> - *Is a Redis lock safe?* Not for correctness without fencing; explain GC pause scenarios.
> - *How do Raft leaders keep reads linearizable?* Confirm leadership with a heartbeat round or use leases.

## Key takeaways

1. Consensus = agreeing on one value/log despite failures.
2. Majorities overlap; terms reject stale leaders.
3. Fencing tokens make locks and leadership safe.
4. Partition into many groups to scale.
5. Rely on proven systems for coordination.
