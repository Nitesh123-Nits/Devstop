---
tldr: MapReduce wrote everything to disk between steps, making iterative and interactive jobs slow. Spark introduced **Resilient Distributed Datasets (RDDs)**: immutable, partitioned collections built by coarse-grained **transformations** and kept **in memory**. Instead of replicating data for fault tolerance, an RDD remembers its **lineage** — how it was derived — and recomputes lost partitions. Up to 20x faster than Hadoop for iterative workloads.
---

## Why this paper exists

Two kinds of workloads ran poorly on MapReduce:

1. **Iterative algorithms** — logistic regression, k-means, PageRank — repeatedly apply a function to the same dataset. MapReduce re-read input from HDFS and wrote output back every iteration.
2. **Interactive data mining** — an analyst loads a dataset and runs many ad-hoc queries. Each query was a new MapReduce job that read from disk again.

The obvious fix is to keep data in memory across steps. The hard part is **fault tolerance**: replicating in-memory data or logging every fine-grained update is expensive. Distributed shared memory and key-value caches all faced this.

## The core idea: RDDs

An **RDD** is a read-only, partitioned collection of records that can only be created by **deterministic transformations** on stable storage or other RDDs.

- **Transformations** (lazy): `map`, `filter`, `flatMap`, `union`, `join`, `groupByKey`, `reduceByKey`, `sample`, `partitionBy`…
- **Actions** (trigger computation): `count`, `collect`, `reduce`, `save`…
- **Persistence:** users call `persist()`/`cache()` to keep an RDD in memory for reuse, and can control **partitioning** (e.g. hash-partition by URL to make joins cheaper).

Because transformations are **coarse-grained** (the same operation applied to many records), Spark can log the *operation*, not the data.

```mermaid
flowchart LR
    F["HDFS file<br/>log lines"] -->|"filter(_.startsWith('ERROR'))"| E["errors RDD<br/>cached in memory"]
    E -->|"filter(_.contains('HDFS'))"| H["hdfsErrors"]
    H -->|"map(_.split('\t')(3))"| T["timestamps"]
    T -->|"collect()"| Out["Driver"]
```

## Lineage-based fault tolerance

Each RDD knows its parents and the function applied. If a partition is lost, Spark **recomputes only that partition** from its lineage, in parallel on other nodes. No replication of the working set is needed in the common case.

> [!TIP] Remember how, not what
> Logging the transformation ("filter for ERROR") is a few bytes; replicating the result can be gigabytes. Lineage makes in-memory computing fault tolerant almost for free — as long as transformations are deterministic.

For RDDs with very long lineage chains (e.g. PageRank over many iterations), recovery could be slow, so Spark supports **checkpointing** to stable storage.

## Narrow vs wide dependencies

- **Narrow:** each parent partition is used by at most one child partition (`map`, `filter`, co-partitioned `join`). These can be **pipelined** on one node, and recovery only needs the lost parent partition.
- **Wide:** many child partitions depend on each parent partition (`groupByKey`, non-co-partitioned `join`). These require a **shuffle**, and recovery may require recomputing partitions from many parents.

The scheduler builds a DAG of **stages**, splitting at wide dependencies, and pipelines narrow transformations within a stage. Tasks run with **data locality** (preferring nodes holding cached partitions or HDFS blocks). Intermediate shuffle output is materialised on the map side — like MapReduce — to simplify recovery.

## Memory management

RDDs can be stored as deserialised Java objects (fastest), serialised in memory (more compact), or on disk. When memory is full, Spark evicts partitions with an **LRU** policy at the RDD level.

## Results reported

- Iterative ML (logistic regression, k-means): up to **20x faster** than Hadoop.
- PageRank: up to several times faster, with more gains from controlled partitioning.
- Interactive queries over a 1 TB dataset with latencies of **5–7 seconds**.
- Failure recovery: a lost node's partitions were recomputed quickly, with only modest slowdown in the affected iteration.

The paper also shows RDDs can **express** other models: MapReduce, Pregel (graph processing), DryadLINQ, SQL and iterative MapReduce can all be built on RDDs.

## Limitations

RDDs suit **batch** analytics that apply the same operation to many items. They're a poor fit for applications that make **fine-grained, asynchronous updates** to shared state, like a web app's storage or an incremental web crawler. Those still need databases or key-value stores.

## What it changed

- **Apache Spark** became the dominant big-data engine, largely replacing Hadoop MapReduce.
- Higher-level APIs followed: **DataFrames/Spark SQL** (with the Catalyst optimiser), **Structured Streaming**, **MLlib**, **GraphX**.
- Lineage-based recovery and DAG scheduling influenced Flink, Dask, Ray and others.

## In your stack

- **Kafka Streams and Flink** use the same narrow/wide distinction: `map`/`filter` are cheap, `groupBy`/joins cause repartitioning (a shuffle over a Kafka topic).
- **Java Streams** are lazy until a terminal operation — RDDs' transformation/action split in one JVM.
- **Rebuilding derived state from a log** (event sourcing, replaying a Kafka topic to rebuild a read model) is lineage-based recovery at the system level.
- Spark (or Databricks/EMR) is still the default for large batch ETL feeding analytics from your microservices' data.

> [!INTERVIEW]
> - *How is Spark fault tolerant without replicating data?* Lineage: recompute lost partitions from the transformation graph; checkpoint long chains.
> - *Narrow vs wide dependency?* Pipelining and local recovery vs shuffles and broader recomputation.
> - *Why is groupByKey worse than reduceByKey?* reduceByKey combines on the map side before the shuffle, moving less data.

## Key takeaways

1. Keep reused data in memory for iterative and interactive workloads.
2. Immutable, coarse-grained transformations make lineage cheap.
3. Recompute rather than replicate — when computation is deterministic.
4. Shuffles (wide dependencies) are the expensive boundaries; design around them.
5. A general abstraction can express many specialised models.
