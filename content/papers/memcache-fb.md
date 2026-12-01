---
tldr: Facebook turned the simple open-source memcached into a distributed cache serving **billions of requests per second** across clusters and regions. The paper's lessons are about the hard parts of caching at scale: **leases** to stop stale sets and thundering herds, **mcrouter** and client-side batching to cut latency, **regional pools** and replicated pools, **invalidations driven from the MySQL commit log (mcsqueal)**, and **remote markers** to limit stale reads across regions.
---

## Why this paper exists

Facebook's read load was enormous and dominated by **look-aside caching**: web servers read from memcache; on a miss they read MySQL and **set** the value; on a write they update MySQL and **delete** the cache key (deleting is idempotent, setting is not). That simple pattern, at Facebook's scale, created a series of problems the paper works through layer by layer: a single cluster, a region with many clusters, and multiple regions.

```mermaid
flowchart LR
    W["Web server"] -->|"1. get k"| MC[("memcache")]
    MC -->|"miss"| W
    W -->|"2. SELECT"| DB[("MySQL")]
    W -->|"3. set k (with lease)"| MC
    W2["Web server (write)"] -->|"UPDATE"| DB
    DB -->|"commit log → mcsqueal"| INV["delete k in all clusters"]
    INV --> MC
```

## In a cluster: latency and load

**Reducing latency**
- A page can need **hundreds of keys**. Clients build a **DAG of data dependencies** and fetch as many keys as possible **in parallel and batched**.
- Get requests use **UDP** (cheap, connectionless; a dropped packet is treated as a miss), while sets/deletes use TCP via **mcrouter**, a proxy that routes, batches and pools connections.
- **Sliding-window flow control** on clients prevents **incast congestion** — too many responses arriving at once and overflowing switch buffers.

**Reducing load: leases**
Two problems hit look-aside caching:
1. **Stale sets:** a slow reader fetches an old value from the DB, a writer deletes the key, then the slow reader sets the old value — the cache is stale indefinitely.
2. **Thundering herds:** a popular key is deleted and thousands of web servers miss simultaneously and all hit the database.

Memcache issues a **lease** (a 64-bit token) on a miss. Only the holder of a valid lease can set the key; a delete **invalidates** outstanding leases, so a stale set is rejected. To stop herds, memcache issues **at most one lease per key every ~10 seconds**; other clients that miss are told to **wait and retry** shortly — by which time the lease holder has filled the cache. The paper reports this reduced peak database query rates for hot keys dramatically (e.g. from 17K/s to 1.3K/s in one measurement).

> [!TIP] The two classic cache bugs have one fix
> Stale sets and stampedes both come from uncoordinated cache fills. A lease (a token granting the right to fill) solves both.

**Other techniques**
- **Memcache pools:** separate pools for keys with different access patterns and miss costs (e.g. a small pool for frequently accessed, cheap-to-recompute keys) so they don't evict each other.
- **Replication within pools** for very hot keys, rather than further partitioning.
- **Gutter pool:** when a memcache server fails, clients send its traffic to a small pool of idle "gutter" servers with short TTLs instead of rehashing onto other live servers — preventing cascading overload.

## In a region: many clusters

- Each **frontend cluster** has its own memcache servers; the **storage cluster** (MySQL) is shared in the region.
- **Invalidations come from the database**: a daemon called **mcsqueal** tails the MySQL commit log, extracts delete statements, batches them, and broadcasts them via mcrouter to every frontend cluster. This makes invalidations reliable (replayable from the log) and efficient.
- **Regional pools** share rarely accessed or large items across clusters to save memory.
- **Cold cluster warmup:** a new cluster reads from a warm cluster's memcache on misses (with a short hold-off on deletes to avoid races) instead of hammering MySQL.

## Across regions: consistency

- One **master region** holds the writable MySQL; other regions have **read replicas** via MySQL replication. Each region's mcsqueal invalidates its own caches as replication applies changes — so caches aren't invalidated before the replica has the new data.
- **Writes from non-master regions** go to the master DB. To avoid a user reading their own stale data from a lagging local replica, the client sets a **remote marker** key in the local region before writing; reads that see the marker are sent to the **master region** until replication catches up and the marker is deleted.
- The paper is explicit that the system favours performance and availability: it offers **best-effort eventual consistency** and targets read-your-writes for the writer.

## What it changed

- Became the classic reference on **cache consistency** in industry: leases, delete-not-set, commit-log invalidation and stampede protection are now standard.
- **mcrouter** was open-sourced; ideas fed into [TAO](#/blog/meta-tao), Facebook's graph cache.
- Twitter (Twemproxy), Pinterest and many others built similar proxy and invalidation layers.

## In your stack

- **Delete on write, don't set** — deletes are idempotent; concurrent sets race.
- **Stampede protection:** Redis `SET key value NX PX` as a lease/lock for refilling, or Caffeine/Guava loading caches that coalesce concurrent loads (`refreshAfterWrite`, single-flight).
- **Invalidate from the database log** with **Debezium CDC → Kafka → cache invalidator**, so invalidation can't be skipped by a code path that forgets.
- **Read-your-writes across replicas:** route a user's reads to the primary for a short window after their write (a "remote marker" in session or Redis).
- **Gutter idea:** when a cache node fails, don't let all its keys hit the DB at once — circuit-break, use short TTL fallbacks.

> [!INTERVIEW]
> - *What are stale sets and thundering herds, and how do leases fix them?* Explain token-gated fills and rate-limited lease issuance.
> - *Why delete instead of update cache on writes?* Idempotent; avoids races between concurrent writers.
> - *How do you keep caches consistent across regions?* Invalidate from replication/commit log per region; remote markers for read-your-writes.

## Key takeaways

1. Look-aside caching is simple until scale exposes races and herds.
2. Leases solve both stale sets and stampedes.
3. Drive invalidation from the database commit log.
4. Isolate failures (gutter pools) and workloads (separate pools).
5. Be explicit about consistency: best-effort eventual, with read-your-writes where users notice.
