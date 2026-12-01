---
tldr: Dremel let Google engineers run interactive SQL-like queries over **trillions of rows in seconds**. Two ideas made it work: a **columnar storage format for nested records** (using repetition and definition levels so nested data can be split into columns and losslessly reassembled), and a **multi-level serving tree** that fans queries out to thousands of servers and aggregates partial results on the way back. It became BigQuery and inspired Parquet, Drill and the modern data warehouse.
---

## Why this paper exists

MapReduce made batch analysis possible, but a query took minutes to hours. Analysts and engineers wanted to ask ad-hoc questions — "how many crashes per version yesterday?" — and get answers interactively. Google's data was also mostly **nested** (protocol buffers with repeated and optional fields), which flat relational column stores didn't handle well.

## Idea 1: columnar storage for nested data

Row-oriented storage reads every field of every record even if a query needs two columns. **Column-oriented** storage stores each field contiguously, so a query reads only the columns it touches — often a tiny fraction of the data — and columns compress well (similar values sit together).

The challenge is nesting. Consider a `Document` with repeated `Name` groups, each with repeated `Language` entries with optional `Country`. If you store `Name.Language.Code` as a flat list of values, how do you know which values belong to which document, which name, and which were missing?

Dremel stores two small integers with each value:

- **Repetition level (r):** at which repeated field in the path the value repeated — i.e. whether this value starts a new record, a new `Name`, or a new `Language` within the same name.
- **Definition level (d):** how many optional/repeated fields in the path are actually present — this records `NULL`s and missing parents.

```mermaid
flowchart LR
    R["Nested records (protobuf)"] --> S["Column striping:<br/>value + repetition level + definition level"]
    S --> C1["Column: DocId"]
    S --> C2["Column: Name.Url"]
    S --> C3["Column: Name.Language.Code"]
    C1 & C2 & C3 --> A["Record assembly via a<br/>finite state machine (only needed fields)"]
```

With these levels, Dremel can **split** records into columns and **reassemble** records (or just the needed fields) using a small finite-state machine — without storing the full structure repeatedly. This is exactly the encoding used by **Apache Parquet**.

> [!TIP] Read less, decode less
> Analytical queries touch few columns over many rows. Columnar layout plus compression turns a scan of terabytes into a scan of gigabytes — the single biggest speedup in analytics.

## Idea 2: the serving tree

```mermaid
flowchart TB
    Client --> Root["Root server"]
    Root --> I1["Intermediate server"]
    Root --> I2["Intermediate server"]
    I1 --> L1["Leaf server<br/>scans tablets"]
    I1 --> L2["Leaf server"]
    I2 --> L3["Leaf server"]
    I2 --> L4["Leaf server"]
```

- A query arrives at the **root server**, which rewrites it into sub-queries over partitions of the table and sends them down a tree of **intermediate servers** to thousands of **leaf servers**.
- Leaves scan their **tablets** (horizontal partitions of a columnar table) from GFS/local disk and compute partial aggregates.
- Intermediate servers **combine** partial results (e.g. sum the partial counts) on the way up — like MapReduce's combiners, but for interactive latency.
- A **query dispatcher** schedules work by priority, and handles **stragglers** by re-dispatching slow tablets to other servers.
- **Approximate results:** Dremel can return results after a configurable fraction of tablets has been scanned (e.g. 98–99%), trading completeness for latency — the "good enough" idea from *The Tail at Scale*.

## Results reported

On Google's production clusters, Dremel scanned tables with **trillions of records** and returned aggregates in seconds to tens of seconds. Experiments showed columnar storage reading **an order of magnitude less data** than record-oriented storage for typical queries, and that the multi-level tree scaled to thousands of nodes, with most queries finishing well under a minute. The paper reports it in use at Google since 2006 for thousands of users.

## What it changed

- **BigQuery** (2010) is Dremel as a service. Later papers describe Dremel's evolution: disaggregated storage (Colossus), a shuffle tier, standard SQL.
- **Apache Parquet** adopted the repetition/definition level encoding; **Apache Drill**, **Impala**, **Presto/Trino** and **Snowflake** follow the columnar + distributed-execution model.
- Established **interactive analytics at scale** as a separate class from batch processing.

## In your stack

- Don't run analytics on your OLTP MySQL/Postgres: stream changes (CDC → Kafka) into a **columnar warehouse** (BigQuery, Redshift, Snowflake, ClickHouse) or Parquet files on S3 queried by Athena/Trino.
- **Parquet** for data lake exports from Spring Batch jobs — schema evolution, compression and column pruning.
- **Select only needed columns** in warehouse queries; `SELECT *` costs real money in BigQuery.
- **Partition and cluster** tables by date and common filters to reduce scanned data.

> [!INTERVIEW]
> - *Why are columnar stores faster for analytics?* Read only needed columns, better compression, vectorised execution.
> - *How does Dremel handle nested data in columns?* Repetition and definition levels per value enable lossless striping and reassembly.
> - *OLTP vs OLAP?* Row-oriented, point reads/writes, transactions vs column-oriented, large scans and aggregates.

## Key takeaways

1. Columnar storage is the foundation of fast analytics.
2. Nested data can be stored in columns with repetition and definition levels.
3. Tree-structured aggregation scales fan-out queries to thousands of nodes.
4. Approximate or partial results trade completeness for interactivity.
5. Separate analytical workloads from transactional databases.
