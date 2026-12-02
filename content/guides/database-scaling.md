---
tldr: When an interviewer asks "how would you scale this database?", the strong answer is a **ladder, cheapest and safest first**: measure → fix queries and indexes → tune configuration and connection pooling → scale up → add caching → add read replicas → partition tables → archive and tier cold data → split by domain (vertical partitioning) → move specialised workloads to fit-for-purpose stores (CQRS, search, analytics) → **shard** → consider distributed SQL. Each rung has a trigger, a cost and a failure mode. This guide walks every rung with concrete MySQL/PostgreSQL and Spring details.
---

## The principle: climb only as high as you must

Every step up the ladder adds **operational cost and application complexity**. Sharding a database that needed one missing index is a classic, expensive mistake. Staff engineers justify each step with **measurements** and stop when the SLO is met with headroom.

```mermaid
flowchart TB
    S0["0. Measure: slow queries, CPU, IOPS, locks, connections"] --> S1["1. Query optimisation & indexing"]
    S1 --> S2["2. Schema & data-type fixes, denormalise hot reads"]
    S2 --> S3["3. Config tuning & connection pooling"]
    S3 --> S4["4. Vertical scaling (bigger instance, faster storage)"]
    S4 --> S5["5. Caching (app, Redis, materialised views)"]
    S5 --> S6["6. Read replicas + read/write splitting"]
    S6 --> S7["7. Table partitioning (by time/range/hash)"]
    S7 --> S8["8. Archiving & data tiering"]
    S8 --> S9["9. Vertical partitioning: split by domain/service"]
    S9 --> S10["10. Polyglot / CQRS: search, analytics, KV stores"]
    S10 --> S11["11. Horizontal sharding"]
    S11 --> S12["12. Distributed SQL / managed scale-out"]
```

## Step 0 — Measure before you change anything

Identify **which resource is the bottleneck** and **which queries consume it**.

- **Slow query logs:** MySQL `slow_query_log` + `long_query_time`; PostgreSQL `log_min_duration_statement`.
- **Query statistics:** Postgres `pg_stat_statements` (top queries by total time, calls, mean time); MySQL Performance Schema / `sys` schema. Optimise by **total time** (calls × mean), not just the slowest single query.
- **Resource metrics:** CPU, memory/buffer hit ratio, disk IOPS and latency, replication lag, connections, lock waits, deadlocks, temp files, checkpoint activity.
- **Application side:** p99 latency per endpoint, queries per request (N+1 detection), connection pool wait time (HikariCP metrics).

Typical diagnosis:
| Symptom | Likely cause |
|---|---|
| High CPU, many sequential scans | Missing indexes, bad plans |
| High IOPS, low buffer hit ratio | Working set > RAM, missing indexes, big scans |
| Connection errors / pool timeouts | Too many connections, long transactions, slow queries holding connections |
| Lock waits, deadlocks | Hot rows, long transactions, missing indexes on FK/UPDATE predicates |
| Replica lag | Heavy writes, long transactions, single-threaded apply |
| Disk growth | No retention/archiving, bloat (Postgres), large indexes |

## Step 1 — Query optimisation and indexing (biggest win, lowest cost)

**Read the plan.** `EXPLAIN (ANALYZE, BUFFERS)` in Postgres, `EXPLAIN ANALYZE` / `EXPLAIN FORMAT=TREE` in MySQL. Look for sequential/full scans on big tables, wrong row estimates, sorts spilling to disk, nested loops over large sets.

