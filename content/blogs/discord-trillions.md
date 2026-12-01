---
tldr: By 2022 Discord's Cassandra cluster had grown to **177 nodes** storing **trillions** of messages, with constant on-call pain from hot partitions, compaction backlogs and JVM GC pauses. They moved to **ScyllaDB** (a C++ Cassandra-compatible database), put **Rust data services** in front of it to do **request coalescing** and consistent-hash routing, and migrated trillions of messages with a custom Rust migrator in about nine days. The result: 72 nodes instead of 177 and much better tail latency.
---

## The problem

Discord's messages cluster had become a high-toil system:

- **Hot partitions:** a huge server with many active users could flood a single partition (one channel, one bucket) with reads. Because Cassandra reads at quorum, a hot partition slowed the nodes holding it, which then slowed every query hitting those nodes — cascading latency across unrelated channels.
- **Compaction:** Cassandra's background compactions fell behind, increasing read cost; operators resorted to "gossip dance" procedures — taking nodes out of rotation to let them compact.
- **JVM garbage collection:** GC pauses caused significant latency spikes; some required manual node reboots.

The team had already moved other databases to **ScyllaDB** — a Cassandra-compatible database written in C++ with a shard-per-core architecture and no garbage collector — and liked its operational behaviour.

## Rust data services in front of the database

Before migrating, they addressed hot partitions with an intermediary layer: **data services** written in Rust, sitting between the API monolith and the database cluster.

```mermaid
flowchart LR
    API["API monolith"] -->|"gRPC, routed by channel_id<br/>(consistent hashing)"| DS1["Data service instance A"]
    API --> DS2["Data service instance B"]
    DS1 -->|"one query for N identical requests"| DB[("ScyllaDB")]
    DS2 --> DB
```

- **Request coalescing:** if many users request the same row at the same time (everyone in a big channel loading the same message), the data service runs **one** database query and fans the result out to all waiting requests. A burst of thousands of identical reads becomes a single read.
- **Consistent-hash routing:** requests for the same channel go to the **same data service instance**, which makes coalescing effective.
- Written in **Rust** for predictable performance and safe concurrency (they used the Tokio async runtime).

> [!TIP] Coalescing is cheap protection
> Request coalescing (also called "single flight") turns a thundering herd on one hot key into one backend call. It's often more effective than adding database nodes.

## The migration

Their first plan was to dual-write new data and migrate history with ScyllaDB's Spark-based migrator; it was estimated to take about **three months**. Instead, they extended an existing Rust migration library they'd written: it read token ranges from Cassandra, checkpointed progress locally in SQLite, and wrote to ScyllaDB at high throughput — on the order of **3.2 million messages per second**. The migration of trillions of messages took roughly **nine days**. They paused at the end for a stubborn token range full of tombstones that needed compaction, then completed validation by comparing a sample of reads from both databases, and switched over.

## Results reported

- Cluster went from **177 Cassandra nodes to 72 ScyllaDB nodes**, each with more disk (9 TB).
- **Tail latency** improved dramatically: p99 for fetching historical messages dropped from roughly 40–125 ms on Cassandra to about 15 ms on ScyllaDB; p99 for inserting messages went from 5–70 ms to a steady ~5 ms.
- During the 2022 World Cup final, message spikes for goals were handled smoothly, with no latency issues visible to users.

## Lessons for your systems

1. **Protect the database with a service layer** that understands access patterns: coalescing, caching, routing, rate limiting.
2. **Hot keys hurt everyone** on shared nodes; isolate or coalesce them.
3. **GC-free runtimes** (Rust, C++) can matter for p99 in data-intensive infrastructure; in Java, ZGC/Shenandoah narrow the gap.
4. **Migrations are software projects:** custom tooling with checkpointing and validation can beat generic tools by an order of magnitude.
5. **Compatible replacements** (ScyllaDB for Cassandra, Redpanda for Kafka, Aurora for MySQL) reduce migration risk because the data model and drivers stay the same.

> [!INTERVIEW]
> - *How would you handle a hot key on a read-heavy store?* Request coalescing, caching with short TTL, read replicas, splitting the key.
> - *What's request coalescing?* Deduplicating concurrent identical requests into one backend call — e.g. Guava/Caffeine `AsyncLoadingCache` or a `ConcurrentHashMap<Key, CompletableFuture>`.
> - *How do you migrate a large database with no downtime?* Dual writes, backfill, validation, shadow reads, gradual cutover.
