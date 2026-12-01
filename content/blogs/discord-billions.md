---
tldr: Discord started on MongoDB, but by late 2015 with ~100 million messages the data and index no longer fit in RAM and latency became unpredictable. They moved to **Cassandra**, modelling messages by `(channel_id, bucket)` partitions with `message_id` (a Snowflake ID) as the clustering key, so reading a channel's recent history is a single-partition range scan. The post is a clear lesson in query-first data modelling — and in Cassandra's sharp edges like tombstones and eventual consistency.
---

## The problem

Discord stored every message forever. The initial MongoDB setup was a single replica set with a compound index on `channel_id` and `created_at`. Around 100 million stored messages, the data and indexes outgrew RAM, and latency became unpredictable.

Their requirements for a new database:

- **Linear scalability** — add nodes, no manual resharding.
- **Automatic failover** — minimal babysitting.
- **Low maintenance.**
- **Proven** in production at scale.
- **Predictable performance** — alert when p95 latency exceeds 80 ms.
- **Not a blob store** — they read and write small messages constantly.
- **Open source.**

Their read pattern was the key insight: reads were **extremely random**, with a read/write ratio around 50/50. Voice-heavy servers sent few messages; others had huge history. Users jumped to arbitrary points via search or mentions.

Cassandra met the requirements (and Discord noted that Apple and Netflix ran it at large scale).

## The data model

In Cassandra you design tables for queries. Discord's main query: "give me the latest N messages in a channel" (and "messages around a given ID").

First idea: partition by `channel_id`, cluster by `message_id` descending. `message_id` is a **Snowflake** ID — 64-bit, time-ordered — so sorting by it sorts by time.

```sql
CREATE TABLE messages (
  channel_id bigint,
  bucket int,
  message_id bigint,
  author_id bigint,
  content text,
  PRIMARY KEY ((channel_id, bucket), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);
```

But a busy channel's partition would grow forever, and Cassandra partitions should stay reasonably sized (they targeted under ~100 MB). So they added a **bucket**: a static time window (about 10 days) derived from the message ID. A partition is now one channel's messages in one time bucket. To read recent messages, query the current bucket, then step back through earlier buckets until enough messages are found.

```mermaid
flowchart LR
    Q["Latest 50 messages<br/>in channel C"] --> B3["(C, bucket 412)"]
    B3 -->|"not enough"| B2["(C, bucket 411)"]
    B2 -->|"still not enough"| B1["(C, bucket 410)"]
```

## The surprises

**Eventual consistency and concurrent edits.** Cassandra writes are upserts; reads merge columns by timestamp. A user editing a message while another user deleted it could produce a row with only some columns — e.g. a message with no author or content. Discord handled this by detecting such corrupt rows (a missing required column) and deleting them at read time.

**Tombstones.** Deletes in Cassandra write **tombstones** that persist until compaction after `gc_grace_seconds`. Writing `null` for empty columns also creates tombstones. Discord found a public channel where a bot had deleted millions of messages; loading it scanned huge numbers of tombstones and caused long GC pauses. They fixed it by **not writing nulls**, lowering the tombstone lifespan from the default 10 days to 2 days (they run nightly repairs), and adjusting queries.

> [!TIP] Deletes are writes
> In LSM-based stores like Cassandra, deleting creates data (tombstones) that slows reads until compaction. Delete-heavy patterns (queues, bot cleanup) are a classic trap.

## Results

Moving was done with **dual writes** to MongoDB and Cassandra, then a backfill of history and a switch of reads. The new cluster started with 12 nodes at RF=3 and grew; they reported stable sub-millisecond write latency and low-millisecond reads, and no unplanned downtime in the first year or so of operation.

They noted future plans: a large cluster with billions of messages, and ScyllaDB as a possible future option — which they did eventually adopt (see the "trillions" post).

## Lessons for your systems

1. **Model for your queries.** Write down the exact reads first; choose partition key and clustering order to make them single-partition scans.
2. **Bound partition size** with time buckets or hashed suffixes.
3. **Time-ordered IDs** (Snowflake, ULID, UUIDv7) give natural sort order and pagination.
4. **Avoid nulls and mass deletes** in Cassandra; prefer TTLs designed with compaction strategy (TWCS for time series).
5. **Migrate with dual writes + backfill + read switch**, verifying data along the way.

> [!INTERVIEW]
> - *Design chat message storage.* Partition by (channel, time bucket), cluster by time-ordered ID, paginate by ID.
> - *What is a hot partition and how do you avoid it?* Uneven key distribution; spread with bucketing or salting.
> - *Why are tombstones a problem?* Reads must scan them until compaction purges them, increasing latency and GC.
