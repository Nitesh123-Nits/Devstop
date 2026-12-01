---
tldr: Asynchronous messaging decouples services in time and load. A **log** (Kafka, Pulsar, Kinesis) retains ordered events that many consumers can replay; a **queue** (RabbitMQ, SQS) distributes work items that are deleted once processed. Get right: **delivery semantics** (at-least-once + idempotent consumers), **ordering** (per key/partition), **backpressure and lag**, **retries with DLQs**, and **schemas**.
---

## Logs vs queues

| | Log (Kafka) | Queue (RabbitMQ / SQS) |
|---|---|---|
| Storage | Append-only, retained by time/size | Messages removed after ack |
| Consumers | Many independent groups, each with own offset | Competing consumers share work |
| Replay | Yes — rewind offsets | No (once acked, gone) |
| Ordering | Per partition | Per queue (weaker with multiple consumers/redelivery) |
| Routing | Topic + key → partition | Rich routing (exchanges, bindings, topics) |
| Best for | Event streaming, CDC, analytics, event sourcing | Task distribution, RPC-like work, per-message routing, delayed jobs |

See [Kafka](#/paper/kafka) and [The Log](#/blog/linkedin-log) for why logs became the backbone of data platforms.

```mermaid
flowchart LR
    P["Producer"] -->|"key = orderId"| T["Topic (partitions 0..N)"]
    T --> G1["Consumer group: billing"]
    T --> G2["Consumer group: analytics"]
    G1 -->|"failure after retries"| DLQ["Dead-letter topic"]
```

## Delivery semantics

- **At-most-once:** commit before processing; crashes lose messages.
- **At-least-once:** commit after processing; crashes cause **redelivery**. The practical default.
- **Exactly-once:** Kafka offers it **within Kafka** (idempotent producers + transactions, read-process-write). For external side effects (DB writes, emails, payments) you need [idempotent consumers](#/concept/idempotency).

## Ordering

Kafka orders messages **per partition**. Use the **entity ID as the key** (orderId, accountId) so all events for an entity land on one partition and are processed in order. Increasing partitions later changes key-to-partition mapping — plan partition counts for peak.

RabbitMQ preserves order within a queue for a single consumer; with multiple consumers, prefetch and redelivery can reorder.

## Backpressure and consumer lag

- **Pull-based** consumers (Kafka) naturally control their rate; the signal of trouble is **consumer lag** (latest offset − committed offset).
- **Push-based** brokers use **prefetch limits** (RabbitMQ `basic.qos`) to avoid flooding consumers.
- Scale consumers up to the partition count; beyond that, parallelise inside the consumer (with per-key ordering) or add partitions.
- Long processing can exceed `max.poll.interval.ms`, causing rebalances; keep handlers fast or hand off work.

## Retries and dead-letter queues

- **Transient errors:** retry with backoff ([retries and jitter](#/blog/amazon-retries)), ideally without blocking the partition — retry topics with delays (e.g. `orders-retry-1m`, `orders-retry-10m`).
- **Poison messages:** after N attempts, send to a **DLQ** with error metadata; alert and provide replay tooling.
- **Never block forever** on one bad message — it stalls the whole partition.

## Schemas and contracts

Events are APIs. Use **Avro/Protobuf/JSON Schema with a Schema Registry**, compatibility rules (backward/forward), and versioned event types. Include `eventId`, `eventType`, `occurredAt`, `aggregateId`, and a trace ID.

> [!TIP] Events vs commands
> An **event** states a fact ("OrderPlaced") and has many consumers; a **command** asks one service to do something ("ChargeCard"). Mixing them couples services in hidden ways.

## Kafka vs RabbitMQ: quick decision guide

- Need replay, high throughput, multiple consumer groups, stream processing, CDC → **Kafka**.
- Need flexible routing, per-message TTL/priority, delayed jobs, simple work queues, low ops → **RabbitMQ** (quorum queues for safety) or **SQS**.

## In your stack

- **Spring Kafka:** `@KafkaListener` with `DefaultErrorHandler` (backoff + `DeadLetterPublishingRecoverer`), `@RetryableTopic` for non-blocking retries, manual acks when needed.
- **Producer settings:** `acks=all`, `enable.idempotence=true`, `linger.ms`/`batch.size` for throughput.
- **Spring AMQP:** quorum queues, publisher confirms, DLX for dead-lettering.
- **Outbox pattern** to publish reliably after DB commits ([sagas & outbox](#/concept/transactions-sagas)).
- **Monitor:** consumer lag, DLQ rate, rebalance frequency, end-to-end latency.

> [!INTERVIEW]
> - *Kafka vs RabbitMQ?* Log vs queue, replay, ordering, routing, throughput.
> - *How do you guarantee order for one customer's events?* Partition by customer ID; single-threaded per key processing.
> - *How do you handle poison messages?* Bounded retries, retry topics, DLQ, replay tooling.
> - *What causes consumer rebalances and why are they bad?* Membership changes, poll timeouts; pauses consumption and can cause duplicates.

## Key takeaways

1. Logs retain and replay; queues distribute and delete.
2. Default to at-least-once with idempotent consumers.
3. Key by entity for ordering.
4. Watch consumer lag; design non-blocking retries and DLQs.
5. Treat events as versioned contracts.
