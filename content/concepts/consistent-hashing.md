---
tldr: Consistent hashing maps both keys and nodes onto the same ring, so each key belongs to the next node clockwise. Adding or removing a node moves only about **1/N** of the keys instead of nearly all of them. **Virtual nodes** smooth out imbalance; **rendezvous hashing**, **jump hashing** and **fixed slot tables** are the main alternatives.
---

## The problem with `hash(key) % N`

Modulo placement is simple and perfectly balanced — until N changes. Going from 4 to 5 cache nodes remaps roughly **80%** of keys. For a cache, that's a sudden flood of misses onto the database; for a datastore, it's a massive data migration.

## The ring

```mermaid
flowchart LR
    K1["key A → hash 0.12"] --> N1["Node 1 at 0.20"]
    K2["key B → hash 0.47"] --> N2["Node 2 at 0.55"]
    K3["key C → hash 0.81"] --> N3["Node 3 at 0.90"]
    K4["key D → hash 0.95"] -->|"wraps around"| N1
```

1. Hash each node (by ID) to positions on a circle [0, 1).
2. Hash each key to the circle.
3. A key belongs to the **first node clockwise** from it.

Add a node: it takes over only the keys between itself and its predecessor. Remove a node: its keys move to the next node. Expected movement ≈ K/N keys.

## Virtual nodes

With few nodes, random positions give **uneven arcs** — one node may own 40% of the ring. The fix: give each physical node **many tokens** (e.g. 100–256 virtual nodes). Benefits:

- **Even load** (law of large numbers).
- When a node fails, its load spreads over **many** nodes, not just one neighbour.
- **Heterogeneous capacity:** a bigger machine gets more tokens.

This is exactly what [Dynamo](#/paper/dynamo) and Cassandra do. Replicas are placed on the next N **distinct physical** nodes clockwise (the preference list), often rack- or zone-aware.

## Alternatives

| Technique | Idea | Used by |
|---|---|---|
| **Fixed slots / partitions** | Hash into a fixed number of slots (e.g. 16,384), then map slots → nodes in a table | Redis Cluster, Kafka partitions, Uber [Schemaless](#/blog/uber-schemaless) (4,096 shards) |
| **Rendezvous (HRW) hashing** | For each key, score every node with `hash(key, node)`; pick the highest | Simple, no ring; O(N) per lookup |
| **Jump consistent hash** | Tiny arithmetic function mapping key → bucket for N buckets with minimal movement | Only supports adding/removing the last bucket |
| **Maglev hashing** | Lookup table built for even spread and minimal disruption | [Google Maglev](#/blog/google-maglev) load balancers |

> [!TIP] Logical shards beat clever hashing
> In practice many systems choose "many more logical shards than nodes" plus a mapping table. Rebalancing becomes moving whole shards — easy to throttle, observe and reverse.

## Where it shows up

- **Distributed caches:** client-side consistent hashing across memcached/Redis nodes (Ketama).
- **Datastores:** Cassandra, DynamoDB (internally), Riak, ScyllaDB.
- **Load balancers and routing:** sticky routing of a user/channel to the same server — [Slack's channel servers](#/blog/slack-realtime), [Discord's data services](#/blog/discord-trillions).
- **Stream processing:** keys to partitions to consumers.

## Pitfalls

- **Hot keys** aren't fixed by hashing — one celebrity key still lands on one node. Use replication of hot keys, request coalescing or key splitting.
- **Membership agreement:** all clients must agree on the ring; stale views misroute traffic. Use gossip, a coordination service, or a central config.
- **Bounded loads:** "consistent hashing with bounded loads" (Google, 2017) caps how much any node can take, spilling overflow to the next node.

> [!INTERVIEW]
> - *Why not `hash % N`?* Changing N remaps almost every key.
> - *What do virtual nodes solve?* Uneven distribution, failure load spreading, heterogeneous capacity.
> - *How does Redis Cluster shard?* CRC16(key) mod 16384 slots; slots assigned to nodes; hash tags `{user1}` force co-location.
> - *How do you handle a hot key?* Replicate/cache it, coalesce requests, or split it with suffixes.

## Key takeaways

1. Consistent hashing limits data movement to ~1/N when membership changes.
2. Virtual nodes make it balanced and failure-friendly.
3. Fixed slot tables are often the simplest robust choice.
4. Hashing doesn't solve hot keys.
5. Everyone must agree on the mapping.
