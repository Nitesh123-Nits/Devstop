---
tldr: Stripe migrates hundreds of millions of objects between data models without downtime using a four-step **dual-writing** pattern: (1) dual-write to old and new stores, (2) switch reads to the new store, (3) switch writes to the new store only, (4) remove old code and data. Each step is reversible and verified, using offline batch backfills, shadow comparisons (with GitHub's **Scientist** library) and careful rollouts. It's the canonical recipe for zero-downtime schema and storage migrations.
---

## The problem

Stripe's core objects (charges, customers, subscriptions) number in the hundreds of millions, and the API must stay available and correct at all times — no maintenance windows. But data models need to evolve: a field becomes its own table, a relationship changes, a collection moves to a new store.

The post walks through an example: **subscriptions**. Originally, a customer's subscriptions were stored as an array inside the customer record. To support multiple subscriptions per customer and better queries, Stripe moved subscriptions into a **separate table**.

## The four phases

```mermaid
flowchart LR
    A["1. Dual writing<br/>write old + new"] --> B["2. Read from new<br/>(writes still dual)"]
    B --> C["3. Write only new"]
    C --> D["4. Remove old data<br/>and code paths"]
```

### 1. Dual writing

New writes go to **both** the old location (customer record) and the new table. Then **backfill** the new table with existing data. Stripe ran the backfill as an offline **MapReduce** job over a snapshot of production data (from their data warehouse/Hadoop), rather than scanning the live database, to avoid load on production. The job wrote into the new table through the same code paths, so the logic stayed consistent.

### 2. Change reads

Code paths now read from the **new** table. To build confidence, they ran **both** reads and compared results using **GitHub's Scientist** library: the old path remains the source of truth while the new path runs in parallel; mismatches are logged and investigated. Once mismatches were zero, the new path became authoritative, rolled out gradually.

### 3. Change writes

Writes go **only** to the new table. Stripe considered and handled the subtle cases: everywhere the old location was written, including background jobs and rare code paths. Ruby metaprogramming helped them find every call site that wrote subscriptions on the customer object.

### 4. Remove old data

Delete the old field/data and the code that kept it in sync. Only at this point is the migration irreversible.

> [!TIP] Every step reversible until the last
> Until the old data is deleted, you can roll back reads or writes instantly. Deploy each phase independently, watch metrics, and only proceed when the comparison is clean.

## Why it works

- **No big-bang cutover:** each phase is a small, deployable, observable change.
- **Correctness is verified with real traffic** (shadow comparisons), not only tests.
- **Backfills don't hammer production** because they read from a snapshot.
- **Consistency during transition:** dual writes keep both stores in sync while history is backfilled. (Stripe noted they could tolerate brief inconsistencies for the backfill window because writes kept both up to date.)

## Lessons for your systems

1. **Expand–contract** (parallel change) for DB schemas: add the new column/table, dual write, backfill, switch reads, stop old writes, drop. Tools like Flyway/Liquibase run each step as a separate migration, deployed in separate releases.
2. **Never rename a column in one deployment** of a running service — old pods still use the old name during a rolling update.
3. **Shadow reads/comparisons** before switching: run both code paths and log differences (a feature flag can control which is authoritative).
4. **Backfill in batches** with rate limits (Spring Batch, chunked jobs) or from a replica/snapshot to protect the primary.
5. For **moving to a new datastore**, use CDC (Debezium) to keep the new store in sync instead of application dual writes when you can't touch every write path — but beware dual-write consistency gaps without an outbox.

> [!INTERVIEW]
> - *How do you migrate a large table to a new schema without downtime?* Expand–contract with dual writes, backfill, shadow reads, switch, contract.
> - *What's the danger of dual writes?* Partial failures make stores diverge; mitigate with transactions, outbox/CDC, and reconciliation jobs.
> - *How do you verify a migration?* Shadow comparisons, row counts and checksums, reconciliation reports.
