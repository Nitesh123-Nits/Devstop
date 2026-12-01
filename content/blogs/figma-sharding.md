---
tldr: Figma's database stack grew roughly 100x from 2020, all on a single large Postgres (RDS) instance. They first bought time with **vertical partitioning** — moving groups of related tables onto their own databases. When the largest tables still outgrew single machines, they built **horizontal sharding** in-house on top of RDS Postgres: **colos** (groups of tables sharing a shard key), a query-routing proxy (**DBProxy**) with a query parser and logical planner, and **logical sharding before physical sharding** to de-risk the rollout.
---

## Phase 1: vertical partitioning

Figma's metadata (files, teams, comments, permissions) lived in one RDS Postgres database. With growth, CPU and IOPS limits loomed and the largest instance size was no longer enough. Their first move (described in 2023's *The growing pains of database architecture*) was **vertical partitioning**:

- Group related tables into **domains** (e.g. "Figma files", "Organizations") and move each group onto its own Postgres database.
- They used logical replication to copy tables to the new database, then performed a carefully choreographed cutover with very short write pauses (they reported cutovers with a few seconds of partial availability impact).
- To make this possible, they first removed cross-domain **joins and transactions** in application code, and built tooling to detect queries that would break.

This bought significant headroom — but some individual tables were heading toward terabytes and billions of rows, with Postgres **vacuum** and write throughput limits that no single machine could solve.

## Phase 2: horizontal sharding

Figma evaluated managed distributed databases (CockroachDB, TiDB, Spanner, Vitess-like options) and NoSQL. They chose to **build sharding on top of their existing RDS Postgres**, because it preserved their operational expertise, schema and tooling, avoided a risky migration to an unfamiliar database, and allowed incremental rollout.

```mermaid
flowchart LR
    App["Application"] --> DBP["DBProxy<br/>(Go service)<br/>query parser + logical planner"]
    DBP -->|"single-shard query"| S1[("Physical shard 1<br/>Postgres")]
    DBP --> S2[("Physical shard 2")]
    DBP -->|"scatter-gather (limited)"| S3[("Physical shard N")]
```

Key concepts:

- **Colos (colocations):** groups of tables that share the **same sharding key** (e.g. `file_id`, `org_id` or `user_id`) and therefore the same physical layout. Joins and transactions **within a colo, on the same shard key**, keep working. Figma picked a handful of shard keys covering most tables, rather than one key for everything.
- **Hash-based sharding** on the shard key, to spread load evenly (at the cost of efficient range scans across shards).
- **DBProxy:** a Go service between the application and PgBouncer/Postgres. It parses SQL into an AST, uses a **logical planner** to determine which shard(s) a query targets based on the shard key, and routes it. Queries without a shard key become **scatter-gather** (sent to all shards and merged) — supported but limited, because they don't scale.
- **Supported query subset:** they analysed production queries to determine which SQL features to support (single-shard joins, aggregates within shards), and rejected unsupported patterns early in development.

## Logical before physical sharding

The most clever de-risking step: separate the **logical** change from the **physical** one.

1. **Logical sharding:** create **views** on the existing unsharded database that represent each logical shard (e.g. `WHERE hash(shard_key) BETWEEN x AND y`). Route application reads and writes through DBProxy to these views as if they were separate shards — on the same physical database. If something breaks, roll back with a feature flag in seconds.
2. **Physical sharding:** once the application behaves correctly against logical shards, move data onto separate physical databases with a failover operation — a much smaller, well-understood step.

> [!TIP] Separate "does my app work sharded?" from "can I move the data?"
> Proving query routing with views on one database turned the riskiest part of sharding into a reversible config change.

## Results reported

Figma rolled out horizontal sharding incrementally starting in 2023, first for simple tables, and continued expanding. They highlighted that the incremental approach let them shard tables without major outages, and that building on Postgres preserved years of operational knowledge — while acknowledging the significant engineering effort and the restrictions sharding imposes on developers (shard keys required in queries, limited cross-shard transactions).

## Lessons for your systems

1. **Scale vertically, then vertically partition, then shard** — in that order; each step is cheaper than the next.
2. **Remove cross-domain joins and transactions early** in a monolith's data access; it keeps future partitioning possible.
3. **Choose a few shard keys** aligned with access patterns (tenant/org, document) and co-locate related tables.
4. **Put routing in a proxy or data-access layer** — in Java, a routing `DataSource` or libraries like Apache ShardingSphere; for Postgres, Citus offers similar colocation concepts.
5. **De-risk with logical sharding and feature flags** before moving data.
6. **Watch Postgres-specific limits**: vacuum, transaction ID wraparound and replication lag on very large tables.

> [!INTERVIEW]
> - *Vertical vs horizontal partitioning?* Split by tables/domains vs split rows of a table across shards.
> - *How do you choose a shard key?* High cardinality, even distribution, present in most queries, aligned with transaction boundaries.
> - *What breaks when you shard?* Cross-shard joins, transactions, unique constraints, global ordering, aggregates — plan for each.
