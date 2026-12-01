---
tldr: Almost every database uses one of two on-disk structures. **B-trees** update fixed-size pages in place — great for reads and range queries, typical of MySQL InnoDB and PostgreSQL. **LSM trees** buffer writes in memory and flush immutable sorted files, then compact them — great for write-heavy workloads, typical of Cassandra, RocksDB, ScyllaDB and Bigtable. Knowing which you're on explains your latency, write amplification and operational pain.
---

## B-trees

- Data lives in **pages** (e.g. 16 KB in InnoDB, 8 KB in Postgres) organised as a balanced tree; lookups walk from root to leaf in O(log n) page reads (usually 3–4 levels, with upper levels cached).
- **Updates in place:** modify the page, after first writing to a **write-ahead log (WAL/redo log)** for crash safety.
- **Range scans** are efficient — leaves are sorted and linked.
- Costs: random writes to many pages, **page splits**, fragmentation, and write amplification from writing whole pages for small changes (plus the double-write buffer in InnoDB).

InnoDB clusters rows by **primary key** — random UUIDv4 primary keys scatter inserts across pages and hurt performance; time-ordered keys (auto-increment, UUIDv7) keep inserts sequential.

## LSM trees (log-structured merge)

```mermaid
flowchart LR
    W["Write"] --> WAL["Commit log (sequential append)"]
    W --> MT["Memtable (sorted, in memory)"]
    MT -->|"flush when full"| L0["SSTable L0"]
    L0 -->|"compaction"| L1["SSTables L1 (sorted, non-overlapping)"]
    L1 -->|"compaction"| L2["SSTables L2 …"]
    R["Read"] --> MT
    R -->|"Bloom filters skip files"| L0 & L1 & L2
```

- Writes append to a commit log and insert into a **memtable**; when full, it's flushed as an immutable, sorted **SSTable**. Writes are always **sequential** — very fast.
- **Reads** check the memtable, then SSTables from newest to oldest; **Bloom filters** and indexes skip files that can't contain the key.
- **Compaction** merges SSTables, discarding overwritten and deleted values (**tombstones**).
- Compaction strategies: **size-tiered** (write-optimised, more space), **leveled** (read- and space-optimised, more write amplification), **time-window** (for TTL'd time series).

Introduced by O'Neil et al. (1996), made famous by [Bigtable](#/paper/bigtable), now in LevelDB, RocksDB, [Cassandra](#/paper/cassandra), ScyllaDB, HBase, and the state stores of Kafka Streams and Flink.

## The amplification triangle

Every engine trades three costs:
- **Write amplification:** bytes written to disk per byte of user data.
- **Read amplification:** disk reads per query.
- **Space amplification:** disk used vs live data.

| | B-tree | LSM (leveled) | LSM (size-tiered) |
|---|---|---|---|
| Point reads | Excellent | Good (Bloom filters) | Fair |
| Range reads | Excellent | Good | Fair |
| Writes | Good | Very good | Excellent |
| Space | Fragmentation | Low | High (temporary) |
| Predictability | Stable | Compaction spikes | Compaction spikes |

> [!TIP] Deletes cost writes in LSM stores
> A delete writes a tombstone that readers must skip until compaction removes it. Queue-like "insert then delete" workloads on Cassandra are a classic latency trap ([Discord](#/blog/discord-billions)).

## Other designs worth knowing

- **Columnar storage** for analytics ([Dremel](#/paper/dremel), Parquet, ClickHouse).
- **Log as the database** — shipping redo records to smart storage ([Aurora](#/paper/aurora)).
- **In-memory** engines (Redis, VoltDB) with snapshots/append-only files for durability.
- **Hash indexes** (Bitcask) — fast point lookups, keys must fit in memory.

## In your stack

- **MySQL/Postgres (B-tree):** choose sequential primary keys, index for your queries, watch page splits and bloat (Postgres VACUUM).
- **Cassandra/ScyllaDB (LSM):** pick compaction strategy per table; TWCS for time series with TTL; avoid tombstone-heavy patterns.
- **Kafka Streams (RocksDB):** state store sizing, compaction and changelog topics affect recovery time.
- **Diagnosing latency:** for LSM, check pending compactions and SSTables per read; for B-trees, check buffer pool hit rate and index usage.

> [!INTERVIEW]
> - *B-tree vs LSM tree?* In-place pages vs immutable sorted runs + compaction; read vs write optimisation; amplification trade-offs.
> - *Why are UUIDv4 primary keys slow in InnoDB?* Random inserts into a clustered index cause page splits and poor cache locality.
> - *What do Bloom filters do in LSM stores?* Skip SSTables that definitely don't contain a key.

## Key takeaways

1. B-trees optimise reads; LSM trees optimise writes.
2. Every engine balances write, read and space amplification.
3. LSM deletes create tombstones until compaction.
4. Key design (sequential vs random) matters for both.
5. Pick the engine that matches the workload — and tune it for that workload.
