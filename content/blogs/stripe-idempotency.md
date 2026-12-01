---
tldr: Networks fail in ways that leave clients unsure whether a request succeeded. Stripe's answer is **idempotency keys**: the client generates a unique key per operation and sends it with the request; the server stores the result keyed by it and returns the same result for any retry. Combined with **exponential backoff with jitter**, this makes retries safe — so "charge the customer" happens exactly once even when connections drop.
---

## The problem

Between a client and Stripe's API, many things can fail:

1. The **connection fails before** the request reaches the server → safe to retry.
2. The request reaches the server, but **processing fails midway** → state may be partially changed.
3. The server **succeeds**, but the **response is lost** on the way back → the client doesn't know it worked.

From the client's perspective, cases 2 and 3 look identical: a timeout or connection error. If the operation is "charge $100", blindly retrying might charge twice; not retrying might lose a payment.

## Idempotency

An operation is **idempotent** if doing it many times has the same effect as doing it once.

- HTTP `GET`, `PUT` and `DELETE` are idempotent by design: "set X to 5" or "delete X" can be repeated.
- `POST` (create a charge) is not — each call creates a new charge.

Stripe makes `POST` safe by adding an **`Idempotency-Key` header**.

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Stripe API
    participant DB as Idempotency store
    C->>S: POST /v1/charges  Idempotency-Key: 7c9e...
    S->>DB: key seen?
    DB-->>S: no → lock key, process
    S->>S: create charge
    S->>DB: save (key → response 200, charge ch_123)
    S--xC: response lost (timeout)
    C->>S: retry POST, same Idempotency-Key
    S->>DB: key seen?
    DB-->>S: yes → stored response
    S-->>C: 200 ch_123 (no second charge)
```

How it works:
- The client generates a **unique key** (e.g. a UUID v4) for each logical operation and reuses it for every retry of that operation.
- The server records the key with the **result** of the first request (status code and body). A retry with the same key returns the saved result without re-executing.
- If a request with the same key is **still in progress**, the server rejects concurrent duplicates (e.g. 409 Conflict).
- If processing failed in a way that left no side effects, the operation can be retried cleanly; Stripe's design ensures the request either fully completes or rolls back.
- Keys expire after a period (Stripe documents 24 hours), after which a key can be reused.
- Reusing a key with **different parameters** is rejected, to catch client bugs.

## Retry etiquette: backoff with jitter

Idempotency makes retries safe, but naive retries can overload a struggling server. Stripe recommends:

- **Exponential backoff:** wait longer between each retry (e.g. 0.5 s, 1 s, 2 s, 4 s…).
- **Jitter:** add randomness to the delay so thousands of clients don't retry in synchronised waves (the **thundering herd**).
- Stripe's client libraries implement this automatically, with a cap on retries.

> [!TIP] Idempotency is an API contract
> Making retries safe isn't something the network or a library can do alone. The server must recognise duplicates — an end-to-end property — and the client must reuse the same key.

## Lessons for your systems

1. **Accept an `Idempotency-Key` header** on every non-idempotent endpoint that triggers money movement, orders, emails or other side effects.
2. **Store key + request hash + response** in the same database transaction as the side effect (e.g. a `idempotency_keys` table with a unique constraint). Unique constraint violations become your duplicate detector.
3. **Lock in-flight keys** (row lock or status = PROCESSING) to handle concurrent duplicates.
4. **Make Kafka consumers idempotent** the same way: dedupe by event ID in a processed-events table.
5. **Configure retries with exponential backoff and jitter** in Resilience4j/Spring Retry, and only retry idempotent or keyed operations.
6. Pass idempotency keys **downstream** (to payment providers) so your retries don't create duplicates there either.

> [!INTERVIEW]
> - *Design a payment API that never double-charges.* Client-generated idempotency keys, stored responses, transactional dedupe, concurrent request handling, key expiry.
> - *Why add jitter to retries?* Avoid synchronised retry storms.
> - *Is PUT idempotent? Is POST?* PUT yes by definition; POST no unless you add keys.
