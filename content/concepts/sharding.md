---
tldr: Sharding splits data across machines so no single node holds or serves everything. The decisions that matter: **when** to shard (later than you think), the **shard key** (cardinality, evenness, query alignment), the **scheme** (hash, range, directory), and how you handle **resharding, hot spots, cross-shard queries and transactions**.
---

## Before you shard

Sharding is a one-way door that adds complexity to every query. Exhaust cheaper options first:

1. **Vertical scaling** — bigger instance, faster disks.
2. **Read replicas** for read-heavy workloads.
3. **Caching** (see [caching patterns](#/concept/caching)).
4. **Archiving/partitioning** old data (MySQL/Postgres native table partitioning).
5. **Vertical partitioning** — move groups of tables (domains) to separate databases, as [Figma](#/blog/figma-sharding) did first.

Shard when a single node's **write throughput, storage or working set** can't keep up.

## Choosing a shard key

A good shard key:
- has **high cardinality** (many distinct values),
- spreads **load evenly** (not just data),
- appears in **most queries**, so they hit one shard,
- aligns with **transaction boundaries** (things updated together share a key).

Typical choices: `tenant_id` / `org_id` for SaaS, `user_id` for consumer apps, `channel_id` for chat, `order_id` for commerce.

## Schemes

| Scheme | How | Good for | Watch out |
|---|---|---|---|
| **Hash** | `hash(key)` → shard | Even distribution | Range scans span all shards |
| **Range** | Key ranges → shards (A–F, G–M…) | Range queries, time series | Hot spots on sequential keys (latest timestamps) |
| **Directory / lookup** | A table maps key → shard | Uneven tenants, moving individual tenants | Lookup service is critical path |
| **Geo / entity-group** | Region or entity → shard | Data residency, locality | Cross-region queries |

[Shopify's pods](#/blog/shopify-pods) use a directory (shop → pod) because tenants vary hugely in size; [Slack](#/blog/slack-vitess) moved from workspace-sharding to per-table keys like channel ID.

```mermaid
flowchart LR
    App --> R["Router / proxy<br/>(Vitess, app-level, Citus)"]
    R -->|"shard_key = 42"| S1[("Shard 1")]
    R --> S2[("Shard 2")]
    R --> S3[("Shard 3")]
    Dir[("Shard map")] -.-> R
```

## The hard parts

**Hot spots.** A celebrity user, a giant tenant, or "today's" time range. Mitigate with key salting (`key#bucket`), splitting hot tenants onto dedicated shards, caching, and request coalescing.

**Resharding.** Use **many logical shards** mapped onto fewer physical nodes, so growth moves whole logical shards. Move data online with copy + change capture + cutover (Vitess VReplication, [Ghostferry](#/blog/shopify-pods), logical replication).

**Cross-shard queries.** Scatter-gather to all shards is fine for rare admin queries, terrible on hot paths. Denormalise, keep secondary indexes (global or local), or feed a separate analytics store.

**Cross-shard transactions.** Avoid them by choosing keys around aggregates. Otherwise use [sagas/outbox](#/concept/transactions-sagas) or a distributed SQL database with 2PC ([Spanner](#/paper/spanner), CockroachDB).

**Global uniqueness and IDs.** Auto-increment doesn't work across shards; use Snowflake-style IDs, UUIDv7/ULID, or IDs that embed the shard ID (Pinterest-style).

> [!TIP] Logical first, physical later
> [Figma](#/blog/figma-sharding) proved their app worked "sharded" using views on one database before moving any data. Decouple "is my code shard-safe?" from "can I move the bytes?".

> [!INTERVIEW]
> - *How do you pick a shard key for a multi-tenant SaaS?* Tenant ID with a directory for large tenants; discuss hot tenants and cross-tenant analytics.
> - *Hash vs range sharding?* Even load vs efficient range scans; hot spots with sequential keys.
> - *How do you reshard without downtime?* Logical shards, online copy + CDC catch-up, routing switch, verification.
> - *What breaks after sharding?* Joins, transactions, unique constraints, auto-increment IDs, global ordering, aggregates.

## Key takeaways

1. Shard late; exhaust replicas, caching and vertical partitioning first.
2. The shard key should match your queries and transaction boundaries.
3. Many logical shards make resharding manageable.
4. Plan explicitly for hot spots, cross-shard queries and IDs.
5. A routing layer decouples applications from physical layout.
