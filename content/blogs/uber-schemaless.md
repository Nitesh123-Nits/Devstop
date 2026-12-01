---
tldr: In 2014 Uber's trip data lived in a single PostgreSQL instance that would soon run out of space and IOPS. Instead of adopting an existing NoSQL store, Uber built **Schemaless**: an append-only, sharded datastore on top of MySQL, storing immutable JSON **cells** indexed by (row key, column name, ref key), with **asynchronous secondary indexes** and **triggers** for change notification. It's a masterclass in building on boring, well-understood storage.
---

## The problem

Uber's trip storage was growing so fast that the single Postgres database was projected to run out of capacity by the end of 2014. They needed:

- **Horizontal scaling** in capacity and throughput by adding servers.
- **Write availability** — a trip must be recorded even if parts of the system fail.
- A way for downstream systems to be **notified of changes** (billing, analytics).
- **Secondary indexes** for queries beyond the primary key.
- **Operational trust:** a storage engine their team understood deeply.

They evaluated Cassandra, Riak and MongoDB, but chose to build a thin layer over **MySQL**, inspired by FriendFeed's design and Pinterest's sharded MySQL approach.

## The data model

Schemaless is a **sparse, three-dimensional hash map**, similar in spirit to Bigtable:

- **Row key** — a UUID (e.g. trip ID).
- **Column name** — a string (e.g. `BASE`, `STATUS`, `NOTES`).
- **Ref key** — an integer version.

The value at each coordinate is a **cell**: an immutable JSON blob (compressed). Cells are **never updated in place** — you write a new cell with a higher ref key. The latest version is the one with the highest ref key. Deletes are just more writes (e.g. a tombstone-like status).

> [!TIP] Immutability simplifies everything
> Append-only cells make replication, caching, change feeds and auditing easy. "What did this trip look like an hour ago?" is just reading an older ref key.

## Architecture

```mermaid
flowchart LR
    App["Services"] --> W["Worker nodes<br/>(stateless HTTP)"]
    W --> S1["Storage cluster 1<br/>MySQL master + 2 minions"]
    W --> S2["Storage cluster 2"]
    W --> Sn["… cluster N"]
```

- **Worker nodes** receive requests and route them to **storage nodes**. Data is divided into a fixed number of **shards** (4,096 in their setup), mapped onto storage clusters. Row key → shard → cluster.
- Each storage cluster is a **MySQL master with two minions** (replicas) across data centres.
- Each MySQL shard has a table of cells keyed by an auto-increment `added_id` plus (row key, column name, ref key), so cells are also ordered by insertion — handy for change feeds.

### Write availability: buffered writes

If a master is down, a write is sent to a **secondary (buffer) cluster** as well as attempted on the primary, so the client gets success as long as one write lands. When the master returns, buffered writes are replayed. Combined with idempotent, immutable cells, duplicates are harmless.

### Secondary indexes

Indexes are defined on fields of a column's JSON (e.g. index trips by driver UUID). They're **eventually consistent**: written asynchronously after the cell write, and sharded by the indexed field.

### Triggers

Because cells are append-only and ordered by `added_id`, consumers can **tail** the cell log per shard and react to changes — like a change data capture stream. Uber used this for billing: when a trip's `BASE` column was written, a trigger computed the fare and charged the rider, tracking its offset per shard and retrying on failure.

## What happened next

Schemaless served Uber's core trip data for years. Later Uber built **Docstore** (2020), a general-purpose transactional, document-style database on MySQL with Raft-based replication, partly growing out of Schemaless's lessons — schemas, transactions and stronger consistency became desirable after all.

## Lessons for your systems

1. **Boring storage, smart layer:** MySQL's operational maturity (backups, replication, tooling) was worth more than a fashionable engine.
2. **Append-only + versioning** gives you audit history, idempotency and change feeds for free.
3. **A log of changes is a product:** triggers are what you'd now do with **Debezium CDC → Kafka** from MySQL's binlog.
4. **Fixed shard count with a mapping layer** (4,096 logical shards → physical clusters) makes rebalancing a move of shards, not a rehash of every key — same idea as Redis Cluster's 16,384 slots.
5. Eventually consistent secondary indexes are fine for many queries; be explicit where they're used.

> [!INTERVIEW]
> - *Why logical shards greater than physical nodes?* Rebalance by moving whole shards, avoid rehashing.
> - *How would you build change notifications on MySQL today?* Outbox table or Debezium reading the binlog into Kafka.
> - *Benefits of immutable rows?* Safe retries, history, cache-friendly, simpler replication.
