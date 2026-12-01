---
tldr: Chubby is Google's **coarse-grained lock service** and small-file store, built on Paxos. Instead of handing every team a consensus library, Google offered a familiar **file-system-like API with advisory locks, events and caching**, so services like GFS and Bigtable could elect masters and store small metadata reliably. Its biggest lesson is operational: a centralised coordination service becomes critical infrastructure and must be designed around how people will (mis)use it.
---

## Why this paper exists

Google needed a way for loosely coupled systems to **elect a leader** (one GFS master, one Bigtable master) and to store small amounts of **highly available metadata** (where is the master? what is the root tablet?). Burrows explains a key design choice: rather than a Paxos *library* linked into every service, build a Paxos-backed *service*.

Why a service and not a library?

- **Easier adoption:** existing programs can add locking with a few calls; a library forces every team to restructure around replicated state machines.
- **Leaders need to publish results:** after electing a master, clients need to find it. A service that offers both locks and small files solves both at once.
- **Familiar interface:** developers understand locks and files; few understand consensus.
- **Fewer servers per client:** a client needs only to reach Chubby (a majority of 5 replicas), not maintain its own quorum.

## Design

```mermaid
flowchart LR
    App["Client app + Chubby library"] -->|"RPC (KeepAlive, open, lock…)"| M["Chubby master"]
    M <--> R1["Replica"]
    M <--> R2["Replica"]
    M <--> R3["Replica"]
    M <--> R4["Replica"]
    note["A cell = 5 replicas; master elected by Paxos with a lease"]
```

- A **Chubby cell** is typically **five replicas**; one is elected **master** via Paxos and holds a **master lease** of several seconds, renewed while it keeps winning votes.
- All reads and writes go to the master; writes are replicated with Paxos to a majority.
- Clients find the master through DNS and asking replicas.

### Files, directories and locks

- Names look like paths: `/ls/cell/foo/bar`. Each node is a file or directory with small contents, ACLs and **monotonic version numbers**.
- Any node can act as a **reader/writer lock**. Locks are **advisory** (they don't block file access) and **coarse-grained** — held for hours or days, e.g. "who is the Bigtable master".
- **Sequencers:** a lock holder can obtain a sequencer (lock name, mode, generation number) and pass it to servers it talks to; those servers check it's still valid. This is the **fencing token** idea: a delayed message from an old master is rejected because its generation is stale.
- Optional **lock-delay**: if a holder fails without releasing, other clients can't take the lock for a short period, protecting against in-flight stale requests from systems that don't check sequencers.

### Events and caching

- Clients can subscribe to **events**: file contents modified, child added/removed, master failed over, lock acquired.
- Clients keep a **consistent write-through cache** of file data and metadata. On a write, the master **invalidates** every client cache holding that data and waits for acknowledgements (or lease expiry) before completing the write. Reads are then served locally — crucial because the read load from thousands of clients would otherwise crush five servers.

### Sessions and KeepAlives

- A client holds a **session** with a **lease**. It sends **KeepAlive** RPCs; the master replies late (holding the RPC until near lease expiry) and piggybacks cache invalidations on the reply.
- If the master fails, clients enter a **grace period** (default 45 s) during which they don't immediately discard their session; if a new master is elected within that time, sessions continue seamlessly — a "jeopardy" then "safe" event flow.

> [!TIP] Coarse locks, not fine locks
> Chubby is designed for locks held for a long time with low acquisition rates. Fine-grained locking (per request) at Google scale would need very different throughput and would make Chubby an availability bottleneck for every request.

## What surprised them in production

- **Name service became the main use**, not locking. Chubby's consistent caching made it a better DNS than DNS (whose TTL-based caching is either stale or chatty). Chubby proxies and a dedicated name-service protocol were added.
- **Abuse patterns:** teams stored large files, used it as a pub/sub system, or opened files in loops. Google added quotas, reviews of new clients, and education.
- **Developers rarely consider failure:** many clients assumed Chubby would never be unavailable; a Chubby outage could cascade into their outages. Scaling help came from **proxies** and **partitioning** the namespace across cells.
- Typical cell scale: tens of thousands of clients on one cell; the paper reports up to ~90,000 clients connected to one master.

## Design trade-offs

| Choice | Benefit | Cost |
|---|---|---|
| Service, not library | Easy adoption; locks + names in one place | Central dependency; outages are broad |
| Coarse advisory locks | Low load, simple semantics | Not for per-request coordination |
| Consistent client caching | Read scale | Writes wait for invalidations |
| Sessions with grace periods | Survive master failover transparently | Complex client library |

## What it changed

- Influenced **ZooKeeper** (open-source coordination; chose wait-free primitives instead of locks), **etcd** and **Consul**.
- Popularised **fencing tokens/sequencers**, **leases** and **coordination as a service**.
- Bigtable, GFS and later Google systems used Chubby for master election and bootstrap metadata.

## In your stack

- Use **etcd/ZooKeeper/Consul** (or a DB lease table) for leader election of schedulers and singletons; keep usage **coarse**.
- **Always fence:** pass a monotonically increasing token (etcd revision, ZooKeeper zxid, DB version) to the resource you protect, and reject stale tokens. A lock without fencing is unsafe under GC pauses or network delays.
- **Don't put the coordination service on the request path.** Cache what you read; tolerate short outages.
- **Kubernetes leader election** (`Lease` objects) and Spring Integration's `LockRegistryLeaderInitiator` follow Chubby's lease model.

> [!INTERVIEW]
> - *Why did Google build a lock service rather than a consensus library?* Easier adoption, combined lock + naming, familiar API, fewer quorum servers per client.
> - *What is a fencing token?* A monotonically increasing number issued with a lock; resources reject operations carrying an older token.
> - *Coarse vs fine-grained locks?* Long-held, low-rate locks for leadership vs per-operation locks; Chubby targets the former.

## Key takeaways

1. Wrap consensus in a familiar API so ordinary engineers can use it.
2. Locks need fencing (sequencers) to be safe.
3. Leases and grace periods make failover invisible to clients.
4. Consistent caching turns a 5-node service into one that serves tens of thousands of clients.
5. Shared infrastructure gets used in unintended ways; plan quotas, reviews and isolation.
