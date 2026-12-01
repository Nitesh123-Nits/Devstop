---
tldr: Many Meta services are **sharded and stateful**: each server owns some shards of data or work. Every team used to build its own shard assignment, failover and load balancing. **Shard Manager** is a generic platform: applications define shards and implement a small interface (add shard, drop shard), and Shard Manager handles **placement, load balancing, failover, graceful migration and maintenance** across Meta's fleet. It shows how to turn a recurring hard problem into a platform.
---

## The problem

Stateless services are easy to scale — any instance can handle any request. But many systems benefit from **sharding**: each server owns a subset of data (cache shards, storage partitions, queue partitions, ML model partitions) to get locality, in-memory state and lower latency.

Sharded services need answers to the same questions:
- Which server owns which shard?
- How do clients find the owner?
- What happens when a server fails, is drained for maintenance, or is overloaded?
- How do you move a shard without dropping requests?

Teams kept reinventing these, inconsistently and with bugs. Meta built **Shard Manager (SM)** to solve them once.

## How it works

```mermaid
flowchart LR
    App["Application servers<br/>(implement addShard / dropShard)"] <-->|"assignments"| SM["Shard Manager<br/>scheduler + orchestrator"]
    SM --> DS["Service discovery<br/>(shard → server map)"]
    Client["Clients / routing library"] --> DS
    Client -->|"request for shard 42"| App
    CM["Cluster manager (Twine)<br/>maintenance, deploys"] <--> SM
```

- **Shards are application-defined:** a shard can be a key range, a user bucket, a partition — SM doesn't care what's inside.
- **Application interface:** servers implement callbacks such as **add shard** (load state, start serving) and **drop shard** (stop serving, release state), plus optional **role changes** (primary/secondary).
- **Constraint-based placement:** SM places replicas respecting **fault domains** (racks, data centres), capacity and application constraints, solving placement as an optimisation problem.
- **Load balancing:** applications report per-shard load metrics; SM moves shards to even out load across servers.
- **Failover:** when a server dies, SM reassigns its shards to healthy servers.
- **Graceful migration:** moving a shard follows a protocol where the new owner prepares before the old one drops, so requests keep being served (handoff).
- **Maintenance integration:** SM coordinates with Meta's cluster manager (Twine) so planned events — kernel upgrades, hardware repairs, deploys — move shards away **before** servers go down, rather than treating maintenance as failure.
- **Service discovery:** clients look up the current shard-to-server map via a routing library.

## Results reported

Meta described Shard Manager supporting **hundreds of applications** across its fleet, letting teams get high availability and load balancing for sharded services with little custom code, and making planned maintenance far less disruptive.

> [!TIP] Platformise the hard, repeated parts
> Shard assignment, failover and migration are subtle distributed-systems problems. Solving them once, well, in a platform frees every product team from re-deriving them — and their bugs.

## Lessons for your systems

1. **Sharded stateful services** (in-memory caches, per-tenant processors, WebSocket/session servers) need explicit ownership, failover and handoff — don't rely on random load balancing.
2. **Existing building blocks:** Kafka consumer groups (partition assignment and rebalancing), Kubernetes StatefulSets + leader election, Akka Cluster Sharding, Orleans, Apache Helix — all solve parts of this.
3. **Graceful handoff:** drain → transfer → serve; with Kafka, use cooperative rebalancing and `onPartitionsRevoked` to flush state.
4. **Integrate with maintenance:** PodDisruptionBudgets and preStop hooks so planned drains move work first.
5. **Balance by load, not by count** — report per-shard load and move hot shards.

> [!INTERVIEW]
> - *How would you design a sharded in-memory service with failover?* Shard map, assignment service, health checks, replication/handoff, client routing, load-based rebalancing.
> - *Why is graceful shard migration hard?* Avoiding dual ownership and request loss during handoff; needs a protocol and fencing.
> - *Examples of shard managers in open source?* Kafka group coordinator, Helix, Akka Cluster Sharding, Kubernetes operators.
