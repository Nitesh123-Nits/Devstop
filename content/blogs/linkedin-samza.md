---
tldr: LinkedIn built **Apache Samza** to process Kafka streams with **stateful** computations — joins, aggregations, sessionisation — reliably at scale. Its key ideas: one task per input partition, **local state stores** (LevelDB/RocksDB) next to the computation instead of remote database calls, and **changelog topics in Kafka** to restore that state after failures. These ideas live on in Kafka Streams and Flink.
---

## The problem

With Kafka as LinkedIn's data backbone ([The Log](#/blog/linkedin-log)), teams wanted to compute things continuously: count page views per member, join click events with profile data, detect spam, update newsfeed signals.

Stateless stream processing (filter, map) is easy. **Stateful** processing is hard:
- A join or aggregation needs to **remember** data across many messages.
- Querying a remote database for every message is slow, overloads the database, and creates consistency problems between the stream position and the DB.
- After a failure, the processor must restore its state **consistent with its input position**.

## Samza's design

```mermaid
flowchart LR
    K["Kafka input topic<br/>partitions 0..N"] --> T0["Task 0 + local store"]
    K --> T1["Task 1 + local store"]
    T0 -->|"state changes"| CL["Kafka changelog topic<br/>(compacted)"]
    T1 --> CL
    T0 --> O["Kafka output topic"]
    T1 --> O
    CL -. "restore after failure" .-> T0
```

- **Kafka for messaging, YARN for execution:** Samza jobs consume Kafka topics and run as containers on Hadoop YARN (later also standalone and Kubernetes).
- **Partitioned tasks:** each **task** handles one partition of the input; tasks process messages in order. Parallelism equals the number of partitions.
- **Local state:** each task has an embedded key-value store (originally LevelDB, later **RocksDB**) on local disk. Reads and writes are local — orders of magnitude faster than remote DB calls.
- **Changelog for fault tolerance:** every write to a local store is also sent to a **log-compacted Kafka topic**. If a container fails, a new one replays the changelog to rebuild the store, then resumes from the checkpointed input offsets.
- **Co-partitioning for joins:** to join a stream of page views with a stream of profile updates, both are partitioned by member ID; each task keeps the latest profiles for its members locally and enriches page views without remote lookups.
- **Checkpointing:** input offsets are periodically checkpointed (into Kafka) so processing resumes from the right place.

> [!TIP] Move state to the computation
> Instead of calling a database for every event, partition the data and keep the relevant state local — and make it recoverable from a log. That's the core pattern of modern stream processing.

## Trade-offs

- **At-least-once** processing in early versions — duplicates after failure, so outputs had to be idempotent.
- **Restore time** grows with state size (mitigated later by host affinity — restarting tasks on the same machine to reuse local state).
- Operational coupling to YARN (in the original design).

## What it changed

- **Kafka Streams** (2016) adopted the same model as a library: partitioned tasks, RocksDB state stores, changelog topics, standby replicas — no separate cluster required.
- **Apache Flink** generalised stateful streaming with distributed snapshots (checkpoints) and exactly-once state.
- Established the **stream-table duality**: a stream of changes builds a table; a table's changes are a stream.

## Lessons for your systems

1. **Kafka Streams** in Spring Boot (`spring-kafka` + `@EnableKafkaStreams`) gives you Samza's model: `KTable` for local state, joins on co-partitioned topics, changelog-backed RocksDB stores.
2. **Co-partition** topics you want to join (same key, same partition count).
3. **Plan state restore time:** enable standby replicas (`num.standby.replicas`), size RocksDB, and keep changelogs compacted.
4. **Interactive queries:** expose local state stores via an API for low-latency reads of computed results.
5. **Windowing and late data:** see the [Dataflow model](#/paper/dataflow-model).

> [!INTERVIEW]
> - *How do stream processors keep state fault tolerant?* Local stores + changelog topics (Samza/Kafka Streams) or distributed snapshots (Flink).
> - *Why keep state local instead of in a remote DB?* Latency, throughput, and consistency with the input position.
> - *What does co-partitioning mean?* Joined streams use the same key and partition count so matching records go to the same task.
