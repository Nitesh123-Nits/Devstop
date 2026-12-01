---
tldr: MapReduce let ordinary Google engineers process terabytes on thousands of machines by writing just two functions — **map** (record → key/value pairs) and **reduce** (key + all its values → output). The framework handles partitioning, scheduling, shuffling, retries and stragglers. Its real lesson: a constrained programming model lets the system handle failure for you.
---

## Why this paper exists

Google engineers kept writing one-off distributed programs: build the inverted index, count links per page, summarise crawl logs. Each one had to solve the same hard problems — parallelising across machines, distributing data, surviving failures — and the simple computation was buried under that plumbing.

Dean and Ghemawat noticed most of these jobs had the same shape and pulled the plumbing into a library.

## The programming model

```
map(key1, value1)      -> list(key2, value2)
reduce(key2, list(value2)) -> list(value2)
```

**Word count**, the canonical example:

- **map(docName, contents):** for each word w, emit (w, 1).
- **reduce(word, counts):** emit (word, sum(counts)).

Other examples from the paper: distributed grep, URL access frequency, reverse web-link graph, term vectors per host, inverted index, distributed sort.

## Execution

```mermaid
flowchart LR
    In["Input files<br/>split into M pieces<br/>16–64 MB"] --> M1["Map task 1"]
    In --> M2["Map task 2"]
    In --> M3["Map task M"]
    M1 -- "partition by hash(key) mod R" --> R1["Reduce task 1"]
    M2 --> R1
    M3 --> R1
    M1 --> R2["Reduce task R"]
    M2 --> R2
    M3 --> R2
    R1 --> O1["Output file 1"]
    R2 --> O2["Output file R"]
```

1. Input is split into **M** pieces. A **master** assigns map tasks to idle workers.
2. Map workers read their split, run the user's map function, buffer pairs, and write them to **local disk**, partitioned into **R** regions by `hash(key) mod R`.
3. Reduce workers fetch their partition from every map worker (the **shuffle**), **sort by key**, and group values.
4. The reduce function runs per key; output goes to GFS, one file per reduce task.

Typical scale in the paper: M = 200,000 and R = 5,000 on 2,000 machines.

## Fault tolerance — the real contribution

- **Worker failure:** the master pings workers. Map tasks on a failed worker are re-executed even if complete, because their output lived on that worker's local disk. Completed reduce tasks aren't redone — their output is safely in GFS.
- **Deterministic functions + atomic commits** mean re-execution produces the same result as a single run. Reduce output is written to a temp file and **atomically renamed**.
- **Master failure:** rare with one master, so the paper simply aborts and lets the client retry (checkpointing was possible).
- **Backup tasks for stragglers:** near the end of a job, the master schedules duplicate copies of in-progress tasks and takes whichever finishes first. One slow machine (bad disk, contention) no longer holds up the whole job. The paper reports a sort taking **44% longer** without backup tasks.

> [!TIP] Constraint is the feature
> Because map and reduce are pure, side-effect-free functions, the framework can retry, duplicate and move them freely. Restricting what users can write is exactly what makes automatic fault tolerance possible.

## Optimisations

- **Locality:** schedule map tasks on (or near) machines holding a GFS replica of the input, so most input is read from local disk.
- **Combiner:** a mini-reduce on the map side (e.g. summing word counts locally) cuts shuffle traffic dramatically.
- **Custom partitioner:** e.g. `hash(hostname(url))` so all URLs of a host go to one output file.
- **Skipping bad records:** if a record repeatedly crashes the user code, the master tells workers to skip it.
- **Counters** for sanity checks, and a status web UI.

## Limitations

- Every job writes intermediate data to disk; **iterative** algorithms (machine learning, graph algorithms) pay that cost on every iteration.
- Only batch: high latency, no streaming.
- Expressing multi-stage pipelines as chains of jobs is clumsy.

Those limits led to **Spark** (in-memory datasets), **Dremel/BigQuery** (interactive SQL), **FlumeJava/Apache Beam** (pipelines) and **MillWheel/Dataflow** (streaming). Google itself moved away from raw MapReduce in the 2010s.

## What it changed

- Started the big-data era: Hadoop MapReduce was an open-source reimplementation, and Hive, Pig and an entire industry sat on top.
- Made **data parallelism with automatic recovery** a standard expectation.
- The **shuffle** (partition, sort, group) remains the core primitive of every distributed query engine and of Kafka Streams repartitioning.

## In your stack

- **Kafka Streams** `groupByKey().reduce()` is MapReduce over a stream; the "repartition topic" is the shuffle.
- **Java Streams** `collect(groupingBy(..., reducing(...)))` is MapReduce in one JVM. `parallelStream()` hits the same skew problems.
- **Spring Batch** partitioned steps follow the same master/worker split plus restartable tasks.
- **Hot keys** (one celebrity user) cause reduce-side skew; salting keys and combiners are the standard fixes, exactly as here.

> [!INTERVIEW]
> - *Why are completed map tasks re-run when a worker dies but completed reduce tasks aren't?* Map output is on local disk; reduce output is in replicated GFS.
> - *What's a combiner and when is it safe?* A map-side reduce; safe when the operation is associative and commutative.
> - *How do you handle stragglers?* Speculative or backup execution — and also hedged requests in online systems.

## Key takeaways

1. A narrow programming model unlocks automatic parallelism and fault tolerance.
2. Pure, deterministic tasks can be safely retried and duplicated.
3. Move computation to the data.
4. Plan for stragglers — the slowest task sets the job's speed.
5. The shuffle (partition, sort, group) is the universal distributed-data primitive.
