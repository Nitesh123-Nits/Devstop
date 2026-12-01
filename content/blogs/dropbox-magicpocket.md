---
tldr: Dropbox moved the vast majority of its user file data off Amazon S3 into its own exabyte-scale storage system, **Magic Pocket**. Files are split into immutable **blocks** (up to 4 MB) addressed by hash, stored in **cells** across multiple zones, packed into large **buckets/volumes**, and protected with **replication then erasure coding** for durability at lower cost. Custom hardware and software gave Dropbox better economics and control at their scale.
---

## Why build it

Dropbox stored hundreds of petabytes (and later exabytes) of user data. At that scale:

- **Cost:** storage is the dominant expense; owning hardware and optimising for their exact workload could be significantly cheaper than public cloud storage.
- **Control:** custom hardware, performance tuning, and end-to-end visibility.
- **Workload fit:** Dropbox's data is mostly **write once, read rarely**, with content-addressed, immutable blocks — easy to optimise for.

In 2016 Dropbox announced they had migrated about **90%** of user data (roughly 500 PB at that point) from S3 to Magic Pocket over roughly two and a half years, keeping some data in AWS (e.g. certain regions).

## Data model

- Files are split into **blocks** of up to **4 MB**, each identified by a **hash** of its content (content-addressed). Identical blocks are stored once.
- Blocks are **immutable** — updates create new blocks. This simplifies replication, caching and consistency.
- Metadata (which blocks make up which file version) lives in separate systems; Magic Pocket is essentially a giant **key-value store**: block hash → block bytes.

## Architecture

```mermaid
flowchart TB
    Front["Frontends<br/>(put/get block)"] --> Index[("Block index<br/>hash → cell/bucket")]
    Front --> Cell
    subgraph Zone["Zone (e.g. US West)"]
      Cell["Cell"] --> Master["Master<br/>(coordination, repair)"]
      Cell --> Rep["Replication table<br/>bucket → volumes"]
      Cell --> OSD1["OSD storage node"]
      Cell --> OSD2["OSD storage node"]
    end
    Zone <-->|"cross-zone replication"| Zone2["Another zone"]
```

- The system spans multiple geographic **zones**; each block is stored in at least two zones.
- Within a zone, data is grouped into **cells** — independent units of capacity and failure.
- A **block index** maps each block hash to its location (cell and bucket).
- Blocks are aggregated into **buckets** (around 1 GB), which are placed on **volumes** across many **OSDs** (object storage devices — storage servers with many large disks).
- A **master** per cell coordinates repair, garbage collection and placement, but is not on the data path.

## Durability: replication, then erasure coding

New data is first written with **replication** (multiple full copies) for fast, simple writes. Once buckets are closed (full and immutable), they're converted to **erasure coding** — splitting data into fragments plus parity so that the original can be reconstructed even if several fragments are lost — which gives high durability with much less storage overhead than full replication.

Dropbox emphasised constant **verification**: background scanners read data and check hashes, and repair processes rebuild lost fragments quickly when disks or machines fail. They designed for extremely high durability targets.

> [!TIP] Immutability makes storage simpler
> Content-addressed, immutable blocks turn hard problems (consistency, caching, replication conflicts) into easy ones. Mutable files are built on top as metadata pointing to immutable blocks.

## Hardware

Dropbox designed custom storage servers ("Diskotech") packing very high disk density per machine, later adopting **SMR** (shingled magnetic recording) drives for more capacity per disk — possible because their workload is append-heavy and immutable.

## Lessons for your systems

1. **Content-addressable storage** (hash → bytes) gives dedupe and integrity checks for free — used by Git, Docker image layers and backup systems.
2. **Separate metadata from blob storage**: keep file metadata in your DB and blobs in object storage (S3/MinIO) — never BLOBs in MySQL at scale.
3. **Replicate hot/new data, erasure-code cold data**: S3 storage classes and HDFS erasure coding follow the same economics.
4. **Verify continuously**: periodic integrity checks and repair are part of durability.
5. **Build vs buy** only makes sense at extreme scale with a workload you understand deeply.

> [!INTERVIEW]
> - *Design a file storage service like Dropbox.* Chunking, content hashes, dedupe, metadata service, blob store, sync protocol, replication/erasure coding.
> - *Replication vs erasure coding?* Simplicity and fast recovery vs storage efficiency and more expensive reconstruction.
> - *Why split files into blocks?* Dedupe, parallel transfer, resumable uploads, delta sync.
