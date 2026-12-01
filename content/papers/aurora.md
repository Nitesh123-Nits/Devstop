---
tldr: In cloud databases the bottleneck moves from CPU and disk to the **network**. Aurora's key idea is **"the log is the database"**: compute nodes send only **redo log records** to a distributed, multi-tenant storage service, which materialises pages itself. Data is stored **six ways across three Availability Zones** with a **4/6 write quorum and 3/6 read quorum**, in 10 GB segments that repair fast. Result: MySQL-compatible, far fewer network I/Os, fast crash recovery, and quick failover.
---

## Why this paper exists

Traditional databases like MySQL running on cloud block storage (e.g. EBS) generate a lot of network traffic for every write: the redo log, the binlog, data pages, the double-write buffer and metadata — each written and often mirrored to replicas. In the cloud, compute and storage are separated by a network, so this I/O amplification becomes the limiting factor. Synchronous operations (like waiting for disk writes on commit) also stall throughput.

Amazon re-architected the relational database for the cloud while keeping MySQL (and later PostgreSQL) compatibility.

## Durability at scale: quorums across AZs

Failures in a large fleet are constant, and an entire **Availability Zone** can fail. Aurora wants to survive:
- the loss of an **entire AZ plus one more node** without losing data ("AZ+1"), and
- the loss of an **entire AZ** without losing the ability to write.

So it stores **6 copies** of each data item, **2 in each of 3 AZs**:

- **Write quorum: 4 of 6** → tolerate losing an AZ (2 copies) and keep writing.
- **Read quorum: 3 of 6** → tolerate losing an AZ plus one more copy and still read (and rebuild).

```mermaid
flowchart LR
    W["Primary writer"] -->|"redo log records only"| AZ1a["AZ1 copy"] & AZ1b["AZ1 copy"] & AZ2a["AZ2 copy"] & AZ2b["AZ2 copy"] & AZ3a["AZ3 copy"] & AZ3b["AZ3 copy"]
    Note["commit when 4 of 6 ack"]
```

**Segmented storage:** the volume is divided into **10 GB segments**, each replicated six ways into a **protection group**. Repairing a 10 GB segment takes about 10 seconds on a 10 Gbps link, which makes a double failure within the repair window extremely unlikely. Small segments also make the system easy to operate — heat management, OS patching and storage upgrades are done by marking segments bad and letting repair move them.

## The log is the database

In Aurora, the database engine sends **only redo log records** across the network to storage. It never writes data pages, the double-write buffer, or (for replication) full pages.

```mermaid
flowchart TB
    subgraph Compute["Database instance (MySQL-compatible engine)"]
      Q["Query processing, transactions, locking, buffer cache"]
    end
    Compute -->|"redo log records"| Storage
    subgraph Storage["Distributed storage service (per segment)"]
      S1["1. receive record → in-memory queue"]
      S2["2. persist on disk, ack"]
      S3["3. sort, find gaps, gossip with peers to fill gaps"]
      S4["4. coalesce log into data pages"]
      S5["5. backup to S3, garbage-collect old versions"]
      S1 --> S2 --> S3 --> S4 --> S5
    end
```

The storage nodes apply log records to produce pages **in the background** and on demand. Only steps 1–2 are on the foreground write path; everything else is asynchronous.

The paper reports, in a benchmark comparing mirrored MySQL with Aurora, Aurora processing **35x more transactions** while each database node performed **7.7x fewer I/Os per transaction**.

> [!TIP] Ship intent, not results
> A redo record says "change these bytes on page P". Sending that instead of the whole modified page shrinks network traffic dramatically, and the storage tier can turn intent into pages whenever it likes.

## Consistency without distributed consensus on every write

Aurora avoids running 2PC or Paxos for each write by using **log sequence numbers (LSNs)** and local state:

- **VCL (Volume Complete LSN):** the highest LSN for which all prior records are durably stored on a quorum.
- **CPL (Consistency Point LSN):** the last log record of a mini-transaction (e.g. a B-tree split spanning several pages). 
- **VDL (Volume Durable LSN):** the highest CPL ≤ VCL — the point to which the database is consistent.
- A transaction **commits** once its commit record's LSN ≤ VDL. Commits are acknowledged **asynchronously**: worker threads don't wait; a dedicated thread acknowledges commits as VDL advances.
- **Reads** don't need quorum reads in the normal case: the database tracks which segments have each record, so it reads a page from a single segment that is up to date.

## Replicas and crash recovery

- **Read replicas** (up to 15) share the same storage volume. The writer streams log records to replicas, which update pages in their buffer caches if present — so replica lag is typically **tens of milliseconds**, and adding replicas adds no storage cost or extra writes.
- **Crash recovery** in a traditional DB replays the log since the last checkpoint before opening, which can take minutes. In Aurora, storage continuously applies the log, so on restart the engine just re-establishes VDL with the storage nodes and opens; undo for in-flight transactions happens online. Recovery takes seconds.

## Design trade-offs

| Choice | Gain | Cost |
|---|---|---|
| Log-only network writes | Huge I/O reduction | Custom storage service required |
| 6 copies across 3 AZs | AZ+1 durability | Storage cost |
| 4/6 write quorum | Writes survive AZ loss | Write latency bound by 4th fastest copy |
| Single writer (original design) | Simple consistency | Write scaling limited to one instance |
| Shared storage replicas | Cheap, low-lag reads | Replicas share the storage blast radius |

## What it changed

- Popularised **separating compute from storage** in relational databases. Similar designs: Azure SQL Hyperscale/Socrates, Google AlloyDB, Alibaba PolarDB, Neon (serverless Postgres).
- Proved that pushing database logic **into storage** pays off in the cloud.
- Later Aurora features — Serverless, Global Database, I/O-optimised pricing — build on this storage layer.

## In your stack

- **Aurora MySQL/PostgreSQL** behaves like MySQL/Postgres to Spring Data JPA, but failover is faster; use the cluster endpoint for writes and the reader endpoint for read-only transactions (`@Transactional(readOnly = true)` with routing data sources).
- **Replica lag is low but not zero**: read-your-writes still needs routing to the writer.
- Think of your own systems the same way: **ship events (intent), not full state**, when bandwidth matters — e.g. CDC streams of row changes rather than periodic table dumps.
- Connection storms during failover are common; use HikariCP settings (short `connectionTimeout`, validation) and retries with backoff.

> [!INTERVIEW]
> - *Why 6 copies and 4/6, 3/6 quorums?* Survive an AZ loss for writes and AZ+1 for reads/repairs; R + W > N.
> - *Why is crash recovery fast in Aurora?* Storage continuously applies redo; no long log replay at startup.
> - *Why is network the bottleneck in cloud databases?* Compute and storage are separated; I/O amplification multiplies network traffic.

## Key takeaways

1. In the cloud, optimise for network I/O.
2. The log is the database: send redo records, let storage build pages.
3. Quorums across AZs give durability against correlated failures.
4. Small segments make repair fast and operations easy.
5. Avoid synchronous coordination per write; track progress with sequence numbers.
