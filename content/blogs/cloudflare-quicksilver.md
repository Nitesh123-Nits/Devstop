---
tldr: Every Cloudflare edge server needs the latest configuration — DNS records, firewall rules, Workers routes, SSL settings — for millions of customers, and customers expect changes to apply worldwide within seconds. After outgrowing Kyoto Tycoon, Cloudflare built **Quicksilver**: a replicated key-value store on **LMDB**, distributing a single ordered log of changes through a **replication tree** to every machine, with reads served locally at extremely low latency.
---

## The problem

Cloudflare's edge runs in hundreds of cities. When a customer changes a DNS record or a firewall rule in the dashboard, that change must reach **every server** quickly and reliably, and every request handled at the edge reads configuration — so **reads must be local and fast**.

The previous system used **Kyoto Tycoon** (KT), an open-source key-value store, replicated from a central location. As Cloudflare grew, KT showed problems: replication issues and corruption under load, difficulty scaling writes, poor tooling for consistency, and operational pain. Cloudflare needed something designed for **one writer, global fan-out, and huge local read volume**.

## Design

```mermaid
flowchart TB
    API["Config APIs (dashboard, API)"] --> Root["Root: single ordered write log"]
    Root --> R1["Regional relay"]
    Root --> R2["Regional relay"]
    R1 --> E1["Edge server: local LMDB"]
    R1 --> E2["Edge server: local LMDB"]
    R2 --> E3["Edge server: local LMDB"]
    E1 --> P["Proxy / DNS / Workers read locally"]
```

- **Single source of ordered writes:** all changes are written centrally and assigned increasing **sequence numbers**. That gives every replica the same order of updates — a [replicated log](#/blog/linkedin-log).
- **Replication tree:** rather than every server connecting to the root, changes flow through **intermediate relays** per region down to each machine, keeping fan-out manageable and cross-ocean bandwidth efficient.
- **Local storage on LMDB:** each server stores the full dataset in **LMDB** (Lightning Memory-Mapped Database) — a memory-mapped B+tree with copy-on-write pages and MVCC. Readers don't block writers, reads are effectively memory lookups, and crashes can't corrupt committed data.
- **Batching:** writes are grouped into batches applied as single LMDB transactions, so each replica moves from one consistent state to the next.
- **Resumable replication:** a replica that falls behind or restarts asks for changes after its last applied sequence number; logs are retained long enough for catch-up, with full snapshots for new machines.
- **Consistency checking:** replicas can verify they hold the same data as others at a given sequence number, detecting corruption or missed updates.

> [!TIP] One writer, many readers, local reads
> When writes are rare relative to reads and must reach everywhere, a single ordered log plus full local replicas gives speed, simplicity and consistency — no distributed consensus on the read path.

## Results reported

Cloudflare described Quicksilver propagating changes across its global network typically within seconds, serving very high read rates per server with low latency, and eliminating the corruption and operational problems they'd had before. It became the backbone for configuration of many products, including Workers.

## Trade-offs

- **Every server stores everything:** fine for configuration-sized data (gigabytes), not for user data.
- **Central write path:** the root must be highly available; writes are serialised.
- **Eventual consistency at the edge:** different servers may briefly see different versions, bounded by replication lag.

## Lessons for your systems

1. **Config distribution** for large fleets: a versioned, ordered change log pushed to local caches beats every service polling a database.
2. **Local reads for hot config** (feature flags, routing rules, tenant settings): keep a full local copy, update from a stream (Kafka compacted topic, etcd watch, Consul KV), read in memory.
3. **Version every change** with sequence numbers so replicas can resume and verify.
4. **Apply changes atomically in batches**, so readers never see half a configuration update.
5. **Stage config rollouts** — Cloudflare's [2019 outage](#/blog/cloudflare-outage-2019) is the reminder that fast global config distribution must be paired with progressive rollout.

> [!INTERVIEW]
> - *Design a config distribution system for thousands of servers.* Ordered log, versioning, tree fan-out, local storage, catch-up, verification, staged rollout.
> - *Why LMDB?* Memory-mapped, copy-on-write MVCC B+tree; fast concurrent reads, crash-safe.
> - *How do you keep replicas consistent without consensus on reads?* Single writer with sequence numbers; replicas apply in order.
