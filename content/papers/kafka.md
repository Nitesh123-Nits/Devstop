---
tldr: LinkedIn needed to move huge volumes of log and activity data to both offline (Hadoop) and real-time consumers. Kafka treats a topic as a **partitioned, append-only log** on disk; brokers are simple and stateless about consumers, who track their own **offsets** and **pull** data. Sequential I/O, the OS page cache, zero-copy transfer and batching gave it far higher throughput than traditional message brokers.
---

## Why this paper exists

LinkedIn generated enormous **log data**: page views, searches, clicks, plus operational metrics. They wanted it in Hadoop for analytics *and* in real time for features like news feed relevance, ad targeting and spam detection.

Existing tools fell short:

- **Enterprise message brokers** (ActiveMQ, etc.) focused on per-message delivery guarantees, acknowledgements and transactions — expensive features this workload didn't need. Their throughput dropped badly when messages piled up unconsumed, and they weren't designed to be distributed.
- **Log aggregators** (Scribe, Flume) were built to push data into Hadoop in batches — fine for offline, not for real-time consumers.

Kafka set out to be both: a log aggregator and a messaging system.

## Core abstraction: the partitioned log

```mermaid
flowchart LR
    P1["Producer"] --> T
    P2["Producer"] --> T
    subgraph T["Topic: page-views"]
      direction TB
      Pa["Partition 0: 0 1 2 3 4 5 →"]
      Pb["Partition 1: 0 1 2 3 →"]
      Pc["Partition 2: 0 1 2 3 4 →"]
    end
    T --> G1["Consumer group A<br/>(each partition → one consumer)"]
    T --> G2["Consumer group B<br/>(independent offsets)"]
```

- A **topic** is split into **partitions**, spread over brokers.
- Each partition is a **log**: a sequence of **segment files** (around 1 GB). Producers append to the last segment; data is flushed after a number of messages or time.
- A message is addressed by its **logical offset** — no message IDs or index of IDs needed. An in-memory list of segment start offsets lets the broker find any offset quickly.
- Messages are **retained for a time** (e.g. 7 days), whether consumed or not.

## Simple, efficient brokers

**Pull, not push.** Consumers ask "give me messages starting at offset X, up to N bytes". Each consumer controls its rate; slow consumers don't overwhelm anything.

**Stateless broker.** The broker doesn't track who consumed what. Consumers keep their offsets. Side benefit: a consumer can **rewind** and re-consume — very useful after a bug or for reprocessing into Hadoop.

**Rely on the OS page cache.** Kafka doesn't keep its own in-memory cache of messages. It writes to the file system and lets Linux cache pages. That avoids double buffering, survives broker restarts warm, and avoids JVM GC overhead from caching objects.

**Zero-copy with `sendfile`.** Sending data from file to socket normally copies it four times (disk → page cache → user buffer → kernel socket buffer → NIC) with two system calls. `sendfile` lets the kernel move data straight from page cache to the socket.

**Batching everywhere.** Producers send sets of messages per request; consumers fetch many at once. Throughput comes from amortising per-request overhead.

> [!TIP] Why sequential disk beats "fast" memory structures
> Sequential disk reads and writes are fast and predictable, and the page cache serves recent data from RAM. Kafka's design treats disk as a log, never seeking randomly, which is why retention measured in days costs little throughput.

## Distributed coordination

- **Consumer groups:** each partition is consumed by exactly **one consumer within a group** at a time. So a partition is the smallest unit of parallelism. Multiple groups each get the full stream independently.
- **ZooKeeper** (in the original design) tracked brokers and consumers, triggered **rebalances** when membership changed, and stored consumer offsets.
- A rebalance assigns partitions to consumers deterministically so they converge on the same assignment.

## Delivery guarantees

The paper guaranteed **at-least-once** delivery. Exactly-once would need two-phase commits, which weren't worth it for log data. If a consumer crashes without committing its offset, the next owner re-reads some messages; applications dedupe if they care. Ordering is guaranteed **within a partition**, not across partitions. The original version had **no replication** — broker failure lost unconsumed data on that broker. Replication was added in Kafka 0.8.

## Results reported

Compared with ActiveMQ and RabbitMQ in LinkedIn's tests, Kafka's producer throughput was several times to an order of magnitude higher (with batching), and its consumer throughput was also much higher, largely thanks to the efficient storage format and lack of per-message acknowledgements. At LinkedIn it carried hundreds of gigabytes per day into Hadoop and real-time services, with end-to-end latency in the seconds.

## What came after

- **Replication** (ISR, leader/followers), **idempotent producers** and **transactions** (exactly-once within Kafka) in 0.11.
- **Kafka Streams** and **ksqlDB** for processing; **Kafka Connect** for integration.
- **Log compaction:** keep the latest value per key, turning a topic into a durable changelog.
- **KRaft** replaced ZooKeeper with an internal Raft quorum (ZooKeeper removed in Kafka 4.0).
- **Tiered storage** to move old segments to object storage.

## In your stack

- **Partition count caps consumer parallelism.** 12 partitions → at most 12 active consumers per group. Plan for peak, since increasing partitions later changes key-to-partition mapping.
- **Choose keys for ordering:** use `orderId` as the key if all events of an order must be processed in sequence.
- **Commit offsets after processing**, not before, for at-least-once; make handlers idempotent (dedupe table keyed by event ID) for effectively-once side effects.
- **Batch tuning:** `linger.ms` and `batch.size` on producers, `max.poll.records` and `fetch.min.bytes` on consumers trade latency for throughput.
- Long processing in a Spring `@KafkaListener` can exceed `max.poll.interval.ms` and trigger rebalance storms — process quickly or hand off work.

> [!INTERVIEW]
> - *Why is Kafka so fast?* Sequential append-only logs, page cache, zero-copy, batching, pull-based consumers, stateless brokers.
> - *How is ordering guaranteed?* Per partition only; same key → same partition.
> - *At-least-once vs exactly-once?* Explain offset commit timing, idempotent producers, transactions, and end-to-end idempotency for external side effects.

## Key takeaways

1. A partitioned, append-only log is a powerful, simple abstraction.
2. Let consumers own their position; brokers stay simple and fast.
3. Use the OS (page cache, sendfile) instead of fighting it.
4. Batching and sequential I/O are the core of throughput.
5. A partition is the unit of ordering and of parallelism.
