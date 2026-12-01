---
tldr: Slack's original MySQL setup sharded data by **workspace**: every team's data lived on one shard. That broke down as huge enterprise customers (and Enterprise Grid, spanning many workspaces) created hot shards and cross-shard queries. Slack migrated to **Vitess**, a MySQL sharding and orchestration system from YouTube, letting each table pick its own sharding key (e.g. channel ID) and handling routing, resharding and failover. By 2020 nearly all of Slack's MySQL traffic ran through Vitess.
---

## The problem

From the start, Slack stored data in MySQL, sharded by **workspace (team) ID**. All of a workspace's messages, channels and users were on one shard. Simple and effective for small teams:

- Every query included the team ID, so routing was trivial.
- Related data was co-located; joins worked within a shard.

But as Slack grew:

- **Large customers** with tens or hundreds of thousands of users concentrated huge load on single shards. A shard could only scale vertically.
- **Enterprise Grid** and **Slack Connect** (shared channels between organisations) meant data no longer belonged neatly to one workspace — queries spanned shards.
- **Hot spots and imbalance:** some shards were busy, others idle, and moving a big workspace was hard.
- Operating thousands of MySQL hosts with custom tooling was increasingly expensive.

## Why Vitess

**Vitess** (built at YouTube, a CNCF graduated project) sits between applications and MySQL:

```mermaid
flowchart LR
    App["Slack application"] -->|"MySQL protocol"| VTG["VTGate<br/>query router"]
    VTG --> T1["VTTablet + MySQL<br/>shard -80"]
    VTG --> T2["VTTablet + MySQL<br/>shard 80-"]
    Topo[("Topology service<br/>(etcd/ZooKeeper/Consul)")] -.-> VTG
    Topo -.-> T1
```

- **VTGate** is a stateless proxy that speaks the MySQL protocol, parses queries and routes them to the right shard(s) — scatter-gathering when needed.
- **VTTablet** runs alongside each MySQL instance, managing connections, query safety and replication.
- A **topology service** stores shard and schema metadata.
- **VSchema** defines per table how to shard — using a **Vindex** (sharding function) on a chosen column.
- **Resharding** splits or merges shards online, with data copied and kept in sync by VReplication, then traffic switched.

The crucial gain: Slack could **choose a different sharding key per table**. Messages could be sharded by **channel ID** instead of workspace, spreading huge workspaces across many shards, while other tables used other keys.

> [!TIP] The sharding key is a product decision
> Workspace-sharding matched Slack's early product. When the product changed (shared channels, giant enterprises), the sharding key had to change too. A layer that makes resharding routine is worth a lot.

## The migration

Slack migrated **table by table**, over about three years:

1. Introduce Vitess in front of existing shards in a compatible "passthrough" configuration.
2. For each table, define its new sharding scheme and migrate data using **dual writes** and backfills (and later Vitess's own tooling), comparing results.
3. Gradually shift reads and writes, with the ability to roll back.

Along the way they contributed improvements upstream to Vitess (performance, query support, tooling).

## Results reported

By late 2020, Slack reported that **99%** of its MySQL query load ran through Vitess, serving millions of queries per second at peak, and that Vitess handled huge traffic surges (e.g. during the early-2020 shift to remote work) by adding capacity and resharding rather than emergency re-architecture.

## Lessons for your systems

1. **Shard by the entity that bounds most queries** — but expect that to change as the product evolves.
2. **A proxy/routing layer** (Vitess, ProxySQL, Citus for Postgres, application-level shard routing) decouples applications from physical topology.
3. **Per-table sharding keys** avoid "one key fits all" hot spots.
4. **Migrate incrementally** with dual writes, verification and rollback — table by table.
5. Before sharding, exhaust simpler options: read replicas, caching, partitioned tables, archiving old data.

> [!INTERVIEW]
> - *How would you shard a chat application's messages?* By channel (with time bucketing), not by organisation, to avoid giant-tenant hot spots; discuss cross-shard queries.
> - *What does Vitess add over plain MySQL replication?* Query routing, resharding, connection pooling, failover orchestration.
> - *What problems does resharding introduce?* Data movement, consistency during cutover, changed query routing.
