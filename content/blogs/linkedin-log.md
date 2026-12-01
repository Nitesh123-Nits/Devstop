---
tldr: Jay Kreps argues that the humble **log** — an append-only, totally ordered sequence of records — is the unifying abstraction behind databases, distributed systems and real-time data integration. Databases use logs internally for replication and recovery; distributed systems use them for consensus; and organisations can use one central log (Kafka) to feed every system from a single source of truth. This essay is the philosophical foundation of Kafka, event streaming and stream processing.
---

## What is a log?

Not an application log of text messages — a **data log**:

- An **append-only** sequence of records.
- **Totally ordered**: each record has a sequential number (an offset), which acts as a logical timestamp.
- Records are **immutable** once written.

It's the simplest possible storage abstraction — and Kreps argues it's at the heart of almost everything.

## Logs in databases

Databases have used logs internally for decades: the **write-ahead log** records every change before it's applied to tables, so the database can recover after a crash. **Replication** works by shipping the log to replicas, which apply the same changes in the same order. The tables are a cache of the log's current state.

## Logs in distributed systems: the state machine principle

> If two identical, deterministic processes begin in the same state and get the same inputs in the same order, they will produce the same output and end in the same state.

So the hard problem of keeping replicas in sync reduces to **agreeing on an ordered log of inputs** — which is exactly what consensus algorithms (Paxos, Raft, Zab) do. Kreps notes the duality of **tables and logs**: a log of changes can rebuild a table; a table's change history *is* a log. This is the idea later popularised as **stream–table duality**.

```mermaid
flowchart LR
    Src["Sources:<br/>DB changes, user activity, metrics"] --> Log[("Central log<br/>Kafka")]
    Log --> H["Hadoop / warehouse"]
    Log --> S["Search index"]
    Log --> C["Caches"]
    Log --> R["Recommendation / monitoring"]
    Log --> SP["Stream processors"]
```

## Logs for data integration

At LinkedIn, the number of data systems exploded: relational databases, Hadoop, search, social graph, caches, monitoring, recommendations. Point-to-point pipelines between N sources and M destinations meant **N×M** custom integrations, each fragile.

The proposal: a **central log** that every source publishes to and every destination subscribes to. That turns N×M connections into N+M. Each consumer reads at its own pace, keeps its own position, and can **replay** history — so a new system (say, a new search index) can be built by reading the log from the beginning.

Kreps describes how LinkedIn moved toward this with **Kafka** — built for high throughput, partitioned for scale, retaining data for a configurable period — and how it decoupled producers from consumers: a slow consumer doesn't slow producers; a consumer can be down and catch up later.

## Logs and real-time stream processing

Once data flows through a log, **stream processing** is just computation over logs: read from one or more logs, transform, and write to other logs. Kreps argues stream processing is not about "approximate" or "lossy" computation but simply about computing continuously over data as it arrives — and that it generalises batch processing (batch is a stream with a bounded window). This framing influenced **Samza**, **Kafka Streams** and the "Kappa architecture" (reprocess by replaying the log rather than maintaining separate batch and streaming code).

He also discusses **log compaction**: for keyed data, keep only the latest record per key, so a topic can store the full current state compactly and still allow rebuilding a table.

> [!TIP] The log is the source of truth
> Databases, caches, search indexes and analytics stores become derived views of one ordered history. You can rebuild any of them by replaying — and add new ones without touching producers.

## Lessons for your systems

1. **Publish domain events** to Kafka as the integration backbone rather than having services call each other for every data need.
2. **Change data capture** (Debezium from MySQL binlog/Postgres WAL) turns your database's internal log into a stream others can consume.
3. **Outbox pattern** keeps your DB write and event publish consistent: write the event to an outbox table in the same transaction; a relay publishes it.
4. **Compacted topics** for current state (e.g. `customer-profile` keyed by customerId) let new services bootstrap a local view.
5. **Event sourcing** goes further: the log of events is the system of record, and state is derived.
6. **Replay is a feature:** keep retention long enough to rebuild consumers after bugs.

> [!INTERVIEW]
> - *What's stream–table duality?* A table is the latest state of a changelog; a changelog is the history of a table.
> - *Why centralise on a log instead of point-to-point integration?* N+M vs N×M, decoupling, replay.
> - *Outbox vs CDC?* Outbox: explicit events from the app in the same transaction. CDC: capture row changes from the DB log; less code, but exposes internal schema unless transformed.
