---
tldr: Eric Brewer conjectured in 2000 that a networked shared-data system can't have Consistency, Availability and Partition tolerance all at once. Gilbert and Lynch proved it formally in 2002. Because network partitions *will* happen, the real choice is: **during a partition, do you refuse some requests (CP) or answer with possibly stale data (AP)?** Most of the time there's no partition, and the trade-off becomes latency versus consistency (PACELC).
---

## Why this paper exists

At PODC 2000, Eric Brewer gave a keynote arguing that web-scale systems at Inktomi and elsewhere were sacrificing strict consistency to stay available. He stated it as a conjecture: of **C**onsistency, **A**vailability and **P**artition tolerance, you can have at most two.

Two years later Seth Gilbert and Nancy Lynch turned that slogan into a theorem with precise definitions. Those definitions matter, because most popular explanations of CAP get them wrong.

## The precise definitions

- **Consistency** means **atomic / linearizable** consistency: every read returns the value of the most recent completed write, as if there were one copy of the data. (This is *not* the "C" in ACID.)
- **Availability** means **every request received by a non-failing node must get a response** — not "five nines", but literally every non-crashed node must answer.
- **Partition tolerance** means the system keeps working even if the network loses arbitrarily many messages between groups of nodes.

## The proof (intuition)

Take two nodes, G1 and G2, that both hold a value v = v0. Cut the network between them.

1. A client writes v = v1 to G1. To be available, G1 must acknowledge.
2. Another client reads v from G2. To be available, G2 must answer.
3. G2 cannot have heard about v1 — no messages get through. It returns v0.

That read violates linearizability. So with a partition, a system must give up either availability (G2 refuses or waits) or consistency (G2 returns stale data).

```mermaid
flowchart LR
    C1["Client: write v1"] --> G1["Node G1<br/>v = v1"]
    G1 -. "partition — messages lost" .- G2["Node G2<br/>v = v0"]
    C2["Client: read v"] --> G2
    G2 --> R{"Answer?"}
    R -->|"return v0"| AP["AP: available, stale"]
    R -->|"refuse / wait"| CP["CP: consistent, unavailable"]
```

The paper also shows the result holds in **partially synchronous** networks (with clocks and timeouts), and discusses weaker models: with timeouts, a system can offer consistency when the network is healthy and degrade during partitions.

## "Pick two" is misleading

Brewer himself wrote a 2012 retrospective, *CAP Twelve Years Later*, clarifying:

- You can't "give up P". Partitions happen in any distributed system — a GC pause, a bad switch, a cross-AZ link. So the meaningful choice is **CP vs AP during a partition**.
- Partitions are rare. When there's no partition, you can have both C and A.
- The choice isn't binary or system-wide. Different operations, and different data, can choose differently.
- After a partition heals, AP systems need **partition recovery**: detect conflicts and merge (vector clocks, CRDTs, compensation).

## PACELC: the everyday trade-off

Daniel Abadi (2010–2012) noted that CAP says nothing about normal operation. **PACELC**: if there's a **P**artition, choose **A** or **C**; **E**lse, choose **L**atency or **C**onsistency. Synchronous replication across regions buys consistency with latency, even on a perfectly healthy network.

| System | Partition (PAC) | Else (ELC) |
|---|---|---|
| DynamoDB / Cassandra (default) | A | L |
| Spanner | C | C |
| MongoDB (majority writes and reads) | C | C |
| MySQL async replica reads | A | L |
| ZooKeeper / etcd | C | C |

## What it changed

- Gave the NoSQL movement its intellectual justification: Dynamo, Cassandra and Riak explicitly chose AP.
- Forced engineers to state consistency guarantees precisely instead of hand-waving.
- Triggered a decade of work on weaker-but-useful models: causal consistency, read-your-writes, CRDTs, and on CP systems that still feel available (Spanner).

## In your stack

- A **Redis** cache in front of MySQL is an AP choice for reads: stale data is possible, and you need invalidation or TTLs.
- **Kafka** with `acks=all` and `min.insync.replicas=2` is a CP-leaning choice: if too few replicas are in sync, producers get errors rather than silently losing durability. `unclean.leader.election.enable=false` keeps it that way.
- Reading from a **MySQL read replica** right after a write breaks read-your-writes. Route the user's reads to the primary for a short window, or use a session token with a replication position.
- A **payment balance** wants CP; a **product view count** happily accepts AP. Decide per data type, not per system.

> [!INTERVIEW]
> - *Is MongoDB CP or AP?* It depends on write concern and read preference. Show you understand that the label is about configuration and operations, not brands.
> - *Why can't you choose CA?* Because you can't prevent partitions; a "CA" system just behaves unpredictably when one occurs.
> - *What is the C in CAP?* Linearizability — not ACID consistency.

## Key takeaways

1. CAP's C is linearizability; its A is "every non-failing node answers".
2. Partitions are unavoidable, so the real choice is CP or AP *during* a partition.
3. Without partitions, the trade-off is latency vs consistency (PACELC).
4. Choose per operation and per data type.
5. AP systems must design for conflict detection and repair after partitions heal.
