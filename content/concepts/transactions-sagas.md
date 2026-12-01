---
tldr: Once data lives in several services, a single ACID transaction can't span them. **Two-phase commit** gives atomicity but blocks on coordinator failure and couples availability. **Sagas** split a business transaction into local transactions with **compensations**, coordinated by **choreography** (events) or **orchestration** (a coordinator). The **transactional outbox** makes "update my DB and publish an event" reliable. Together they're the standard toolkit for microservice consistency.
---

## The dual-write problem

A service updates its database and publishes an event:

```
orderRepository.save(order);      // commits
kafkaTemplate.send("orders", ev);   // crashes before this → event lost
```

Or the reverse: the event is sent but the DB transaction rolls back → consumers act on something that never happened. Two systems, no shared transaction.

## Transactional outbox

```mermaid
flowchart LR
    S["Order service"] -->|"one DB transaction"| DB[("orders + outbox tables")]
    DB -->|"relay: poll or CDC (Debezium)"| K["Kafka topic"]
    K --> C1["Payment service"]
    K --> C2["Inventory service"]
```

1. In the **same local transaction**, write the business change and an **outbox row** describing the event.
2. A **relay** publishes outbox rows to the broker — by polling the table, or by **CDC** reading the DB log (Debezium's outbox event router).
3. Delivery is at-least-once → consumers are [idempotent](#/concept/idempotency).

The inverse — **inbox** pattern — stores received message IDs to dedupe on the consumer side.

## Two-phase commit (2PC)

1. **Prepare:** the coordinator asks all participants to prepare (persist enough to commit, hold locks) and vote.
2. **Commit/abort:** if all vote yes, commit; otherwise abort.

Problems: participants **hold locks** while waiting; if the **coordinator dies** after prepare, participants are stuck (blocking protocol); availability is the product of all participants' availability; most brokers and SaaS APIs don't support XA. [Spanner](#/paper/spanner) makes 2PC practical by making each participant and the coordinator a Paxos group — not something you get across independent microservices.

## Sagas

A saga is a sequence of **local transactions**; each publishes an event or message that triggers the next. If a step fails, previously completed steps are undone by **compensating transactions**.

Example — place order:
1. Order service: create order (PENDING).
2. Payment service: authorise payment. *(compensation: void/refund)*
3. Inventory service: reserve stock. *(compensation: release stock)*
4. Order service: mark order CONFIRMED. If any step fails → run compensations and mark CANCELLED.

**Choreography:** services react to each other's events. Simple for a few steps, no central component — but the flow is implicit and hard to follow as it grows.

**Orchestration:** a saga orchestrator (a service or workflow engine such as **Temporal**, **Camunda**, **AWS Step Functions**, **Netflix Conductor**) tells each participant what to do and tracks state. Explicit, testable, observable — at the cost of a central component.

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant P as Payment
    participant I as Inventory
    O->>P: authorise(order 7)
    P-->>O: authorised
    O->>I: reserve(order 7)
    I-->>O: out of stock
    O->>P: void(order 7)  — compensation
    O->>O: mark order CANCELLED
```

## Saga design rules

- **Compensations are semantic, not rollbacks:** a sent email can't be unsent; send a correction. A refund isn't the same as never charging.
- **Isolation is weak:** other transactions can see intermediate states (an order PENDING). Use **semantic locks** (status fields), commutative updates, and re-reading values (countermeasures for lost updates and dirty reads).
- **Pivot transaction:** order steps so irreversible actions (ship, charge capture) happen after the most likely failures.
- **Idempotent steps and compensations**, with timeouts and retries.
- **Observability:** saga state stored and visible; correlation ID across all steps.

> [!TIP] Draw aggregate boundaries to avoid sagas
> The best distributed transaction is the one you don't need. If two things must change atomically, consider whether they belong in the same service and database.

## In your stack

- **Outbox in Spring:** an `outbox` JPA entity saved in the same `@Transactional` method; Debezium Kafka Connect with the outbox event router, or a scheduled poller with `SELECT … FOR UPDATE SKIP LOCKED`.
- **Orchestration:** Temporal Java SDK or Camunda for long-running, multi-step business processes; Spring State Machine for simpler in-service flows.
- **Avoid XA/JTA across brokers and databases** in microservices unless you really control all participants.

> [!INTERVIEW]
> - *How do you keep data consistent across microservices?* Sagas + outbox + idempotent consumers; explain why not 2PC.
> - *Choreography vs orchestration?* Implicit event flow vs explicit coordinator; trade-offs in coupling and visibility.
> - *What's the outbox pattern and why is it needed?* Atomic DB write + event record; relay publishes; solves dual writes.
> - *Design an order checkout saga with compensations.* Steps, compensations, pivot, failure handling.

## Key takeaways

1. Dual writes lose data; the outbox fixes it.
2. 2PC blocks and couples availability; rarely right across services.
3. Sagas trade isolation for availability, with compensations.
4. Orchestration scales better than choreography as flows grow.
5. Good aggregate boundaries remove most distributed transactions.
