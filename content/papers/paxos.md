---
tldr: Paxos lets a group of unreliable machines agree on a single value, safely, even when messages are lost or delayed and nodes crash and restart. It does it with two phases — **prepare/promise** and **accept/accepted** — and numbered proposals, so that once a majority accepts a value, every later proposal is forced to carry that same value. Chaining many instances gives you a replicated log: the heart of Chubby, Spanner, and every consensus system since.
---

## Why this paper exists

Lamport first described Paxos in "The Part-Time Parliament" (written 1989, published 1998), framed as the legislature of a fictional Greek island. Almost nobody understood it. In 2001 he wrote *Paxos Made Simple*, which opens with the line that the algorithm "is among the simplest and most obvious of distributed algorithms" — and then explains it in plain terms.

The problem it solves is **consensus**: several processes propose values, and they must all agree on exactly one.

## The requirements

**Safety** (nothing bad happens):
- Only a value that was actually proposed can be chosen.
- Only a single value is chosen.
- A process never learns that a value was chosen unless it really was.

**Liveness** (something good eventually happens) is *not* guaranteed in every case. The FLP result (1985) proved that no deterministic algorithm can guarantee termination in a fully asynchronous system with even one crash. Paxos stays safe always, and makes progress when the system is stable enough to elect a single leader.

The failure model is **crash-recovery, non-Byzantine**: nodes can stop, restart and lose messages, but never lie.

## The roles

- **Proposers** suggest values.
- **Acceptors** vote. A majority of acceptors forms a **quorum**.
- **Learners** find out what was chosen.

In practice every server plays all three roles.

## The algorithm

Each proposal has a unique, increasing **proposal number** n (e.g. counter plus server ID).

**Phase 1 — Prepare / Promise**

1. A proposer picks n and sends `prepare(n)` to a majority of acceptors.
2. An acceptor that gets `prepare(n)` with n greater than any number it has already promised replies with a **promise** never to accept anything numbered below n — and includes the highest-numbered proposal it has *already accepted*, if any.

**Phase 2 — Accept / Accepted**

3. If the proposer gets promises from a majority, it sends `accept(n, v)`, where **v is the value of the highest-numbered proposal reported in the promises**, or its own value if none were reported.
4. An acceptor accepts `(n, v)` unless it has since promised a higher number.

A value is **chosen** once a majority of acceptors has accepted it. Learners find out when acceptors tell them.

```mermaid
sequenceDiagram
    participant P as Proposer
    participant A1 as Acceptor 1
    participant A2 as Acceptor 2
    participant A3 as Acceptor 3
    P->>A1: prepare(n=5)
    P->>A2: prepare(n=5)
    A1-->>P: promise(5, none)
    A2-->>P: promise(5, accepted=(3,"X"))
    Note over P: Majority promised.<br/>Must propose "X", not its own value
    P->>A1: accept(5, "X")
    P->>A2: accept(5, "X")
    A1-->>P: accepted
    A2-->>P: accepted
    Note over A1,A2: "X" is chosen
```

> [!TIP] Why it is safe
> Any two majorities overlap in at least one acceptor. If value v was chosen with number m, then any later proposer with n > m will, in Phase 1, hear from at least one acceptor that accepted v — and is forced to propose v. Once chosen, a value can never be displaced.

## Liveness and the distinguished proposer

Two proposers can keep pre-empting each other forever: P1 prepares 1, P2 prepares 2, P1's accept fails, P1 prepares 3, P2's accept fails… This is **duelling proposers**. The fix is to elect a **distinguished proposer** (a leader) using timeouts or randomisation. Only the leader proposes; others forward requests to it.

## Multi-Paxos: from one value to a log

Real systems need to agree on a *sequence* of commands, not just one. Run one Paxos instance per log slot. With a stable leader, Phase 1 can be done **once** for all future slots, so each new command needs only Phase 2 — one round trip to a majority. That's **Multi-Paxos**, and it's the basis of the replicated state machine: every server applies log entries in slot order, so all reach the same state.

## Design trade-offs

| Aspect | Paxos |
|---|---|
| Fault tolerance | 2f+1 nodes tolerate f failures |
| Steady-state latency | One round trip to a majority (Multi-Paxos with stable leader) |
| Understandability | Notoriously hard; many implementation details unspecified |
| Flexibility | Very general; many variants (Fast, Flexible, EPaxos, Cheap) |

The famous Google paper *Paxos Made Live* (2007) describes how hard turning Paxos into a production system (Chubby) actually was: disk corruption, master leases, group membership changes and snapshots are all outside the core algorithm.

## What it changed

- Proved that safe, fault-tolerant agreement is possible with simple majorities.
- Powers Google Chubby, Spanner's per-shard replication, Megastore, and many others.
- Raft (2014) was designed explicitly as a more understandable equivalent; Zab (ZooKeeper) is a close cousin.

## In your stack

- You almost never implement Paxos — but you depend on it constantly. **etcd** (Kubernetes' brain) uses Raft; **Kafka KRaft** uses a Raft variant; **ZooKeeper** uses Zab; **Spanner** and **CockroachDB** use Paxos/Raft per shard.
- Every "3 or 5 replicas" rule comes from 2f+1. With 4 replicas you still tolerate only one failure — even numbers add cost without tolerance.
- **Leader election** for a Spring Batch job or scheduler should use an existing consensus-backed store (etcd, ZooKeeper, a DB lease), not hand-rolled heartbeats.

> [!INTERVIEW]
> - *Why do consensus clusters have odd sizes?* Majority quorums: 2f+1 tolerates f failures; adding one node to make it even doesn't raise f.
> - *Can Paxos guarantee progress?* Not always (FLP). It's always safe; progress needs a stable leader.
> - *What does a Paxos acceptor have to persist?* Its highest promise and its last accepted proposal, to stable storage before replying — otherwise a restart could break safety.

## Key takeaways

1. Consensus = agreeing on one value despite crashes and lost messages.
2. Majority quorums overlap; that overlap carries chosen values forward.
3. Phase 1 discovers any value that may already be chosen; Phase 2 proposes it.
4. Safety always, liveness with a stable leader.
5. Multi-Paxos turns single-value consensus into a replicated log.
