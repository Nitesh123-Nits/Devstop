---
tldr: Spanner is a globally distributed SQL database that offers **externally consistent** (linearizable) transactions across data centres. Data is sharded into Paxos-replicated groups, and cross-shard transactions use two-phase commit over those groups. The key innovation is **TrueTime**: an API exposing clock uncertainty as an interval, backed by GPS and atomic clocks, which lets Spanner assign commit timestamps that respect real-time order by simply **waiting out the uncertainty**.
---

## Why this paper exists

Google had two kinds of storage:

- **Bigtable**: massively scalable, but only single-row transactions and eventual consistency for cross-data-centre replication. Applications with complex, evolving schemas struggled.
- **Megastore**: semi-relational, synchronous replication, but poor write throughput.

Many teams — notably Google's advertising backend (F1), previously on sharded MySQL — wanted **SQL, schemas, and general-purpose distributed transactions**, *plus* global replication and automatic sharding. Spanner was built to give them all of that.

## Architecture

```mermaid
flowchart TB
    subgraph Universe["Spanner universe"]
      subgraph Z1["Zone A"]
        S1["spanserver<br/>tablets"]
      end
      subgraph Z2["Zone B"]
        S2["spanserver"]
      end
      subgraph Z3["Zone C"]
        S3["spanserver"]
      end
    end
    S1 <-- "Paxos group (one per shard)" --> S2
    S2 <--> S3
    S1 <--> S3
```

- A **universe** has many **zones** (roughly data centres). Each zone has spanservers serving data.
- Data is split into **tablets** (a bag of key-value mappings with timestamps), replicated across zones by a **Paxos state machine** per tablet.
- Each Paxos group has a long-lived **leader** (with a lease, ~10 s by default). The leader runs a **lock table** for concurrency control and a **transaction manager** for distributed transactions.
- **Directories** (sets of keys sharing a prefix) are the unit of data placement and movement; applications can control replication settings, e.g. "3 replicas in Europe".
- **Schema** is relational-ish with **interleaved tables**: child rows (`Albums`) are stored with their parent row (`Users`) so related data stays together.

## TrueTime

Ordinary clocks give a single value with an unknown error. TrueTime is honest about error:

| Method | Returns |
|---|---|
| `TT.now()` | an interval `[earliest, latest]` guaranteed to contain absolute time |
| `TT.after(t)` | true if t has definitely passed |
| `TT.before(t)` | true if t has definitely not arrived |

It's implemented with **GPS receivers and atomic clocks** in every data centre (different failure modes, so they back each other up) and time daemons on every machine polling several masters. The uncertainty **ε** was typically **1–7 ms** in the paper's measurements, averaging about 4 ms.

## External consistency with commit wait

The goal: if transaction T1 commits before T2 starts (in real time), then T1's timestamp must be smaller than T2's. That's linearizability for transactions.

For a read-write transaction, the coordinator leader:

1. Acquires locks (strict two-phase locking).
2. Picks a commit timestamp **s ≥ TT.now().latest**.
3. **Commit wait:** waits until `TT.after(s)` is true — i.e. until s has definitely passed everywhere — before making the commit visible and releasing locks.

Because no client can see the commit until s is in the past for every clock, any transaction that starts afterwards must get a larger timestamp. The cost is about **2ε** of extra latency per write, which is why keeping ε small mattered so much.

> [!TIP] Turning uncertainty into waiting
> Instead of pretending clocks are synchronised, Spanner measures how unsynchronised they might be and waits that long. Better clocks → shorter waits → faster commits.

## Transaction types

- **Read-write transactions:** pessimistic locking at Paxos leaders. Single-group transactions commit through one Paxos group. **Multi-group** transactions use **two-phase commit**, where every participant is a Paxos group — so 2PC's classic weakness (a coordinator crash blocks everyone) is mitigated because the coordinator is itself replicated.
- **Read-only transactions:** **lock-free**. They pick a timestamp and read a consistent snapshot from any sufficiently up-to-date replica. Each replica tracks a **safe time** below which it has all writes.
- **Snapshot reads** at a past timestamp, also lock-free.

Because every version is timestamped (multi-version concurrency control), long reads never block writes.

## Other features

- **Schema changes** without blocking: a change is assigned a future timestamp and applied atomically across all servers at that time.
- **Automatic resharding and data movement** between Paxos groups with the `movedir` background task.
- **SQL** query interface (fully developed later in Spanner's SQL paper, 2017).

## Results reported

F1 — the AdWords backend — migrated from manually sharded MySQL to Spanner. Benefits included automatic failover, synchronous replication across data centres and no more manual resharding. Write latency was higher than local MySQL (cross-zone Paxos), which F1 accepted for consistency and operability.

## Design trade-offs

| Choice | Gain | Cost |
|---|---|---|
| TrueTime + commit wait | External consistency globally | Special hardware; ~2ε write latency |
| Paxos per shard | Survives zone failures | Cross-zone write latency |
| 2PC over Paxos groups | Distributed ACID | Multi-round latency for cross-shard writes |
| Lock-free snapshot reads | Fast consistent reads anywhere | Reads may need to wait for safe time |

## What it changed

- Showed that **global SQL with strong consistency** is practical — and launched the "NewSQL" category.
- **CockroachDB** and **YugabyteDB** reimplemented the ideas using **hybrid logical clocks** instead of atomic clocks (with an uncertainty window and read restarts rather than commit wait).
- **Cloud Spanner** made it a commercial product (2017).
- Brewer later argued Spanner is technically CP but "effectively CA" because Google's private network makes partitions extremely rare.

## In your stack

- If you need **cross-region strong consistency**, you're shopping for Spanner, CockroachDB, YugabyteDB or Aurora DSQL-style systems — understand their write latency before choosing.
- **Interleaving / co-location** is the same idea as choosing partition keys so a transaction touches one shard. Design aggregates (DDD) so most transactions are single-shard.
- **Avoid distributed transactions across your microservices** — Spanner can do 2PC because Google controls the whole stack and replicates the coordinator. Across independent services, use sagas and the outbox pattern.
- **MVCC snapshot reads** are why PostgreSQL/MySQL readers don't block writers; Spanner extends that globally.

> [!INTERVIEW]
> - *How does Spanner provide external consistency?* TrueTime intervals + commit wait so timestamps respect real-time order.
> - *Why isn't 2PC a disaster in Spanner?* Participants and coordinator are Paxos groups, so they don't disappear when one machine fails.
> - *How do CockroachDB/Yugabyte do it without atomic clocks?* Hybrid logical clocks with a max-offset bound and uncertainty restarts.

## Key takeaways

1. Global ACID is achievable: Paxos for replication, 2PC for cross-shard atomicity.
2. Expose clock uncertainty explicitly and wait it out.
3. Multi-versioning lets reads be lock-free.
4. Co-locate related data so most transactions stay on one shard.
5. Strong guarantees cost latency; know the price before you buy them.
