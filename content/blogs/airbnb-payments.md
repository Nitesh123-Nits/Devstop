---
tldr: When Airbnb moved payments from a monolith to services, a single payment flow began spanning many network calls — and any failure could leave money in an unknown state. Their answer is **Orpheus**, an idempotency library that splits every request into three phases: **pre-RPC** (record the request in the DB), **RPC** (call the external service, outside any DB transaction), and **post-RPC** (record the result). Combined with classifying errors as retryable or not and pinning requests to the primary DB, it achieves "exactly-once" payment effects.
---

## The problem

In the monolith, a payment could lean on a single database transaction. In a service-oriented architecture, one payment might call several internal services and external processors. Every call can:

- **Succeed** but have its response lost.
- **Fail** after partially applying.
- **Time out** with no idea which happened.

Retries are necessary for availability, but in payments a retry must never create a second charge. Airbnb wanted **eventual consistency with exactly-once effects**, without each team reimplementing it.

## Orpheus: three phases per request

```mermaid
flowchart LR
    Pre["Pre-RPC<br/>DB transaction: record request<br/>+ idempotency key, status=PENDING"] --> RPC["RPC<br/>call external service<br/>(no DB transaction open)"]
    RPC --> Post["Post-RPC<br/>DB transaction: record response,<br/>status=SUCCESS / RETRYABLE / FAILED"]
```

1. **Pre-RPC:** in one database transaction, look up the **idempotency key**. If it's already completed, return the stored response. Otherwise insert a record of the request (and any initial state changes).
2. **RPC:** make the network call. Crucially, this happens **outside a database transaction** — never hold DB locks/connections across slow network calls.
3. **Post-RPC:** in a second transaction, record the outcome and any resulting state changes, atomically.

The library uses Java lambdas so service code declares the three phases while Orpheus handles keys, storage and retries.

## Key rules from the post

- **Classify errors:** network errors and 5xx are typically **retryable**; validation errors or 4xx business rejections are **non-retryable** and should be recorded as final. Misclassification causes either double-processing or stuck payments.
- **Idempotency keys flow end to end:** clients generate keys; services pass derived keys to downstream services and payment processors.
- **Read from the primary:** idempotency checks must hit the **master database**, never a replica — replication lag could make a completed request look new and cause a double charge.
- **Leases on keys:** a row-level lock with an expiry prevents two concurrent requests with the same key from both executing.
- **Store the response:** retries get the identical response.

> [!TIP] Never hold a transaction across the network
> Splitting work into "record intent → call → record result" keeps DB transactions short and makes every step recoverable. It's the same insight as the outbox pattern.

## Results

Airbnb reported Orpheus became the standard for payments services, giving consistent semantics for retries across the platform and dramatically reducing the risk of double payments during the migration to SOA.

## Lessons for your systems

1. In Spring, **don't wrap an external HTTP call in `@Transactional`** — it holds a DB connection (and maybe locks) for the call's duration. Split into two transactions around the call.
2. **Idempotency table** with a unique key, status, request hash and stored response — checked on the primary.
3. **Retry policy per error class** in Resilience4j: retry on `IOException`/5xx, not on 4xx.
4. **Reconciliation jobs** find PENDING records older than a threshold and resolve them by querying the external system.
5. **Pass idempotency keys to payment gateways** (Stripe, Razorpay and others support them).

> [!INTERVIEW]
> - *How do you guarantee a payment isn't charged twice across services?* Idempotency keys, three-phase pattern, primary reads, retryable vs non-retryable errors, reconciliation.
> - *Why not hold a DB transaction across an API call?* Connection/lock exhaustion, long transactions, and it still isn't atomic with the remote side.
> - *What if the service crashes between RPC and post-RPC?* The request stays PENDING; a retry or reconciler re-queries/replays with the same key.
