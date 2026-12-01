---
tldr: Bigtable is a sparse, distributed, persistent, multi-dimensional **sorted map** indexed by (row key, column, timestamp). Tables are split into **tablets** by row range and served by tablet servers; data is stored as immutable **SSTables** on GFS plus an in-memory **memtable** and a commit log — the **LSM-tree** design. Chubby provides locking and discovery. It is the ancestor of HBase, Cassandra's storage model, and wide-column databases generally.
---

## Why this paper exists

Google had petabytes of structured data with very different needs: web pages (big values, batch processing), Google Earth imagery, Analytics click data (small values, low-latency serving), personalised search. A commercial relational database wouldn't scale cheaply across thousands of machines, and most applications didn't need joins or full SQL.

So Google built a simpler data model that scales horizontally and lets clients control locality.

## The data model

```
(row: string, column: string, timestamp: int64) -> string
```

- **Rows** are arbitrary strings up to 64 KB. Reads and writes to a **single row are atomic**, no matter how many columns change. Rows are kept in **lexicographic order**.
- **Column families** group columns (e.g. `anchor:`, `contents:`). Families are declared up front and are the unit of access control and storage; columns inside a family can be unbounded and created freely (`anchor:cnn.com`).
- **Timestamps** keep multiple versions of a cell; garbage collection keeps "last N versions" or "newer than X".

The Webtable example: row key is the URL **reversed by domain** (`com.cnn.www`) so pages from the same domain are adjacent and can be scanned together.

> [!TIP] Row-key design is schema design
> Because rows are sorted and split by range, your row key decides locality, scan efficiency and hotspots. Sequential keys (timestamps) send all writes to one tablet; hashed or reversed keys spread them.

## Architecture

```mermaid
flowchart TB
    C["Client library"] -->|"locate tablet<br/>(cached)"| Chubby["Chubby<br/>root tablet location"]
    Chubby --> Root["Root tablet"] --> Meta["METADATA tablets"] --> TS
    C -->|"read / write directly"| TS["Tablet servers<br/>(10–1000 tablets each)"]
    Master["Master<br/>assigns tablets, balances,<br/>handles schema changes"] -.-> TS
    TS --> GFS["GFS<br/>SSTables + commit logs"]
```

- **Tablets** are row ranges, roughly 100–200 MB each, split as they grow.
- **Tablet servers** serve reads and writes for their tablets; clients talk to them directly.
- The **master** assigns tablets, detects server failures, balances load and garbage-collects files. It is lightly loaded; client data doesn't flow through it.
- **Chubby** (a Paxos-based lock service) ensures one active master, stores the root of the tablet location hierarchy, and tracks live tablet servers through locks.
- Location lookup is a **three-level hierarchy** (Chubby file → root tablet → METADATA tablets → user tablet), cached and prefetched by clients.

## The storage engine: the LSM tree in practice

Writes:
1. Append the mutation to the **commit log** on GFS (group commit for throughput).
2. Insert into the **memtable**, a sorted in-memory buffer.

Reads merge the memtable with a stack of **SSTables** — immutable, sorted files of key/value pairs with a block index.

Compactions:
- **Minor:** freeze a full memtable and write it as a new SSTable.
- **Merging:** combine a few SSTables and the memtable into one.
- **Major:** rewrite all SSTables into one, dropping deleted data permanently.

Refinements that made it fast:
- **Locality groups** store selected column families in separate SSTables (and optionally in memory).
- **Compression** per block, often using two passes (long common strings, then fast local compression) — very effective because similar rows are adjacent.
- **Bloom filters** per SSTable let reads skip files that can't contain the row/column, avoiding disk seeks.
- **Two-level caching:** a scan cache (key/value pairs) and a block cache (SSTable blocks).
- **Immutability** simplifies everything: no locking for reads of SSTables, easy tablet splits (children share parent files), and deletes become garbage collection.

## Design trade-offs

| Decision | Gain | Cost |
|---|---|---|
| Single-row transactions only | Simple, scalable | No multi-row atomicity (later added by Percolator, Megastore, Spanner) |
| Sorted by row key | Efficient range scans, locality | Hotspots with sequential keys |
| LSM storage | Fast sequential writes | Read amplification, compaction cost |
| Built on GFS + Chubby | Reuse of proven layers | Dependent on their availability |

The paper's lessons section is worth remembering: large systems fail in unexpected ways (memory corruption, clock skew, hung machines, Chubby bugs); **don't add features until you see real use**; proper **monitoring** is essential; and **simple designs** are worth their weight.

## What it changed

- **HBase** is a direct open-source clone on HDFS.
- **Cassandra** combined Bigtable's data model and LSM storage with Dynamo's distribution.
- The **LSM tree** became the standard write-optimised storage engine: LevelDB, RocksDB (used inside Kafka Streams, CockroachDB, TiKV), ScyllaDB.
- Google's Spanner later added SQL and distributed transactions on top of the same ideas.

## In your stack

- **Kafka Streams state stores** use RocksDB — an LSM tree descended from Bigtable's design.
- In **Cassandra/DynamoDB** modelling, the partition key plus clustering/sort key is Bigtable's row key plus columns. Design keys for your access pattern.
- **Time-series data** with timestamp-first keys creates hot tablets; prefix with a bucketed or hashed ID.
- Seeing high **p99 read latency** in an LSM store? Look at compaction backlog and SSTable counts before blaming the network.

> [!INTERVIEW]
> - *LSM tree vs B-tree?* LSM: sequential writes, compaction, read amplification, Bloom filters. B-tree: in-place updates, faster point reads, write amplification on random writes.
> - *Why reverse the domain in the row key?* Locality: all pages of a domain sit together for efficient scans and compression.
> - *How does Bigtable avoid the master being a bottleneck?* Clients cache tablet locations and go directly to tablet servers.

## Key takeaways

1. A sorted, sparse map with single-row atomicity scales remarkably far.
2. Row-key design controls locality and hotspots.
3. LSM: log + memtable + immutable SSTables + compaction = fast writes.
4. Bloom filters and caching make LSM reads practical.
5. Build on proven services (GFS for storage, Chubby for coordination) and keep the coordinator off the data path.
