---
tldr: Shopify serves over a million merchants from a multi-tenant platform where any single shop can have a massive flash sale. They split the platform into **pods**: isolated slices with their own MySQL, Redis and Memcached, each hosting a subset of shops. A shop lives entirely in one pod, a routing layer (**Sorting Hat**) sends requests to the right pod, and pods can fail over between data centres independently. It's multi-tenant sharding with **blast-radius isolation** as the main goal.
---

## The problem

Shopify's early architecture had one large MySQL database. As merchants grew, they first **sharded** the database by shop. But shared resources remained: Redis, Memcached and other datastores were still global. One merchant's flash sale (think limited-edition sneakers or a celebrity product launch) could saturate a shared resource and degrade **every** shop.

Shopify wanted:
- **Isolation:** one shop's traffic spike shouldn't affect others.
- **Horizontal scaling** by adding capacity in independent units.
- **Data-centre resilience:** move parts of the platform between regions without a big-bang failover.

## Pods

A **pod** is a fully isolated set of datastores — its own MySQL shard, Redis, Memcached and other stateful components — hosting a subset of shops. Every shop's data lives in exactly **one** pod.

```mermaid
flowchart TB
    Req["Request: shop-a.myshopify.com"] --> SH["Sorting Hat<br/>(routing at the load balancer)"]
    SH -->|"shop-a → pod 12"| P12
    SH -->|"shop-b → pod 3"| P3
    subgraph P12["Pod 12"]
      M12[("MySQL")] --- R12[("Redis")] --- C12[("Memcached")]
    end
    subgraph P3["Pod 3"]
      M3[("MySQL")] --- R3[("Redis")] --- C3[("Memcached")]
    end
    W["Shared stateless app workers"] -.-> P12
    W -.-> P3
```

- **Stateless application workers** (Rails) are shared, but every request is scoped to one shop and therefore to one pod.
- **Sorting Hat** — a routing layer running at the load balancer (with Lua on nginx/OpenResty) — looks up the shop's pod and routes the request accordingly.
- Each pod has a **primary data centre** and a replica in another; pods can be failed over **one at a time** with a tool (Pod Mover / a failover script), rather than flipping the whole platform.

> [!TIP] Shared nothing, per tenant group
> Pods turn "one big shared system" into many small systems with the same code. Failure, load and maintenance are contained within one pod.

## Moving shops between pods

Balancing load means moving shops from busy pods to quieter ones. Shopify built tooling (**Ghostferry**, open-sourced) to copy a shop's data between MySQL instances **online** — copying rows and tailing the binlog to catch up — then performing a short cutover where writes are paused, the routing table updated, and traffic resumes on the new pod.

## Results reported

Pods let Shopify handle huge flash sales and events like Black Friday/Cyber Monday with contained impact, add capacity in predictable units, and perform data-centre evacuations pod by pod. The design also made capacity planning concrete: if a pod handles N shops at peak, you know how many pods you need.

## Trade-offs

- **Cross-shop queries** (platform-wide analytics, global search) can't run against one database; they need separate pipelines (data warehouse, event streams).
- **Global data** (e.g. shared configuration, accounts spanning shops) needs a separate, carefully scaled tier.
- **Rebalancing** requires robust data-movement tooling.
- A single huge merchant can still outgrow a pod; they may need dedicated pods.

## Lessons for your systems

1. **Cell-based architecture:** AWS, Slack and others use "cells" — the same idea. Bound the blast radius by routing each tenant to one cell.
2. **Shard by the tenant key** (shop, account, org) so every request is single-shard.
3. **Routing table + online movement tool** beats hash-based placement when tenants vary wildly in size.
4. **Noisy neighbour protection** in your own SaaS: per-tenant rate limits, separate thread pools/queues for big tenants, or dedicated cells.
5. Design **analytics** as a separate path (CDC → Kafka → warehouse) from the start.

> [!INTERVIEW]
> - *Design a multi-tenant SaaS for tenants of very different sizes.* Tenant → cell routing table, isolated datastores per cell, online tenant migration, separate analytics path.
> - *What's a cell-based architecture?* Independent replicas of the full stack, each serving a subset of customers, to limit blast radius.
> - *How do you move a tenant's data online?* Copy + binlog/CDC catch-up + brief write freeze + routing switch.
