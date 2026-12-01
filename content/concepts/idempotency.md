---
tldr: Networks and brokers deliver **at least once**, so every retry, redelivery or duplicate click can repeat an operation. **Idempotency** makes repeats harmless. Exactly-once *effects* come from combining at-least-once delivery with **idempotency keys**, **deduplication stores updated atomically with the side effect**, and **naturally idempotent operations** — an end-to-end property no single component can provide.
---

## Why duplicates are inevitable

- A client times out and retries, but the first request actually succeeded ([Stripe](#/blog/stripe-idempotency)).
- A Kafka consumer processes a message and crashes before committing the offset — it gets the message again.
- A user double-clicks "Pay".
- A load balancer retries a request on another instance.

The [end-to-end argument](#/paper/end-to-end) says only the endpoint performing the side effect can reliably detect duplicates.

## Naturally idempotent operations

Design operations so repeating them changes nothing:
- `SET status = 'SHIPPED'` instead of "toggle status".
- `PUT /users/42` with the full resource instead of "increment".
- "Add item X with line ID L" instead of "add an item".
- Upserts keyed by a business ID (`INSERT … ON CONFLICT DO NOTHING/UPDATE`).
- Absolute values ("set balance to 120") with a version check, instead of deltas — where the domain allows.

## Idempotency keys (APIs)

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Service
    participant DB as DB (one transaction)
    C->>S: POST /payments  Idempotency-Key: K
    S->>DB: INSERT idem(K, status=PROCESSING) — unique key
    alt key already exists and COMPLETED
      S-->>C: stored response (no re-execution)
    else new key
      S->>S: perform operation
      S->>DB: UPDATE idem(K) = COMPLETED + response, and write business rows
      S-->>C: response
    end
```

Rules:
- The **client** generates the key per logical operation and reuses it on retries.
- Store **key, request hash, status and response**; reject reuse with different parameters.
- Make the insert and the business write **atomic** (same transaction), or record intent first and complete later ([Airbnb Orpheus](#/blog/airbnb-payments)).
- Handle **concurrent duplicates** (unique constraint + PROCESSING status → 409 or wait).
- Expire keys after a sensible window (e.g. 24 h–7 days).
- Check against the **primary** database, never a lagging replica.

## Idempotent consumers (messaging)

- Each event carries a unique `eventId`.
- In the **same transaction** as the side effect, insert `eventId` into a `processed_events` table with a unique constraint; on conflict, skip.
- Or make the write itself idempotent (upsert keyed by event or business ID).
- For external calls (email, payment API), pass a derived idempotency key downstream.

## Kafka's exactly-once — what it does and doesn't cover

- **Idempotent producer:** the broker dedupes retries from the same producer session (sequence numbers per partition).
- **Transactions:** atomically write output records and consumer offsets — exactly-once for **Kafka → process → Kafka** (Kafka Streams `processing.guarantee=exactly_once_v2`).
- **Not covered:** anything outside Kafka — your database, HTTP calls, emails. Those need the patterns above.

> [!TIP] Exactly-once delivery is a myth; exactly-once effect is engineering
> You can't stop messages from arriving twice. You can make the second arrival a no-op.

## Common mistakes

- Generating the idempotency key **on the server** per request (every retry gets a new key).
- Checking "already processed?" and then processing, **without** atomicity (race between two consumers).
- Retrying non-idempotent operations automatically in an HTTP client or gateway.
- Deduplicating in Redis with a TTL shorter than the possible redelivery window.

## In your stack

- Spring MVC: a `HandlerInterceptor` or filter handling `Idempotency-Key`, backed by a JPA entity with a unique constraint.
- Spring Kafka: dedupe table in the same `@Transactional` as the business update; or Kafka transactions when output goes back to Kafka.
- Resilience4j retries only on idempotent or keyed operations.

> [!INTERVIEW]
> - *How do you make a payment API safe to retry?* Client idempotency keys, atomic storage, stored responses, concurrent handling, primary reads.
> - *Does Kafka exactly-once mean my DB won't get duplicates?* No — only Kafka-to-Kafka; dedupe at the DB.
> - *How do you dedupe consumer messages?* Processed-events table with unique constraint in the same transaction, or idempotent upserts.

## Key takeaways

1. Duplicates are normal; design for them.
2. Prefer naturally idempotent operations.
3. Idempotency keys + atomic dedupe give exactly-once effects.
4. Kafka EOS covers Kafka only.
5. Deduplicate where the side effect happens.
