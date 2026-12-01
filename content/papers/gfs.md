---
tldr: Google built a file system for huge files, cheap failing hardware and append-heavy batch workloads. One **master** holds all metadata in memory; files are split into **64 MB chunks** stored three times on **chunkservers**; clients get metadata from the master and stream data directly from chunkservers. It traded POSIX semantics and strong consistency for throughput and simplicity — and became the blueprint for HDFS and the whole Hadoop era.
---

## Why this paper exists

By 2003 Google was crawling and indexing the web on thousands of commodity machines. Off-the-shelf distributed file systems assumed reliable hardware and small files. Google's reality was the opposite:

- **Component failure is the norm.** With thousands of cheap disks and machines, something is always broken.
- **Files are huge** — multi-GB files holding many web documents are common.
- **Most writes append**, rather than overwrite. Random writes are rare.
- **Reads are mostly large sequential streams.**
- **High sustained bandwidth matters more than low latency.**
- Applications and the file system are designed together, so the API can be relaxed.

## Architecture

```mermaid
flowchart TB
    Client["GFS client library"] -- "1. file name + chunk index" --> Master["Master<br/>namespace, file→chunk map,<br/>chunk locations — all in RAM"]
    Master -- "2. chunk handle + replica locations" --> Client
    Client -- "3. read/write data directly" --> CS1["Chunkserver A"]
    Client --> CS2["Chunkserver B"]
    Client --> CS3["Chunkserver C"]
    Master -. "heartbeats, leases, re-replication" .- CS1
    Master -.- CS2
    Master -.- CS3
```

- **Single master.** Keeps the namespace, access control, the mapping from files to chunks, and chunk locations — all in memory. Metadata changes are written to an **operation log**, replicated to remote machines, with periodic checkpoints. Chunk locations are *not* persisted; the master asks chunkservers at startup and via heartbeats.
- **Chunkservers** store chunks as ordinary Linux files. Each chunk is 64 MB with a globally unique 64-bit handle, replicated **3x** by default across racks.
- **Clients never read file data through the master.** They cache chunk locations and talk to chunkservers directly, so the single master isn't a bandwidth bottleneck.

> [!TIP] Why one master is fine
> A single master makes placement and re-replication decisions simple and globally informed. The design keeps it off the data path and keeps metadata tiny (under 64 bytes per chunk), so one machine's RAM goes a long way. Shadow masters provide read-only failover.

## Big chunks

A 64 MB chunk is huge compared with typical file-system blocks. Benefits: fewer master interactions, persistent TCP connections to one chunkserver, and much less metadata. Downside: a small file is one chunk, and if thousands of clients read it at once that chunkserver becomes a **hotspot** (Google hit this with executables, and fixed it with higher replication).

## Writes, leases and record append

For mutations, the master grants a **lease** to one replica, the **primary**, which picks a serial order for all mutations to that chunk.

1. Client asks master for the primary and secondaries.
2. Client **pushes data** to all replicas in a pipelined chain, following network topology (data flow separate from control flow).
3. Client sends the write request to the primary, which assigns a serial number and applies it.
4. Primary forwards the order to secondaries; they apply in the same order and ack.
5. Primary replies to the client. Any replica error → client retries.

**Record append** is GFS's special operation: the client gives data, GFS appends it **atomically at least once** at an offset GFS chooses, and returns that offset. Many producers can append to the same file concurrently without locking — perfect for producer–consumer queues and merging results.

## The relaxed consistency model

GFS defines file regions as:

- **Consistent:** all clients see the same data, whichever replica they read.
- **Defined:** consistent *and* clients see the whole mutation they wrote.

Successful serial writes → defined. Concurrent successful writes → consistent but **undefined** (fragments mixed). Failed writes → inconsistent. Record append → defined regions possibly **interspersed with padding or duplicates**.

So applications must cope: write self-validating records with **checksums**, include **unique IDs** to drop duplicates, and prefer appends plus atomic renames over overwrites.

## Fault tolerance

- **Fast recovery:** master and chunkservers restart in seconds; there's no distinction between normal and abnormal shutdown.
- **Re-replication:** when replicas drop below target, the master re-replicates, prioritising chunks most at risk.
- **Data integrity:** each chunkserver checksums 64 KB blocks and verifies on read; corruption is reported and repaired from another replica.
- **Stale replicas** are detected via chunk **version numbers** bumped on each new lease.
- **Garbage collection:** deletes are lazy — files are renamed hidden and reclaimed later, which is simpler and safer than eager deletion.

## Design trade-offs

| Decision | Gain | Cost |
|---|---|---|
| Single master | Simple, globally optimal placement | Metadata limited by RAM; failover complexity |
| 64 MB chunks | Low metadata, high throughput | Small-file hotspots, wasted space |
| Relaxed consistency | Concurrency, throughput | Apps must handle duplicates and padding |
| Append-optimised | Lock-free concurrent producers | Poor at random writes |

Google later replaced GFS with **Colossus**, which distributes the metadata (stored in Bigtable) because file counts outgrew one master.

## What it changed

- Proved storage at web scale could be built on cheap hardware with software-level fault tolerance.
- **HDFS** copied the design almost directly (NameNode = master, DataNode = chunkserver).
- Normalised the pattern of separating the **control plane** (metadata) from the **data plane** (bytes).

## In your stack

- **Kafka's log segments** echo GFS: append-only, sequential I/O, consumers stream large chunks, and duplicates are handled by IDs.
- **S3 and object stores** expose immutable objects rather than in-place edits — the same "append and rename, don't overwrite" philosophy.
- **Kubernetes** mirrors the control-plane/data-plane split: the API server and etcd hold metadata; kubelets do the work.
- When designing file upload pipelines, store large files in object storage and keep only **metadata in your SQL DB** — the GFS split in miniature.

> [!INTERVIEW]
> - *Why doesn't the GFS master become a bottleneck?* It's off the data path, metadata is small and in memory, and clients cache locations.
> - *What is record append and why is it at-least-once?* On partial failure the client retries, so some replicas may contain the record twice; apps dedupe by ID.
> - *Control plane vs data plane?* Classic GFS example: master vs chunkservers.

## Key takeaways

1. Design for constant failure; detect and repair automatically.
2. Separate metadata from data; keep the coordinator off the hot path.
3. Optimise for your real workload (big sequential appends), not a general one.
4. Relaxing consistency is fine if applications are designed to cope.
5. Checksums and unique IDs turn "at least once" into "effectively once".