**Index for your access patterns:**
- **B-tree indexes** on columns in `WHERE`, `JOIN`, `ORDER BY` ([how B-trees work](#/concept/storage-engines)).
- **Composite indexes, in the right order:** equality columns first, then range/sort columns. `WHERE customer_id = ? AND status = ? ORDER BY created_at DESC` → index `(customer_id, status, created_at DESC)`. The **leftmost-prefix rule**: `(a, b, c)` serves queries on `a`, `a,b`, `a,b,c`, not `b` alone.
- **Covering indexes** so the query never touches the table: Postgres `INCLUDE (total, currency)`; in MySQL InnoDB, secondary indexes implicitly contain the primary key.
- **Partial/filtered indexes** for hot subsets: `CREATE INDEX … ON orders (created_at) WHERE status = 'PENDING'`.
- **Expression indexes**: `lower(email)`.
- Specialised: GIN for JSONB/arrays/full-text, BRIN for huge append-only time-ordered tables, trigram indexes for `LIKE '%x%'`.
- **Index foreign keys** used in joins and cascading deletes.

**Index costs:** every index slows writes, uses memory and disk. Remove unused/duplicate indexes (`pg_stat_user_indexes`, `sys.schema_unused_indexes`).

**Query fixes:**
- Eliminate **N+1** queries (JPA fetch joins, `@EntityGraph`, batch fetching, DTO projections).
- `SELECT` only needed columns; avoid `SELECT *` on wide tables.
- Make predicates **sargable**: `WHERE created_at >= ? AND created_at < ?` instead of `WHERE DATE(created_at) = ?`; avoid functions on indexed columns and leading-wildcard `LIKE`.
- Replace **OFFSET pagination** with keyset pagination for deep pages.
- Batch writes (`saveAll` with JDBC batching: `hibernate.jdbc.batch_size`, `rewriteBatchedStatements=true` for MySQL) and bulk updates in chunks.
- Keep **transactions short**; never do network calls inside them.
- Fix ORM pitfalls: `open-in-view=false`, avoid `EAGER` collections, watch generated SQL.

> [!TIP] Most "database scaling" is query scaling
> A single well-indexed PostgreSQL or MySQL instance on modern hardware can serve tens of thousands of simple queries per second. Exhaust query and index work before touching architecture.

## Step 2 — Schema and data modelling fixes

- **Right data types:** `BIGINT` IDs, `NUMERIC`/integer minor units for money, `TIMESTAMPTZ`, enums or small lookup tables instead of long strings; smaller rows → more rows per page → better cache efficiency.
- **Primary key choice:** sequential or time-ordered keys (BIGINT, UUIDv7/ULID) for InnoDB clustered indexes; random UUIDv4 causes page splits.
- **Selective denormalisation** for hot read paths: store `order_count` on customer (updated transactionally or via events), precomputed totals, or a read model.
- **Normalise write-heavy, duplicated data** to avoid update anomalies.
- **JSON columns** for flexible attributes, but index what you query and don't hide relational data in blobs.
- **Constraints** (unique, FK, check) protect correctness; keep them unless profiling proves they're the bottleneck.

## Step 3 — Configuration tuning and connection management

**Database configuration** (managed services cover some of this):
- Postgres: `shared_buffers` (~25% RAM), `effective_cache_size`, `work_mem` (per sort/hash — careful), `maintenance_work_mem`, autovacuum tuning for high-churn tables, `random_page_cost` for SSDs.
- MySQL: `innodb_buffer_pool_size` (~60–75% RAM on a dedicated host), `innodb_log_file_size`/redo capacity, `innodb_flush_log_at_trx_commit` (durability vs speed trade-off).

**Connections are expensive** (Postgres forks a process per connection). Symptoms of too many: memory pressure, context switching, worse throughput.
- **Right-size HikariCP:** a small pool per instance (often 10–20); total connections across all pods must fit the DB. A useful starting formula for the *database's* optimal active connections is roughly `cores × 2 + effective spindles`; beyond that, queueing in the pool is better than thrashing in the DB.
- **Connection poolers/proxies:** PgBouncer (transaction pooling), RDS Proxy, ProxySQL — essential once you have many pods or serverless functions.
- Set `connectionTimeout`, `maxLifetime` below DB/network idle timeouts, statement timeouts.

## Step 4 — Vertical scaling

Move to a bigger instance (more CPU, RAM to fit the working set, faster NVMe/provisioned IOPS storage). It's fast, requires no code changes, and modern instances are huge (hundreds of vCPUs, terabytes of RAM).

**Limits:** cost grows faster than linearly at the top end, there's a ceiling, it's still a single point of failure (pair with Multi-AZ standby), and failover/upgrade windows get longer with size.

**Interview framing:** "Scale up first while it's cheap and simple; it buys time for the harder steps."

## Step 5 — Caching to remove read load

- **Application/in-process cache** (Caffeine) for reference data and very hot keys.
- **Distributed cache** (Redis/Memcached) for entities, computed results and sessions — cache-aside with delete-on-write, TTL with jitter, stampede protection ([caching primer](#/concept/caching), [Facebook memcache](#/paper/memcache-fb)).
- **HTTP/CDN caching** for public GET responses.
- **Materialised views / summary tables** for expensive aggregates, refreshed incrementally or periodically.
- **Invalidate from CDC** (Debezium → Kafka) so no code path forgets.

Caching can cut database reads by 80–99% for read-heavy workloads. It doesn't help write throughput.

## Step 6 — Read replicas and read/write splitting

Add asynchronous replicas and route reads to them:

```mermaid
flowchart LR
    App["Spring services"] -->|"writes + read-after-write"| P[("Primary")]
    App -->|"read-only queries"| R1[("Replica 1")]
    App -->|"reports, analytics"| R2[("Replica 2")]
    P -->|"async replication"| R1
    P -->|"async replication"| R2
```

- Spring: `AbstractRoutingDataSource` routing `@Transactional(readOnly = true)` to replicas (or use AWS Aurora reader endpoints / MySQL Connector routing).
- **Replication lag** breaks read-your-writes: route a user's reads to the primary for a few seconds after they write, or wait for the replica to reach the write's GTID/LSN ([consistency models](#/concept/replication-consistency)).
- Dedicate replicas for heavy reporting so analytics can't hurt OLTP latency.
- Replicas **don't scale writes** and add failover considerations.

## Step 7 — Table partitioning (within one database)

Split a huge table into smaller physical partitions while keeping one logical table.

- **Range partitioning by time** (most common): `orders` partitioned monthly. Queries with a date predicate touch only relevant partitions (**partition pruning**); old partitions can be **dropped or detached instantly** instead of slow `DELETE`s; indexes per partition stay small.
- **List partitioning** (by region/tenant group), **hash partitioning** (spread writes evenly).
- Postgres declarative partitioning (`PARTITION BY RANGE (created_at)`, automate with `pg_partman`); MySQL `PARTITION BY RANGE`.

Watch out: queries **without** the partition key scan every partition; unique constraints must include the partition key; too many partitions add planning overhead.

## Step 8 — Archiving and data tiering

Most rows are rarely read after a few months. Keep the hot set small:
- Move old data to **archive tables**, a separate cheaper database, or **object storage** (Parquet on S3) queried via Athena/Trino/BigQuery when needed.
- **TTL policies** for logs, events, sessions.
- Retention aligned with legal/compliance needs.

A smaller working set means better cache hit ratios, faster indexes, faster backups and faster failovers.

## Step 9 — Vertical partitioning: split by domain

Move groups of tables that belong to different domains into **separate databases** (often aligned with microservice boundaries): orders DB, catalog DB, payments DB, users DB.

- Each database gets its own resources and scaling path; failures and load are isolated.
- Requires removing **cross-domain joins and transactions** first (use APIs, events, or denormalised copies) — this refactor is the real work.
- [Figma](#/blog/figma-sharding) did exactly this before sharding: grouping tables by domain onto separate Postgres instances bought significant headroom.

## Step 10 — Polyglot persistence and CQRS

Offload workloads the relational database handles poorly:

| Workload | Better fit |
|---|---|
| Full-text search, faceting, fuzzy matching | Elasticsearch/OpenSearch |
| Analytics, large aggregations | Columnar warehouse (BigQuery, Redshift, Snowflake, ClickHouse) — see [Dremel](#/paper/dremel) |
| High-volume key-value lookups, sessions | Redis, DynamoDB |
| Time series / metrics | TimescaleDB, Prometheus, ClickHouse |
| Massive write-heavy event data | Cassandra/ScyllaDB ([Discord](#/blog/discord-trillions)) |
| Relationships/graph traversal | Graph DB or a specialised store ([TAO](#/blog/meta-tao)) |

**CQRS:** keep the transactional database as the source of truth for writes; build **read models** (search index, denormalised views, caches) from its change stream (CDC/outbox → Kafka → projectors). Reads scale independently; accept eventual consistency on those read paths.

## Step 11 — Horizontal sharding

When **write throughput, data size or working set** exceed what one primary can handle (even after all the above), split rows across many databases.

Key decisions ([sharding primer](#/concept/sharding)):
1. **Shard key:** high cardinality, even load, present in most queries, aligned with transactions — `tenant_id`, `user_id`, `order_id`.
2. **Scheme:** hash (even distribution), range (range scans, hot-spot risk), directory/lookup (flexible placement for uneven tenants — [Shopify pods](#/blog/shopify-pods)).
3. **Logical shards ≫ physical nodes** (e.g. 4,096 logical shards on 16 hosts) so rebalancing moves whole shards ([Uber Schemaless](#/blog/uber-schemaless)).
4. **Routing layer:** app-level shard router, Vitess for MySQL ([Slack](#/blog/slack-vitess)), Citus for Postgres, Apache ShardingSphere.
5. **Global IDs:** Snowflake/UUIDv7/ULID or IDs embedding the shard.
6. **Cross-shard concerns:** queries (scatter-gather sparingly), transactions (sagas, or keep them within a shard), unique constraints (global lookup tables), analytics (separate pipeline).
7. **Resharding plan:** online copy + CDC catch-up + cutover; test it before you need it.
8. **De-risk:** logical sharding first, then physical ([Figma's approach](#/blog/figma-sharding)).

## Step 12 — Distributed SQL and managed scale-out

Instead of building sharding yourself, use databases that shard and replicate automatically while offering SQL and transactions: **Google Spanner** ([paper](#/paper/spanner)), **CockroachDB**, **YugabyteDB**, **TiDB**, **Aurora** (scale reads, storage auto-grows — [paper](#/paper/aurora)), **Aurora DSQL**, **PlanetScale (Vitess)**, **Citus**. Or a NoSQL store like **DynamoDB** when access patterns are key-based ([DynamoDB paper](#/paper/dynamodb-2022)).

Trade-offs: higher per-write latency (consensus), different performance characteristics (hot ranges, contention), migration effort, cost, and the need to design schemas around distribution (co-location, avoiding hot keys).

## Reliability alongside scale

Scaling isn't just throughput:
- **High availability:** Multi-AZ synchronous standby / managed failover; test failovers.
- **Backups and PITR** tested by actual restores; RPO/RTO defined.
- **Write durability settings** consciously chosen (sync replication for critical data).
- **Online schema changes** without locking ([versioning playbook](#/guide/api-versioning)).
- **Capacity planning:** growth projections for data, QPS and connections; alerts at 60–70% of limits.

## The interview answer, condensed

> "First I'd **measure** — slow query logs and pg_stat_statements to find the queries that consume most time, plus CPU, IOPS, connections and lock waits. Then the cheap wins: **fix queries and add the right composite and covering indexes**, remove N+1s, use keyset pagination, keep transactions short. Next **tune the DB and connection pooling** (PgBouncer/RDS Proxy, smaller Hikari pools). If still constrained, **scale vertically**. For read-heavy load, add **caching** (Redis, cache-aside, CDC invalidation) and **read replicas** with read-your-writes routing. For big tables, **partition by time** and **archive** cold data. Then split by **domain** into separate databases and offload search/analytics via **CQRS**. Only when a single primary can't handle writes or data size do I **shard** — choosing a shard key aligned with queries, using many logical shards, a routing layer, and an online resharding plan — or adopt a **distributed SQL** database. At every step I'd keep HA, backups and SLOs in view."

> [!INTERVIEW]
> - *How would you scale a database step by step?* Measure → queries/indexes → schema → config/pooling → scale up → cache → replicas → partitioning → archiving → vertical split → CQRS/polyglot → sharding → distributed SQL.
> - *How do you choose a composite index's column order?* Equality predicates first, then range and sort columns; leftmost-prefix rule; consider covering columns.
> - *Read replica returns stale data after a write — fix?* Read-your-writes routing to primary for a window, or wait for replica position (GTID/LSN), or session stickiness.
> - *Partitioning vs sharding?* Partitioning splits a table within one database server; sharding spreads data across servers with independent resources.
> - *When would you shard?* When write throughput/data size exceeds one primary after optimisation, scale-up, caching and vertical splitting; explain shard-key choice and cross-shard trade-offs.
> - *Why too many DB connections hurt?* Per-connection memory/process overhead and contention; use poolers and small pools.

## Key takeaways

1. Measure first; optimise the queries that consume the most total time.
2. Indexes, query fixes and pooling solve most scaling problems cheaply.
3. Scale reads with caches and replicas; mind replication lag.
4. Partition and archive to keep the working set small.
5. Split by domain before sharding by key — and shard only with a clear shard key and resharding plan.
