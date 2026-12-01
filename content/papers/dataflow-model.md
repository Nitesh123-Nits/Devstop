---
tldr: The Dataflow Model reframes batch and streaming as one problem: processing **unbounded, out-of-order data**. It separates four questions — **what** results are computed (transformations), **where** in event time (windowing), **when** in processing time they're emitted (watermarks and triggers), and **how** refinements relate (accumulation modes). This vocabulary became Google Cloud Dataflow, Apache Beam, and shaped Flink and Kafka Streams.
---

## Why this paper exists

By 2015, Google had MapReduce/FlumeJava for batch and MillWheel for streaming. Real-world data — mobile app events, ad impressions — arrives **late and out of order** (phones go offline for hours). Systems forced users to choose:

- **Batch (Lambda architecture batch layer):** correct but high latency.
- **Streaming:** low latency, but often inaccurate with late data, or required complex hand-written logic.
- **Lambda architecture:** run both and merge — doubling code and operations.

Akidau et al. argue the right approach is to stop treating datasets as "complete" and design for **unbounded data**, letting users choose the trade-off between **correctness, latency and cost** explicitly.

## Event time vs processing time

- **Event time:** when the event actually happened (on the device).
- **Processing time:** when the system observes it.

The gap between them — **skew** — varies wildly. Correct results by event time require handling data that shows up long after its window "should" have closed.

```mermaid
flowchart LR
    E["Events with event-time timestamps"] --> W["WHERE: windowing by event time<br/>(fixed, sliding, session)"]
    W --> T["WHEN: triggers + watermarks<br/>emit early, on-time, late panes"]
    T --> A["HOW: accumulation<br/>discard / accumulate / retract"]
    A --> O["Results (refined over time)"]
```

## The four questions

**What results are calculated?** Ordinary transformations: `ParDo` (element-wise, like map/flatMap) and `GroupByKey` (shuffle and aggregate), as in FlumeJava/Beam.

**Where in event time?** **Windowing** assigns each element to windows:
- **Fixed (tumbling):** e.g. hourly buckets.
- **Sliding:** e.g. 1-hour windows every 5 minutes.
- **Sessions:** windows per key separated by gaps of inactivity — windows that **merge** as new data arrives. The model treats windowing as assignment plus merging, which makes sessions first-class.

**When in processing time are results emitted?** 
- A **watermark** is the system's estimate that "all data with event time ≤ X has probably arrived". It's a heuristic: too slow means latency; too fast means late data.
- **Triggers** decide when to emit a window's result (a **pane**): at the watermark (on-time), periodically before it (early, speculative results), and when late data arrives after it (late updates). Triggers can be composed (e.g. early every minute, on-time at watermark, late for each record up to an allowed lateness).

**How do refinements relate?** **Accumulation modes:**
- **Discarding:** each pane contains only new data since the last pane (good when downstream sums).
- **Accumulating:** each pane contains all data so far (downstream overwrites).
- **Accumulating & retracting:** emit the new value plus a retraction of the previous one (needed when results feed further grouping).

> [!TIP] Completeness is a dial, not a fact
> Unbounded data is never "done". The model makes you choose: how long to wait (allowed lateness), when to speculate (early triggers), and how to correct (accumulation) — instead of pretending a batch is complete.

## Why it unifies batch and streaming

Batch is just a special case: bounded input where the watermark jumps to infinity at the end, and a single on-time trigger fires. The same pipeline code can run in batch or streaming mode, with the execution engine choosing how.

## Lessons from Google practice

The paper describes production needs: billing pipelines needing correctness with late data, sessions for user behaviour analysis, statistics needing speculative early results, and recommendation systems needing low latency. Each mapped cleanly to choices of window, trigger and accumulation.

## What it changed

- **Google Cloud Dataflow** and the open-source **Apache Beam** SDK implement the model directly.
- **Apache Flink** embraced event time, watermarks and allowed lateness; **Kafka Streams** added windowing with grace periods and suppression; **Spark Structured Streaming** added watermarks.
- Reduced the need for the **Lambda architecture**: one pipeline, tunable correctness.

## In your stack

- **Kafka Streams:** `windowedBy(TimeWindows.ofSizeAndGrace(Duration.ofMinutes(5), Duration.ofMinutes(1)))` sets the window and allowed lateness; `suppress(untilWindowCloses(...))` emits only final results; use a `TimestampExtractor` for event time.
- **Use event time** (from the payload), not broker or processing time, for business metrics.
- **Session windows** for user sessions, fraud detection on bursts of activity.
- **Idempotent sinks** (upserts keyed by window) so late refinements overwrite earlier results safely.

> [!INTERVIEW]
> - *Event time vs processing time?* When it happened vs when it was processed; skew causes late, out-of-order data.
> - *What is a watermark?* A heuristic estimate of event-time completeness that triggers on-time results.
> - *How do you handle late data?* Allowed lateness/grace periods, late triggers, accumulation modes, idempotent upserts.
> - *Lambda vs Kappa vs Dataflow?* Dual pipelines vs replayable single stream vs a unified model with tunable completeness.

## Key takeaways

1. Treat all data as potentially unbounded and out of order.
2. Separate what, where, when and how.
3. Watermarks estimate completeness; triggers decide emission.
4. Accumulation modes define how corrected results flow downstream.
5. Batch is a special case of streaming.
