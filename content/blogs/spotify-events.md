---
tldr: Every play, skip and search in Spotify generates events that drive royalty payments, recommendations and analytics. Their original event-delivery system, built on syslog-style log shipping and **Kafka 0.7** into Hadoop, struggled with reliability and operational load. Moving to Google Cloud, they rebuilt it on **Cloud Pub/Sub** for transport and **Dataflow**/batch jobs into hourly buckets in Cloud Storage, with careful thinking about completeness, deduplication and late data. A three-part series on building a reliable event pipeline.
---

## Why event delivery matters at Spotify

Events like "song played for 30 seconds" aren't just analytics — they determine **royalty payments** to artists and labels. Losing them costs money and trust; duplicating them overpays. At the time of the posts (2016), Spotify handled on the order of **hundreds of thousands of events per second** at peak (they cited about 700,000 events/s), across hundreds of event types.

## The old system

- Services wrote events to **local log files**.
- A **Kafka 0.7**-based setup (without replication) and syslog-like forwarders shipped them from Spotify's data centres to a central Hadoop cluster.
- Events landed in **hourly buckets** in HDFS; downstream batch jobs waited for an hour to be "complete" before processing.

Problems:
- **Reliability:** Kafka 0.7 had no replication; a broker failure could lose data, and recovery required manual work.
- **Completeness:** knowing when an hour's bucket was complete was hard; late data caused reprocessing.
- **Operational load:** the system needed a lot of babysitting by a small team, and scaling required more hardware.

## The new design on Google Cloud

```mermaid
flowchart LR
    Svc["Services / clients"] --> FS["File tailer / event service"] --> PS["Cloud Pub/Sub<br/>(per event type topics)"]
    PS --> ETL["ETL jobs<br/>(Dataflow and batch)"]
    ETL --> GCS[("Cloud Storage<br/>hourly buckets, Avro")]
    GCS --> DS["Downstream: royalties, recommendations, analytics"]
```

They evaluated building on newer Kafka versions versus using managed **Google Cloud Pub/Sub**. Load tests showed Pub/Sub could sustain their throughput (they ran tests at around 2 million messages per second) with at-least-once delivery and managed operations, so they chose it to reduce operational burden.

Key design points:
- **At-least-once transport** with **deduplication** downstream using unique event IDs.
- Event data written as **Avro** to **hourly partitions** in Cloud Storage, so existing batch consumers kept their model.
- Explicit handling of **late-arriving data** and a notion of when an hour is complete enough to be processed (watermarks).
- **Monitoring of end-to-end latency and completeness**, not just component health.

They experimented with **Dataflow** (streaming) for the ETL step and discussed its maturity at the time, choosing a pragmatic mix of streaming and batch to meet reliability goals.

> [!TIP] Managed beats heroic
> Spotify moved to managed Pub/Sub not because Kafka couldn't do it, but because a small team couldn't afford to operate it at that scale. Operational cost is a first-class design input.

## Lessons for your systems

1. **Classify events by importance**: money-related events need end-to-end completeness checks and dedupe; telemetry can tolerate loss.
2. **At-least-once + idempotent sinks** is the practical default; dedupe on event ID at the sink.
3. **Time partitioning with watermarks** handles late data in batch/stream pipelines (Kafka Streams grace periods, Flink watermarks).
4. **Schemas (Avro/Protobuf)** with a registry keep hundreds of event types manageable.
5. **Prefer managed messaging** (MSK, Confluent Cloud, Pub/Sub) when your team is small relative to scale.

> [!INTERVIEW]
> - *Design an analytics event pipeline.* Client buffering, ingestion service, durable log/pub-sub, schema registry, stream/batch ETL, partitioned storage, dedupe, completeness monitoring.
> - *How do you handle late events?* Event-time windows, watermarks, grace periods, reprocessing.
> - *Kafka vs a managed pub/sub?* Control, ordering semantics and ecosystem vs operational burden.
