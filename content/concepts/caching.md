---
tldr: Caching trades freshness for speed and cost. The patterns — **cache-aside**, **read-through**, **write-through**, **write-behind**, **refresh-ahead** — differ in who populates and updates the cache. The hard problems are **invalidation**, **stampedes**, **hot keys**, **cold starts** and **consistency across layers**. Delete on write, protect fills with leases or single-flight, and drive invalidation from the source of truth.
---

## Where caches live

Browser/CDN → API gateway → **in-process cache** (Caffeine) → **distributed cache** (Redis/Memcached) → database buffer pool. Each layer cuts latency and load; each adds a place for stale data.

## The patterns

| Pattern | Read path | Write path | Use when |
|---|---|---|---|
| **Cache-aside (look-aside)** | App reads cache; on miss reads DB and fills cache | App writes DB, then **deletes** cache key | Default; app controls everything |
| **Read-through** | Cache library loads from DB on miss | — | Caching layer owns loading (Caffeine `LoadingCache`) |
| **Write-through** | — | Write goes to cache and DB synchronously | Read-after-write consistency for cached data |
| **Write-behind (write-back)** | — | Write to cache, flush to DB asynchronously | High write rates, can tolerate loss risk |
| **Refresh-ahead** | Proactively refresh popular keys before TTL expiry | — | Hot keys with predictable access |

```mermaid
sequenceDiagram
    participant App
    participant Cache
    participant DB
    App->>Cache: GET user:42
    Cache-->>App: miss
    App->>DB: SELECT …
    App->>Cache: SET user:42 (TTL)
    Note over App: Later, on update:
    App->>DB: UPDATE user 42
    App->>Cache: DEL user:42
```

## Why delete, not update, on write

Two concurrent writers updating DB then cache can interleave so the cache ends with the **older** value forever. Deleting is idempotent: the next reader reloads the current value. Even delete has a race (a slow reader can set a stale value after the delete) — fixed by **leases** ([Facebook memcache](#/paper/memcache-fb)), short TTLs, or versioned values.

## The classic failure modes

**Cache stampede (thundering herd / dogpile).** A hot key expires; thousands of requests miss at once and hit the DB. Fixes:
- **Single-flight / request coalescing:** one loader per key, others wait ([Discord](#/blog/discord-trillions)).
- **Leases or locks** on refill (`SET key:lock NX PX 5000`).
- **Stale-while-revalidate:** serve the old value while one request refreshes.
- **Jittered TTLs** so keys don't expire together.

**Hot keys.** One key overloads one Redis shard. Replicate it (read from replicas), add a local near-cache with a short TTL, or split it (`key#1..N`).

**Cold cache.** After a deploy, flush or failover, the DB suddenly sees full traffic — a classic [metastable](#/paper/metastable) trigger. Warm caches gradually, rate-limit fills, know your cold-cache capacity.

**Penetration.** Requests for keys that don't exist always miss. Cache negative results briefly, or use a Bloom filter.

**Inconsistency across layers.** A local cache on 50 pods plus Redis: invalidate local caches via pub/sub, or keep local TTLs very short.

> [!TIP] Invalidate from the source of truth
> Invalidation in application code is easy to forget in one code path. Tail the database's change log (Debezium CDC → Kafka → invalidator) so every write invalidates, as Facebook did with mcsqueal.

## TTL strategy

- TTLs bound staleness even when invalidation fails — always set one.
- Choose by data: config (minutes), user profile (minutes + invalidation), product catalog (hours + invalidation), session (sliding).
- Add jitter (±10–20%).

## In your stack

- **Spring Cache** (`@Cacheable`, `@CacheEvict`) over Caffeine (local) and Redis (distributed); `@Cacheable(sync = true)` gives per-key single-flight locally.
- **Two-level caching:** Caffeine near-cache + Redis, invalidated with Redis pub/sub.
- **Serialization:** JSON or Protobuf with versioned keys (`user:v2:42`) so deploys don't read incompatible formats.
- **Measure** hit ratio, eviction rate, latency, and DB load with and without cache.

> [!INTERVIEW]
> - *Cache-aside vs write-through?* Who fills and when; consistency vs write latency.
> - *How do you prevent a cache stampede?* Single-flight, leases, stale-while-revalidate, jittered TTLs.
> - *How do you keep cache and DB consistent?* Delete on write, TTLs, CDC-driven invalidation, versioning; accept bounded staleness.
> - *How would you cache a celebrity's profile?* Hot-key replication, local near-cache, request coalescing.

## Key takeaways

1. Cache-aside with delete-on-write is the sane default.
2. Always set TTLs, with jitter.
3. Protect refills against stampedes.
4. Plan for hot keys and cold starts.
5. Drive invalidation from the database log when correctness matters.
