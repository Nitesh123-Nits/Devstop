---
tldr: Facebook's social graph — users, posts, comments, likes, friendships — is read billions of times per second. Instead of memcache in front of MySQL with application-managed invalidation, Facebook built **TAO**: a geographically distributed, read-optimised graph store with a simple **objects and associations** API, a two-tier cache (followers and leaders) over sharded MySQL, and **eventual consistency** across regions with read-after-write for the writer. It traded generality for extreme read efficiency.
---

## The problem

Facebook originally served the social graph with **MySQL** for storage and **memcache** as a look-aside cache. Application code (PHP) read from memcache, fell back to MySQL on a miss, and invalidated or updated cache entries on writes.

At Facebook's scale this had problems:

- **Inefficient edge lists:** a list like "all comments on this post" was stored as one cache value; any change required re-fetching or rewriting the whole list.
- **Distributed control logic:** every client managed cache semantics itself, so failure handling and races (stale sets, thundering herds) were tricky to get right.
- **Expensive read-after-write consistency** across regions, since MySQL replication is asynchronous.

The workload was overwhelmingly **reads** — the TAO paper (USENIX ATC 2013) reported reads outnumbering writes by about **500 to 1**.

## The data model: objects and associations

- **Objects** are typed nodes with an ID and key-value data: a user, a post, a comment, a location.
- **Associations** are typed, directed edges between two objects, with a time field and optional data: `(id1, atype, id2) → (time, data)`. Examples: *user AUTHORED post*, *user LIKES post*, *comment COMMENT_ON post*.
- Many associations have an **inverse** (*LIKED_BY*) maintained automatically.

The API is deliberately small:
- Object get/add/update/delete.
- `assoc_add`, `assoc_delete`, `assoc_change_type`.
- `assoc_get(id1, atype, id2set)`, `assoc_count(id1, atype)`, `assoc_range(id1, atype, pos, limit)`, `assoc_time_range(id1, atype, high, low, limit)`.

Association lists are kept **sorted by time, newest first** — because most queries ask for the most recent items ("latest 50 comments").

## Architecture

```mermaid
flowchart TB
    Web["Web servers"] --> F["Follower cache tier<br/>(many per region)"]
    F -->|"miss / write"| L["Leader cache tier<br/>(one per shard, per region)"]
    L -->|"miss / write"| DB[("MySQL shard")]
    subgraph Secondary["Secondary region"]
      F2["Followers"] --> L2["Leader"] --> DB2[("Replica MySQL")]
    end
    L2 -->|"writes forwarded"| L
    DB -->|"async replication"| DB2
    L -. "invalidation messages" .-> F
```

- Data is divided into **shards** (logical shards mapped to MySQL databases); an object's ID embeds its shard ID, and associations are stored on the shard of `id1` so an object's edge lists live together.
- **Leaders** are the cache servers responsible for reading and writing a shard's data in MySQL. **Followers** are a much larger tier that serves client reads and forwards misses and writes to the leader. Adding followers scales reads without loading MySQL more.
- The leader sends **invalidation/refill messages** to followers after writes, keeping caches consistent asynchronously.

### Multi-region

- One region is the **master** for each shard; others are **slaves** (secondary). All writes for a shard are forwarded to the master region's leader and MySQL; data replicates asynchronously to secondary regions' MySQL replicas, and replication events trigger cache invalidations there.
- Reads are served locally in each region.
- **Read-after-write consistency** for the writer: a client's own write is applied in its local follower cache, so the user sees their post immediately even before replication.

> [!TIP] Specialise for the access pattern
> By restricting the data model to objects and time-ordered edges, TAO could cache edge lists incrementally, serve "latest N" queries from memory, and centralise consistency logic — instead of every client reinventing it.

## Results reported

TAO handled on the order of a **billion reads per second** and millions of writes per second, with very high cache hit rates (above 96% for reads in their measurements), and it became Facebook's primary graph data store.

## Trade-offs

- **Eventual consistency** across regions; strong consistency only in limited cases.
- **Restricted queries** — no joins or arbitrary filters; complex queries need other systems.
- Operational complexity of a large, multi-tier, multi-region cache.

## Lessons for your systems

1. **Look-aside caching** pushes consistency logic into every client. A **cache-owning service** (read-through, write-through) centralises it.
2. **Cache lists incrementally:** store edge lists in Redis sorted sets keyed by entity, scored by timestamp, and update on write rather than invalidating whole lists.
3. **Two-tier caches** (local near-cache + shared cache) scale reads; Caffeine + Redis is the JVM equivalent.
4. **Read-your-writes** without global strong consistency: route the writer's reads to where the write landed, or apply writes to their session cache.
5. **Shard by the owning entity** so related edges are co-located.

> [!INTERVIEW]
> - *Design a news feed's comment and like storage.* Objects and associations, time-ordered edge lists, caching tiers, eventual consistency with read-your-writes.
> - *Look-aside vs read-through caching?* Who owns cache population and invalidation, and what races occur.
> - *How do you avoid a thundering herd on cache miss?* Leases/request coalescing, stale-while-revalidate.
